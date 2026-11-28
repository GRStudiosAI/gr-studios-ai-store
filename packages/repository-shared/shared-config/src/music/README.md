# Music design configuration

The JSON files hold design values that are useful across the Music website and native clients. `index.ts` validates the parsed JSON at runtime and exports typed values. Website-only behavior such as CSS media queries, dropdown state, icons, and player layout implementation stays in the Music website.

## Android Compose mapping

- Convert `theme.color` hex strings to Compose `Color` values (for example, `#22d3ee` becomes `Color(0xFF22D3EE)`). Preserve alpha when converting any future `rgba(...)` tokens.
- Convert typography sizes from CSS `rem` using the design root size, then map them to Compose `sp`; treat CSS font family names as hints and map to available Android fonts or bundled font resources.
- Map spacing and corner-radius CSS lengths to Compose `dp`, preserving the numeric design scale. Map shadows/glows to native `Modifier.shadow` or draw effects only where Compose can reproduce them acceptably.
- Web breakpoints and navigation behavior describe the website. Android should use available width/window-size classes and native navigation patterns rather than copying CSS breakpoint logic.
- The current Android theme in `apps/android/gr-studios-ai-music/.../ui/theme/Color.kt` and `Type.kt` remains platform-native and currently has differing values. Align it in a separate reviewed change that updates the Compose theme and any relevant tests together.

This configuration is bundled with each application release; it is not remote configuration and contains no backend, storage, or authentication settings.
