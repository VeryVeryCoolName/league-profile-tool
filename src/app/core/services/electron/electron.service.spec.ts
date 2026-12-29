import { TestBed } from '@angular/core/testing';

import { ElectronService, plainBridgeError, withoutRemoteCallPrefix } from './electron.service';

describe('ElectronService', () => {
  beforeEach(() => TestBed.configureTestingModule({}));

  it('should be created', () => {
    const service: ElectronService = TestBed.inject(ElectronService);
    expect(service).toBeTruthy();
  });

  it('should show folder errors without the bridge wording', () => {
    const error = new Error("Error invoking remote method 'lpt:choose-client-path': Error: Select the folder that contains LeagueClient.exe.");

    expect(plainBridgeError(error).message).toBe('Select the folder that contains LeagueClient.exe.');
  });

  it('should keep the word Error in request failures so callers can recognise them', () => {
    const error = new Error("Error invoking remote method 'lpt:request': Error: connect ECONNREFUSED 127.0.0.1:1");

    expect(withoutRemoteCallPrefix(error).message).toBe('Error: connect ECONNREFUSED 127.0.0.1:1');
  });
});
