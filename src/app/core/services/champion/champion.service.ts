import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {catchError, forkJoin, map, Observable, of, shareReplay, switchMap, tap, throwError} from 'rxjs';
import {timeout} from 'rxjs/operators';
import {CLASSIC_DATA_BRANCHES, isClassicChampionKey} from '../../classic';
import {CN_EXCLUSIVE_SUMMONER_ICONS, CN_ICON_BRANCH, isCnExclusiveIconId} from '../../cn-icons';
import {AnimatedSkinVideos, animatedSkinVideos, SkinCatalog} from '../../animated-skins';
import {COMMUNITY_DRAGON_BRANCHES, COMMUNITY_DRAGON_LIVE_BRANCH, communityDragonUrl} from '../../community-dragon';

export interface ChampionManifest {
  data: Record<string, {
    key: string;
    [key: string]: unknown;
  }>;
}

export interface ClassicChampionData {
  branch: string;
  champions: any[];
}

export interface ClassicChampionDetail {
  branch: string;
  champion: any;
}

@Injectable({
  providedIn: 'root'
})
export class ChampionService {
  private readonly championRequests = new Map<string, Observable<ChampionManifest>>();
  private readonly skinRequests = new Map<string, Observable<any>>();
  private readonly summonerIconsRequests = new Map<string, Observable<any[]>>();
  private allSummonerIconsRequest: Observable<any[]> | null = null;
  private readonly profileIconRequests = new Map<string, Observable<any[]>>();
  private profileIconCatalogRequest: Observable<any[]> | null = null;
  private readonly communityDragonChampionRequests = new Map<number, Observable<any>>();
  private skinCatalogRequest: Observable<SkinCatalog> | null = null;
  private animatedSkinsRequest: Observable<Map<number, AnimatedSkinVideos>> | null = null;
  private classicChampionDataRequest: Observable<ClassicChampionData> | null = null;
  private readonly classicChampionDetailRequests = new Map<number, Observable<ClassicChampionDetail>>();

  constructor(private http: HttpClient) { }

  getChampionIcons(version: string): Observable<ChampionManifest> {
    if (!this.championRequests.has(version)) {
      this.championRequests.set(
        version,
        this.http
          .get<ChampionManifest>(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)
          .pipe(timeout(8000))
          .pipe(shareReplay({bufferSize: 1, refCount: false}))
      );
    }
    return this.championRequests.get(version);
  }

