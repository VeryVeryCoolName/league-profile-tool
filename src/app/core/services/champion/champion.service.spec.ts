import { TestBed } from '@angular/core/testing';
import { defer, of, throwError } from 'rxjs';
import { ChampionService } from './champion.service';

describe('ChampionService', () => {
  const dataDragonIcons = {data: {29: {id: 29}, 50: {id: 50}, 9999: {id: 9999}}};
  let failing: boolean;

  const create = () => new ChampionService({
    get: (url: string) => {
      if (url.endsWith('/profileicon.json')) return of(dataDragonIcons);
      return defer(() => failing
        ? throwError(() => new Error('offline'))
        : of([{id: 29, title: 'Tibbers'}, {id: 123456, title: 'Not in Data Dragon'}]));
    }
  } as any);
  const load = (service: ChampionService) => {
    let icons: any[] = [];
    service.getProfileIcons('16.24.1').subscribe(value => icons = value);
    return icons;
  };

  beforeEach(() => {
    failing = false;
  });

  it('should be created', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(ChampionService)).toBeTruthy();
  });

  it('should name icons so they can be searched', () => {
    const icons = load(create());

    expect(icons.find(icon => icon.id === 29).title).toBe('Tibbers');
    expect(icons.find(icon => icon.id === 50).title).not.toBe('Icon 50');
    expect(icons.find(icon => icon.id === 9999).title).toBe('Icon 9999');
    expect(icons.some(icon => icon.id === 123456)).toBeFalse();
  });

  it('should try the names again after they could not be loaded', () => {
    const service = create();
    failing = true;
    expect(load(service).find(icon => icon.id === 29).title).toBe('Icon 29');

    failing = false;
    expect(load(service).find(icon => icon.id === 29).title).toBe('Tibbers');
  });
});
