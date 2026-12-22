# Screenshot Studio | private review hub

A separate Cloudflare Worker in Portfolio (no production Astro routes change). Native app capture code stays in each app. The existing private marketing R2 bucket stores completed exports under an isolated studio prefix; no public buckets or signed preview URLs. The existing scoped writer can upload review batches; the reader used by Xcode Cloud remains read-only. Only final marketing exports, no raw native evidence, fixtures, user records, credentials, or keys are copied into studio batches.

## Deployment gate

1. Configure Cloudflare Access at the exact custom hostname, with only the verified owner's email on an Allow policy. No bypass/service-token rules for the UI; no wildcard route. Configure the Worker only after Access is in place.
2. Use this directory's reviewed Worker code, R2 binding and config. Supply real Access AUD and owner email in deployment settings (never in source), verify Cloudflare's trusted `ctx.access` identity is present and AUD matches. The code fails closed if either setting is absent. Keep workers.dev and preview URLs disabled. After the Access policy is verified, attach exact custom domain screenshots.tylerkeegan.com. Verify anonymous homepage, API and asset requests cannot access any content. Verify authenticated owner session on desktop and mobile.
3. Import the three exact approved final review directories with `review_batch.py`, then upload each with the pinned manifest SHA. The manifest is the final commit marker; partially uploaded batches cannot appear. Future native-capture workflows use the same importer and writer. Never upload private capture archives via a public Git commit.
4. The UI's owner-confirmed approval is bound to immutable manifest SHA; delivery buttons separately queue website or App Store requests. `review_handoff.py` reads and validates the request+approval and extracts just the necessary delivery files. Runner must consume requests only with the appropriate action, serialize/inhibit duplicate execution, update status only after verification, and keep live submission/build/release out. The website adapter prepares a clean checked branch; publication is a distinct runner step. The App Store adapter does not support submission, release or changing builds. Until runner enrollment is verified, queued means saved request, **not** a successful dispatch or delivery.
5. Verify capture, website delivery plan, App Store read-only plan, and status reporting before treating the studio as operational. Do not use production publication as a test.

## Test

```
node --test cloudflare/screenshot-studio/worker.test.mjs
cd scripts/marketing-screenshots
python -m unittest discover -s tests -p 'test_review_*.py'
python -m unittest discover -s tests -p 'test_website_delivery.py'
python -m unittest discover -s tests -p 'test_appstore_delivery.py'
```

Deployment configuration includes no secrets and deliberately has placeholder identity fields. Do not enable public routes before verifying deny-by-default protection.
