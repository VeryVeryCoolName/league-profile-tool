import {
  canHideBorder,
  crestTypeName,
  HIDDEN_PRESTIGE_CREST_ID,
  hiddenPreferences,
  levelsUntilHideUnlock,
  maxPrestigeCrestForLevel,
  prestigeCrestUnlockLevel,
  rankedBorderLook,
  rankedPreferences,
  rankTier,
  readBorder,
  restorePreferences,
  visiblePreferences
} from './regalia-crest';

describe('regalia crest helpers', () => {
  it('maps numeric and string crest types to names', () => {
    expect(crestTypeName(0)).toBe('none');
    expect(crestTypeName(1)).toBe('prestige');
    expect(crestTypeName(2)).toBe('ranked');
    expect(crestTypeName('Prestige')).toBe('prestige');
    expect(crestTypeName('2')).toBe('ranked');
    expect(crestTypeName(7)).toBe('unknown');
    expect(crestTypeName(null)).toBe('unknown');
  });

  it('computes the highest border number League allows for a level', () => {
    expect(maxPrestigeCrestForLevel(1)).toBe(1);
    expect(maxPrestigeCrestForLevel(29)).toBe(1);
    expect(maxPrestigeCrestForLevel(30)).toBe(2);
    expect(maxPrestigeCrestForLevel(49)).toBe(2);
    expect(maxPrestigeCrestForLevel(50)).toBe(3);
    expect(maxPrestigeCrestForLevel(496)).toBe(20);
    expect(maxPrestigeCrestForLevel(500)).toBe(21);
    expect(maxPrestigeCrestForLevel(525)).toBe(22);
    expect(maxPrestigeCrestForLevel(1413)).toBe(57);
    expect(maxPrestigeCrestForLevel(undefined)).toBe(1);
  });

  it('unlocks hiding at level 525', () => {
    expect(HIDDEN_PRESTIGE_CREST_ID).toBe(22);
    expect(canHideBorder(524)).toBeFalse();
    expect(canHideBorder(525)).toBeTrue();
    expect(canHideBorder(null)).toBeFalse();
    expect(levelsUntilHideUnlock(496)).toBe(29);
    expect(levelsUntilHideUnlock(525)).toBe(0);
    expect(levelsUntilHideUnlock(900)).toBe(0);
  });

  it('maps border numbers to their unlock level', () => {
    expect(prestigeCrestUnlockLevel(1)).toBe(1);
    expect(prestigeCrestUnlockLevel(2)).toBe(30);
    expect(prestigeCrestUnlockLevel(3)).toBe(50);
    expect(prestigeCrestUnlockLevel(20)).toBe(475);
    expect(prestigeCrestUnlockLevel(21)).toBe(500);
  });

  it('reads a border the way the client draws it', () => {
    expect(readBorder('prestige', 20)).toBe('prestige');
    expect(readBorder('prestige', 21)).toBe('prestige');
    expect(readBorder('prestige', 22)).toBe('hidden');
    expect(readBorder('prestige', 52)).toBe('hidden');
    expect(readBorder('ranked', 30)).toBe('ranked');
    expect(readBorder(undefined, 20)).toBe('unknown');
  });

  it('reads a ranked border as hidden when the rank has no border art', () => {
    expect(readBorder('ranked', 20, {tier: 'SILVER'})).toBe('ranked');
    expect(readBorder('ranked', 20, {tier: 'SALT'})).toBe('hidden');
    expect(readBorder('ranked', 20, null)).toBe('ranked');
  });

  it('predicts what the ranked border draws', () => {
    expect(rankedBorderLook(null, true)).toBe('ring');
    expect(rankedBorderLook(null, false)).toBe('level');
    expect(rankedBorderLook({tier: 'NONE'}, true)).toBe('ring');
    expect(rankedBorderLook({tier: 'silver'}, true)).toBe('wings');
    expect(rankedBorderLook({tier: 'CHALLENGER'}, false)).toBe('wings');
    expect(rankedBorderLook({tier: 'SALT'}, true)).toBe('hidden');
    expect(rankedBorderLook({tier: 'LEGEND'}, false)).toBe('hidden');
    expect(rankTier({tier: ' gold '})).toBe('GOLD');
    expect(rankTier('GOLD')).toBe('');
  });

  it('switches to the ranked border with a number League accepts', () => {
    expect(rankedPreferences('lastSeasonHighestRank', 20))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'lastSeasonHighestRank', selectedPrestigeCrest: 20});
    expect(rankedPreferences(undefined, undefined))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'blank', selectedPrestigeCrest: 1});
  });

  it('keeps a ranked choice whatever number League stored with it', () => {
    expect(visiblePreferences({preferredCrestType: 'ranked', preferredBannerType: 'blank', selectedPrestigeCrest: 22}))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'blank', selectedPrestigeCrest: 21});
    expect(visiblePreferences({preferredCrestType: 'ranked'}))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'blank', selectedPrestigeCrest: 1});
  });

  it('accepts only border choices that draw a border as restore targets', () => {
    expect(visiblePreferences({preferredCrestType: 'prestige', preferredBannerType: 'blank', selectedPrestigeCrest: 20}))
      .toEqual({preferredCrestType: 'prestige', preferredBannerType: 'blank', selectedPrestigeCrest: 20});
    expect(visiblePreferences({preferredCrestType: 'ranked', preferredBannerType: 'lastSeasonHighestRank', selectedPrestigeCrest: 3}))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'lastSeasonHighestRank', selectedPrestigeCrest: 3});
    expect(visiblePreferences({preferredCrestType: 'prestige', selectedPrestigeCrest: 22})).toBeNull();
    expect(visiblePreferences({preferredCrestType: 'prestige', selectedPrestigeCrest: 0})).toBeNull();
    expect(visiblePreferences({preferredCrestType: 'none', selectedPrestigeCrest: 5})).toBeNull();
    expect(visiblePreferences(null)).toBeNull();
  });

  it('hides with the level border and number 22, keeping the banner', () => {
    expect(hiddenPreferences('lastSeasonHighestRank'))
      .toEqual({preferredCrestType: 'prestige', preferredBannerType: 'lastSeasonHighestRank', selectedPrestigeCrest: 22});
    expect(hiddenPreferences(undefined))
      .toEqual({preferredCrestType: 'prestige', preferredBannerType: 'blank', selectedPrestigeCrest: 22});
  });

  it('restores the saved border, or the highest border with art the level allows', () => {
    const saved = {preferredCrestType: 'ranked' as const, preferredBannerType: 'blank' as const, selectedPrestigeCrest: 7};
    expect(restorePreferences(saved, 600, 'blank')).toEqual(saved);
    expect(restorePreferences(null, 600, 'lastSeasonHighestRank'))
      .toEqual({preferredCrestType: 'prestige', preferredBannerType: 'lastSeasonHighestRank', selectedPrestigeCrest: 21});
    expect(restorePreferences(null, 496, 'blank'))
      .toEqual({preferredCrestType: 'prestige', preferredBannerType: 'blank', selectedPrestigeCrest: 20});
    expect(restorePreferences({...saved, selectedPrestigeCrest: 20}, 400, 'blank'))
      .toEqual({preferredCrestType: 'ranked', preferredBannerType: 'blank', selectedPrestigeCrest: 17});
  });
});
