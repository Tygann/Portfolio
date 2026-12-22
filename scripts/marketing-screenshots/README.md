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
    icons/{homestead,iwatch,renfo}.png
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
