import {communityDragonAssetUrl} from './community-dragon';

export interface AnimatedSkinVideos {
  splashVideoUrl: string;
  tileVideoUrl: string;
}

export type SkinCatalog = Record<string, any>;

function skinTiers(skin: any): any[] {
  const tiers = skin && skin.questSkinInfo && skin.questSkinInfo.tiers;
  return Array.isArray(tiers) ? tiers : [];
}

export function findCatalogSkin(catalog: SkinCatalog | null, skinId: number): Record<string, any> | null {
  if (!catalog) return null;
  if (catalog[String(skinId)]) return catalog[String(skinId)];
  for (const skin of Object.values(catalog)) {
    const tier = skinTiers(skin).find(item => Number(item && item.id) === skinId);
    if (tier) return tier;
  }
  return null;
}

export function animatedSkinVideos(catalog: SkinCatalog | null): Map<number, AnimatedSkinVideos> {
  const videos = new Map<number, AnimatedSkinVideos>();
  for (const skin of Object.values(catalog || {})) {
    for (const entry of [skin, ...skinTiers(skin)]) {
      const id = Number(entry && entry.id);
      const splashVideoUrl = communityDragonAssetUrl(entry && entry.splashVideoPath);
      if (!Number.isFinite(id) || !splashVideoUrl || videos.has(id)) continue;
      videos.set(id, {
        splashVideoUrl,
        tileVideoUrl: communityDragonAssetUrl(entry.collectionCardHoverVideoPath) || splashVideoUrl
      });
    }
  }
  return videos;
}
