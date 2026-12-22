# Screenshot Studio | private review hub

A separate Cloudflare Worker in Portfolio (no production Astro routes change). Native app capture code stays in each app. The existing private marketing R2 bucket stores completed exports under an isolated studio prefix; no public buckets or signed preview URLs. The existing scoped writer can upload review batches; the reader used by Xcode Cloud remains read-only. Only final marketing exports, no raw native evidence, fixtures, user records, credentials, or keys are copied into studio batches.

## Deployment gate

1. Register a dedicated GitHub OAuth app with the exact callback `https://screenshots.tylerkeegan.com/oauth/callback`. Do not request repository, organization, email, or other scopes. Verify the numeric owner account ID independently. No Cloudflare Zero Trust enrollment is required.
2. Deploy only this directory's Worker and R2 binding. Set GitHub client ID and verified numeric owner ID in deployment settings; store client secret and independent cryptographically random 32-byte hex session key only as Worker secrets. The code requires exact host, PKCE, state, empty OAuth scope, owner identity and expiring HttpOnly signed session cookies; it discards all GitHub access tokens. Missing configuration fails closed. Keep workers.dev and preview URLs disabled. Attach the exact custom domain only after the configuration is verified. Verify anonymous homepage shows login, API and asset reads reject anonymous requests, then verify a real authenticated owner session on both desktop and mobile.
3. Import the three exact approved final review directories with `review_batch.py`, then upload each with the pinned manifest SHA. The manifest is the final commit marker; partially uploaded batches cannot appear. Future native-capture workflows use the same importer and writer. Never upload private capture archives via a public Git commit.
An owner-only Import batch button also accepts a completed canonical uncompressed review ZIP, validates each SHA-256 independently and commits the manifest only after every file has been verified. It is a bootstrap/recovery path, not a replacement for the approved permanent writer.
4. The UI's owner-confirmed approval is bound to immutable manifest SHA; delivery buttons separately queue website or App Store requests. `review_handoff.py` reads and validates the request+approval and extracts just the necessary delivery files. Runner must consume requests only with the appropriate action, serialize/inhibit duplicate execution, update status only after verification, and keep live submission/build/release out. The website adapter prepares a clean checked branch; publication is a distinct runner step. The App Store adapter does not support submission, release or changing builds. Until runner enrollment is verified, queued means saved request, **not** a successful dispatch or delivery.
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
