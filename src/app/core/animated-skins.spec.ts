import {animatedSkinVideos, findCatalogSkin} from './animated-skins';

describe('animated skins', () => {
  const asset = (name: string) => `/lol-game-data/assets/ASSETS/Characters/${name}`;
  const url = (name: string) => `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/characters/${name}`;
  const catalog = {
    '99007': {id: 99007, name: 'Elementalist Lux', splashVideoPath: asset('Lux_centered.webm'), collectionCardHoverVideoPath: asset('Lux_card.webm')},
    '84013': {id: 84013, name: 'Prestige K/DA Akali', splashVideoPath: null, collectionCardHoverVideoPath: null},
    '103085': {
      id: 103085,
      name: 'Risen Legend Ahri',
      splashVideoPath: null,
      questSkinInfo: {tiers: [
        {id: 103085, name: 'Risen Legend Ahri', splashVideoPath: null},
        {id: 103086, name: 'Immortalized Legend Ahri', splashVideoPath: asset('Ahri_centered.webm')}
      ]}
    }
  };

  it('uses the portrait video for tiles and the splash video for the preview', () => {
    expect(animatedSkinVideos(catalog).get(99007)).toEqual({splashVideoUrl: url('lux_centered.webm'), tileVideoUrl: url('lux_card.webm')});
  });

  it('includes animated tiers and falls back to the splash video', () => {
    expect(animatedSkinVideos(catalog).get(103086)).toEqual({splashVideoUrl: url('ahri_centered.webm'), tileVideoUrl: url('ahri_centered.webm')});
  });

  it('leaves out skins without a video', () => {
    const videos = animatedSkinVideos(catalog);
    expect(videos.has(84013)).toBeFalse();
    expect(videos.has(103085)).toBeFalse();
    expect(animatedSkinVideos(null).size).toBe(0);
  });

  it('finds skins and their tiers by id', () => {
    expect(findCatalogSkin(catalog, 99007)?.name).toBe('Elementalist Lux');
    expect(findCatalogSkin(catalog, 103086)?.name).toBe('Immortalized Legend Ahri');
    expect(findCatalogSkin(catalog, 1)).toBeNull();
    expect(findCatalogSkin(null, 1)).toBeNull();
  });
});
