'use client';
// GlassSurface — which glass the kit's components are made of. The look only: a component moves,
// answers the keyboard and is used in the same way on either.
//
//   <GlassButton surface="frosted">Save</GlassButton>                // this one
//   <GlassSurfaceProvider surface="frosted">…</GlassSurfaceProvider> // everything inside
//
// `hybrid` is what the components are made of when nobody says (DEFAULT_SURFACE). One that is given
// a `tint`, `blur` or `optics` is `liquid` then: those are that glass's.
//
// `liquid` is the kit's own glass: clear, bent deep at the rim, lit from the side.
// `frosted` is a soft, milky glass: what lies behind is blurred, its tones are drawn towards
// white (black on a dark page), and the light comes from straight above.
// `hybrid` is `frosted` with a brighter light on its rim, which comes from the side the pointer is
// on; what is behind it is blurred as `frosted` blurs it, to the very edge. On a dark page it is darker.
// The lens that moves over Tabs is the clear glass of `liquid`, that of Tab Bar is `frosted`'s
// (its `lens` says otherwise), and on a dark page the light on the glass is that of `liquid`, and a Card is its Card, line and all.
//
// A Card can also be `clear`: no frost and no tone at all, only the bend, a split of the colours
// at the rim, and the light. It is the other material of the same source, and what a Card may be
// told about either is a GlassLook.
//
// `frosted` is the regular material of moerat's Liquid Glass (https://github.com/unzoid/liquid-glass,
// `core/material.ts` and its shaders at 918891d): the numbers below are its own, taken as they
// stand, and so is the way the engine draws them (`faceGlass` in engine.ts). It builds on
// ktiays's UiUi and IPR. Do not tune them casually. Its notice:
//
//   MIT License
//   Copyright (c) 2026 Glass HQ
//   Copyright (c) 2026 unzoid
//   Copyright (c) 2026 ktiays (UiUi)
//   Copyright (c) 2025-2026 ktiays (IPR)
//   Copyright (c) 2024-Present ktiays (Respring)
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//   and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//   Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or
//   substantial portions of the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
//   BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
//   NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
//   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
//   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import { clamp, lerp } from './engine.mjs';
export const FROSTED = {
    frost: 10,
    light: { gamma: 1.4, lift: 128 / 255, gain: 0.55, curve: 0.06, saturation: 1.2, shine: 0.198, sheen: 0.099, hairline: 0.38, hairlineCap: 0.3 },
    dark: { gamma: 0.8, lift: 30 / 255, gain: 0.83, curve: 0.405, saturation: 1.3, shine: 0.275, sheen: 0.0825, hairline: 0.46, hairlineCap: 0 },
    /** The drop shadow: how far down, its deviation and its strength, under a control, a panel and glass that floats. */
    shadow: {
        control: { y: 7, sigma: 2.2, alpha: 0.012 },
        panel: { y: 8, sigma: 12, alpha: 0.06 },
        floating: { y: 8, sigma: 24, alpha: 0.12 },
        floatingDark: { y: 8, sigma: 24, alpha: 0.18 },
    },
};
/** `clear`, where it is not `frosted`: how wide its bend is (a share of the shorter side), how far it pulls at most, how far the colours part, and its light. */
export const CLEAR = { bezel: 0.36, pull: 1.3, split: 0.22, light: { shine: 0.165, sheen: 0.099, hairline: 0.34, hairlineCap: 0.3 }, dark: { shine: 0.22, sheen: 0.0825, hairline: 0.34, hairlineCap: 0 } };
/** The labels a strong colour calls for, whatever is behind it: light ones on a dark or vivid colour, dark ones on a pale one; null for a faint colour, or one between the two. */
export function labelsOn(color, alpha) {
    if (alpha < 0.45)
        return null;
    const luma = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
    return luma < 0.52 ? 'light' : luma > 0.78 ? 'dark' : null;
}
/** The frame of a frosted Card, for glass with a look of its own (a Dialog, the list that opens out of a Select): the light on its rim and the line outside it. */
export function frameOf(dark, body = 1) {
    const { shine, sheen, hairline, hairlineCap } = dark ? FROSTED.dark : FROSTED.light;
    return { shine, sheen, hairline, hairlineCap, body };
}
/** `hybrid`, over `frosted`: how much its light follows the pointer, and how much brighter that light is. On a dark page its body stays darker over bright colour, so that white text reads there (4.5:1). */
export const HYBRID = { follow: 1, shine: 1.5, dark: { gain: 0.62, curve: 0.34 } };
/** The face of glass this large. `amount`: GlassLook.amount, on `frosted`. `floating`: it stands off the page (a tab bar), and casts the deeper shadow. */
export function faceOf(surface, width, height, dark, floating = false, amount = 0.5) {
    const tone = dark ? FROSTED.dark : FROSTED.light;
    const shorter = Math.max(1, Math.min(width, height));
    const panel = clamp((shorter - 64) / 96);
    const { control, panel: wide, floating: high, floatingDark } = FROSTED.shadow;
    const hybrid = surface === 'hybrid';
    const bare = surface === 'clear';
    // More or less of the material than it has as it is: its frost, its lift on a light page, its range and its saturation.
    const more = surface === 'frosted' ? clamp(amount) - 0.5 : 0;
    const range = 1 - (dark ? 0.3 : 0.5) * more;
    const made = !more ? tone : { ...tone, lift: dark ? tone.lift : clamp(tone.lift * (1 + 0.5 * more)), gain: tone.gain * range, curve: tone.curve * range, saturation: tone.saturation * (1 - 0.4 * more) };
    return {
        ...made,
        ...(more ? { frost: FROSTED.frost * (1 + 0.8 * more) } : undefined),
        ...(bare ? { frost: 0, lift: 0, gain: 1, curve: 0, saturation: 1, split: CLEAR.split } : undefined),
        ...(hybrid && dark ? HYBRID.dark : undefined),
        shine: tone.shine * (hybrid ? HYBRID.shine : 1),
        ...(bare ? (dark ? CLEAR.dark : CLEAR.light) : undefined),
        dark,
        follow: hybrid && !dark ? HYBRID.follow : undefined,
        // On a dark page the light is the kit's own, and the face draws no line around itself.
        ...(hybrid && dark ? { kitLight: 0.6, hairline: 0 } : undefined),
        bezel: Math.min(20, shorter * (bare ? CLEAR.bezel : 0.25)),
        pull: Math.min(bare ? CLEAR.pull : 1, 120 / shorter),
        shadow: floating
            ? dark
                ? floatingDark
                : high
            : { y: lerp(control.y, wide.y, panel), sigma: lerp(control.sigma, wide.sigma, panel), alpha: lerp(control.alpha, wide.alpha, panel) },
    };
}
