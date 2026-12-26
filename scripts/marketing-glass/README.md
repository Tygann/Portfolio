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
public dark faces use the upstream sheen parameter at .36 to retain their
real highlights when CSS rasterization samples the specular rim at DPR1;
light faces and label-safe center pixels are unchanged.
MIT license and frosted notice accompany the shipped output.

Only site action pills, professional links and the detached app navigation
header are decorated. Original semantic colors, dimensions, hit areas and
interaction/focus behavior remain. CSS nine-slices preserve the corners;
no runtime WebGL, animation loop, DOM sampling, or dependency. Reduced
transparency, greater contrast, no JS and failed asset decoding retain the
original CSS surface. The already-allowed /icons/ route serves versioned
synthetic assets without routing or security changes.

Primary labels and icons use white in both appearances. The genuine dark
tints are deeper versions of each semantic hue, and the CSS fallback uses
contrast-safe deeper theme tokens rather than recoloring neutral controls.
