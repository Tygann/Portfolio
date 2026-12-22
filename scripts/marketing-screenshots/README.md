# Private screenshot studio

Portfolio owns the shared screenshot **renderer**, not native capture or release. Each app's own native tests produce simulator screenshots and a small capture manifest. This tool generates private App Store PNGs, unframed website WebPs and a JPEG comparison. Every full gallery in an app contains the same five unique screens; the device-specific layouts and aspect ratios remain native. The default comparison aligns the five columns in iPhone order.

This command is separate from the Astro build, site deployment and GitHub checks. It never uploads, publishes, starts a cloud build or signs in. No app assets, Apple bezel artwork, app screenshots, private fixture data, credentials or preview outputs belong in this repo. Do not use `public/`, `src/`, `dist/`, a Git checkout, or an artifact-upload directory as a workspace. Cloud hosting permissions and native Apple-hosted capture require separate verification.

## Local private inputs

On macOS or Linux, provision Python 3.9+ with the pinned Pillow wheels. For deterministic output the tool checks FreeType 2.13.3, WebP 1.5.0, libjpeg-turbo 3.1.1 and zlib-ng 2.2.4. Keep Inter and the device glyph bitmaps in the owner's approved external cache; use authorized Apple product artwork and exact sidecar fingerprints there. This project neither ships those assets nor accepts any license on the owner's behalf.

Use an owner-only directory (mode 0700) outside all Git checkouts:

```text
private-workspace/
  resources/
    InterVariable.ttf
    Device Symbols/{iphone.gen3,iphone.duo,ipad.gen2}.png
    icons/{homestead,iwatch,renfo}.png  # fixed light originals, never theme-dependent
    bezels/{iphone,duo-outer,duo-inner,ipad}.json
    bezels/<owner-approved devices' PNG artwork>
  captures/<app>/<device>/
    capture.json
    dark/<scene>.png
    light/<scene>.png       # optional complete appearance
  output/<new-draft-name>/  # written by the tool
```

The bezel sidecar contains its Apple download source, image raster size, exact native screen opening box, and owner-verified SHA-256. The renderer rejects missing or mismatched files and does not resize a capture to fit a different device.

## Capture manifest v1

Each device folder includes `capture.json` with `schemaVersion: 1`, public app display name, and `dimensions: [width, height]`. The `build` object gives the tested app commit (`baseSHA`, full 40-character hexadecimal Git identifier), exact device name, profile, `orientation`, `posture` (`open`/`closed` for Duo, otherwise null), `osVersion`, and `osBuild`. `files` maps each captured `dark/<scene>.png` or `light/<scene>.png` to its exact `bytes` and `sha256`. Capture recipes can place additional non-sensitive provenance in their *private* manifest.

In `source`, set `kind` to `mac-native` or `xcode-cloud-native`, `result` to `passed`, and `evidence` to the successful native test-result identifier. Xcode Cloud additionally requires its Apple `runID` value. The validator checks this contract and each file; it does not itself contact Apple or establish that a new build actually ran. When importing an already approved legacy set, adapt its metadata outside Git only after rechecking the original capture evidence and file bytes. No migration changes the original image.

After dependencies are available in the environment:

```sh
cd scripts/marketing-screenshots
uv run --offline --with-requirements requirements.txt python -B studio.py \
  --workspace "$HOME/marketing-studio-private" --app homestead --name review-01
PYTHONPATH=. uv run --offline --with-requirements requirements.txt python -B \
  -m unittest discover -s tests
```

Review the resulting private output before choosing anything to publish. App Store uploads and website asset promotion are separate actions, not options on this command.

## Versioned private fixture transport

For native cloud capture, the approved app fixture archives live in a private
R2 bucket, `marketing-fixtures`. Homestead's fictional fixture is bundled
with its test code and does not require object storage. The iWatch and Renfo
capture-only workflows get a bucket-only, redacted reader credential and an
explicit SHA-256 pin. They fetch `approved/<app>/<sha256>.<extension>` and
reject a changed digest, archive layout, or unexpected host. Re-running an
approved batch does not require a new token or a presigned URL.

The separate writer command uploads only a previously validated fixture
archive. In an approved secure automation context, provide the bucket-only
writer as `MARKETING_R2_WRITER_ACCESS_KEY_ID` and
`MARKETING_R2_WRITER_SECRET_ACCESS_KEY`, never in arguments, source control
or logs. The uploader checks the pinned digest before sending and verifies the
downloaded result after writing:

```sh
python3 fixture_transport.py renfo /private/path/fixture.zip <approved-sha256>
```

A new fixture is a new digest and key; update the Apple workflow pin only
after its read-back matches. Keep active approved objects; any temporary
batch objects should use a separate prefix before applying an expiry rule.
No writer credential is needed on Apple or in a public site build. This
command is separate from rendering and never publishes.

## Website delivery from a reviewed batch

The studio archive manifest contains one app, a content-addressed `batchId`,
a timezone-aware `createdAt`, and files with `path`, `sha256`, `bytes` and
`kind`. Entries with `kind: website-replacement` must include exactly the
existing paired site files under `Website/Portfolio replacements/<app>/screens/`.
Renfo's Festival Badge files are retained, not replaced with Festival Card.
The CLI checks each file before preparing a delivery and does not touch the
responsive-only exports, comparison sheet, zip, or native evidence.

Run on a clean, isolated Portfolio checkout with its dependencies and browsers
installed. By default this produces a read-only plan:

```sh
python scripts/marketing-screenshots/website_delivery.py \
  --batch-dir /private/review/app --manifest /private/review/app/manifest.json \
  --repo /path/to/isolated/Portfolio
```

When the owner explicitly approves website delivery of that immutable manifest,
repeat the command with `--apply --approved-manifest-sha256 <approved-hash>`.
For the approved iWatch Severance screenshot batch only, also pass
`--iwatch-episode-title Severance` to keep its accessibility text accurate.
Apply copies only allowed paths, runs the existing build, routing, metadata and
visual checks, and restores original tracked files if checks fail. A separate,
explicitly approved publish operation can then commit and deploy the verified
changes; this command cannot publish, submit, or release an app.

## Private review batch

The completed final review directory (one app at a time) is the export contract.
Use `review_batch.py APP /private/Final\\ Review/APP --created-at <UTC ISO timestamp> --manifest-out /private/APP-manifest.json`
to validate dimensions, paths, counts, and checksums and identify the exact batch.
With a scoped writer, use the same arguments plus `--upload --expected-manifest-sha256 <printed SHA>`.
Upload verifies every stored object, and commits the manifest last. The private
studio and both delivery adapters use that exact digest, never an unpinned latest pointer.
See `cloudflare/screenshot-studio/README.md` and `APPSTORE-DELIVERY.md`.

For a new capture-and-render run, package the verified private output from
`studio.py` with `package_review.py APP <private-render-output> <new-private-review-dir> --font <private-Inter-font> --created-at <UTC timestamp>`.
It uses the shared per-app scene/order and Duo posture profiles, requires all
fifteen Store cards and thirty genuine light/dark responsive website images,
and preserves the distinct Renfo website Badge by not replacing its asset.
The package is then validated/uploaded with `review_batch.py` as above.

For a newly reviewed resource bundle, stage the current fixed light originals with
`npm run icons -- --marketing-dir /private/new-icons` from Portfolio root.
The command requires a fresh directory and copies only the exact *-light.png icon
exports, naming them for the renderer's existing fixed-icon contract. Review and
checksum the new complete bundle before updating its resource pin. It never
changes active resource bundles or recalculates existing batches.
