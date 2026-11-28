import themeJson from './theme.json';
import layoutJson from './layout.json';
import navigationJson from './navigation.json';

export interface MusicTheme {
  version: number;
  color: Record<string, string>;
  typography: {
    fontFamily: Record<'sans' | 'display' | 'mono', string>;
    mobileHeading: Record<string, { min: string; preferred: string; max: string; lineHeight: number }>;
  };
  spacing: Record<string, string>;
  shape: Record<string, string>;
  effects: Record<string, string>;
}

export interface MusicLayout {
  breakpoints: Record<string, number>;
  content: Record<string, string>;
  navigation: Record<string, string | number>;
  player: { configuration: string };
}

export interface MusicNavigationItem {
  label: string;
  path: string;
}

export type MusicNavigationKey = 'home' | 'videos' | 'feed' | 'library' | 'search' | 'downloads';

export interface MusicNavigation {
  items: Record<MusicNavigationKey, MusicNavigationItem>;
  desktopPrimary: MusicNavigationKey[];
  mobileBottom: MusicNavigationKey[];
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid Music configuration: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string');
}

function validateTheme(value: unknown): asserts value is MusicTheme {
  assert(isRecord(value), 'theme must be an object');
  assert(typeof value.version === 'number', 'theme.version must be a number');
  assert(isStringRecord(value.color), 'theme.color values must be strings');
  assert(isRecord(value.typography) && isStringRecord(value.typography.fontFamily), 'typography.fontFamily is invalid');
  assert(isRecord(value.typography.mobileHeading), 'typography.mobileHeading is invalid');
  assert(isStringRecord(value.spacing) && isStringRecord(value.shape) && isStringRecord(value.effects), 'theme token groups are invalid');
}

function validateLayout(value: unknown): asserts value is MusicLayout {
  assert(isRecord(value) && isRecord(value.breakpoints), 'layout.breakpoints is invalid');
  assert(Object.values(value.breakpoints).every((item) => typeof item === 'number'), 'breakpoints must be numbers');
  assert(isRecord(value.content) && isStringRecord(value.content), 'layout.content is invalid');
  assert(isRecord(value.navigation), 'layout.navigation is invalid');
  assert(isRecord(value.player) && typeof value.player.configuration === 'string', 'layout.player is invalid');
}

function validateNavigation(value: unknown): asserts value is MusicNavigation {
  assert(isRecord(value) && isRecord(value.items), 'navigation.items is invalid');
  for (const [key, item] of Object.entries(value.items)) {
    assert(isRecord(item) && typeof item.label === 'string' && typeof item.path === 'string', `navigation item ${key} is invalid`);
  }
  assert(Array.isArray(value.desktopPrimary) && Array.isArray(value.mobileBottom), 'navigation groups must be arrays');
  for (const key of [...value.desktopPrimary, ...value.mobileBottom]) {
    assert(typeof key === 'string' && key in value.items, `navigation group references unknown item ${String(key)}`);
  }
}

validateTheme(themeJson);
validateLayout(layoutJson);
validateNavigation(navigationJson);

export const musicTheme: MusicTheme = themeJson;
export const musicLayout: MusicLayout = layoutJson;
export const musicNavigation = navigationJson as unknown as MusicNavigation;
