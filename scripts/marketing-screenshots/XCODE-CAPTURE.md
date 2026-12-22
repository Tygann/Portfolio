# Hosted capture (disabled pending verified configuration)

This source-only integration splits a fresh capture request into Linux Apple dispatch/polling, short hosted macOS extraction, and Linux rendering/private review creation. It uses the existing Portfolio and iOS app repositories, Apple Xcode Cloud workflows and permanent scoped R2 writer. The Mac job does not build apps or boot simulators: it only uses Xcode's `xcresulttool` on Apple-hosted result bundles. The user Mac is not needed. No public GitHub Actions artifacts or new repositories/keys are created by the code. Nothing submits a build, selects a build, archives, distributes or publishes websites. App Store/website actions remain separate.

## Required verified configuration (do not turn on before checking)

Set protected environment variables only after read-only Apple verification and the first controlled test:

- `ASC_CAPTURE_KEY_ID`, `ASC_CAPTURE_ISSUER_ID`, `ASC_CAPTURE_PRIVATE_KEY`: existing authorized Developer-role Apple API credential for reading/starting Xcode Cloud. Do NOT reuse the Marketing credential, which is for App Store staging. Apple [role permissions](https://developer.apple.com/help/app-store-connect/reference/account-management/role-permissions/) and [Xcode Cloud](https://developer.apple.com/xcode-cloud/get-started/) explain roles; verify that the actual key can read the exact workflows before enabling.
- `ASC_CAPTURE_CONFIG`: JSON allowlist (schema below). Workflow fingerprint covers the complete returned Apple attributes and related repository/product/Xcode/macOS resource IDs, as hashed by `workflow_snapshot`; inspect workflow UI as well, because the public CI API does not document exposing post-actions or private environment bindings. Each workflow must be a single required iOS Simulator test action, no automatic start, no archive, distribution or post-actions. Check the selected role, scheme, test runner parameters, exact native device, iOS 27.3 and private fixture settings. Never guess a fingerprint.
- `ASC_CAPTURE_XCODE_VERSION`, `ASC_CAPTURE_DEVELOPER_DIR`: exact hosted macOS runner's Xcode version line (e.g. `Xcode <verified version>`) and actual installed Developer directory capable of opening 27.3 result bundles. Inspect hosted runner availability, not a guessed label. The workflow requires these values and validates the installed tool before any extraction. Linux is used for polling and rendering to conserve expensive macOS queue/minutes.
- `resourceSha256` inside config names a privately stored ZIP object at `studio/resources/<SHA256>.zip`. Build once from already approved cache: `InterVariable.ttf`, three device symbols under `Device Symbols/`, per-device bezel PNG + fingerprinted JSON under `bezels/`, per-app icon PNGs in `icons/`. No account data, captures or secrets. Verified private resource object from approved cache: `c1c3b160c4da8dbf7083592e1a21b8bd1e80ea6ec812138c2db7d8f165cf7b66`, 15 entries, 2,550,315 bytes; all stored bytes matched. Linux verifies ZIP digest and each official bezel digest, and pins Pillow 11.3.0 plus validated rendering library versions. The GHA renderer runtime must still pass the existing parity check.
- `artifactHosts`: explicit exact Apple signed-download hostnames observed in authenticated read-only artifact lookup (not URLs, secrets, URLs with query strings, wildcard hosts or redirects). Apple API's [artifact info endpoint](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-ciartifacts-_id_) returns the signed URL and file size. A changed hostname/redirect is a blocker until inspected, not a reason to broaden trust.
- `ASC_CAPTURE_ENABLED=true` only after all of these are configured and the exact owner-authorized test is ready. Default is disabled. The guarded workflow is source-only until setup.

Config structure (illustrative field names; **not** a working configuration):

```json
{
  "schemaVersion": 1,
  "resourceSha256": "<64-hex checked private resources zip>",
  "artifactHosts": ["<exact observed host>"],
  "apps": {
    "iwatch": [
      {"role":"iphone","appearance":"both","workflowId":"86a99685-bb26-4785-99d8-70fd864f8287",
       "productId":"591B1BB7-A9BA-4254-B950-065D4D7BB10C","branch":"arc/iwatch-native-matrix",
       "sha":"20ee26419f37cb1d0edf1a91d00d4fb6d487c091","scheme":"<actual test scheme>",
       "workflowFingerprint":"<full current SHA256>"}
    ]
  }
}
```

Use one fixed test-only workflow per role/appearance. Existing evidence from Dec 22, 2026:

| App | role/appearance | previously verified workflow IDs / evidence |
|---|---|---|
| iWatch | iPhone, iPad, Duo outer, Duo inner; iPhone emits both appearances, other roles dark | iPhone `86a99685-bb26-4785-99d8-70fd864f8287`, iPad `3faac9ff-07fb-42c7-a96e-f71f10c27034`, Duo outer `49cd8b30-fd42-48f2-86e7-fee025eeaed8`, Duo inner `cae3d8d1-9f2f-495a-958b-d0a9835bf48e`; product `591B1BB7-A9BA-4254-B950-065D4D7BB10C`; reader-only SHA above proven on phone build 184. Verify all current settings and branch head read-only. |
| Homestead | iPhone both; iPad, outer, inner dark | Previously succeeded Apple builds 157/158/160/161, but exact workflow UUIDs/branch head and final native-avatar source commit must be verified. Do not infer IDs from build numbers. |
| Renfo | iPhone dark + light separately; iPad, outer, inner dark | Previous proof workflow `9b7e9fdd-e7a8-472c-88cf-34c071f7eb0e`, product `2EE0D06C-BC28-4224-809B-7F0F7EC6BEC0`, branch `arc/renfo-marketing-capture` commit `8ea18d4b5a9ed440da39d86105fa7e00b629ebff` proven reader on iPhone 157. It was reused with different destination/appearance settings; unattended capture needs five distinct fixed role/appearance workflows or separately verified app-owned combined capture workflow adaptation. Each row also requires pinned `fixtureSha256`. |

No new permanent keys are needed; configuring missing workflow definitions requires owner's existing scope and root verification, not this source-only adapter. The adapter rejects missing/duplicate roles, multiple rows targeting the same workflow (avoids editing live configuration between dispatches), mismatched source branch or SHA, workflow fingerprint changes, ambiguous Apple result actions, unsuccessful runs and any App Store build association.

## Exact native evidence contract

Apple's [start API](https://developer.apple.com/documentation/appstoreconnectapi/post-v1-cibuildruns) uses workflow and branch relationships. The branch head is independently verified by Git; Apple sourceCommit must also match before import. Re-read exact workflow/product/source branch/commit/run, require completion SUCCEEDED and sole required TEST action, no associated distributed build, fetch exactly one `RESULT_BUNDLE` using Apple's [artifact API](https://developer.apple.com/documentation/appstoreconnectapi/artifacts). Never use a logs/archive/other job artifact. No signed URL in public logs or journals.

macOS extracts the exact artifact into an owner-only temp directory with path/size/symlink checks. It fetches the exact public app commit and invokes the app's already-tested exporter:
- iWatch `scripts/marketing/full_ipad_result.py`, `testCaptureFullCloudProfile()`, attachment destination attestation + source hash/build number; exact model, posture and runtime.
- Homestead `ci_scripts/marketing_capture.py export`, `MarketingCaptureTests/testCaptureFictionalListing`, cloud UUID, exact profile and appearance; final chosen commit should include avatar fix and capture adapter.
- Renfo `ios/scripts/marketing-capture/evidence.py`, `testPrivateMarketingCapture()`, exact Apple action ID and pinned fixture checksum; dark/light phone merged after checking common provenance.

Normalize each app-owned `capture.json` to Portfolio's schema: app, device, posture, orientation, exact native pixels, source kind `xcode-cloud-native`, successful result, Apple run/action/artifact ID, SHA256 and bytes for every expected scene. The native manifest is committed privately only after all files have verified checksums. Five scenes per gallery using the shared renderer's mixed Duo role allocation; phone must have both appearances. No image resizing substitutes for native capture. Dark Welcome may legitimately display the same artwork in system Light Mode but still uses the native light screenshot.

## Runner and recovery

The existing owner-authenticated request is claimed once by GitHub run ID. Separate Linux stage reads the entire matrix and only starts it if explicit `execute` and all pins match. Each Apple start ID is saved immediately to immutable private journal, not Github artifact storage. The Mac job runs only after Linux verifies completion, imports and sends native images to private R2 (strict paths, immutable/readback verified); then Linux reads the verified native manifest and files, pins resources, runs `studio.py`, packages `package_review.py`, uploads via `review_batch.py`. Final review manifest is the object commit marker. Only then finish request complete. No delivery actions automatically triggered.

A timeout or partial/ambiguous dispatch is never silently restarted; a same-run retry can poll a **complete** existing dispatch journal. Partial journal requires reconciling Apple run IDs first. Raw Apple artifacts are temporary/private, never a public GitHub artifact. Existing review batches remain intact if a capture fails. This is not an authorization to enable workflows or run Apple tests. Offline tests cover workflow/repository/branch guards, no archive or release API, run/commit proof, resumable no-duplicate dispatch, safe extraction, exact private transfer and rejection of tamper. Live configuration, Apple credential, private resource ZIP, hosted runtime, actual artifact download hostname/ZIP structure, and end-to-end cloud build/import/render remain to be verified.

```sh
PYTHONPATH=scripts/marketing-screenshots python -m unittest discover -s scripts/marketing-screenshots/tests -p 'test_*capture*.py' -v
```
