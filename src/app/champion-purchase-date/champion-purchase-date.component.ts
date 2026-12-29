import {Component, OnDestroy, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {Sort} from '@angular/material/sort';
import {Subscription} from 'rxjs';
import {ConnectorService} from "../core/services/connector/connector.service";
import {LCUConnectionService} from "../core/services/lcuconnection/lcuconnection.service";
import {VersionService} from "../core/services/version/version.service";
import {isClassicChampionKey} from "../core/classic";


@Component({
    selector: 'app-champion-purchase-date',
    templateUrl: './champion-purchase-date.component.html',
    styleUrls: ['./champion-purchase-date.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ChampionPurchaseDateComponent implements OnInit, OnDestroy {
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
    FiddleSticks: 'Fiddlesticks',
    Wukong: 'MonkeyKing'
  };

  private connectionSubscription: Subscription | null = null;
  private ownershipRequest = 0;

  constructor(
    private lcuConnectionService: LCUConnectionService,
    private version: VersionService,
    private connectorService: ConnectorService
  ) {
  }

  ngOnInit(): void {
    this.connectionSubscription = this.connectorService.ready$.subscribe(ready => {
      if (ready) {
        this.showingSkins = false;
        void this.getOwnership();
        return;
      }
      if (!this.ownershipLoading) return;
      this.ownershipRequest++;
      this.failOwnership('Start the League client to see your purchase dates.');
    });
    this.version.apiVersion().subscribe((v: string[]) => {
      this.currentVersion = v[0] || '';
      this.refreshChampionIcons();
    }, () => {
      this.currentVersion = '';
    });
  }

  ngOnDestroy(): void {
    this.ownershipRequest++;
    if (this.connectionSubscription) this.connectionSubscription.unsubscribe();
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
    const request = ++this.ownershipRequest;
    this.ownedChamps = [];
    this.filteredChamps = [];
    this.availableRosters = [];
    this.ownershipLoading = true;
    this.ownershipError = '';
    try {
      const response = await this.lcuConnectionService.requestCustomAPI({}, 'GET', '/lol-summoner/v1/current-summoner');
      if (request !== this.ownershipRequest) return;
      const summoner = this.parseResponse(response);
      if (!summoner || !summoner.summonerId) {
        this.failOwnership('Could not load the current summoner from LCU.');
        return;
      }

      const ownedC = await this.lcuConnectionService.requestCustomAPI({}, 'GET', `/lol-champions/v1/inventories/${String(summoner.summonerId)}/champions`);
      if (request !== this.ownershipRequest) return;
      const champions = this.parseResponse(ownedC);
      if (!Array.isArray(champions)) {
        this.failOwnership('Could not load champion ownership from LCU.');
        return;
      }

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
        o.iconSrc = this.championIconUrl(o.alt, isClassic);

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
      if (request !== this.ownershipRequest) return;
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

  private refreshChampionIcons(): void {
    if (!this.currentVersion || !this.ownedChamps) return;
    this.ownedChamps.forEach(champion => {
      champion.iconSrc = this.championIconUrl(String(champion.alt || ''), this.championRoster(champion) === 'classic');
    });
  }

  private championIconUrl(alias: string, classic: boolean): string {
    if (!this.currentVersion) return '';
    const dataDragonAlias = classic
      ? this.getDataDragonAlias(alias.replace(/^Jade_/, ''))
      : alias;
    return `https://ddragon.leagueoflegends.com/cdn/${this.currentVersion}/img/champion/${dataDragonAlias}.png`;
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
