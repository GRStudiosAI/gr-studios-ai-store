export function requireConfig(
  name: string,
  value: string | undefined,
): string {
  const result = value?.trim();
  if (!result) {
    throw new Error(`Missing required configuration: ${name}`);
  }
  return result;
}

export type AppEnvironment = "development" | "test" | "production";

export { musicLayout, musicNavigation, musicTheme } from './music/index.ts';
export type { MusicLayout, MusicNavigation, MusicNavigationItem, MusicNavigationKey, MusicTheme } from './music/index.ts';
