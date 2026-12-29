import {compareVersions} from './app-version';

describe('compareVersions', () => {
  it('orders versions by number', () => {
    expect(compareVersions('V.3.7.1', '3.8.0')).toBe(-1);
    expect(compareVersions('3.10.0', '3.9.4')).toBe(1);
    expect(compareVersions('3.8', '3.8.0')).toBe(0);
  });
});
