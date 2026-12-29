import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ChampionsPipe } from '../core/pipes/champions/champions.pipe';
import { BackgroundComponent } from './background.component';

describe('BackgroundComponent', () => {
  let component: BackgroundComponent;
  let fixture: ComponentFixture<BackgroundComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [BackgroundComponent, ChampionsPipe],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(BackgroundComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should offer prestige skins with a year and skip chromas', () => {
    const names = component['buildSkinImages']('Darius', [
      {id: '122000', num: 0, name: 'default'},
      {id: '122014', num: 14, name: 'Prestige God-King Darius (2022)'},
      {id: '122005', num: 5, name: 'Lord Darius (Forge)', parentSkin: 0},
      {id: '122006', num: 6, name: 'Lord Darius (Ruby)', parentSkin: 1}
    ]).map(skin => skin.num);

    expect(names).toEqual([0, 14]);
  });

  it('should not remember a failed animation for the next visit', () => {
    const skins: any[] = [{num: 0}];
    component['finishSkins']('TestChampion', 1, skins, component['skinRequestId']);
    component.skinsImages[0].videoFailed = true;

    expect(BackgroundComponent['cachedSkins']['TestChampion']).toEqual([{num: 0}]);
    delete BackgroundComponent['cachedSkins']['TestChampion'];
  });

  it('should know the second spelling of the Fiddlesticks art', () => {
    const [skin] = component['buildSkinImages']('Fiddlesticks', [{id: '9009', num: 9, name: 'Praetorian Fiddlesticks'}]);

    expect(skin.fallbackSrc).toContain('/FiddleSticks_9.jpg');
  });
});
