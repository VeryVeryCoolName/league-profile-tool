import {Injectable, OnDestroy} from '@angular/core';
import {BehaviorSubject, Observable, Subscription} from 'rxjs';
import {ConnectorService} from '../connector/connector.service';
import {LCUConnectionService} from '../lcuconnection/lcuconnection.service';
import {LcuEventsService, LcuJsonApiEvent} from '../lcu-events/lcu-events.service';
import {IdentityPreviewService} from '../identity-preview/identity-preview.service';
import {isClassicRankedQueue} from '../../classic';

interface PresencePatch {
  availability?: string;
  statusMessage?: string;
  lol?: Record<string, unknown>;
}

interface StoredOriginalPresence {
  session: string;
  puuid: string;
  presence: PresencePatch;
}

export interface PresenceAutomationState {
  originalCaptured: boolean;
  restoring: boolean;
  autoReapply: boolean;
  persistentInvisible: boolean;
  persistentInvisibleAvailability: string;
  lastAction: string;
  lastActionAt: string;
}

@Injectable({
  providedIn: 'root'
})
export class PresenceAutomationService implements OnDestroy {
  private readonly defaultState: PresenceAutomationState = {
    originalCaptured: false,
    restoring: false,
    autoReapply: false,
    persistentInvisible: false,
    persistentInvisibleAvailability: '',
    lastAction: '',
    lastActionAt: ''
  };

  private readonly persistentInvisibleStorageKey = 'league-profile-tool:persistent-invisible';
  private readonly originalPresenceStorageKey = 'league-profile-tool:original-presence';
  private readonly persistentInvisibleCooldownMs = 4500;
  private readonly autoReapplyCooldownMs = 2500;
  private readonly stateSubject = new BehaviorSubject<PresenceAutomationState>({...this.defaultState});
  private connectorSubscription: Subscription;
  private eventSubscription: Subscription;
  private originalPresence: PresencePatch = null;
  private statusPatch: PresencePatch = null;
  private chatRankPatch: PresencePatch = null;
  private challengeRankPatch: PresencePatch = null;
  private persistentInvisiblePatch: PresencePatch = null;
  private persistentInvisibleTimer: ReturnType<typeof setTimeout> | null = null;
  private autoReapplyTimer: ReturnType<typeof setTimeout> | null = null;
  private reapplyInFlight = false;
  private accountPuuid = '';
  private editedThisSession = false;
  private lastReapplyAt = 0;
  private statusMessageFightCount = 0;
  private autoReapplySuppressedUntil = 0;
  private lastPersistentInvisibleAttemptAt = 0;
  private persistentInvisibleSuppressedUntil = 0;

  public readonly state$: Observable<PresenceAutomationState> = this.stateSubject.asObservable();

  constructor(
    private connector: ConnectorService,
    private lcuConnectionService: LCUConnectionService,
    private lcuEventsService: LcuEventsService,
    private identityPreviewService: IdentityPreviewService
  ) {
    this.loadPersistentInvisiblePreference();
    this.connectorSubscription = this.connector.ready$.subscribe(ready => {
      if (ready) {
        void this.readPresence().then(current => this.observePresence(current));
        this.schedulePersistentInvisibleReapply();
        return;
      }
      this.clearPersistentInvisibleTimer();
      this.clearAutoReapplyTimer();
      this.resetRuntimeState('LCU disconnected');
    });
    this.eventSubscription = this.lcuEventsService.events$.subscribe(event => this.handleEvent(event));
  }

  ngOnDestroy(): void {
    this.connectorSubscription.unsubscribe();
    this.eventSubscription.unsubscribe();
    this.clearPersistentInvisibleTimer();
    this.clearAutoReapplyTimer();
  }

  public recordStatusPreset(patch: PresencePatch): void {
    this.statusPatch = this.mergePatches(this.statusPatch, patch);
    this.statusMessageFightCount = 0;
    this.editedThisSession = true;
    this.markAction('Status preset captured');
  }

