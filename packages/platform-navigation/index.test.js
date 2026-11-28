import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPlatformNavigationItems, PLATFORM_SITES } from './index.js';

test('platform navigation lists each assigned website domain exactly once', () => {
  assert.deepEqual(
    Object.fromEntries(PLATFORM_SITES.map(({ id, url }) => [id, url])),
    {
      main: 'https://grstudios.shop/',
      legal: 'https://legal.grstudios.shop/',
      music: 'https://music.grstudios.shop/',
      store: 'https://store.grstudios.shop/',
    },
  );
  assert.equal(new Set(PLATFORM_SITES.map(({ url }) => url)).size, 4);
});

test('platform navigation marks only the current site', () => {
  const items = getPlatformNavigationItems('music');
  assert.deepEqual(
    items.filter(({ isCurrent }) => isCurrent).map(({ id }) => id),
    ['music'],
  );
});
