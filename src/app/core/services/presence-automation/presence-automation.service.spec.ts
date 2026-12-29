import {BehaviorSubject, Subject} from 'rxjs';
import {PresenceAutomationService} from './presence-automation.service';

describe('PresenceAutomationService', () => {
  let ready$: BehaviorSubject<boolean>;
  let events$: Subject<any>;
  let presence: any;
  let writes: any[];
  let connector: any;
  let services: PresenceAutomationService[];

  const account = (puuid: string, tier: string) => ({
    puuid,
    availability: 'chat',
    statusMessage: 'hello',
    lol: {rankedLeagueQueue: 'RANKED_SOLO_5x5', rankedLeagueTier: tier, rankedLeagueDivision: 'III'}
  });
  const settle = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
  const create = () => {
    const service = new PresenceAutomationService(
      connector,
      {
        requestCustomAPI: () => Promise.resolve(JSON.stringify(presence)),
        requestSendNoVerify: (body: any) => {
          writes.push(body);
          presence = {...presence, ...body, lol: {...presence.lol, ...(body.lol || {})}};
          return Promise.resolve('Success');
        }
      } as any,
      {events$} as any,
      {clearChallengeSpoof: () => undefined} as any
    );
    services.push(service);
    return service;
  };

  beforeEach(() => {
    localStorage.clear();
    ready$ = new BehaviorSubject<boolean>(true);
    events$ = new Subject<any>();
    connector = {ready$, connector: {url: 'https://127.0.0.1:5000'}};
    writes = [];
    services = [];
    presence = account('a', 'SILVER');
  });

  afterEach(() => {
    services.forEach(service => service.ngOnDestroy());
    localStorage.clear();
  });

  it('should restore the original rank and forget the presets', async () => {
    const service = create();
    await settle();
    presence.lol.rankedLeagueTier = 'CHALLENGER';
    service.recordChatRankPreset('RANKED_SOLO_5x5', 'CHALLENGER', 'I');
    service.setAutoReapply(true);

    expect(await service.restoreOriginalPresence()).toBe('Success');
    expect(presence.lol.rankedLeagueTier).toBe('SILVER');

    const before = writes.length;
    service.suspendAutoReapply(0);
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(50);
    expect(writes.length).toBe(before);
  });

  it('should keep the real original when the tool restarts in the same League session', async () => {
    create();
    await settle();
    presence.lol.rankedLeagueTier = 'CHALLENGER';

    const restarted = create();
    await settle();
    await restarted.restoreOriginalPresence();

    expect(presence.lol.rankedLeagueTier).toBe('SILVER');
  });

  it('should not write one account\'s rank onto another', async () => {
    const service = create();
    await settle();
    service.recordChatRankPreset('RANKED_SOLO_5x5', 'CHALLENGER', 'I');
    service.setAutoReapply(true);

    ready$.next(false);
    connector.connector.url = 'https://127.0.0.1:6000';
    presence = account('b', 'GOLD');
    ready$.next(true);
    await settle();
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(50);

    expect(writes).toEqual([]);
    expect(presence.lol.rankedLeagueTier).toBe('GOLD');
  });

  it('should ignore an incomplete presence as the original', async () => {
    presence = {puuid: 'a', availability: 'chat', lol: {}};
    const service = create();
    await settle();

    expect(await service.restoreOriginalPresence()).toBe('Original presence is not available yet.');
    expect(writes).toEqual([]);
  });

  it('should wait for the full presence before reapplying anything', async () => {
    const service = create();
    await settle();
    service.recordChatRankPreset('RANKED_SOLO_5x5', 'CHALLENGER', 'I');
    service.setAutoReapply(true);

    ready$.next(false);
    presence = {puuid: 'b', availability: 'chat', lol: {}};
    ready$.next(true);
    await settle();
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(50);
    expect(writes).toEqual([]);

    presence = account('b', 'GOLD');
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(50);
    expect(writes).toEqual([]);
    expect(await service.restoreOriginalPresence()).toBe('Success');
    expect(presence.lol.rankedLeagueTier).toBe('GOLD');
  });

  it('should not go invisible before the original is known', async () => {
    localStorage.setItem('league-profile-tool:persistent-invisible', JSON.stringify({
      enabled: true,
      puuid: 'a',
      patch: {availability: 'offline'}
    }));
    presence = {puuid: 'a', availability: 'chat', lol: {}};
    const service = create();
    await settle(1200);
    expect(writes).toEqual([]);

    presence = account('a', 'SILVER');
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(1200);
    expect(presence.availability).toBe('offline');
    expect(await service.restoreOriginalPresence()).toBe('Success');
  });

  it('should restore Online when the tool was opened during a game', async () => {
    presence.availability = 'dnd';
    const service = create();
    await settle();
    presence.availability = 'away';

    await service.restoreOriginalPresence();

    expect(presence.availability).toBe('chat');
  });

  it('should replace a partly filled original with the full one', async () => {
    presence = {puuid: 'a', availability: 'offline', lol: {gameStatus: 'outOfGame'}};
    const service = create();
    await settle();
    presence = account('a', 'SILVER');
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    service.recordChatRankPreset('RANKED_SOLO_5x5', 'CHALLENGER', 'I');
    presence.lol.rankedLeagueTier = 'CHALLENGER';

    await service.restoreOriginalPresence();

    expect(presence.lol.rankedLeagueTier).toBe('SILVER');
    expect(presence.availability).toBe('chat');
  });

  it('should keep the original of each install when switching between them', async () => {
    const service = create();
    await settle();
    presence.lol.rankedLeagueTier = 'CHALLENGER';
    service.recordChatRankPreset('RANKED_SOLO_5x5', 'CHALLENGER', 'I');
    const live = presence;

    ready$.next(false);
    connector.connector = {url: 'https://127.0.0.1:6000'};
    presence = account('pbe', 'GOLD');
    ready$.next(true);
    await settle();

    ready$.next(false);
    connector.connector = {url: 'https://127.0.0.1:5000'};
    presence = live;
    ready$.next(true);
    await settle();
    await service.restoreOriginalPresence();

    expect(presence.lol.rankedLeagueTier).toBe('SILVER');
  });

  it('should tie an older Keep invisible choice to the first account it sees', async () => {
    localStorage.setItem('league-profile-tool:persistent-invisible', JSON.stringify({
      enabled: true,
      patch: {availability: 'offline', statusMessage: 'hello from a'}
    }));
    create();
    await settle();

    expect(JSON.parse(localStorage.getItem('league-profile-tool:persistent-invisible') || '{}').puuid).toBe('a');
  });

  it('should go back to invisible after a restart without opening a tab', async () => {
    localStorage.setItem('league-profile-tool:persistent-invisible', JSON.stringify({
      enabled: true,
      puuid: 'a',
      patch: {availability: 'offline'}
    }));
    create();
    await settle(1200);

    expect(presence.availability).toBe('offline');
  });

  it('should catch a reset that arrives during the cooldown', async () => {
    const service = create();
    await settle();
    presence.availability = 'offline';
    service.setPersistentInvisible(true, {availability: 'offline'});
    presence.availability = 'chat';
    events$.next({uri: '/lol-chat/v1/me', data: presence});
    await settle(2900);

    expect(presence.availability).toBe('offline');
  });

  it('should stay invisible when the original identity is restored', async () => {
    const service = create();
    await settle();
    presence.availability = 'offline';
    service.setPersistentInvisible(true, {availability: 'offline'});

    await service.restoreOriginalPresence();

    expect(writes.some(write => write.availability !== undefined && write.availability !== 'offline')).toBeFalse();
    expect(presence.availability).toBe('offline');
  });
});
