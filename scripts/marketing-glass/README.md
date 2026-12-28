# Portfolio / marketing material v1

Genuine offline shader-generated lossless WebP faces, sharing the pinned MIT
Liquid Glass UI engine, frosted profile and padding used by Screenshot Studio.
The exact upstream source hashes are verified by the generator and recorded
with the geometry, source palettes, output and decoded-pixel hashes in
`manifest.json`. No user imagery, content pixels, or network sources are
sampled. Render uses only the fixed synthetic plate and authentic engine.

Run `node scripts/marketing-glass/generate.mjs` locally with the pinned browser
and Node 24+; the recipe generates a temporary output directory, never
overwrites reviewed assets. The existing Studio engine/face files are shared
by reference at development time only; no Studio code is served publicly.
Review lossless images and manifest together before promotion. For a
primary-only correction use `--primary-only`, preserving all other reviewed
assets and manifest entries byte-for-byte. Primary faces use the original
shader’s explicit tint parameter, with the current theme tone and fixed
neutral synthetic field, rather than an inverse-tone colored backdrop. The
public primary faces use the upstream sheen parameter at .36 in both
appearances to retain genuine directional highlights when CSS rasterization
samples the specular rim at DPR1. The v5 translucent primary recipe deepens the existing semantic pigment in the actual offline shader (not a CSS-darkened rim). A single 70% light / 74% dark optical face over a transparent native blurred backdrop transmits 30% / 26% real backdrop color; the dark pigment is calibrated richer to preserve accent identity, with no additional dark solid layer. White labels remain contrast safe over worst-case white backgrounds, including engines that ignore backdrop brightness.
The light circle uses a separate, slightly cooler/darker owned neutral plate and upstream .46 directional sheen; use `--circle-only` for a bounded neutral correction.
Fully round 56px floating header geometry uses a 28px radius and 26/28px slices.
MIT license and frosted notice accompany the shipped output.

Only site action pills, professional links, header Appearance controls and the
detached app navigation header are decorated. Portfolio Contact and Appearance
share a 40px visual face inside a 44px accessible target; app header controls
retain their 44px faces. Original interaction/focus behavior remains. CSS nine-slices preserve the corners;
no runtime WebGL, animation loop, DOM sampling, or dependency. Reduced
transparency, greater contrast, no JS and failed asset decoding retain the
original CSS surface. The already-allowed /icons/ route serves versioned
synthetic assets without routing or security changes.

Primary labels and icons use white in both appearances. The genuine dark
tints are richer versions of each semantic hue, and the CSS fallback uses
contrast-safe deeper theme tokens rather than recoloring neutral controls.
