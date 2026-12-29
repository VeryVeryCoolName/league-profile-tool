import {ChangeDetectionStrategy, Component, OnInit} from '@angular/core';
import {combineLatest, map} from 'rxjs';
import {ConnectorService} from '../core/services/connector/connector.service';
import {ProfileBorderService, ProfileBorderState, RankedBorderPlace} from '../core/services/profile-border/profile-border.service';
import {HIDDEN_PRESTIGE_CREST_ID, HIDE_UNLOCK_LEVEL, prestigeCrestUnlockLevel} from '../core/regalia-crest';

type BorderSummary = 'hidden' | 'visible' | 'locked' | 'unknown';

interface BorderView {
  connected: boolean;
  state: ProfileBorderState;
  summary: BorderSummary;
}

@Component({
  selector: 'app-profile-border',
  templateUrl: './profile-border.component.html',
  styleUrls: ['./profile-border.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class ProfileBorderComponent implements OnInit {
  public readonly unlockLevel = HIDE_UNLOCK_LEVEL;
  public readonly hiddenCrestId = HIDDEN_PRESTIGE_CREST_ID;
  public readonly view$ = combineLatest([this.connector.ready$, this.profileBorderService.state$]).pipe(
    map(([connected, state]): BorderView => ({connected, state, summary: this.summarize(state)}))
  );

  constructor(private connector: ConnectorService, private profileBorderService: ProfileBorderService) {
  }

  ngOnInit(): void {
    void this.profileBorderService.refresh();
  }

  public hide(): void {
    void this.profileBorderService.hideBorder();
  }

  public restore(): void {
    void this.profileBorderService.restoreBorder();
  }

  public useRankedBorder(): void {
    void this.profileBorderService.useRankedBorder();
  }

  public refresh(): void {
    void this.profileBorderService.refresh();
  }

  public toggleKeepHidden(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.profileBorderService.setKeepHidden(input.checked);
    input.checked = this.profileBorderService.snapshot.keepHidden;
  }

  public borderLabel(state: ProfileBorderState): string {
    switch (state.border) {
      case 'hidden':
        return 'Hidden';
      case 'ranked':
        return 'Ranked border';
      case 'prestige':
        return state.crestId ? `Level ${prestigeCrestUnlockLevel(state.crestId)} border` : 'Level border';
      default:
        return 'Unknown';
    }
  }

  public placeLabel(place: RankedBorderPlace): string {
    switch (place.look) {
      case 'hidden':
        return 'No border';
      case 'ring':
        return 'Thin plain ring';
      case 'wings':
        return `${place.tier.charAt(0)}${place.tier.slice(1).toLowerCase()} wings`;
      default:
        return 'Level border';
    }
  }

  public unlockLabel(state: ProfileBorderState): string {
    if (state.level === null) return 'Unknown';
    return state.canHide ? 'Unlocked' : this.levelsToGoLabel(state.levelsToUnlock);
  }

  private levelsToGoLabel(levels: number): string {
    return levels === 1 ? '1 level to go' : `${levels} levels to go`;
  }

  public summaryLabel(summary: BorderSummary): string {
    switch (summary) {
      case 'hidden':
        return 'Border hidden';
      case 'visible':
        return 'Border visible';
      case 'locked':
        return `Unlocks at level ${HIDE_UNLOCK_LEVEL}`;
      default:
        return 'Not loaded';
    }
  }

  private summarize(state: ProfileBorderState): BorderSummary {
    if (!state.loaded) return 'unknown';
    if (state.border === 'hidden') return 'hidden';
    return state.canHide ? 'visible' : 'locked';
  }
}
