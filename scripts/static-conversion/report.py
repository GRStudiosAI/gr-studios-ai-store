import json,hashlib
from pathlib import Path
R=Path(r'\\?\D:\Projects\Websites\store');O=R/'documentation/static-conversion';S=R/'website'
v=json.loads((O/'verification.json').read_text(encoding='utf-8'))
baseline=json.loads((O/'before-files.json').read_text(encoding='utf-8'))
retired=json.loads((O/'retired-files.json').read_text(encoding='utf-8'))
before={row['path']:row for row in baseline};changes=[];protected=[]
for row in baseline:
 rel=row['path'];p=R/rel
 if rel.startswith(('apps\\','packages\\','.githooks\\')) or rel=='package.json':
  okay=p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()==row['sha256']
  protected.append({'file':rel,'unchanged':okay})
  if not okay:raise RuntimeError('Protected root file changed')
stack=[R]
while stack:
 folder=stack.pop()
 for p in folder.iterdir():
  if p.stat(follow_symlinks=False).st_file_attributes&1024:continue
  if p.is_dir():
   if p.name not in {'.git','node_modules','legacy-react-store','local-dependency-cache'}:stack.append(p)
  else:
   rel=str(p.relative_to(R));prior=before.get(rel)
   if not prior or hashlib.sha256(p.read_bytes()).hexdigest()!=prior['sha256']:
    changes.append({'path':rel,'status':'modified' if prior else 'created'})
archive=R/'documents/legacy-react-store/website/package.json'
for output in ['documentation\\static-conversion\\files-and-dependencies.json','documentation\\static-conversion\\REPORT.md']:
 if not any(row['path']==output for row in changes):
  changes.append({'path':output,'status':'modified' if (R/output).exists() else 'created'})
