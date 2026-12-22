# App Store draft screenshot delivery

Uses Apple's [App Asset Library migration](https://developer.apple.com/documentation/appstoreconnectapi/migrating-to-the-app-asset-library) rather than deprecated screenshot sets. Reference catalog is read at runtime so a Duo display group must match both approved native image dimensions and not overlap either other target. Uses Apple's [asset upload](https://developer.apple.com/documentation/appstoreconnectapi/uploading-and-managing-image-assets), [reference data](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-appassetlibraryrefdata), and [placement ordering](https://developer.apple.com/documentation/appstoreconnectapi/placing-assets-on-your-app-store-surfaces) interfaces.

## Invoke
From a trusted private batch download root and manifest, use the immutable SHA-256 and batch ID from the authenticated studio review record. The CLI verifies all fifteen store PNG files (paths, bytes, SHA-256, exact dimensions, and order), without loading any website files.

```sh
python scripts/marketing-screenshots/appstore_delivery.py \
  --root "$PRIVATE_BATCH" --manifest "$PRIVATE_BATCH/manifest.json" \
  --manifest-sha "$APPROVED_SHA" --batch-id "$BATCH_ID" --app iwatch
```

Replace the last parameter with `iwatch`, `renfo` or `homestead`. For a live **read-only plan**, include `--app-id` (numeric App Store Connect app identifier), `--bundle-id` (trusted app configuration, independently verify identity), and `--locale en-US` or the specifically approved locale. Inject an ephemeral Apple API JWT via `ASC_JWT` from the protected runner; never place credentials in repository or request JSON. Live staging additionally requires `--apply --approved-manifest-sha "$APPROVED_SHA"` from an authenticated explicit delivery request. Supplying this flag isn't itself authentication; the runner must enforce the approval.

When no editable version exists, the adapter only allows creating a draft if the caller supplies `--new-version X.Y.Z` explicitly and every existing iOS version is distributed. Otherwise it stops. Existing editable versions are preferred. Missing locale, unexpected API state, catalog ambiguity, processing failure, or insufficient placement capacity is a blocker, not a reason to guess or delete existing assets. Other locales are not touched. No binaries are uploaded or assigned; no review submission or release endpoints are implemented.

The adapter uploads/processes all new assets first, validates spec and dimensions, creates all new placements before deleting superseded placements, and verifies order. Existing assets themselves are never deleted. If capacity cannot accommodate five new placements alongside old ones, it stops before deleting anything. Partial placement failure leaves old placements and new library assets intact; inspect before resuming. A failed deletion or ordering request may leave a partial draft, not a released app. This is source/offline-tested, not live-verified; run a read-only plan against each app's actual account before enabling staging and verify the signed upload host and response fields. Do not silently fall back to deprecated devices or public listing mutations.

Run tests: `PYTHONPATH=scripts/marketing-screenshots python -m unittest discover -s scripts/marketing-screenshots/tests -p test_appstore_delivery.py -v`.
