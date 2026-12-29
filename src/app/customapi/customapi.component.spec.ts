import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CustomapiComponent } from './customapi.component';

describe('CustomapiComponent', () => {
  let component: CustomapiComponent;
  let fixture: ComponentFixture<CustomapiComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [CustomapiComponent],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CustomapiComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should hide login secrets and nothing else', () => {
    const shown = JSON.parse(component['formatResponse'](JSON.stringify({
      gameName: 'Test',
      profileIconId: 29,
      puuid: '0f8fad5b-d9cb-469f-a165-70867728950e',
      linked: false,
      idToken: 'secret-value',
      joinCode: 'ABC123'
    })));

    expect(shown).toEqual({
      gameName: 'Test',
      profileIconId: 29,
      puuid: '0f8fad5b-d9cb-469f-a165-70867728950e',
      linked: false,
      idToken: '[REDACTED]',
      joinCode: '[REDACTED]'
    });
  });
});