  getSkins(version: string, alt: string): Observable<any> {
    const key = `${version}:${alt}`;
    if (!this.skinRequests.has(key)) {
      this.skinRequests.set(
        key,
        this.http
          .get<any>(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion/${alt}.json`)
          .pipe(timeout(8000))
          .pipe(shareReplay({bufferSize: 1, refCount: false}))
      );
    }
    return this.skinRequests.get(key);
  }

  getAnimatedSkins(): Observable<Map<number, AnimatedSkinVideos>> {
    if (!this.animatedSkinsRequest) {
      this.animatedSkinsRequest = this.getSkinCatalog().pipe(
        map(animatedSkinVideos),
        shareReplay({bufferSize: 1, refCount: false})
      );
    }
    return this.animatedSkinsRequest;
  }

  getSkinCatalog(): Observable<SkinCatalog> {
    if (!this.skinCatalogRequest) {
      this.skinCatalogRequest = this.http
        .get<SkinCatalog>(communityDragonUrl('latest', 'v1/skins.json'))
        .pipe(timeout(20000))
        .pipe(shareReplay({bufferSize: 1, refCount: false}));
    }
    return this.skinCatalogRequest;
  }

  getCommunityDragonChampion(championId: number): Observable<any> {
    if (!this.communityDragonChampionRequests.has(championId)) {
      this.communityDragonChampionRequests.set(championId, this.http
        .get<any>(communityDragonUrl('latest', `v1/champions/${championId}.json`))
        .pipe(
          timeout(12000),
          catchError(error => {
            this.communityDragonChampionRequests.delete(championId);
            return throwError(() => error);
          }),
          shareReplay({bufferSize: 1, refCount: false})
        ));
    }
    return this.communityDragonChampionRequests.get(championId);
  }

  getProfileIcons(version: string): Observable<any[]> {
    if (!this.profileIconRequests.has(version)) {
      this.profileIconRequests.set(version, forkJoin([
        this.http
          .get<{data?: Record<string, any>}>(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/profileicon.json`)
          .pipe(timeout(8000)),
        this.getSummonerIcons().pipe(catchError(() => of([])))
      ])
        .pipe(
          map(([payload, namedIcons]) => {
            if (!namedIcons.length) this.profileIconRequests.delete(version);
            const titles = new Map<number, string>([...namedIcons, ...CN_EXCLUSIVE_SUMMONER_ICONS]
              .map(icon => [Number(icon.id), String(icon.title || '').trim()]));
            const icons = Object.values(payload && payload.data || {}).map(icon => ({
              id: Number(icon.id),
              title: titles.get(Number(icon.id)) || `Icon ${icon.id}`,
              branch: 'ddragon',
              cnExclusive: isCnExclusiveIconId(Number(icon.id))
            })).filter(icon => Number.isFinite(icon.id));
            const seen = new Set(icons.map(icon => icon.id));
            CN_EXCLUSIVE_SUMMONER_ICONS.forEach(icon => {
              if (!seen.has(icon.id)) icons.push({...icon, branch: 'cn', cnExclusive: true});
            });
            return icons;
          }),
          catchError(() => this.getAllSummonerIcons()),
          shareReplay({bufferSize: 1, refCount: false})
        ));
    }
    return this.profileIconRequests.get(version);
  }

  getProfileIconCatalog(): Observable<any[]> {
    if (!this.profileIconCatalogRequest) {
      this.profileIconCatalogRequest = this.http
        .get<any>(communityDragonUrl(COMMUNITY_DRAGON_LIVE_BRANCH, 'v1/profile-icons.json'))
        .pipe(
          timeout(8000),
          map(payload => {
            const records = payload && (payload.data || payload.profileIcons) || payload || {};
            if (Array.isArray(records)) return records;
            return Object.entries(records).map(([id, icon]) => ({
              ...(icon && typeof icon === 'object' ? icon : {title: icon}),
              id: icon && typeof icon === 'object' ? (icon as any).id || (icon as any).profileIconId || id : id
            }));
          }),
          catchError(error => {
            this.profileIconCatalogRequest = null;
            return throwError(() => error);
          }),
          shareReplay({bufferSize: 1, refCount: false})
        );
    }
    return this.profileIconCatalogRequest;
  }

  getClassicChampionData(): Observable<ClassicChampionData> {
    if (!this.classicChampionDataRequest) {
      this.classicChampionDataRequest = this.resolveClassicChampionData(0).pipe(
        tap(data => {
          if (!data.champions.length) this.classicChampionDataRequest = null;
        }),
        shareReplay({bufferSize: 1, refCount: false})
      );
    }
    return this.classicChampionDataRequest;
  }

  getClassicChampionDetail(championId: number): Observable<ClassicChampionDetail> {
    if (!this.classicChampionDetailRequests.has(championId)) {
      this.classicChampionDetailRequests.set(
        championId,
        this.getClassicChampionData().pipe(
          switchMap(data => this.http
            .get<any>(communityDragonUrl(data.branch, `v1/champions/${championId}.json`))
            .pipe(timeout(8000))
            .pipe(map(champion => ({branch: data.branch, champion})))),
          catchError(error => {
            this.classicChampionDetailRequests.delete(championId);
            return throwError(() => error);
          }),
          shareReplay({bufferSize: 1, refCount: false})
        )
      );
    }
    return this.classicChampionDetailRequests.get(championId);
  }

  getSummonerIcons(branch: string = COMMUNITY_DRAGON_LIVE_BRANCH): Observable<any[]> {
    if (!this.summonerIconsRequests.has(branch)) {
      this.summonerIconsRequests.set(
        branch,
        this.http
          .get<any[]>(communityDragonUrl(branch, 'v1/summoner-icons.json'))
          .pipe(timeout(5000))
          .pipe(shareReplay({bufferSize: 1, refCount: false}))
      );
    }
    return this.summonerIconsRequests.get(branch);
  }

  getAllSummonerIcons(): Observable<any[]> {
    if (!this.allSummonerIconsRequest) {
      this.allSummonerIconsRequest = forkJoin(
        COMMUNITY_DRAGON_BRANCHES.map(branch => this.getSummonerIcons(branch).pipe(catchError(() => of([]))))
      ).pipe(
        map(iconsByBranch => {
          if (iconsByBranch.every(icons => !icons || !icons.length)) throw new Error('Summoner icons are unavailable.');
          const seen = new Set<number>();
          const merged: any[] = [];
          iconsByBranch.forEach((icons, index) => {
            const branch = COMMUNITY_DRAGON_BRANCHES[index];
            (icons || []).forEach(icon => {
              const id = Number(icon && icon.id);
              if (isNaN(id) || seen.has(id)) return;
              seen.add(id);
              merged.push({...icon, branch, cnExclusive: isCnExclusiveIconId(id)});
            });
          });
          CN_EXCLUSIVE_SUMMONER_ICONS.forEach(icon => {
            if (seen.has(icon.id)) return;
            seen.add(icon.id);
            merged.push({id: icon.id, title: icon.title, branch: CN_ICON_BRANCH, cnExclusive: true});
          });
          return merged;
        }),
        shareReplay({bufferSize: 1, refCount: false})
      );
    }
    return this.allSummonerIconsRequest;
  }

  private resolveClassicChampionData(branchIndex: number): Observable<ClassicChampionData> {
    const branch = CLASSIC_DATA_BRANCHES[Math.min(branchIndex, CLASSIC_DATA_BRANCHES.length - 1)];
    if (branchIndex >= CLASSIC_DATA_BRANCHES.length) return of({branch, champions: []});

    return this.http.get<any[]>(communityDragonUrl(branch, 'v1/champion-summary.json')).pipe(
      timeout(8000),
      map(summary => ({
        branch,
        champions: (summary || []).filter(champion => isClassicChampionKey(Number(champion && champion.id)))
      })),
      catchError(() => of({branch, champions: []})),
      switchMap(data => data.champions.length ? of(data) : this.resolveClassicChampionData(branchIndex + 1))
    );
  }
}