  public recordChatRankPreset(queue: string, tier: string, division?: string): void {
    const lol: Record<string, unknown> = isClassicRankedQueue(queue)
      ? {
        classicRankedLeagueQueue: queue,
        classicRankedLeagueTier: tier,
        classicRankedLeagueDivision: division
      }
      : {
        rankedLeagueQueue: queue,
        rankedLeagueTier: tier,
        rankedLeagueDivision: division
      };
    this.chatRankPatch = this.mergePatches(this.chatRankPatch, {lol});
    this.editedThisSession = true;
    this.markAction('Chat rank preset captured');
  }

  public recordChallengeRankPreset(level: string, points: number): void {
    this.challengeRankPatch = {
      lol: {
        challengeCrystalLevel: level,
        challengePoints: String(points)
      }
    };
    this.editedThisSession = true;
    this.markAction('Challenge rank preset captured');
  }

  public setAutoReapply(enabled: boolean): void {
    this.patchState({autoReapply: enabled});
  }

  public setPersistentInvisible(enabled: boolean, patch?: PresencePatch): void {
    if (!enabled) {
      this.persistentInvisiblePatch = null;
      this.persistentInvisibleSuppressedUntil = 0;
      this.clearPersistentInvisibleTimer();
      this.clearPersistentInvisiblePreference();
      this.patchState({persistentInvisible: false, persistentInvisibleAvailability: ''});
      this.markAction('Persistent invisible disabled');
      return;
    }

    const nextPatch = this.normalizePersistentInvisiblePatch(patch);
    this.persistentInvisiblePatch = nextPatch;
    this.persistentInvisibleSuppressedUntil = Date.now() + 2500;
    this.savePersistentInvisiblePreference(nextPatch);
    this.patchState({
      persistentInvisible: true,
      persistentInvisibleAvailability: nextPatch.availability || 'offline'
    });
    this.markAction('Persistent invisible enabled');
  }

  public clearPersistentInvisible(): void {
    this.setPersistentInvisible(false);
  }

  public suspendAutoReapply(durationMs = 5000): void {
    this.autoReapplySuppressedUntil = Date.now() + durationMs;
  }

  public async restoreOriginalPresence(): Promise<string> {
    if (!this.originalPresence) this.observePresence(await this.readPresence());
    if (!this.originalPresence) return 'Original presence is not available yet.';

    const patch = {...this.originalPresence};
    if (patch.availability === 'dnd') patch.availability = 'chat';
    if (this.persistentInvisiblePatch) delete patch.availability;

    this.clearAutoReapplyTimer();
    this.suspendAutoReapply();
    this.patchState({restoring: true});
    const response = await this.writePresence(patch);
    this.patchState({restoring: false});
    if (response === 'Success') {
      this.clearPresets();
      this.identityPreviewService.clearChallengeSpoof();
      this.markAction('Original identity restored');
    }
    return response;
  }

  private async readPresence(): Promise<any> {
    return this.parseResponse(await this.lcuConnectionService.requestCustomAPI({}, 'GET', '/lol-chat/v1/me'));
  }

  private observePresence(current: any): void {
    if (!this.isCompletePresence(current)) return;

    const puuid = String(current.puuid);
    if (this.accountPuuid && this.accountPuuid !== puuid) this.clearPresets();
    const adopted = !this.accountPuuid;
    this.accountPuuid = puuid;
    if (adopted && this.persistentInvisiblePatch) this.savePersistentInvisiblePreference(this.persistentInvisiblePatch);
    if (this.editedThisSession || this.originalPresence?.lol?.rankedLeagueTier !== undefined) return;

    const session = this.connector.connector?.url || '';
    const stored = this.loadOriginalPresence(session, puuid);
    if (stored) {
      this.originalPresence = stored;
    } else {
      const lol = current.lol;
      this.originalPresence = {
        availability: current.availability,
        statusMessage: current.statusMessage,
        lol: {
          rankedLeagueQueue: lol.rankedLeagueQueue,
          rankedLeagueTier: lol.rankedLeagueTier,
          rankedLeagueDivision: lol.rankedLeagueDivision,
          classicRankedLeagueQueue: lol.classicRankedLeagueQueue,
          classicRankedLeagueTier: lol.classicRankedLeagueTier,
          classicRankedLeagueDivision: lol.classicRankedLeagueDivision,
          challengeCrystalLevel: lol.challengeCrystalLevel,
          challengePoints: lol.challengePoints
        }
      };
      if (lol.rankedLeagueTier !== undefined) this.saveOriginalPresence(session, puuid, this.originalPresence);
    }
    if (this.stateSubject.value.originalCaptured) return;
    this.patchState({originalCaptured: true});
    this.markAction('Original identity captured');
  }

