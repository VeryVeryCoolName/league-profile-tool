import {BehaviorSubject, Subject} from 'rxjs';
import {ProfileBorderService} from './profile-border.service';

describe('ProfileBorderService', () => {
  const ranks: Record<string, any> = {
    RANKED_FLEX_SR: null,
    JADE_RANKED_SOLO_5x5: {tier: 'SALT'},
    RANKED_SOLO_5x5: {tier: 'SILVER'}
  };
  let ready$: BehaviorSubject<boolean>;
  let events$: Subject<any>;
  let summoner: any;
  let regalia: any;
  let puts: any[];
  let service: ProfileBorderService;

  const create = () => new ProfileBorderService(
    {ready$, isReady: () => ready$.value} as any,
    {
      requestCustomAPI: (body: any, method: string, endpoint: string) => {
        if (endpoint === '/lol-summoner/v1/current-summoner') return Promise.resolve(JSON.stringify(summoner));
        if (endpoint === '/lol-regalia/v2/current-summoner/regalia') {
          if (method === 'PUT') {
            puts.push(body);
            const max = Math.floor(summoner.summonerLevel / 25) + 1;
            regalia = {
              ...regalia,
              ...body,
              crestType: body.preferredCrestType,
              selectedPrestigeCrest: Math.min(body.selectedPrestigeCrest, max)
            };
          }
          return Promise.resolve(JSON.stringify(regalia));
        }
        const queue = /\/queues\/([^/]+)\//.exec(endpoint);
        if (queue) return Promise.resolve(JSON.stringify({crestType: 'prestige', highestRankedEntry: ranks[queue[1]]}));
        return Promise.resolve('404 Not Found');
      }
    } as any,
    {events$} as any
  );

  beforeEach(() => {
    localStorage.clear();
    ready$ = new BehaviorSubject<boolean>(true);
    events$ = new Subject<any>();
    puts = [];
    summoner = {summonerId: 77, summonerLevel: 496};
    regalia = {
      crestType: 'prestige',
      preferredCrestType: 'prestige',
      preferredBannerType: 'blank',
      selectedPrestigeCrest: 20,
      highestRankedEntry: {tier: 'SILVER'}
    };
    service = create();
  });

  afterEach(() => {
    service.ngOnDestroy();
    localStorage.clear();
  });

  it('should show where the ranked border hides below level 525', async () => {
    await service.refresh();

    expect(service.snapshot.canHide).toBeFalse();
    expect(service.snapshot.rankedPlaces.map(place => [place.id, place.look])).toEqual([
      ['RANKED_FLEX_SR', 'ring'],
      ['JADE_RANKED_SOLO_5x5', 'hidden'],
      ['RANKED_SOLO_5x5', 'wings'],
      ['PROFILE', 'wings']
    ]);
    expect(puts).toEqual([]);
  });

  it('should switch to the ranked border and put the level border back', async () => {
    expect(await service.useRankedBorder()).toBe('Success');
    expect(regalia.preferredCrestType).toBe('ranked');
    expect(service.snapshot.rankedActive).toBeTrue();
    expect(service.snapshot.canRestore).toBeTrue();

    expect(await service.restoreBorder()).toBe('Success');
    expect(puts[1]).toEqual({preferredCrestType: 'prestige', preferredBannerType: 'blank', selectedPrestigeCrest: 20});
    expect(service.snapshot.rankedActive).toBeFalse();
    expect(service.snapshot.canRestore).toBeFalse();
  });

  it('should not write anything when hiding is locked', async () => {
    expect(await service.hideBorder()).toContain('level 525');
    expect(puts).toEqual([]);
  });

  it('should bring a ranked border back after hiding it', async () => {
    summoner.summonerLevel = 530;
    regalia = {...regalia, crestType: 'ranked', preferredCrestType: 'ranked', selectedPrestigeCrest: 22};

    expect(await service.hideBorder()).toBe('Success');
    expect(service.snapshot.border).toBe('hidden');
    expect(service.snapshot.rankedPlaces).toEqual([]);

    expect(await service.restoreBorder()).toBe('Success');
    expect(regalia.preferredCrestType).toBe('ranked');
  });

  it('should restore the last level border picked in the client', async () => {
    await service.useRankedBorder();
    regalia = {...regalia, crestType: 'prestige', preferredCrestType: 'prestige', selectedPrestigeCrest: 5};
    await service.refresh();
    regalia = {...regalia, crestType: 'ranked', preferredCrestType: 'ranked'};
    await service.refresh();

    expect(await service.restoreBorder()).toBe('Success');
    expect(regalia.selectedPrestigeCrest).toBe(5);
  });

  it('should keep saved choices apart per account', async () => {
    summoner.summonerLevel = 530;
    await service.hideBorder();
    service.setKeepHidden(true);
    expect(service.snapshot.keepHidden).toBeTrue();

    ready$.next(false);
    expect(service.snapshot.level).toBeNull();
    summoner = {summonerId: 88, summonerLevel: 530};
    regalia = {...regalia, selectedPrestigeCrest: 5};
    ready$.next(true);
    await service.refresh();
    expect(service.snapshot.keepHidden).toBeFalse();

    ready$.next(false);
    summoner = {summonerId: 77, summonerLevel: 530};
    ready$.next(true);
    await service.refresh();
    expect(service.snapshot.keepHidden).toBeTrue();
  });
});