old=json.loads(archive.read_text(encoding='utf-8'))
obsolete=sorted(set(old.get('dependencies',{}))|set(old.get('devDependencies',{})))
data={
 'scope':r'D:\Projects\Websites\store',
 'deployable_directory':r'D:\Projects\Websites\store\website',
 'created_or_modified_files':changes,'retired_paths_preserved':retired,
 'protected_root_files':protected,'obsolete_website_package_dependencies':obsolete,
 'root_development_files_preserved_pending_separate_cleanup_decision':True,
 'no_files_permanently_deleted':True,
 'runtime_verification':False,'remote_operations':False
}
(O/'files-and-dependencies.json').write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')
text='''# GR Studios AI LLC — Store native static conversion

Date: November 28, 2026.

## Outcome and directory boundary

The actual deployable source is D:\\Projects\\Websites\\store\\website. It now uses native HTML5, CSS3, public JSON and vanilla JavaScript modules. It requires no React, JSX/TSX, Vite, TypeScript compilation, npm installation, dist directory, build directory or application build process.

All inspection, editing, archival and static verification for this Store conversion stayed inside the authorized Store project. No other website, Authentication/Admin project, centralized backend, original project tree, shared infrastructure or secret backup was inspected or modified during this conversion.

This is a completed source conversion with documented integration/release blockers. It is not a claim that every production integration works, that the new Authentication handoff has been established, or that visual/runtime parity has been tested.

## Converted pages and views

- Store shell and category navigation: All, Plans, Movies, Music, Merch, Pictures, Storage and Donations.
- Live product catalog, search/filtering, stock labels, product images/variants, product details, product external links, wishlist actions, existing individual Stripe checkout and authorized purchased-package downloads.
- Live subscription-plan details, recurring/one-time/donation classification and existing Stripe price references.
- Shopping cart drawer, original supply_matrix_cart storage key, persistent items/quantities, removal and displayed totals.
- Customer Orders, Addresses, Payment Methods, Wishlist and Notifications sections.
- Bug reporting, profile menu, light/dark theme and browser push/service-worker support.
- A dedicated Authentication connection gate replaces local email/password/registration/biometric forms. It does not collect passwords or invent a sign-in endpoint. The official Authentication URL/handoff is a blocker below.

The original GR Studios imagery, existing blue light/dark palette, font families, uppercase/italic Store headings, category labels, responsive catalog grid, protected-image treatment and core navigation structure were carried into ordinary CSS and DOM code. Visual comparison in a browser was not performed; pixel-for-pixel parity is not certified.

No sample products or substitute catalog data were introduced. Catalog data is loaded from the existing Firestore collections.

## Deployable source

website/
    index.html
    styles.css
    firebase-applet-config.json
    manifest.json
    site.webmanifest
    sw.js
    config/public.json
    js/
        app.js
        api.js
        firebase.js
        cart.js
        payments.js
        account.js
        notifications.js
        ui.js
    existing logo, icon and PWA image files

The website contains 23 deployable files. The existing Firebase client configuration is byte-for-byte preserved. Eight branding/icon assets are byte-for-byte preserved. Existing public assets are now at the website root, matching the public-root locations formerly produced by Vite.

The Firebase browser SDK is loaded from its official, version-pinned browser distribution. This external service SDK remains necessary for the existing live Firestore/Firebase connections; it is not a UI framework or compilation dependency. No SDK download, remote availability check, browser launch or live query was performed by the conversion tools.

Serve the files over HTTP(S), such as the existing static host. file:// is not a reliable way to run browser module/JSON/Firebase applications because of browser security restrictions. No local server was started.

## Stripe payment status

Existing routes retained:

- /api/stripe/create-checkout-session
- /api/stripe/create-portal-session
- /api/stripe/update-customer-shipping

Checkout retains the existing planId, planName, priceId, recurring/interval, customer and return-URL fields. It submits existing Stripe price references; it does not submit display prices or browser-calculated amounts as authoritative payment amounts. Runtime Firebase bearer credentials are attached when available; no credential is hardcoded in public files.

Items without a configured Stripe price are prevented from initiating checkout. The former cart action only displayed a simulated CHECKOUT_UPLINK_INITIALIZED alert; that simulation was removed. Cart review exposes existing individual checkout for current, price-backed, single-quantity items. Multi-item/multi-quantity checkout remains blocked rather than inventing an unverified request schema or simulating payment.

Original browser-selected donation amounts are not sent to Stripe. Existing price-backed donation plans are shown when present in Firestore. Any additional preset-donation mapping requires backend/Stripe-owner confirmation.

Returned checkout/billing redirects must be HTTPS Stripe URLs. Billing and shipping requests retain existing paths and include the current user's Firebase token.

RELEASE BLOCKER: The backend implementation is outside the authorized Store directory. It was not inspected or changed. Its validation of product/plan eligibility, Stripe price ownership, quantity, stock, authenticated ownership, return URLs and transaction/webhook fulfillment must be confirmed by its owner. Frontend restrictions do not replace backend validation. No test/live transaction, checkout session, portal session or Stripe setting was created or modified.

## Authentication status

The same Firebase project, client configuration, named database and existing local Store session observer are preserved. Customer profiles still use users/<uid>; a missing profile retains the original authenticated profile-creation behavior. Addresses, wishlist and notification operations preserve their existing collections/fields and remain subject to existing Firestore rules.

The authorized source contained local Firebase login/registration and disabled biometric code, but no dedicated Authentication website URL or established cross-origin handoff contract. Retired forms remain in the non-deployable archive. The new Store does not accept query-string tokens, collect passwords, or invent an authentication API.

RELEASE BLOCKER: Supply the official Authentication URL AND the existing supported session-handoff/logout protocol. A link alone does not establish a shared session between different origins. Existing Store-origin sessions are observed, but fresh centralized sign-in and global logout cannot be certified. The Authentication website was not inspected or modified.

## Admin connectivity

The Firebase configuration and products/subscriptionPlans collections and product/media/Stripe reference fields are unchanged. Catalog listeners continue to reflect changes made by the existing Admin application. The recovered Store App did not enable its isManagementView inventory editor, so no new public administrative editor or browser-only administrator grant was introduced.

Store recovery notes contain two Store Admin CORS aliases: adminstore.grstudios.shop and admin.store.grstudios.shop. Those references do not establish the canonical company Admin navigation URL; neither was selected by guesswork. No Admin website, rule, product, price or inventory record was modified.

Admin authorization and Firestore rules remain server-side responsibilities and were not remotely tested.

## Cloudflare R2 and media

The existing catalog's product/media URLs and image-variant fields are used without changing bucket names or stored object references. Image rendering retains /api/media/protected. Paid downloads retain /api/store/media/download with the existing productId and Firebase authorization header.

The API configuration also records the existing upload/finalize paths, without inventing a new upload API or changing the external Admin implementation. Paid originals remain the backend's responsibility; DOM watermarks/context-menu restrictions are visual deterrents, not credential storage or access control.

No R2 credential was added to public files. No bucket, bucket policy, CORS configuration, Worker, DNS record, paid service or hosting configuration was changed.

## Notifications and reporting

In-account notifications retain the existing Firestore collection, per-user query, read/delete behavior and realtime subscription. Bug reports retain bugReports and the existing /api/reports relay; partial relay failures are shown instead of reporting an unqualified success.

Native browser push uses the existing public VAPID value and existing Supabase push_subscriptions table semantics. Its public Supabase URL/anon settings were not populated in the authorized source, so they remain empty in public configuration and push registration reports the missing connection. The standard browser service worker is not a Cloudflare Worker. It does not cache APIs, private account data, payment responses or credentials.

Supabase push access-policy compatibility and actual browser delivery remain unverified. No schema, RLS policy or remote subscription was created by the agent.

## Sites navigation

All eleven requested labels are present. Only URLs supported by authorized Store files were used:

- Main Website: https://grstudios.shop/
- Legal: https://legal.grstudios.shop/
- Music: https://music.grstudios.shop/
- Store: https://store.grstudios.shop/

Missing canonical URLs: Admin, App Store, Authentication, Cloud, Documents, Social and Streaming. They appear as unavailable entries with an explicit URL-required label, not invented links. Other projects were not inspected to fill them.

## Security corrections and remaining credential risks

- Deployable files contain no administrative server implementation, private environment files or framework/build configuration.
- No private-key, recognized Stripe-secret/AWS-key pattern, nonempty confidential JSON field or Supabase service-role JWT was found by the static checks.
- Firebase public client settings and the public VAPID key are intentionally retained; neither is a Firebase Admin credential or private signing key. API restrictions and remote authorization policies were not queried.
- Public configuration has empty/unset integration fields where the authorized source did not provide values. No GitHub Secrets were injected, no secrets were obfuscated, and no credentials were moved into another public file.
- Dynamic customer/product text is inserted through DOM text nodes rather than interpolated HTML. Unsafe URL schemes and credential-bearing API origins are rejected.
- The browser no longer sends a price fallback as authoritative payment data, and no simulated checkout success remains.
- Account and notification writes keep existing authenticated identities. Defensive ownership checks in the client do not replace server rules.
- Retired source is outside website/ and excluded by .gitignore. The only directory intended for manual static publication is website/.

No specific new private credential requiring rotation was identified inside the currently deployable Store files. Existing remote/public Git history, previously published credentials and secrets outside the authorized Store directory were not audited. Those remain owner-review items; no revocation or rotation was performed.

## Removed/retired framework files and dependencies

React/TSX source, Vite/TypeScript configuration, website package metadata, bun.lock, the old website README, obsolete public-worker source and other legacy metadata were MOVED to documents/legacy-react-store/website. They were not permanently deleted. Exact paths are in retired-files.json.

The active website no longer imports React, React DOM, Motion, Lucide React, Tailwind utilities or package-name service SDK imports. Native DOM/CSS replaces their frontend UI work.

The obsolete website package dependency inventory is in files-and-dependencies.json. Root package.json, .githooks, scripts, packages and development metadata were preserved, as requested, rather than removed before reporting. The old root workspace/build commands now refer to retired tooling and should not be used for this static website. A separate root-tooling cleanup decision is required before removing them.

The existing .gatekeep placeholder is unchanged. No .git metadata, remote, branch, commit or GitHub Actions workflow was changed or created during this Store-only conversion.

## Verification and limitations

Passed static checks:

- Nine standalone JavaScript files and one inline script parsed successfully without executing the application.
- All static local HTML asset references exist.
- Local module references stay inside the deployable website and resolve to existing files.
- JSON parses; public JSON contains no detected nonempty confidential fields or private-role tokens.
- No TS/TSX/JSX, node_modules, Vite/TypeScript package metadata, dist or build directory exists in website/.
- Existing Firebase configuration, eight branding/icon assets, root development files, shared packages, hooks and .gatekeep were preserved as recorded.
- All eleven Sites labels are present; missing URLs remain explicit.

The application was not launched. No Firebase, Stripe, Supabase, R2, authentication or other live API was called. No transaction, deployment, installation, browser runtime test or visual-parity test was performed. Static parsing does not establish runtime functionality.

Remaining blockers/testing:

1. Official centralized Authentication URL and session/logout handoff.
2. Seven missing canonical Sites URLs, including the company Admin URL.
3. Confirmation of the existing deployed API origin/proxy and required CORS/auth behavior. Empty apiOrigin intentionally preserves existing same-origin API paths; GitHub Pages itself does not execute the backend.
4. Backend validation and the actual supported multi-item/multi-quantity checkout and preset-donation contracts.
5. Missing existing public Supabase push settings and verification of its authorization policy.
6. Approved browser/visual/mobile/keyboard checks, Firebase session/profile/catalog tests, Stripe test-environment checkout validation, billing/shipping, paid-download authorization, Admin-to-Store synchronization and push tests.
7. Verification of the pinned official Firebase browser SDK distribution's availability; no remote check was performed.

No production transaction or live-service change is required to review the static source. Testing that contacts providers or creates transactions must be separately authorized and use the owner's approved environment.

Exact file changes, preserved paths and obsolete dependency names are in files-and-dependencies.json. Machine-readable check results are in verification.json.
'''
(O/'REPORT.md').write_text(text,encoding='utf-8')
print(json.dumps({'report':r'D:\Projects\Websites\store\documentation\static-conversion\REPORT.md','deployable_files':v['deployable_file_count'],'protected_root_files_verified':len(protected),'root_development_files_removed':0,'permanently_deleted_files':0,'runtime_functionality_claimed':False},indent=2))
