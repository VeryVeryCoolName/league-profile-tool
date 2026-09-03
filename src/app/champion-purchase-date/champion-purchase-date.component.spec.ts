import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ChampionPurchaseDateComponent } from './champion-purchase-date.component';

describe('ChampionPurchaseDateComponent', () => {
  let component: ChampionPurchaseDateComponent;
  let fixture: ComponentFixture<ChampionPurchaseDateComponent>;

  const ahri = {alt: 'Ahri', name: 'Ahri', roster: 'modern'};
  const annie = {alt: 'Annie', name: 'Annie', roster: 'modern'};
  const classicAhri = {alt: 'Jade_Ahri', name: 'Classic Ahri', roster: 'classic'};

  const own = (champions: any[]) => {
    component.ownedChamps = champions;
    component['updateAvailableRosters']();
    component.refreshChampionView();
  };
  const names = (rows: any[]) => rows.map(row => row.name);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ChampionPurchaseDateComponent],
      schemas: [NO_ERRORS_SCHEMA]
    })
    .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ChampionPurchaseDateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should filter the grid by the active roster', () => {
    own([ahri, annie, classicAhri]);

    expect(component.availableRosters.map(roster => roster.id)).toEqual(['modern', 'classic']);
    expect(component.activeRoster).toBe('modern');
    expect(names(component.filteredChamps)).toEqual(['Ahri', 'Annie']);

    component.setRoster('classic');

    expect(names(component.filteredChamps)).toEqual(['Classic Ahri']);
  });

  it('should offer a single roster when only one is owned', () => {
    own([ahri]);

    expect(component.availableRosters.length).toBe(1);
  });

  it('should fall back to an owned roster when the default one is empty', () => {
    own([classicAhri]);

    expect(component.activeRoster).toBe('classic');
    expect(names(component.filteredChamps)).toEqual(['Classic Ahri']);
  });

  it('should keep equal purchase dates in their original order', () => {
    const undated = Array.from({length: 24}, (_, index) => ({
      name: `skin${index}`,
      purchased: 'Unknown',
      purchasedHidden: 0
    }));
    component.showSkins({
      name: 'Annie',
      purchased: 'Unknown',
      purchasedHidden: 0,
      skins: [
        ...undated,
        {name: 'newest', purchased: 'known', purchasedHidden: 200},
        {name: 'oldest', purchased: 'known', purchasedHidden: 100}
      ]
    });

    component.sortData({active: 'purchased', direction: 'desc'});

    expect(names(component.sortedData)).toEqual(['newest', 'oldest', 'Annie', ...names(undated)]);
  });
});
