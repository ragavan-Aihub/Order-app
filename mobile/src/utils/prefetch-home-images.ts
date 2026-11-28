import { Image } from 'expo-image';

import { isValidProductImageUri } from '@/components/ProductImage';

/** Cap wait so a slow CDN cannot hold the Home skeleton forever. */
const HOME_IMAGE_PREFETCH_MS = 1100;
/** First-screen product tiles (2-col grid). */
const HOME_PRODUCT_IMAGE_COUNT = 12;

function uniqueHttpUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!isValidProductImageUri(raw)) {
      continue;
    }
    const url = raw!.trim();
    if (seen.has(url)) {
      continue;
    }
    seen.add(url);
    out.push(url);
  }
  return out;
}

/**
 * Warm expo-image cache for banners + first product tiles before Home reveals.
 * Resolves early on timeout so UX stays responsive on slow networks.
 */
export async function prefetchHomeImages(input: {
  bannerUrls?: Array<string | null | undefined>;
  productImageUrls?: Array<string | null | undefined>;
  categoryImageUrls?: Array<string | null | undefined>;
}): Promise<void> {
  const urls = uniqueHttpUrls([
    ...(input.bannerUrls ?? []),
    ...(input.productImageUrls ?? []).slice(0, HOME_PRODUCT_IMAGE_COUNT),
    ...(input.categoryImageUrls ?? []),
  ]);
  if (urls.length === 0) {
    return;
  }

  await Promise.race([
    Image.prefetch(urls, 'memory-disk').then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => {
      setTimeout(resolve, HOME_IMAGE_PREFETCH_MS);
    }),
  ]);
}
