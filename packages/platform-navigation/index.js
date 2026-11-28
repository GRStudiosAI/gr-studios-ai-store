
export const PLATFORM_SITES = Object.freeze([
  Object.freeze({ id: 'main', label: 'GR Studios AI', url: 'https://grstudios.shop/' }),
  Object.freeze({ id: 'legal', label: 'Legal Center', url: 'https://legal.grstudios.shop/' }),
  Object.freeze({ id: 'music', label: 'Music', url: 'https://music.grstudios.shop/' }),
  Object.freeze({ id: 'store', label: 'Store', url: 'https://store.grstudios.shop/' }),
]);

export function getPlatformNavigationItems(currentSite) {
  return PLATFORM_SITES.map((site) => ({
    ...site,
    isCurrent: site.id === currentSite,
  }));
}

export function registerPlatformNavigation() {
  // Sites dropdown intentionally disabled.
  // Each website is accessed through its own domain.
}
