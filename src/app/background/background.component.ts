import {Component, OnInit, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {DialogComponent} from "../core/dialog/dialog.component";
import {MatDialog} from "@angular/material/dialog";
import {LCUConnectionService} from "../core/services/lcuconnection/lcuconnection.service";
import {VersionService} from "../core/services/version/version.service";
import {ChampionService} from "../core/services/champion/champion.service";
import {IdentityPreviewService} from "../core/services/identity-preview/identity-preview.service";
import {ProfileIconService} from "../core/services/profile-icon/profile-icon.service";
import {isClassicChampionKey} from "../core/classic";
import {BONUS_BACKGROUNDS, BonusBackground, bonusBackdropVideoUrl, bonusBackgroundImageUrl} from "../core/bonus-backgrounds";
import {communityDragonAssetUrl, communityDragonChampionCdnUrl} from "../core/community-dragon";
import {Subscription} from 'rxjs';

@Component({
    selector: 'app-background',
    templateUrl: './background.component.html',
    styleUrls: ['./background.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class BackgroundComponent implements OnInit, OnDestroy {
  private static cachedVersion = '';
  private static cachedChampionImages = [];
  private static cachedChampionKeys: Record<string, number> = {};
  private static cachedSkins = {};
  private skinRequestId = 0;
  private championKeys: Record<string, number> = {};
  public rosters = [
    {id: 'modern', label: 'Modern'},
    {id: 'classic', label: 'Classic'},
    {id: 'bonus', label: 'Bonus'}
  ];
  public activeRoster = this.rosters[0].id;
  public availableRosters: Array<{id: string; label: string}> = [];
  public showingSkins = false;
  public currentVersion: string;
  public championImages = [];
  public filteredChampionImages = [];
  public skinsImages = [];
  public searchText: string;
  public championsLoading = true;
  public skinsLoading = false;
  public skinsError = '';
  public skinsLoaded = 0;
  public skinsTotal = 0;
  public selectedBackgroundSkinId: number | null = null;
  public selectedProfileIconId: number | null = null;
  public bonusBackgrounds: Array<Record<string, unknown>> = [];
  public filteredBonusBackgrounds: Array<Record<string, unknown>> = [];
  public applyingBonusKey: string | null = null;
  private previewSubscription: Subscription;
  private animatedSkinsSubscription: Subscription | null = null;
  private skinVideoUrls = new Map<number, string>();

  constructor(public dialog: MatDialog, private lcuConnectionService: LCUConnectionService, private version: VersionService, private championData: ChampionService, private identityPreviewService: IdentityPreviewService, private profileIconService: ProfileIconService) {
    this.previewSubscription = this.identityPreviewService.state$.subscribe(state => {
      this.selectedBackgroundSkinId = state.backgroundSkinId;
      this.selectedProfileIconId = state.profileIconId;
    });
  }

  ngOnInit(): void {
    this.buildBonusBackgrounds();
    this.loadAnimatedSkins();
    if (BackgroundComponent.cachedChampionImages.length) {
      this.currentVersion = BackgroundComponent.cachedVersion;
      this.championImages = BackgroundComponent.cachedChampionImages;
      this.championKeys = BackgroundComponent.cachedChampionKeys;
      this.championsLoading = false;
      this.updateAvailableRosters();
      this.refreshChampionView();
      if (!this.championImages.some(image => this.championRoster(image) !== this.rosters[0].id)) this.loadClassicChampions();
      return;
    }
    this.version.apiVersion().subscribe(v => {
      this.currentVersion = v[0];
      this.championData.getChampionIcons(this.currentVersion).subscribe(championData => {
        try {
          const championPayload = championData;
          const championImages = [];
          const championKeys: Record<string, number> = {};
          for (const champion in championPayload.data) {
            const championInfo = championPayload.data[champion];
            const championKey = parseInt(championInfo.key, 10);
            if (isClassicChampionKey(championKey)) continue;
            const src = `https://ddragon.leagueoflegends.com/cdn/${this.currentVersion}/img/champion/${champion}.png`;
            championKeys[champion] = championKey;
            championImages.push({
              src: src,
              alt: champion,
              name: this.displayChampionName(championInfo, champion),
              roster: 'modern',
              loaded: false,
              broken: false
            });
          }
          championImages.sort((left, right) => {
            return String(left.name || left.alt || '').localeCompare(String(right.name || right.alt || ''));
          });
          BackgroundComponent.cachedVersion = this.currentVersion;
          BackgroundComponent.cachedChampionImages = championImages;
          BackgroundComponent.cachedChampionKeys = championKeys;
          this.championImages = championImages;
          this.championKeys = championKeys;
          this.championsLoading = false;
          this.updateAvailableRosters();
          this.refreshChampionView();
          this.loadClassicChampions();
        } catch (err) {
          console.error(err);
          this.championsLoading = false;
        }
      }, error => {
        console.error('[Assets] failed to load champion list', error);
        this.championsLoading = false;
      });
    }, error => {
      console.error('[Assets] failed to load Data Dragon version', error);
      this.championsLoading = false;
    });
  }

  public getSkins(alt: string): void {
    this.skinsImages = [];
    this.showingSkins = true;
    this.skinsLoading = true;
    this.skinsError = '';
    this.skinsLoaded = 0;
    this.skinsTotal = 0;
    const requestId = ++this.skinRequestId;
    if (BackgroundComponent.cachedSkins[alt]) {
      this.skinsImages = BackgroundComponent.cachedSkins[alt].map(skin => ({...skin, loaded: true}));
      this.skinsLoaded = this.skinsImages.length;
      this.skinsTotal = this.skinsImages.length;
      this.skinsLoading = false;
      return;
    }
    const championKey = this.championKeys[alt];
    if (isClassicChampionKey(championKey)) {
      this.loadClassicSkins(alt, championKey, requestId);
      return;
    }
    this.loadDataDragonSkins(alt, requestId);
  }

  ngOnDestroy(): void {
    this.previewSubscription.unsubscribe();
    this.animatedSkinsSubscription?.unsubscribe();
  }

  private loadAnimatedSkins(): void {
    this.animatedSkinsSubscription = this.championData.getAnimatedSkins().subscribe(skins => {
      this.skinVideoUrls = new Map(Array.from(skins, ([id, videos]) => [id, videos.tileVideoUrl]));
    }, error => {
      console.warn('[Assets] animated skins unavailable', error);
    });
  }

  public skinVideoUrl(skinId: unknown): string {
    return this.skinVideoUrls.get(Number(skinId)) || '';
  }

  private loadDataDragonSkins(alt: string, requestId: number): void {
    try {
      this.championData.getSkins(this.currentVersion, alt).subscribe(champion => {
        if (requestId !== this.skinRequestId) return;
        const skins = champion["data"][alt]["skins"];
        const skinImages = this.buildSkinImages(alt, skins);
        this.skinsTotal = skinImages.length;
        this.preloadImages(skinImages, requestId).then(loadedSkins => this.finishSkins(alt, skinImages.length, loadedSkins, requestId));
      }, error => {
        console.error('[Assets] failed to load champion skin data', {champion: alt, error});
        this.failSkins(requestId);
      });
    } catch (error) {
      console.error(error);
      this.failSkins(requestId);
    }
  }

  private finishSkins(alt: string, expected: number, loadedSkins: Array<Record<string, unknown>>, requestId: number): void {
    if (requestId !== this.skinRequestId) return;
    if (!loadedSkins.length) {
      this.failSkins(requestId);
      return;
    }
    if (loadedSkins.length === expected) BackgroundComponent.cachedSkins[alt] = loadedSkins.map(skin => ({...skin}));
    this.skinsImages = loadedSkins;
    this.skinsLoading = false;
  }

  private failSkins(requestId: number): void {
    if (requestId !== this.skinRequestId) return;
    this.skinsLoading = false;
    this.skinsError = 'Could not load these backgrounds. Check your internet connection, then go back and try again.';
  }

  private loadClassicChampions(): void {
    this.championData.getClassicChampionData().subscribe(data => {
      if (!data.champions.length) return;

      const championKeys = {...this.championKeys};
      const championImages = this.championImages.filter(image => this.championRoster(image) !== 'classic');
      for (const champion of data.champions) {
        const alias = String(champion.alias || `Classic${champion.id}`);
        championKeys[alias] = Number(champion.id);
        championImages.push({
          src: communityDragonChampionCdnUrl(alias, 'square'),
          fallbackSrc: communityDragonAssetUrl(champion.squarePortraitPath, data.branch),
          alt: alias,
          name: `Classic ${this.displayChampionName(champion, alias)}`,
          roster: 'classic',
          loaded: false,
          broken: false
        });
      }
      championImages.sort((left, right) => {
        return String(left.name || left.alt || '').localeCompare(String(right.name || right.alt || ''));
      });
      BackgroundComponent.cachedChampionImages = championImages;
      BackgroundComponent.cachedChampionKeys = championKeys;
      this.championImages = championImages;
      this.championKeys = championKeys;
      this.updateAvailableRosters();
      this.refreshChampionView();
    }, error => {
      console.warn('[Assets] failed to load Classic champion list', error);
    });
  }

  private loadClassicSkins(alt: string, championKey: number, requestId: number): void {
    this.championData.getClassicChampionDetail(championKey).subscribe(detail => {
      if (requestId !== this.skinRequestId) return;
      const championName = this.championDisplayName(alt);
      const skinImages = [];
      const seen = {};
      for (const skin of (detail && detail.champion && detail.champion.skins) || []) {
        const entry = this.classicSkinEntry(skin, championKey, championName, alt);
        if (!entry) continue;
        const id = String(entry.alt || '');
        if (!id || seen[id]) continue;
        seen[id] = true;
        skinImages.push(entry);
      }
      const orderedSkins = skinImages.sort((left, right) => {
        if (left.num === 0) return -1;
        if (right.num === 0) return 1;
        return (left.num as number) - (right.num as number);
      }).map((image, index) => {
        return {...image, order: index};
      });
      this.skinsTotal = orderedSkins.length;
      this.preloadImages(orderedSkins, requestId).then(loadedSkins => this.finishSkins(alt, orderedSkins.length, loadedSkins, requestId));
    }, error => {
      console.error('[Assets] failed to load Classic champion skin data', {champion: alt, error});
      this.failSkins(requestId);
    });
  }

  private classicSkinEntry(skin: any, championKey: number, championName: string, championAlias: string): Record<string, unknown> | null {
    const skinId = Number(skin && skin.id);
    if (!Number.isFinite(skinId)) return null;
    if (Math.floor(skinId / 1000) !== championKey) return null;

    const skinNum = skinId - championKey * 1000;
    const src = communityDragonChampionCdnUrl(championAlias, `splash-art/centered/skin/${skinNum}`);
    if (!src) return null;

    const rawName = String(skin.name || '').trim();
    const name = skin.isBase || !rawName
      ? `${championName} Default`
      : this.displaySkinName(rawName, championName);

    return {
      src,
      fallbackSrc: communityDragonAssetUrl(skin.loadScreenPath || skin.splashPath),
      alt: String(skinId),
      num: skinNum,
      name,
      order: 0,
      loaded: false,
      broken: false
    };
  }

  public showChampions(): void {
    this.skinRequestId++;
    this.showingSkins = false;
    this.skinsLoading = false;
    this.skinsImages = [];
  }

  private updateAvailableRosters(): void {
    this.availableRosters = this.rosters.filter(roster => {
      if (roster.id === 'bonus') return this.bonusBackgrounds.length > 0;
      return this.championImages.some(champion => this.championRoster(champion) === roster.id);
    });
  }

  public setRoster(rosterId: string): void {
    if (this.activeRoster === rosterId) return;
    this.activeRoster = rosterId;
    this.refreshChampionView();
  }

  private championRoster(champion: Record<string, unknown>): string {
    return String(champion && champion.roster || this.rosters[0].id);
  }

  public refreshChampionView(): void {
    const search = String(this.searchText || '').trim().toLowerCase();
    if (this.activeRoster === 'bonus') {
      this.filteredBonusBackgrounds = search
        ? this.bonusBackgrounds.filter(bonus => String(bonus.title || '').toLowerCase().indexOf(search) >= 0)
        : this.bonusBackgrounds;
      return;
    }
    const rosterImages = this.championImages.filter(champion => this.championRoster(champion) === this.activeRoster);
    this.filteredChampionImages = search
      ? rosterImages.filter(champion => {
        return String(champion.name || '').toLowerCase().indexOf(search) >= 0 ||
          String(champion.alt || '').toLowerCase().indexOf(search) >= 0;
      })
      : rosterImages;
  }

  public onImageLoad(image: Record<string, unknown>): void {
    image.loaded = true;
  }

  public onImageError(event: Event, image: Record<string, unknown>): void {
    const target = event.target as HTMLImageElement;
    const fallbackSrc = String(image.fallbackSrc || '');
    if (!image.fallbackTried && fallbackSrc && fallbackSrc !== image.src) {
      image.fallbackTried = true;
      image.src = fallbackSrc;
      target.src = fallbackSrc;
      return;
    }
    image.broken = true;
    console.warn('[Assets] failed image load', image);
    target.style.display = 'none';
  }

  public isSelectedChampion(alt: unknown): boolean {
    if (this.selectedBackgroundSkinId === null) return false;
    const championKey = this.championKeys[String(alt || '')];
    return !!championKey && Math.floor(this.selectedBackgroundSkinId / 1000) === championKey;
  }

  public isSelectedSkin(skinId: unknown): boolean {
    if (this.selectedBackgroundSkinId === null) return false;
    return Number(skinId) === this.selectedBackgroundSkinId;
  }

  public isSelectedBonus(bonus: Record<string, unknown>): boolean {
    const background = bonus.background as BonusBackground;
    if (!background) return false;
    if (this.selectedProfileIconId === null || this.selectedBackgroundSkinId) return false;
    return background.iconIds.indexOf(this.selectedProfileIconId) >= 0;
  }

  public get searchFieldLabel(): string {
    return this.activeRoster === 'bonus' ? 'Search hidden backgrounds' : 'Search for a champion';
  }

  public get searchFieldPlaceholder(): string {
    return this.activeRoster === 'bonus' ? 'Ex. All-Star' : 'Ex. Ahri';
  }

  private buildBonusBackgrounds(): void {
    this.bonusBackgrounds = BONUS_BACKGROUNDS.map(background => ({
      background,
      key: background.key,
      title: background.title,
      src: bonusBackgroundImageUrl(background),
      videoUrl: bonusBackdropVideoUrl(background, background.iconIds[0]),
      loaded: false,
      broken: false
    }));
    this.refreshChampionView();
  }

  public async applyBonusBackground(bonus: Record<string, unknown>): Promise<void> {
    const background = bonus.background as BonusBackground;
    if (!background || this.applyingBonusKey !== null) return;

    this.applyingBonusKey = background.key;
    try {
      const message = await this.applyBonusIconBackground(background);
      this.dialog.open(DialogComponent, {
        data: message
      });
    } finally {
      this.applyingBonusKey = null;
    }
  }

  private async applyBonusIconBackground(background: BonusBackground): Promise<{title: string; body: string}> {
    const ownedIconIds = await this.profileIconService.loadOwnedIconIds();
    const iconId = ownedIconIds ? background.iconIds.find(id => ownedIconIds.has(id)) : background.iconIds[0];
    if (iconId === undefined) {
      return {
        title: 'Icon not owned',
        body: `${background.title} needs one of its icons equipped, and this account owns none of them.`
      };
    }

    const outcome = await this.profileIconService.applyIcon(iconId);
    if (!outcome.account.success) {
      return {
        title: 'Error',
        body: `Riot rejected equipping icon ${iconId}, so ${background.title} could not be applied.`
      };
    }

    const clearResponse = await this.postBackgroundSkinId(0);
    const clearedNote = clearResponse === 'Success'
      ? ''
      : ' Your skin background could not be reset and will keep overriding it.';
    return {
      title: 'Success',
      body: `${background.title} applied. It shows while icon ${iconId} stays equipped.${clearedNote}`
    };
  }

  private async postBackgroundSkinId(value: number): Promise<string> {
    const body = {
      key: "backgroundSkinId",
      value
    };
    const response = await this.lcuConnectionService.requestSend(body, 'POST', 'profile');
    if (response === 'Success') {
      this.selectedBackgroundSkinId = value;
      this.identityPreviewService.applyBackgroundSkinId(value);
      void this.identityPreviewService.refreshPreview();
    }
    return String(response);
  }

  public trackByBonus(_index: number, bonus: Record<string, unknown>): unknown {
    return bonus.key;
  }

  private buildSkinImages(alt: string, skins: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
    const skinImages = [];
    const seenSkinNums = {};
    const championName = this.championDisplayName(alt);

    for (const skin of skins || []) {
      if (!this.isUsableSkin(alt, skin)) continue;

      const skinNum = skin.num as number;
      if (seenSkinNums[skinNum]) continue;
      seenSkinNums[skinNum] = true;

      skinImages.push({
        src: `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${alt}_${skinNum}.jpg`,
        fallbackSrc: alt === 'Fiddlesticks'
          ? `https://ddragon.leagueoflegends.com/cdn/img/champion/loading/FiddleSticks_${skinNum}.jpg`
          : '',
        alt: skin.id,
        num: skinNum,
        name: this.displaySkinName(skin.name, championName),
        order: 0,
        loaded: false,
        broken: false
      });
    }

    if (skinImages.length > 40) {
      console.warn('[Assets] unusually high skin candidate count after filtering', {champion: alt, count: skinImages.length});
    }

    return skinImages.sort((left, right) => {
      if (left.num === 0) return -1;
      if (right.num === 0) return 1;
      return left.num - right.num;
    }).map((image, index) => {
      return {...image, order: index};
    });
  }

  private isUsableSkin(alt: string, skin: Record<string, unknown>): boolean {
    if (!skin || typeof skin !== 'object') return false;
    if (typeof skin.num !== 'number' || skin.num < 0) return false;
    if (skin.id === undefined || skin.id === null) return false;
    if (typeof skin.name === 'string' && skin.name.trim() === '') return false;
    if (typeof skin.name === 'string' && skin.name.toLowerCase() === 'default' && skin.num !== 0) return false;
    if (skin.parentSkin !== undefined && skin.parentSkin !== null) return false;

    const championKey = this.championKeys[alt];
    const skinId = parseInt(String(skin.id), 10);
    if (championKey && !isNaN(skinId)) {
      return skinId === championKey * 1000 + skin.num;
    }

    return true;
  }

  private preloadImages(images: Array<Record<string, unknown>>, requestId: number): Promise<Array<Record<string, unknown>>> {
    return new Promise(resolve => {
      const loadedImages = [];
      let nextIndex = 0;
      let activeLoads = 0;
      let completedLoads = 0;

      const startNext = () => {
        while (activeLoads < 6 && nextIndex < images.length) {
          const image = images[nextIndex++];
          activeLoads++;
          this.preloadImage(image).then(loadedImage => {
            activeLoads--;
            completedLoads++;

            if (loadedImage && requestId === this.skinRequestId) {
              loadedImages.push(loadedImage);
              this.skinsLoaded = loadedImages.length;
              this.skinsImages = loadedImages.slice().sort((left, right) => {
                return (left.order as number) - (right.order as number);
              });
            }

            if (completedLoads === images.length) {
              resolve(loadedImages.slice().sort((left, right) => {
                return (left.order as number) - (right.order as number);
              }));
              return;
            }

            startNext();
          });
        }
      };

      if (!images.length) {
        resolve([]);
        return;
      }

      startNext();
    });
  }

  private preloadImage(image: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    return new Promise(resolve => {
      const preloader = new Image();
      let settled = false;
      let fallbackTried = false;
      let timer: number;
      const finish = (loaded: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(loaded ? {...image, loaded: true, broken: false} : null);
      };
      const tryFallbackOrFinish = () => {
        const fallbackSrc = String(image.fallbackSrc || '');
        if (!fallbackTried && fallbackSrc && fallbackSrc !== image.src) {
          fallbackTried = true;
          image.src = fallbackSrc;
          load(fallbackSrc);
          return;
        }
        finish(false);
      };
      const load = (src: string) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(tryFallbackOrFinish, 5000);
        preloader.onload = () => finish(true);
        preloader.onerror = tryFallbackOrFinish;
        preloader.src = src;
      };
      load(String(image.src || ''));
    });
  }

  private displayChampionName(champion: any, fallback: string): string {
    return String(champion && champion.name || fallback || '').trim();
  }

  private championDisplayName(alt: string): string {
    const champion = this.championImages.find(item => String(item.alt || '') === alt);
    return String(champion && champion.name || alt || '').trim();
  }

  private displaySkinName(skinName: unknown, championName: string): string {
    const name = String(skinName || '').trim();
    if (!name || name.toLowerCase() === 'default') return `${championName} Default`;
    return name;
  }

  public setBackground(id: string): void {
    void this.postBackgroundSkinId(parseInt(id)).then(response => {
      this.dialog.open(DialogComponent, {
        data: {body: response}
      });
    });
  }

  public trackByAlt(_index: number, image: Record<string, unknown>): unknown {
    return image.alt;
  }

  public trackBySkin(_index: number, image: Record<string, unknown>): unknown {
    return image.alt;
  }
}
