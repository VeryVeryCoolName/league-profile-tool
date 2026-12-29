import {Injectable, OnDestroy} from '@angular/core';
import {BehaviorSubject, Observable, Subscription} from 'rxjs';
import {ConnectorService} from '../connector/connector.service';
import {LCUConnectionService} from '../lcuconnection/lcuconnection.service';
import {LcuEventsService, LcuJsonApiEvent} from '../lcu-events/lcu-events.service';
import {
  BorderReading,
  canHideBorder,
  crestTypeName,
  hiddenPreferences,
  levelsUntilHideUnlock,
  maxPrestigeCrestForLevel,
  RankedBorderLook,
  rankedBorderLook,
  rankedPreferences,
  rankTier,
  readBorder,
  RegaliaPreferences,
  restorePreferences,
  visiblePreferences
} from '../../regalia-crest';

export interface RankedBorderPlace {
  id: string;
  label: string;
  look: RankedBorderLook;
  tier: string;
}

export interface ProfileBorderState {
  loaded: boolean;
  loading: boolean;
  busy: boolean;
  level: number | null;
  maxCrestId: number;
  canHide: boolean;
  levelsToUnlock: number;
  border: BorderReading;
  crestId: number | null;
  rankedActive: boolean;
  rankedPlaces: RankedBorderPlace[];
  canRestore: boolean;
  keepHidden: boolean;
  lastAction: string;
  lastActionAt: string;
  error: string;
}

const CURRENT_SUMMONER_ENDPOINT = '/lol-summoner/v1/current-summoner';
const PROFILE_ENDPOINT = '/lol-summoner/v1/current-summoner/summoner-profile';
const REGALIA_ENDPOINT = '/lol-regalia/v2/current-summoner/regalia';
const GAMEFLOW_PHASE_ENDPOINT = '/lol-gameflow/v1/gameflow-phase';
const RANKED_LOBBIES = [
  {queue: 'RANKED_FLEX_SR', label: 'Ranked Flex lobby'},
  {queue: 'JADE_RANKED_SOLO_5x5', label: 'Classic 5v5 lobby'},
  {queue: 'RANKED_SOLO_5x5', label: 'Ranked Solo/Duo lobby'}
];

@Injectable({
  providedIn: 'root'
})
export class ProfileBorderService implements OnDestroy {
  private readonly defaultState: ProfileBorderState = {
    loaded: false,
    loading: false,
    busy: false,
    level: null,
    maxCrestId: 1,
    canHide: false,
    levelsToUnlock: 0,
    border: 'unknown',
    crestId: null,
    rankedActive: false,
    rankedPlaces: [],
    canRestore: false,
    keepHidden: false,
    lastAction: '',
    lastActionAt: '',
    error: ''
  };

  private readonly keepHiddenStoragePrefix = 'league-profile-tool:profile-border-keep-hidden-v3';
  private readonly restoreStoragePrefix = 'league-profile-tool:profile-border-restore-v3';
  private readonly obsoleteStorageKeys = [
    'league-profile-tool:keep-profile-border-hidden',
    'league-profile-tool:profile-border-restore',
    'league-profile-tool:profile-border-keep-hidden-v2',
    'league-profile-tool:profile-border-restore-v2'
  ];
  private readonly minReapplyIntervalMs = 4500;
  private readonly stateSubject = new BehaviorSubject<ProfileBorderState>({...this.defaultState});
  private readonly connectorSubscription: Subscription;
  private readonly eventSubscription: Subscription;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshInFlight: Promise<void> | null = null;
  private summonerId = '';
  private lastReapplyAttemptAt = 0;
  private suppressedUntil = 0;
  private fightCount = 0;

  public readonly state$: Observable<ProfileBorderState> = this.stateSubject.asObservable();

  constructor(
    private connector: ConnectorService,
    private lcuConnectionService: LCUConnectionService,
    private lcuEventsService: LcuEventsService
  ) {
    this.removeObsoletePreferences();
    this.connectorSubscription = this.connector.ready$.subscribe(ready => {
      if (!ready) {
        this.clearRefreshTimer();
        this.summonerId = '';
        this.patchState({
          ...this.defaultState,
          loading: this.snapshot.loading,
          busy: this.snapshot.busy
        });
        return;
      }
      this.fightCount = 0;
      this.scheduleRefresh(0);
    });
    this.eventSubscription = this.lcuEventsService.events$.subscribe(event => this.handleEvent(event));
  }

