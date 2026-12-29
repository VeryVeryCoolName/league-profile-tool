import {BehaviorSubject, of, Subject} from 'rxjs';
import {FriendsComponent} from './friends.component';

describe('FriendsComponent', () => {
  let component: any;
  let responses: Record<string, string>;

  beforeEach(() => {
    responses = {};
    component = new FriendsComponent(
      {requestCustomAPI: (_body: any, _method: string, endpoint: string) => Promise.resolve(responses[endpoint] ?? '')} as any,
      {ready$: new BehaviorSubject<boolean>(false), isReady: () => false} as any,
      {} as any,
      {events$: new Subject<any>(), state$: new BehaviorSubject<any>({})} as any,
      {} as any,
      {apiVersion: () => of([])} as any
    );
  });

  afterEach(() => component.ngOnDestroy());

  it('should accept a friends list that mentions an error', async () => {
    responses['/lol-chat/v1/friends'] = JSON.stringify([{id: '1', gameName: 'Terror', statusMessage: 'invalid and failed'}]);

    const result = await component.fetchValue('/lol-chat/v1/friends');

    expect(result.ok).toBeTrue();
    expect(result.value.length).toBe(1);
  });

  it('should still recognise failed requests', async () => {
    responses['/a'] = '{"errorCode":"RPC_ERROR","httpStatus":404,"message":"LOBBY_NOT_FOUND"}';
    responses['/b'] = 'GET /b failed: Error: connect ECONNREFUSED 127.0.0.1:1';
    responses['/c'] = 'LCU connection is not ready yet.';

    expect((await component.fetchValue('/a')).ok).toBeFalse();
    expect((await component.fetchValue('/b')).ok).toBeFalse();
    expect((await component.fetchValue('/c')).ok).toBeFalse();
    expect(component.responseContainsError(responses['/b'])).toBeTrue();
    expect(component.responseContainsError(responses['/c'])).toBeTrue();
    expect(component.responseContainsError('')).toBeFalse();
  });

  it('should tell friends without a summoner id apart', () => {
    const first = component.toFriendCard({id: '1', puuid: 'p1', gameName: 'One', summonerId: 0}, new Map());
    const second = component.toFriendCard({id: '2', puuid: 'p2', gameName: 'Two', summonerId: 0}, new Map());

    expect(first.summonerId).toBe('');
    expect(component.isSameFriend(first, second)).toBeFalse();
    expect(component.isSameFriend(first, first)).toBeTrue();
  });

  it('should treat an invitation in the Error state as rejected', () => {
    expect(component.inviteWasRejected('[{"state":"Error"}]')).toBeTrue();
    expect(component.inviteWasRejected('[{"state":"Pending"}]')).toBeFalse();
  });
});
