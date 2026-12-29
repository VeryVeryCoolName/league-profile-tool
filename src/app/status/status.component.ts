import {Component, ChangeDetectionStrategy, OnDestroy} from '@angular/core';
import {ConnectorService} from '../core/services/connector/connector.service';
import {LcuEventsService} from '../core/services/lcu-events/lcu-events.service';
import {LCUConnectionService} from "../core/services/lcuconnection/lcuconnection.service";
import {PresenceAutomationService} from '../core/services/presence-automation/presence-automation.service';
import {IdentityPreviewService} from '../core/services/identity-preview/identity-preview.service';
import {Subscription} from 'rxjs';

interface StatusOption {
  label: string;
  value: string;
  field: 'availability';
}

@Component({
    selector: 'app-status',
    templateUrl: './status.component.html',
    styleUrls: ['./status.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class StatusComponent implements OnDestroy {
  public text = '';
  public selectedStatus = '';
  public keepInvisible = false;
  public availabilitySaving = false;
  public messageSaving = false;
  public statusFeedback = '';
  public messageFeedback = '';
  public statuses: StatusOption[] = [
    {label: 'Online', value: 'chat', field: 'availability'},
    {label: 'Away', value: 'away', field: 'availability'},
    {label: 'Mobile', value: 'mobile', field: 'availability'},
    {label: 'Invisible / Offline', value: 'offline', field: 'availability'}
  ];
  private automationSubscription: Subscription;
  private connectorSubscription: Subscription;
  private eventSubscription: Subscription;
  private savedStatus = '';
  private persistentInvisible = false;

  constructor(
    private lcuConnectionService: LCUConnectionService,
    private presenceAutomationService: PresenceAutomationService,
    private identityPreviewService: IdentityPreviewService,
    connector: ConnectorService,
    lcuEventsService: LcuEventsService
  ) {
    this.automationSubscription = this.presenceAutomationService.state$.subscribe(state => {
      this.persistentInvisible = state.persistentInvisible;
      this.keepInvisible = state.persistentInvisible;
      if (state.persistentInvisible) this.selectedStatus = 'offline';
    });
    this.connectorSubscription = connector.ready$.subscribe(ready => {
      if (ready) void this.loadCurrentStatus();
    });
    this.eventSubscription = lcuEventsService.events$.subscribe(event => {
      if (event && event.uri === '/lol-chat/v1/me') this.showStatus(event.data);
    });
  }

  ngOnDestroy(): void {
    this.automationSubscription.unsubscribe();
    this.connectorSubscription.unsubscribe();
    this.eventSubscription.unsubscribe();
  }

  public async setAvailability(): Promise<void> {
    if (this.availabilitySaving) return;
    const status = this.selectedStatusOption();
    const body = this.availabilityBody(status);
    const shouldKeepInvisible = this.isInvisibleSelected() && this.keepInvisible;

    this.availabilitySaving = true;
    this.statusFeedback = '';
    this.presenceAutomationService.suspendAutoReapply();
    try {
      const response = await this.lcuConnectionService.requestSendNoVerify(body, 'PUT', 'lolChat');
      if (response !== 'Success') {
        this.rejectStatusChange();
        return;
      }
      this.savedStatus = status.value;
      this.presenceAutomationService.recordStatusPreset(body);
      if (shouldKeepInvisible) {
        this.presenceAutomationService.setPersistentInvisible(true, body);
      } else {
        this.presenceAutomationService.clearPersistentInvisible();
      }
      this.identityPreviewService.applyAvailability(String(body.availability || ''));
      this.statusFeedback = 'Status updated.';
    } catch {
      this.rejectStatusChange();
    } finally {
      this.availabilitySaving = false;
    }
  }

  private rejectStatusChange(): void {
    this.selectedStatus = this.savedStatus;
    this.keepInvisible = this.persistentInvisible;
    this.statusFeedback = 'Could not update status.';
  }

  private async loadCurrentStatus(): Promise<void> {
    this.showStatus(await this.readPresence());
  }

  private showStatus(current: any): void {
    if (!current || !current.availability || this.availabilitySaving) return;
    this.savedStatus = this.statuses.some(status => status.value === current.availability) ? current.availability : '';
    if (!this.persistentInvisible) this.selectedStatus = this.savedStatus;
  }

  private async readPresence(): Promise<any> {
    try {
      const response = await this.lcuConnectionService.requestCustomAPI({}, 'GET', '/lol-chat/v1/me');
      const current = typeof response === 'string' ? JSON.parse(response) : response;
      return current && typeof current === 'object' ? current : null;
    } catch {
      return null;
    }
  }

  public onStatusSelectionChanged(): void {
    if (!this.isInvisibleSelected() && this.keepInvisible) {
      this.keepInvisible = false;
      this.presenceAutomationService.clearPersistentInvisible();
    }
    void this.setAvailability();
  }

  public async toggleKeepInvisible(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (this.availabilitySaving) {
      input.checked = this.keepInvisible;
      return;
    }
    this.keepInvisible = input.checked;
    if (!this.keepInvisible) {
      this.presenceAutomationService.clearPersistentInvisible();
      return;
    }
    if (!this.isInvisibleSelected()) this.selectedStatus = 'offline';
    await this.setAvailability();
    input.checked = this.keepInvisible;
  }

  public setMessage(): void {
    if (this.messageSaving) return;
    this.text = this.sanitizeMessage(this.text);
    const body = this.messageBody();
    this.messageSaving = true;
    this.messageFeedback = '';
    this.presenceAutomationService.suspendAutoReapply();
    void this.pushMessage(body);
  }

  private async pushMessage(body: Record<string, unknown>): Promise<void> {
    try {
      const alreadySet = await this.messageAlreadySet(body);
      const response = alreadySet ? 'Success' : await this.lcuConnectionService.requestSendNoVerify(body, 'PUT', 'lolChat');
      if (response === 'Success') {
        this.presenceAutomationService.recordStatusPreset(body);
        if (this.isInvisibleSelected() && this.keepInvisible) {
          this.presenceAutomationService.setPersistentInvisible(true, {...body, availability: 'offline'});
        }
        this.identityPreviewService.applyStatusMessage(this.text);
        this.messageFeedback = alreadySet ? 'Message already set.' : 'Message updated.';
      } else {
        this.messageFeedback = 'Could not update message.';
      }
    } catch {
      this.messageFeedback = 'Could not update message.';
    } finally {
      this.messageSaving = false;
    }
  }

  private async messageAlreadySet(body: Record<string, unknown>): Promise<boolean> {
    const current = await this.readPresence();
    return !!current && current.statusMessage === body.statusMessage;
  }

  private sanitizeMessage(value: string): string {
    return String(value || '')
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\uFFFE\uFFFF]/g, '')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, '')
      .replace(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  }

  public isInvisibleSelected(): boolean {
    return this.selectedStatus === 'offline';
  }

  private selectedStatusOption(): StatusOption {
    return this.statuses.find(item => item.value === this.selectedStatus) || this.statuses[0];
  }

  private availabilityBody(status: StatusOption): Record<string, unknown> {
    return {
      [status.field]: status.value
    };
  }

  private messageBody(): Record<string, unknown> {
    return {
      statusMessage: this.text
    };
  }
}