  private clearPresets(): void {
    this.statusPatch = null;
    this.chatRankPatch = null;
    this.challengeRankPatch = null;
    if (!this.persistentInvisiblePatch) return;
    this.persistentInvisiblePatch = {availability: 'offline'};
    this.savePersistentInvisiblePreference(this.persistentInvisiblePatch);
  }

  private handleEvent(event: LcuJsonApiEvent) {
    if (!event || !event.uri) return;
    if (event.uri === '/lol-chat/v1/me') this.observePresence(event.data);

    if (this.shouldWatchForPersistentInvisible(event.uri)) {
      this.schedulePersistentInvisibleReapply(event);
    }

    if (event.uri === '/lol-chat/v1/me' || event.uri.indexOf('/lol-lobby/') === 0 || event.uri === '/lol-gameflow/v1/gameflow-phase') {
      this.reapplyAfterRefresh(event);
    }
  }

  private schedulePersistentInvisibleReapply(event?: LcuJsonApiEvent): void {
    if (!this.persistentInvisiblePatch) return;
    if (event && event.uri === '/lol-chat/v1/me' && this.matchesPatch(event.data, this.persistentInvisiblePatch)) return;

    this.clearPersistentInvisibleTimer();
    const now = Date.now();
    const delay = Math.max(
      900,
      this.persistentInvisibleSuppressedUntil - now,
      this.lastPersistentInvisibleAttemptAt + this.persistentInvisibleCooldownMs - now
    );
    this.persistentInvisibleTimer = setTimeout(() => {
      this.persistentInvisibleTimer = null;
      void this.reapplyPersistentInvisibleIfNeeded();
    }, delay);
  }

  private async reapplyPersistentInvisibleIfNeeded(): Promise<void> {
    if (!this.persistentInvisiblePatch) return;
    if (this.isPersistentInvisibleSuppressed()) {
      this.schedulePersistentInvisibleReapply();
      return;
    }

    const current = await this.readPresence();
    if (!this.isCompletePresence(current)) return;
    this.observePresence(current);
    if (!this.persistentInvisiblePatch) return;
    const drifted = this.diffPresencePatch(current, this.persistentInvisiblePatch);
    if (!drifted) return;

    this.lastPersistentInvisibleAttemptAt = Date.now();
    this.editedThisSession = true;
    const response = await this.writePresence(drifted);
    if (response === 'Success') {
      this.persistentInvisibleSuppressedUntil = Date.now() + 2500;
      this.markAction('Reapplied invisible status');
    } else {
      this.markAction('Could not reapply invisible status');
    }
  }

  private reapplyAfterRefresh(event?: LcuJsonApiEvent): void {
    if (!this.stateSubject.value.autoReapply) return;
    const patch = this.presetPatch();
    if (!patch) return;
    if (event && event.uri === '/lol-chat/v1/me' && this.matchesPatch(event.data, patch)) return;

    const now = Date.now();
    const wait = Math.max(
      this.autoReapplySuppressedUntil - now,
      this.lastReapplyAt + this.autoReapplyCooldownMs - now,
      this.reapplyInFlight ? this.autoReapplyCooldownMs : 0
    );
    this.clearAutoReapplyTimer();
    if (wait > 0) {
      this.autoReapplyTimer = setTimeout(() => {
        this.autoReapplyTimer = null;
        this.reapplyAfterRefresh();
      }, wait);
      return;
    }

    void this.reapplyDriftedFields();
  }