  ngOnDestroy(): void {
    this.connectorSubscription.unsubscribe();
    this.eventSubscription.unsubscribe();
    this.clearRefreshTimer();
  }

  public get snapshot(): ProfileBorderState {
    return this.stateSubject.value;
  }

  public refresh(): Promise<void> {
    if (this.refreshInFlight !== null) return this.refreshInFlight;
    this.refreshInFlight = this.readAll().finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  public async hideBorder(): Promise<string> {
    await this.refresh();
    if (!this.snapshot.canHide) return this.lockedMessage();
    return await this.runExclusive(async () => {
      const result = await this.applyHidden();
      this.markAction(result === 'Success' ? 'Border hidden' : 'Could not hide the border', result);
      return result;
    });
  }

  public async useRankedBorder(): Promise<string> {
    await this.refresh();
    return await this.runExclusive(async () => {
      if (!this.connector.isReady()) return this.fail('The League Client is not connected.');
      const current = await this.readJson(REGALIA_ENDPOINT);
      if (!current) return this.fail('Could not read your border from the League Client.');

      const visible = visiblePreferences(current);
      if (visible && visible.preferredCrestType === 'prestige') this.saveRestoreChoice(visible);
      const result = await this.putPreferences(rankedPreferences(current.preferredBannerType, current.selectedPrestigeCrest));
      if (result !== 'Success') return this.fail(result);

      await this.refresh();
      if (!this.snapshot.rankedActive) return this.fail('League kept your level border.');
      this.markAction('Switched to the ranked border');
      return 'Success';
    });
  }

  public async restoreBorder(): Promise<string> {
    if (this.snapshot.keepHidden) this.setKeepHidden(false);
    return await this.runExclusive(async () => {
      const current = await this.readJson(REGALIA_ENDPOINT);
      if (!current) return this.fail('Could not read your border from the League Client.');
      const level = this.snapshot.level ?? current.summonerLevel;
      const target = restorePreferences(this.loadRestoreChoice(), level, current.preferredBannerType);
      const result = await this.putPreferences(target);
      if (result !== 'Success') return this.fail(result);

      await this.refresh();
      const restored = target.preferredCrestType === 'ranked'
        ? this.snapshot.rankedActive
        : this.snapshot.border === 'prestige' && !this.snapshot.rankedActive;
      if (!restored) {
        return this.fail('League did not put your border back. Pick a border in the client instead.');
      }
      this.clearRestoreChoice();
      this.patchState({canRestore: false});
      this.markAction(`Border restored (${this.describeChoice(target)})`);
      return 'Success';
    });
  }

  public setKeepHidden(enabled: boolean): void {
    if (enabled && !this.snapshot.canHide) {
      this.markAction('Keep border hidden is not available yet', this.lockedMessage());
      return;
    }
    this.fightCount = 0;
    this.patchState({keepHidden: enabled});
    if (!enabled) {
      this.clearKeepHiddenPreference();
      this.markAction('Keep border hidden turned off');
      return;
    }
    this.saveKeepHiddenPreference();
    this.markAction('Keep border hidden turned on');
    void this.reapplyIfNeeded(true);
  }

  private async readAll(): Promise<void> {
    if (!this.connector.isReady()) return;
    this.patchState({loading: true});
    try {
      const [summoner, regalia] = await Promise.all([
        this.readJson(CURRENT_SUMMONER_ENDPOINT),
        this.readJson(REGALIA_ENDPOINT)
      ]);
      if (!this.connector.isReady()) return;
      if (summoner && summoner.summonerId) this.setSummoner(String(summoner.summonerId));
      const levelValue = Number((summoner && summoner.summonerLevel) ?? (regalia && regalia.summonerLevel));
      const level = Number.isFinite(levelValue) && levelValue > 0 ? levelValue : null;
      const crestId = regalia && Number.isInteger(Number(regalia.selectedPrestigeCrest)) ? Number(regalia.selectedPrestigeCrest) : null;
      const canHide = level !== null && canHideBorder(level);
      const border = regalia
        ? readBorder(regalia.crestType, regalia.selectedPrestigeCrest, regalia.highestRankedEntry)
        : 'unknown';
      const rankedActive = !!regalia && crestTypeName(regalia.preferredCrestType) === 'ranked';
      const rankedPlaces = regalia && level !== null && !canHide ? await this.readRankedPlaces(regalia.highestRankedEntry) : [];
      if (!this.connector.isReady()) return;
      const saved = this.loadRestoreChoice();
      const visible = visiblePreferences(regalia);
      if (saved && visible && border === 'prestige' && !rankedActive && !this.snapshot.busy) this.saveRestoreChoice(visible);
      this.patchState({
        loaded: !!regalia,
        level,
        maxCrestId: maxPrestigeCrestForLevel(level),
        canHide,
        levelsToUnlock: levelsUntilHideUnlock(level),
        border,
        crestId,
        rankedActive,
        rankedPlaces,
        canRestore: rankedActive ? !!saved && saved.preferredCrestType === 'prestige' : border === 'hidden'
      });
    } finally {
      this.patchState({loading: false});
    }
  }

  private async readRankedPlaces(highestRankedEntry: unknown): Promise<RankedBorderPlace[]> {
    const lobbies = await Promise.all(RANKED_LOBBIES.map(async ({queue, label}) => {
      const regalia = await this.readJson(`/lol-regalia/v2/summoners/${this.summonerId}/queues/${queue}/positions/NONE/regalia`);
      if (!regalia || regalia.crestType === undefined) return null;
      return this.rankedPlace(queue, label, regalia.highestRankedEntry, true);
    }));
    return [
      ...lobbies.filter((place): place is RankedBorderPlace => place !== null),
      this.rankedPlace('PROFILE', 'Profile and other lobbies', highestRankedEntry, false)
    ];
  }

  private rankedPlace(id: string, label: string, entry: unknown, rankedLobby: boolean): RankedBorderPlace {
    return {id, label, look: rankedBorderLook(entry, rankedLobby), tier: rankTier(entry)};
  }

  private setSummoner(summonerId: string): void {
    if (this.summonerId === summonerId) return;
    this.summonerId = summonerId;
    this.patchState({keepHidden: this.readStorage(this.keepHiddenStoragePrefix) === 'true'});
  }

  private async applyHidden(): Promise<string> {
    if (!this.connector.isReady()) return 'The League Client is not connected.';
    const current = await this.readJson(REGALIA_ENDPOINT);
    if (!current) return 'Could not read your border from the League Client.';

    const visible = visiblePreferences(current);
    if (visible) this.saveRestoreChoice(visible);

    const result = await this.putPreferences(hiddenPreferences(current.preferredBannerType));
    if (result !== 'Success') return result;

    await this.refresh();
    return this.snapshot.border === 'hidden'
      ? 'Success'
      : 'League kept your border: it did not accept border number 22 for your account.';
  }

  private async putPreferences(preferences: RegaliaPreferences): Promise<string> {
    this.suppressedUntil = Date.now() + 3000;
    const response = await this.lcuConnectionService.requestCustomAPI({...preferences}, 'PUT', REGALIA_ENDPOINT);
    this.suppressedUntil = Date.now() + 2500;
    if (this.parseJson(response)) {
      await this.delay(800);
      return 'Success';
    }
    return this.failureMessage(response, 'League rejected the border change.');
  }

  private handleEvent(event: LcuJsonApiEvent): void {
    if (!event || !event.uri) return;
    const uri = event.uri;
    if (uri === GAMEFLOW_PHASE_ENDPOINT) {
      this.fightCount = 0;
      this.scheduleRefresh();
      return;
    }
    const ownRegalia = this.summonerId !== '' && uri.indexOf(`/lol-regalia/v2/summoners/${this.summonerId}/`) === 0;
    if (uri === CURRENT_SUMMONER_ENDPOINT || uri === PROFILE_ENDPOINT || uri === REGALIA_ENDPOINT || ownRegalia) {
      this.scheduleRefresh();
    }
  }
  private scheduleRefresh(delayMs = 900): void {
    this.clearRefreshTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh().then(() => this.reapplyIfNeeded(false));
    }, delayMs);
  }

  private async reapplyIfNeeded(force: boolean): Promise<void> {
    const state = this.snapshot;
    if (!state.keepHidden || !state.canHide || !this.connector.isReady()) return;
    if (state.border === 'hidden' || state.border === 'unknown') {
      this.fightCount = 0;
      return;
    }

    const now = Date.now();
    if (!force) {
      if (this.fightCount >= 3) return;
      const waitMs = Math.max(
        this.suppressedUntil - now,
        this.lastReapplyAttemptAt + this.minReapplyIntervalMs - now,
        state.busy ? 1000 : 0
      );
      if (waitMs > 0) {
        this.scheduleRefresh(waitMs);
        return;
      }
    }
    this.lastReapplyAttemptAt = now;
    this.fightCount++;

    await this.runExclusive(async () => {
      const result = await this.applyHidden();
      this.markAction(result === 'Success' ? 'Hid the border again' : 'Could not hide the border again', result);
      return result;
    });
  }

  private async runExclusive(task: () => Promise<string>): Promise<string> {
    if (this.snapshot.busy) return 'Another border change is still running.';
    this.patchState({busy: true, error: ''});
    try {
      return await task();
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : String(error));
    } finally {
      this.patchState({busy: false});
    }
  }

  private fail(message: string): string {
    this.markAction('Border change failed', message);
    return message;
  }

  private lockedMessage(): string {
    const {level, levelsToUnlock} = this.snapshot;
    return level === null
      ? 'Hiding the border needs level 525.'
      : `Hiding the border needs level 525. You are level ${level}, ${levelsToUnlock} levels to go.`;
  }

  private describeChoice(choice: RegaliaPreferences): string {
    return choice.preferredCrestType === 'ranked' ? 'ranked border' : `level border ${choice.selectedPrestigeCrest}`;
  }

  private async readJson(endpoint: string): Promise<any> {
    return this.parseJson(await this.lcuConnectionService.requestCustomAPI({}, 'GET', endpoint));
  }

  private parseJson(response: unknown): any {
    if (response && typeof response === 'object') return response;
    if (typeof response !== 'string') return null;
    const trimmed = response.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  private failureMessage(response: unknown, fallback: string): string {
    const text = typeof response === 'string' ? response.trim() : '';
    if (!text) return fallback;
    const errorBody = /"message"\s*:\s*"([^"]+)"/.exec(text);
    return errorBody ? errorBody[1] : text.length > 200 ? `${text.slice(0, 200)}...` : text;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer === null) return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }

  private markAction(lastAction: string, result = 'Success'): void {
    this.patchState({
      lastAction,
      lastActionAt: new Date().toLocaleTimeString(),
      error: result === 'Success' ? '' : result
    });
  }

  private patchState(patch: Partial<ProfileBorderState>): void {
    const current = this.stateSubject.value;
    const next = {...current, ...patch};
    const changed = (Object.keys(patch) as Array<keyof ProfileBorderState>).some(key => current[key] !== next[key]);
    if (!changed) return;
    this.stateSubject.next(next);
  }

  private removeObsoletePreferences(): void {
    for (const key of this.obsoleteStorageKeys) {
      try {
        localStorage.removeItem(key);
      } catch {
      }
    }
  }

  private saveKeepHiddenPreference(): void {
    this.writeStorage(this.keepHiddenStoragePrefix, 'true');
  }

  private clearKeepHiddenPreference(): void {
    this.writeStorage(this.keepHiddenStoragePrefix, null);
  }

  private loadRestoreChoice(): RegaliaPreferences | null {
    try {
      return visiblePreferences(JSON.parse(this.readStorage(this.restoreStoragePrefix) || 'null'));
    } catch {
      return null;
    }
  }

  private saveRestoreChoice(choice: RegaliaPreferences): void {
    this.writeStorage(this.restoreStoragePrefix, JSON.stringify(choice));
  }

  private clearRestoreChoice(): void {
    this.writeStorage(this.restoreStoragePrefix, null);
  }

  private readStorage(prefix: string): string | null {
    if (!this.summonerId) return null;
    try {
      return localStorage.getItem(`${prefix}:${this.summonerId}`);
    } catch {
      return null;
    }
  }

  private writeStorage(prefix: string, value: string | null): void {
    if (!this.summonerId) return;
    try {
      if (value === null) localStorage.removeItem(`${prefix}:${this.summonerId}`);
      else localStorage.setItem(`${prefix}:${this.summonerId}`, value);
    } catch {
    }
  }
}
