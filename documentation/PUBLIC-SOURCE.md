# Store: public static website source

The current deployable website is website/ itself and requires no compilation. Use README.md and documentation/static-conversion/REPORT.md for the native HTML/CSS/JSON/JavaScript conversion.

The older migration instructions below are retained as context. Their Vite/environment-template build instructions are superseded by website/config/public.json and the build-free static files. No new API origin has been selected.

This directory is prepared for the existing public website repository and GitHub Pages. Repository visibility, custom domains, production API hosting, Firebase and R2 have not been changed.

The authorized original frontend source may be reused subject to its existing licenses and third-party terms. This does not grant rights to private backend source, third-party assets or GR Studios branding. Existing branding remains in the application.

Backend implementation, deployment scripts and internal infrastructure documentation now live in the separate gr-studios-ai-backend working directory. Never publish the parent Websites directory. Build client assets only; publish the frontend dist output, not source archives or server bundles.

VITE_API_ORIGIN is optional public configuration for an already deployed API origin, not a new endpoint/provider. Empty preserves existing same-origin requests. Existing Firebase client metadata, native Android API paths and media URLs are unchanged. Cross-origin cookies/CORS and live hosting must be verified before publishing a different API origin.

No GitHub remote is configured and no changes have been pushed. Remote history review is deferred at the owner's request.
