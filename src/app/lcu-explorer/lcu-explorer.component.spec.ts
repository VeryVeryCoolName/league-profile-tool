import {LcuExplorerComponent} from './lcu-explorer.component';

describe('LcuExplorerComponent', () => {
  it('should not show or copy the login token', async () => {
    const component = new LcuExplorerComponent(
      {requestCustomAPI: () => Promise.resolve('{"username":"test","idToken":"secret-value"}')} as any,
      {isReady: () => true} as any,
      {} as any
    );
    const endpoint = {name: 'Session', path: '/lol-login/v1/session', method: 'GET'} as any;

    await component.refresh(endpoint);
    const shown = component['ensureState'](endpoint.path).formattedResponse;

    expect(shown).toContain('test');
    expect(shown).not.toContain('secret-value');
    component.ngOnDestroy();
  });
});
