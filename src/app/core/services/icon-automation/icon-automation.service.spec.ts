import {BehaviorSubject, Subject} from 'rxjs';
import {IconAutomationService} from './icon-automation.service';

describe('IconAutomationService', () => {
  const storageKey = 'league-profile-tool:auto-reapply-icon';
  let applied: number[];
  let current: {accountIconId: number; chatIconId: number; puuid: string};
  let service: IconAutomationService;

  const create = () => new IconAutomationService(
    {ready$: new BehaviorSubject<boolean>(true), isReady: () => true} as any,
    {events$: new Subject<any>()} as any,
    {
      applied$: new Subject<any>(),
      readCurrentIconIds: () => Promise.resolve(current),
      applyIcon: (iconId: number) => {
        applied.push(iconId);
        return Promise.resolve({applied: true});
      }
    } as any
  );

  beforeEach(() => {
    localStorage.clear();
    applied = [];
    current = {accountIconId: 1, chatIconId: 1, puuid: 'a'};
  });

  afterEach(() => {
    service.ngOnDestroy();
    localStorage.clear();
  });

  it('should put the icon back for the account it was saved on', async () => {
    localStorage.setItem(storageKey, JSON.stringify({enabled: true, iconId: 29, puuid: 'a'}));
    service = create();
    await new Promise(resolve => setTimeout(resolve, 1100));

    expect(applied).toEqual([29]);
  });

  it('should leave another account alone', async () => {
    localStorage.setItem(storageKey, JSON.stringify({enabled: true, iconId: 29, puuid: 'b'}));
    service = create();
    await new Promise(resolve => setTimeout(resolve, 1100));

    expect(applied).toEqual([]);
  });
});
