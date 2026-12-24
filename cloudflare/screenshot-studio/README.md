# Screenshot Studio | private review hub

A dedicated Cloudflare Worker in Portfolio (no production Astro routes change). Native app capture code stays in each app. The existing private marketing R2 bucket stores completed exports under an isolated studio prefix; no public buckets or signed preview URLs. The existing scoped writer can upload review batches; the reader used by Xcode Cloud remains read-only. Only final marketing exports, no raw native evidence, fixtures, user records, credentials, or keys are copied into studio batches.

## Deployment gate

1. Register a private GitHub App with the exact callback `https://screenshots.tylerkeegan.com/oauth/callback`. Install only on Portfolio with Actions read/write and mandatory Metadata read; no account, organization, Contents or Workflows permission. Verify the numeric owner account ID and selected repository independently. No Cloudflare Zero Trust enrollment is required.
2. Deploy only this directory's Worker and R2 binding. Set GitHub client ID and verified numeric owner ID in deployment settings; store client secret and independent cryptographically random 32-byte hex session key only as Worker secrets. The code requires exact host, PKCE, state, empty OAuth scope, owner identity and exact installation repository, and uses expiring HttpOnly signed session cookies. It discards all GitHub user and refresh tokens. Missing configuration fails closed. Keep workers.dev and preview URLs disabled. Attach the exact custom domain only after the configuration is verified. Verify anonymous homepage shows login, API and asset reads reject anonymous requests, then verify a real authenticated owner session on both desktop and mobile.
3. Import the three exact approved final review directories with `review_batch.py`, then upload each with the pinned manifest SHA. The manifest is the final commit marker; partially uploaded batches cannot appear. Future native-capture workflows use the same importer and writer. Never upload private capture archives via a public Git commit.
An owner-only Import batch button also accepts a completed canonical uncompressed review ZIP, validates each SHA-256 independently and commits the manifest only after every file has been verified. It is a bootstrap/recovery path, not a replacement for the approved permanent writer.
4. A complete batch is ready immediately. Each delivery button independently confirms the destination and exact immutable manifest, then queues only that action. Its confirmation also creates the existing immutable approval audit record if absent; older audit records remain intact. There is no standalone approval action. `review_handoff.py` reads and validates the request+approval and extracts just the necessary delivery files. Runner must consume requests only with the appropriate action, serialize/inhibit duplicate execution, update status only after verification, and keep live submission/build/release out. The website adapter prepares a clean checked branch; publication is a distinct runner step. The App Store adapter does not support submission, release or changing builds. Until runner enrollment is verified, queued means saved request, **not** a successful dispatch or delivery.
5. Verify capture, website delivery plan, App Store read-only plan, and status reporting before treating the studio as operational. Do not use production publication as a test.

## Test

```
node --test cloudflare/screenshot-studio/auth.test.mjs cloudflare/screenshot-studio/archive.test.mjs cloudflare/screenshot-studio/import.test.mjs cloudflare/screenshot-studio/worker.test.mjs
cd scripts/marketing-screenshots
python -m unittest discover -s tests -p 'test_review_*.py'
python -m unittest discover -s tests -p 'test_website_delivery.py'
python -m unittest discover -s tests -p 'test_appstore_delivery.py'
```

Deployment configuration includes only nonsecret OAuth client and owner identifiers; secrets must be provisioned separately. Do not enable public routes before verifying deny-by-default protection.

## Hosted dispatch enrollment (not enabled by default)

A single private GitHub App provides owner sign-in and Actions read/write with mandatory Metadata read on **only Tygann/Portfolio**. It can mint short-lived installation tokens. Store the client secret, App ID/installation ID, and base64 DER PKCS#8 private key in protected Worker settings; never commit private values. The old identity-only OAuth app is superseded.
The Worker dispatches only `screenshot-studio.yml` on main, with a single
immutable request ID. `STUDIO_DISPATCH_ENABLED` must remain false until the
workflow exists on main, the repository environment is authorized for that
exact branch, and a test dispatch verifies the request handoff. Execution is
separately disabled by default (`STUDIO_EXECUTE_ENABLED`).

The workflow verifies the private request and approval, uses a one-time
conditional claim for actual website or App Store delivery, and writes a
separate terminal result only after verification. A failed or ambiguous
delivery is not automatically repeated. A batch's Website/App Store completion
badge is historical evidence tied to its immutable request, not a statement that
those exact images are still deployed. Requests and receipts are projected per
batch even when absent from the recent-workflow list. A request that already
started or could have reached a runner cannot be submitted again; inspect
Workflow Status or its linked exact run. A-to-B-to-A restoration is not supported
by the one-time delivery identity. A new capture is allocated a UUID in the
current browser tab before its POST. If that response is interrupted, an
explicit repeat in the same tab reuses the exact request instead of creating
another capture. No request identity is persisted to browser storage; check
Workflow Status after closing/reloading a tab with an uncertain submission.
The fresh capture action is still
fail-closed pending live Apple build/artifact and render orchestration.
No screenshot content, private fixture, or credentials belong in Git history.

### Controlled hosted verification

The owner-authenticated `POST /api/smoke` with an empty JSON object is a separate, verify-only
request. Enable `STUDIO_SMOKE_ENABLED` independently of actual delivery; it creates no review
approval or delivery claim. `GET /api/smoke/<UUID>` reports the hosted run and private state
readback. A manually dispatched artifact smoke uses `smoke=true`, `artifact_smoke=true`,
`execute=false` and a fresh UUID to check the exact historical Apple result on hosted macOS.
It uploads no screenshots and starts no capture.

