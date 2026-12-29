export const CREST_TYPE_CODES = Object.freeze({none: 0, prestige: 1, ranked: 2});

export type CrestTypeName = keyof typeof CREST_TYPE_CODES;

export const PRESTIGE_ART_COUNT = 21;

export const HIDDEN_PRESTIGE_CREST_ID = PRESTIGE_ART_COUNT + 1;

export const HIDE_UNLOCK_LEVEL = 525;

export type BorderReading = 'hidden' | 'prestige' | 'ranked' | 'unknown';

export type RankedBorderLook = 'hidden' | 'ring' | 'wings' | 'level';

export const RANK_TIERS_WITH_ART: readonly string[] = [
  'IRON',
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'EMERALD',
  'DIAMOND',
  'MASTER',
  'GRANDMASTER',
  'CHALLENGER'
];

export type BannerTypeName = 'blank' | 'lastSeasonHighestRank';

export interface RegaliaPreferences {
  preferredCrestType: 'prestige' | 'ranked';
  preferredBannerType: BannerTypeName;
  selectedPrestigeCrest: number;
}

export function crestTypeName(value: unknown): CrestTypeName | 'unknown' {
  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!normalized) return 'unknown';
    if (/^\d+$/.test(normalized)) return crestTypeName(Number(normalized));
    const lower = normalized.toLowerCase();
    return isCrestTypeName(lower) ? lower : 'unknown';
  }
  if (typeof value === 'number' && Number.isInteger(value)) {
    const match = (Object.keys(CREST_TYPE_CODES) as CrestTypeName[])
      .find(name => CREST_TYPE_CODES[name] === value);
    return match || 'unknown';
  }
  return 'unknown';
}

export function maxPrestigeCrestForLevel(level: unknown): number {
  const value = Number(level);
  if (!Number.isFinite(value) || value < 30) return 1;
  if (value < 50) return 2;
  return Math.floor(value / 25) + 1;
}

export function prestigeCrestUnlockLevel(id: number): number {
  if (id <= 1) return 1;
  if (id === 2) return 30;
  return (id - 1) * 25;
}

export function canHideBorder(level: unknown): boolean {
  return maxPrestigeCrestForLevel(level) >= HIDDEN_PRESTIGE_CREST_ID;
}

export function levelsUntilHideUnlock(level: unknown): number {
  const value = Number(level);
  if (!Number.isFinite(value)) return HIDE_UNLOCK_LEVEL;
  return Math.max(0, HIDE_UNLOCK_LEVEL - Math.floor(value));
}

export function rankTier(rankedEntry: unknown): string {
  const tier = rankedEntry && typeof rankedEntry === 'object' ? (rankedEntry as Record<string, unknown>).tier : '';
  const normalized = typeof tier === 'string' ? tier.trim().toUpperCase() : '';
  return normalized === 'NONE' || normalized === 'UNRANKED' || normalized === 'NA' ? '' : normalized;
}

export function rankedBorderLook(rankedEntry: unknown, rankedLobby: boolean): RankedBorderLook {
  const tier = rankTier(rankedEntry);
  if (!tier) return rankedLobby ? 'ring' : 'level';
  return RANK_TIERS_WITH_ART.includes(tier) ? 'wings' : 'hidden';
}

export function readBorder(crestType: unknown, selectedPrestigeCrest: unknown, rankedEntry: unknown = null): BorderReading {
  const type = crestTypeName(crestType);
  if (type === 'unknown') return 'unknown';
  if (type === 'ranked') return rankedBorderLook(rankedEntry, false) === 'hidden' ? 'hidden' : 'ranked';
  const id = Number(selectedPrestigeCrest);
  if (Number.isInteger(id) && id > PRESTIGE_ART_COUNT) return 'hidden';
  return 'prestige';
}

export function bannerTypeName(value: unknown): BannerTypeName {
  return value === 'lastSeasonHighestRank' ? 'lastSeasonHighestRank' : 'blank';
}

export function visiblePreferences(value: unknown): RegaliaPreferences | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const crestType = crestTypeName(source.preferredCrestType);
  const id = Number(source.selectedPrestigeCrest);
  if (crestType !== 'prestige' && crestType !== 'ranked') return null;
  if (crestType === 'prestige' && (!Number.isInteger(id) || id < 1 || id > PRESTIGE_ART_COUNT)) return null;
  return {
    preferredCrestType: crestType,
    preferredBannerType: bannerTypeName(source.preferredBannerType),
    selectedPrestigeCrest: crestIdWithArt(id)
  };
}

export function rankedPreferences(bannerType: unknown, crestId: unknown): RegaliaPreferences {
  return {
    preferredCrestType: 'ranked',
    preferredBannerType: bannerTypeName(bannerType),
    selectedPrestigeCrest: crestIdWithArt(Number(crestId))
  };
}

export function hiddenPreferences(bannerType: unknown): RegaliaPreferences {
  return {
    preferredCrestType: 'prestige',
    preferredBannerType: bannerTypeName(bannerType),
    selectedPrestigeCrest: HIDDEN_PRESTIGE_CREST_ID
  };
}

export function restorePreferences(saved: RegaliaPreferences | null, level: unknown, bannerType: unknown): RegaliaPreferences {
  const highestWithArt = Math.min(maxPrestigeCrestForLevel(level), PRESTIGE_ART_COUNT);
  if (saved && saved.selectedPrestigeCrest <= maxPrestigeCrestForLevel(level)) return {...saved};
  return {
    preferredCrestType: saved ? saved.preferredCrestType : 'prestige',
    preferredBannerType: saved ? saved.preferredBannerType : bannerTypeName(bannerType),
    selectedPrestigeCrest: highestWithArt
  };
}

function crestIdWithArt(id: number): number {
  return Number.isInteger(id) && id > 0 ? Math.min(id, PRESTIGE_ART_COUNT) : 1;
}

function isCrestTypeName(value: string): value is CrestTypeName {
  return Object.prototype.hasOwnProperty.call(CREST_TYPE_CODES, value);
}