  private async reapplyDriftedFields(): Promise<void> {
    this.reapplyInFlight = true;
    try {
      const current = await this.readPresence();
      if (!this.isCompletePresence(current)) return;
      this.observePresence(current);
      if (!this.stateSubject.value.autoReapply || this.isAutoReapplySuppressed()) return;

      const patch = this.presetPatch();
      if (!patch) return;
      const drifted = this.applyStatusFightGuard(this.diffPresencePatch(current, patch));
      if (!drifted) return;

      this.lastReapplyAt = Date.now();
      this.editedThisSession = true;
      const response = await this.writePresence(drifted);
      if (response === 'Success') this.markAction('Reapplied changes after client refresh');
    } finally {
      this.reapplyInFlight = false;
    }
  }

  private presetPatch(): PresencePatch {
    return this.mergePatches(this.statusPatch, this.chatRankPatch, this.challengeRankPatch);
  }

  private diffPresencePatch(current: any, patch: PresencePatch): PresencePatch {
    const drifted: PresencePatch = {};
    if (patch.availability !== undefined && current.availability !== patch.availability) {
      drifted.availability = patch.availability;
    }
    if (patch.statusMessage !== undefined && current.statusMessage !== patch.statusMessage) {
      drifted.statusMessage = patch.statusMessage;
    }
    if (patch.lol) {
      const currentLol = (current.lol || {}) as Record<string, unknown>;
      const driftedLol: Record<string, unknown> = {};
      Object.keys(patch.lol).forEach(key => {
        const expected = patch.lol[key];
        if (expected === undefined) return;
        if (!this.presenceValueMatches(key, currentLol[key], expected)) driftedLol[key] = expected;
      });
      if (Object.keys(driftedLol).length > 0) drifted.lol = driftedLol;
    }
    if (drifted.availability === undefined && drifted.statusMessage === undefined && !drifted.lol) return null;
    return drifted;
  }

  private applyStatusFightGuard(drifted: PresencePatch): PresencePatch {
    if (!drifted || drifted.statusMessage === undefined) {
      this.statusMessageFightCount = 0;
      return drifted;
    }
    this.statusMessageFightCount++;
    if (this.statusMessageFightCount <= 2) return drifted;

    const remaining = {...drifted};
    delete remaining.statusMessage;
    if (remaining.availability === undefined && !remaining.lol) return null;
    return remaining;
  }

  private async writePresence(patch: PresencePatch): Promise<string> {
    return await this.lcuConnectionService.requestSendNoVerify(patch as Record<string, unknown>, 'PUT', 'lolChat');
  }

  private mergePatches(...patches: PresencePatch[]): PresencePatch {
    const merged: PresencePatch = {};
    patches.filter(Boolean).forEach(patch => {
      if (patch.availability !== undefined) merged.availability = patch.availability;
      if (patch.statusMessage !== undefined) merged.statusMessage = patch.statusMessage;
      if (patch.lol) merged.lol = {...(merged.lol || {}), ...patch.lol};
    });

    if (!merged.lol && merged.availability === undefined && merged.statusMessage === undefined) return null;
    return merged;
  }

  private matchesPatch(current: any, patch: PresencePatch): boolean {
    if (!current || typeof current !== 'object') return false;
    if (patch.availability !== undefined && current.availability !== patch.availability) return false;
    if (patch.statusMessage !== undefined && current.statusMessage !== patch.statusMessage) return false;

    if (patch.lol) {
      const currentLol = (current.lol || {}) as Record<string, unknown>;
      const matchesLol = Object.keys(patch.lol).every(key => {
        const expected = patch.lol[key];
        if (expected === undefined) return true;
        return this.presenceValueMatches(key, currentLol[key], expected);
      });
      if (!matchesLol) return false;
    }

    return true;
  }

  private presenceValueMatches(key: string, actual: unknown, expected: unknown): boolean {
    if (key === 'challengePoints') return String(actual) === String(expected);
    if ((key === 'rankedLeagueDivision' || key === 'classicRankedLeagueDivision') && expected === '') {
      return actual === undefined || actual === null || actual === '';
    }
    if (typeof actual === 'string' && typeof expected === 'string' && this.shouldNormalizeCase(key)) {
      return actual.toUpperCase() === expected.toUpperCase();
    }
    return actual === expected;
  }

  private shouldNormalizeCase(key: string): boolean {
    return [
      'rankedLeagueQueue', 'rankedLeagueTier', 'rankedLeagueDivision',
      'classicRankedLeagueQueue', 'classicRankedLeagueTier', 'classicRankedLeagueDivision',
      'challengeCrystalLevel'
    ].indexOf(key) >= 0;
  }

