import type { MetadataRoute } from 'next';
import { STEAM_GAME_CATALOG } from '@/lib/catalog/steam-mapping';
import { getSiteUrl } from '@/lib/utils/site-url';

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();
  const baseEntries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${siteUrl}/analysis`,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
  ];

  const gameEntries: MetadataRoute.Sitemap = STEAM_GAME_CATALOG.map((g) => ({
    url: `${siteUrl}/games/${g.key}`,
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  return [...baseEntries, ...gameEntries];
}
