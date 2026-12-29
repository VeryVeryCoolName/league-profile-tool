import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';

import { StatusComponent } from './status.component';

describe('StatusComponent', () => {
  let component: StatusComponent;
  let fixture: ComponentFixture<StatusComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [StatusComponent],
      schemas: [NO_ERRORS_SCHEMA]
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(StatusComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('with League connected', () => {
    let availability: string;
    let answer: string;
    let events$: Subject<any>;

    const create = async () => {
      events$ = new Subject<any>();
      const status = new StatusComponent(
        {
          requestCustomAPI: () => Promise.resolve(JSON.stringify({availability})),
          requestSendNoVerify: () => Promise.resolve(answer)
        } as any,
        {
          state$: new BehaviorSubject<any>({persistentInvisible: false}),
          suspendAutoReapply: () => undefined,
          recordStatusPreset: () => undefined,
          setPersistentInvisible: () => undefined,
          clearPersistentInvisible: () => undefined
        } as any,
        {applyAvailability: () => undefined} as any,
        {ready$: new BehaviorSubject<boolean>(true)} as any,
        {events$} as any
      );
      await new Promise(resolve => setTimeout(resolve, 0));
      return status;
    };

    it('should show the status League reports', async () => {
      availability = 'away';
      const status = await create();
      expect(status.selectedStatus).toBe('away');
      status.ngOnDestroy();
    });

    it('should follow a status League changes on its own', async () => {
      availability = 'offline';
      const status = await create();
      events$.next({uri: '/lol-chat/v1/me', data: {availability: 'chat'}});
      expect(status.selectedStatus).toBe('chat');
      status.ngOnDestroy();
    });

    it('should leave the choice empty for a status it cannot set', async () => {
      availability = 'dnd';
      const status = await create();
      expect(status.selectedStatus).toBe('');
      status.ngOnDestroy();
    });

    it('should go back to the real status when League refuses the change', async () => {
      availability = 'away';
      answer = 'PUT failed';
      const status = await create();
      status.selectedStatus = 'chat';
      await status.setAvailability();
      expect(status.selectedStatus).toBe('away');
      expect(status.statusFeedback).toBe('Could not update status.');
      status.ngOnDestroy();
    });
  });
});