Actual actions remain disabled until independently verified. Both Worker dispatch
and the corresponding per-action flag are required; GitHub's protected environment
also controls Website and App Store execution, and `ASC_CAPTURE_ENABLED` controls
capture. A disabled action creates no dispatch lease. App Store staging never submits
a build or releases a version. Website publishing requires explicit confirmation of the exact batch and Website action. App Store staging needs its own separate confirmation.

### Queue and explicit recovery

Screenshot Studio serializes actual hosted work with GitHub Actions' `queue: max` concurrency
setting (one active run, up to 100 waiting); normal pending runs are not replaced by newer requests.
GitHub may still cancel runs, including when the queue limit is exceeded. The owner activity view
uses a short-lived Portfolio-only Actions **read** installation token to query the exact dispatch
run ID, branch, event, workflow and attempt. Private verified receipts remain the authoritative
completion status; a GitHub success alone cannot prove a delivery.

Only a completed failed/canceled run with **no** claim or terminal result can offer Retry run.
The owner must explicitly select Retry and current action-specific gates and immutable approval
are rechecked. The worker re-reads the exact run attempt, refuses any existing private state,
wins one conditional retry lock, and calls GitHub's rerun endpoint for the same run ID. Unknown
responses and claimed, partially completed, or uncertain deliveries are not automatically retried.
Reconcile them manually from the private receipt and public target evidence first. A smoke request
can always be tested with a new independent UUID; it cannot reuse an approved delivery record.

### App icon artwork

The originals are the three app pairs in Portfolio's `source-assets/icons`.
The portfolio build creates web light/dark variants. Studio deliberately keeps
its selectors and app headings on each app's **light** original, even when the
system requests dark appearance. Authenticated icon endpoints retrieve the
canonical 264px light icon from the existing Portfolio origin with an exact
app allowlist, without forwarding credentials or redirects, and without using
the upstream cache. Normal Portfolio deployments therefore refresh Studio
artwork automatically; if the public origin fails, a bounded fixed-light 64px
embedded icon supplies the fallback. The embedded module is
generated by `npm run icons:studio` (Wrangler custom pre-build runs this at
deployment). For direct Worker API deployments, run that same command from
the repository root before bundling. `npm run icons` refreshes all committed
website and Studio derivatives from the same originals. New screenshot
marketing resource bundles use the separate explicit fixed-light staging
helper; old immutable review batches and current resource pins never change.

The Downloads menu reuses the three existing renderer device-symbol PNGs. The
owner copies the exact verified `Device Symbols/{iphone.gen3,iphone.duo,ipad.gen2}.png`
from the private resources ZIP into the private bucket at
`studio/ui/device-symbols/<name>.png`; no native capture or public asset upload
is needed. The authenticated `/icons/devices/` allowlist serves only those
three bounded PNGs, tinted by CSS masks in both appearances. Keep the source
symbol artwork and these copies outside public Git history.

### Review gallery

Each immutable batch displays five individual screenshots in their recorded
order, rather than two composite previews. The default is the unframed iPhone
website export in dark appearance. Website exports are iPhone-only; choose
light or dark, and Studio uses the smallest existing responsive size in the
gallery and the largest original export in the full-size viewer. App Store
exports use the selected iPhone, Duo or iPad gallery, with no invented device
or appearance variants. Images are loaded only for the selected gallery and
use the existing authenticated, manifest-scoped asset endpoint. A dialog
supports previous/next, keyboard arrows, swipe, Escape and backdrop dismissal.
Both original comparison JPEGs remain downloadable under the Comparisons group in Downloads. Gallery selectors reuse the same icon-row popup styling with radio selection, keyboard navigation, and outside dismissal; metadata,
stored assets, delivery confirmations and capture workflows are unchanged.

For iOS Add to Home Screen, both login and dashboard declare the same 180×180
opaque Apple touch icon derived from the Studio mark. The exact static PNG is
public on the configured HTTPS host, alongside the favicon; all account and
screenshot assets remain private. No service worker or private cache is added.

Studio popup surfaces share Portfolio’s Appearance styling: frosted background
(with an opaque reduced-transparency alternative), consistent shadows, row
spacing and icons, and leading reserved checkmarks on selection menus. Desktop
app filter tabs retain their distinct pill styling.

Mixed Duo galleries preserve folded and unfolded screenshot aspect ratios,
centering the images vertically in transparent slots, with all captions on the
same row. No cropping or changes to image data.

The All Apps filter uses a neutral rounded tile with four filled squares in the
desktop selector and mobile picker. Update and gallery dropdowns share a
universal 4px label-to-chevron spacing token. Downloads groups the four exports and two comparisons under
separate headings without changing their original files or URLs.

Mobile screenshot rows scroll to the inner card edges while retaining the normal
16px first/last tile inset and snap alignment. Desktop layout and the loading
skeleton remain unchanged.

Narrow gallery dropdowns show their current selection as the existing menu
icon and chevrons; wider layouts keep the text. Accessible names and full
menu labels remain unchanged.

The compact app filter follows the same pattern: selected app icon and chevron
in the trigger, full app names in the popup and accessible name. Desktop app
pills still show their names.

Batch panel headers use a subtle neutral raised band with rounded top corners,
matching the comparison panel treatment. It applies to incoming and completed batches only;
header and footer use 12px vertical padding while preserving the 40px app icons,
44px controls, and responsive horizontal insets. Preview imagery, status colors,
and workflow dialog styling are unchanged.
