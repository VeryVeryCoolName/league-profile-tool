import {Component, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {Sort} from '@angular/material/sort';
import {firstValueFrom} from 'rxjs';
import {LCUConnectionService} from "../core/services/lcuconnection/lcuconnection.service";
import {VersionService} from "../core/services/version/version.service";
import {ChampionService} from "../core/services/champion/champion.service";
import {isClassicChampionKey} from "../core/classic";
import {communityDragonAssetUrl} from "../core/community-dragon";


@Component({
    selector: 'app-champion-purchase-date',
    templateUrl: './champion-purchase-date.component.html',
    styleUrls: ['./champion-purchase-date.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ChampionPurchaseDateComponent implements OnInit {
  public ownedChamps = null;
  public ownershipLoading = true;
  public ownershipError = '';
  public showingSkins = false;
  public rosters = [
    {id: 'modern', label: 'Modern'},
    {id: 'classic', label: 'Classic'}
  ];
  public activeRoster = this.rosters[0].id;
  public availableRosters: Array<{id: string; label: string}> = [];
  public filteredChamps = [];
  public searchText: string;
  public sortedData = [];
  public currentVersion = '';
  private championData = [];
  private championAliasOverrides: Record<string, string> = {
    FiddleSticks: 'Fiddlesticks'
  };

  constructor(private lcuConnectionService: LCUConnectionService, private version: VersionService, private championService: ChampionService) {
  }

  ngOnInit(): void {
    this.version.apiVersion().subscribe((v: string[]) => {
      this.currentVersion = v[0];
      this.getOwnership();
    }, error => {
      console.error('[Assets] failed to load Data Dragon version', error);
      this.failOwnership('Could not load the current Data Dragon version.');
    });
  }

  public sortData(sort: Sort): void {
    const data = this.championData.slice();
    if (!sort.active || sort.direction === '') {
      this.sortedData = data;
      return;
    }
    this.sortedData = data.sort((a, b) => {
      const isAsc = sort.direction === 'asc';
      switch (sort.active) {
        case 'name':
          return compare(a.name.toLowerCase(), b.name.toLowerCase(), isAsc);
        case 'purchased':
          return compare(a.purchasedHidden, b.purchasedHidden, isAsc);
        default:
          return 0;
      }
    });
  }

  public showSkins(champion: Record<string, unknown>): void {
    this.showingSkins = true;
    this.championData = [];
    this.championData.push({
      name: champion.name,
      purchased: champion.purchased,
      purchasedHidden: champion.purchasedHidden
    });
    const skins = (champion.skins || []) as Array<Record<string, unknown>>;
    for (let i = 0; i < skins.length; i++) {
      this.championData.push({
        name: skins[i].name,
        purchased: skins[i].purchased,
        purchasedHidden: skins[i].purchasedHidden
      });
    }
    this.sortedData = this.championData.slice();
  }

  private async getOwnership(): Promise<void> {
    this.ownedChamps = [];
    this.filteredChamps = [];
    this.availableRosters = [];
    this.ownershipLoading = true;
    this.ownershipError = '';
    try {
      const response = await this.lcuConnectionService.requestCustomAPI({}, 'GET', '/lol-summoner/v1/current-summoner');
      const summoner = this.parseResponse(response);
      if (!summoner || !summoner.summonerId) {
        this.failOwnership('Could not load the current summoner from LCU.');
        return;
      }

      const ownedC = await this.lcuConnectionService.requestCustomAPI({}, 'GET', `/lol-champions/v1/inventories/${String(summoner.summonerId)}/champions`);
      const champions = this.parseResponse(ownedC);
      if (!Array.isArray(champions)) {
        this.failOwnership('Could not load champion ownership from LCU.');
        return;
      }

      const hasClassicChampions = champions.some(champion => champion && isClassicChampionKey(Number(champion.id)));
      const classicData = hasClassicChampions
        ? await firstValueFrom(this.championService.getClassicChampionData()).catch(() => null)
        : null;

      const ownedChamps = [];
      for (const champion of champions) {
        if (!champion || !champion.ownership || !champion.ownership.owned) continue;

        const isClassic = isClassicChampionKey(Number(champion.id));
        const o = {
          alt: isClassic ? String(champion.alias || champion.id) : this.getDataDragonAlias(champion.alias),
          name: isClassic
            ? `Classic ${this.displayChampionName(champion, champion.alias)}`
            : this.displayChampionName(champion, champion.alias),
          roster: isClassic ? 'classic' : 'modern',
          purchased: this.formatPurchaseDate(champion.purchased),
          purchasedHidden: Number(champion.purchased) || 0,
          skins: [],
          iconSrc: ''
        };
        o.iconSrc = isClassic
          ? communityDragonAssetUrl(champion.squarePortraitPath || `v1/champion-icons/${Number(champion.id)}.png`, classicData ? classicData.branch : 'latest')
          : `https://ddragon.leagueoflegends.com/cdn/${this.currentVersion}/img/champion/${o.alt}.png`;

        const skins = Array.isArray(champion.skins) ? champion.skins : [];
        for (let j = 1; j < skins.length; j++) {
          const skin = skins[j];
          if (!skin || !skin.ownership || !skin.ownership.owned) continue;
          const purchaseDate = skin.ownership.rental && skin.ownership.rental.purchaseDate;
          o.skins.push({
            name: skin.name,
            purchased: this.formatPurchaseDate(purchaseDate),
            purchasedHidden: Number(purchaseDate) || 0
          });
        }
        ownedChamps.push(o);
      }
      this.ownedChamps = ownedChamps.sort((a, b) => {
        return compare(a.purchasedHidden, b.purchasedHidden, true);
      });
      this.updateAvailableRosters();
      this.refreshChampionView();
      this.ownershipLoading = false;
    } catch (error) {
      console.error('[LCU] failed to load champion ownership', error);
      this.failOwnership('Could not load champion ownership from LCU.');
    }
  }

  private updateAvailableRosters(): void {
    const champions = this.ownedChamps || [];
    this.availableRosters = this.rosters.filter(roster => {
      return champions.some(champion => this.championRoster(champion) === roster.id);
    });
    if (this.availableRosters.length && !this.availableRosters.some(roster => roster.id === this.activeRoster)) {
      this.activeRoster = this.availableRosters[0].id;
    }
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
    const champions = this.ownedChamps || [];
    this.filteredChamps = champions.filter(champion => this.championRoster(champion) === this.activeRoster);
  }

  private getDataDragonAlias(alias: string): string {
    return this.championAliasOverrides[alias] || alias;
  }

  private formatPurchaseDate(value: unknown): string {
    const timestamp = Number(value);
    if (!timestamp || isNaN(timestamp)) return 'Unknown';
    const date = new Date(timestamp);
    return isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString('en-US');
  }

  private displayChampionName(champion: any, fallback: string): string {
    return String(champion && champion.name || fallback || '').trim();
  }

  private parseResponse(response: any): any {
    if (typeof response !== 'string') return response;
    const trimmed = response.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      console.error('[LCU] failed to parse champion ownership response', response);
      return null;
    }
  }

  private failOwnership(message: string) {
    this.ownedChamps = [];
    this.filteredChamps = [];
    this.availableRosters = [];
    this.ownershipLoading = false;
    this.ownershipError = message;
  }

  public trackByChampion(_index: number, champion: Record<string, unknown>): unknown {
    return champion.alt;
  }

  public trackByPurchaseRow(_index: number, champion: Record<string, unknown>): string {
    return `${String(champion.name)}-${String(champion.purchasedHidden)}`;
  }
}

function compare(a: number | string, b: number | string, isAsc: boolean) {
  if (a === b) return 0;
  return (a < b ? -1 : 1) * (isAsc ? 1 : -1);
}