  private isAutoReapplySuppressed(): boolean {
    return Date.now() < this.autoReapplySuppressedUntil;
  }

  private isPersistentInvisibleSuppressed(): boolean {
    return Date.now() < this.persistentInvisibleSuppressedUntil;
  }

  private resetRuntimeState(message: string) {
    this.originalPresence = null;
    this.editedThisSession = false;
    this.patchState({
      originalCaptured: false,
      lastAction: message,
      lastActionAt: new Date().toLocaleTimeString()
    });
  }

  private markAction(lastAction: string) {
    this.patchState({
      lastAction,
      lastActionAt: new Date().toLocaleTimeString()
    });
  }

  private patchState(patch: Partial<PresenceAutomationState>) {
    const current = this.stateSubject.value;
    const next = {
      ...current,
      ...patch
    };
    const changed = (Object.keys(patch) as Array<keyof PresenceAutomationState>).some(key => current[key] !== next[key]);
    if (!changed) return;
    this.stateSubject.next(next);
  }

  private parseResponse(response: any): any {
    if (typeof response !== 'string') return response;
    try {
      return JSON.parse(response);
    } catch (error) {
      return null;
    }
  }

  private normalizePersistentInvisiblePatch(patch?: PresencePatch): PresencePatch {
    return {
      ...(this.persistentInvisiblePatch || {}),
      ...(patch || {}),
      availability: 'offline'
    };
  }

  private shouldWatchForPersistentInvisible(uri: string): boolean {
    return uri === '/lol-chat/v1/me'
      || uri === '/lol-gameflow/v1/gameflow-phase'
      || uri.indexOf('/lol-lobby/') === 0
      || uri.indexOf('/lol-champ-select/') === 0;
  }

  private isCompletePresence(value: any): boolean {
    return !!(value && typeof value === 'object' && value.puuid && value.availability
      && value.lol && typeof value.lol === 'object' && Object.keys(value.lol).length > 0);
  }

  private loadOriginalPresence(session: string, puuid: string): PresencePatch | null {
    try {
      const stored = JSON.parse(localStorage.getItem(`${this.originalPresenceStorageKey}:${puuid}`) || 'null') as StoredOriginalPresence | null;
      return session && stored && stored.session === session && stored.puuid === puuid ? stored.presence : null;
    } catch (error) {
      return null;
    }
  }

  private saveOriginalPresence(session: string, puuid: string, presence: PresencePatch): void {
    if (!session) return;
    try {
      localStorage.setItem(`${this.originalPresenceStorageKey}:${puuid}`, JSON.stringify({session, puuid, presence}));
    } catch (error) {
    }
  }

  private loadPersistentInvisiblePreference(): void {
    try {
      const raw = localStorage.getItem(this.persistentInvisibleStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.enabled || !parsed.patch) return;
      const patch = this.normalizePersistentInvisiblePatch(parsed.patch);
      this.accountPuuid = String(parsed.puuid || '');
      this.persistentInvisiblePatch = patch;
      this.patchState({
        persistentInvisible: true,
        persistentInvisibleAvailability: patch.availability || 'offline'
      });
    } catch (error) {
      this.clearPersistentInvisiblePreference();
    }
  }

  private savePersistentInvisiblePreference(patch: PresencePatch): void {
    try {
      localStorage.setItem(this.persistentInvisibleStorageKey, JSON.stringify({enabled: true, patch, puuid: this.accountPuuid}));
    } catch (error) {
    }
  }

  private clearPersistentInvisiblePreference(): void {
    try {
      localStorage.removeItem(this.persistentInvisibleStorageKey);
    } catch (error) {
    }
  }

  private clearAutoReapplyTimer(): void {
    if (this.autoReapplyTimer === null) return;
    clearTimeout(this.autoReapplyTimer);
    this.autoReapplyTimer = null;
  }

  private clearPersistentInvisibleTimer(): void {
    if (this.persistentInvisibleTimer === null) return;
    clearTimeout(this.persistentInvisibleTimer);
    this.persistentInvisibleTimer = null;
  }
}
