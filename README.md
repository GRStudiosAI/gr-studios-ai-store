# GR Studios AI LLC — Store

The deployable website is the **website/** directory itself. It uses HTML, ordinary CSS, JSON and native JavaScript modules. There is no React, JSX, TSX, Vite, TypeScript compilation, npm installation, build step, dist directory or build directory required to deploy it.

Serve that directory over HTTP(S), as with the existing static website host. Browser restrictions prevent reliable JSON/module loading from file://. No local server or deployment was started as part of this conversion.

## Existing integrations

- Existing Firebase client configuration is retained in website/firebase-applet-config.json, including its named Firestore database. Products and plans still come from the existing live collections; no sample catalog is substituted.
- The browser Firebase SDK uses its official, version-pinned distribution. This is an external service SDK, not a frontend framework or build dependency. Its availability has not been tested with a remote request.
- Existing Stripe, account, protected-media and authorized-download API paths are retained. Browser display prices are not sent as authoritative payment amounts.
- Existing R2 media addresses remain in the catalog. The client uses the existing protected-media and authorized-download routes; no bucket or hosting change is made.
- Existing customer sessions are observed through the same Firebase project. New centralized sign-in is blocked until the official Authentication URL and existing session-handoff contract are supplied. No login endpoint or password form has been invented.

Review **documentation/static-conversion/REPORT.md** before manual publication. The source conversion is complete, but the missing connection information and backend verification requirements listed there remain release blockers.

## Local source preservation

Retired framework source/configuration is preserved under documents/legacy-react-store/, outside the deployable website and excluded by the root .gitignore. Do not upload that archive as website content.

The original project .git/, .githooks/, apps/, packages/ and root development files have been preserved. Root package.json still describes optional legacy workspace/build tooling; it is not required for the static website and has not been removed without a separate dependency decision. Do not use its old build command for this website.

All GitHub uploads, live configuration and deployments remain manual. No GitHub operation, live API call, payment transaction, DNS change or service deployment was performed for this conversion.
