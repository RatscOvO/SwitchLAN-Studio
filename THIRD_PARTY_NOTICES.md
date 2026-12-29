# Third-party notices — SwitchLAN Studio Core 1.0 Beta

## Liquid Glass Web

- Repository: https://github.com/xiaofangstudio/liquid-glass-web
- Project describes its code as licensed under the MIT License.
- The readme credits the underlying liquid refraction engine to Shu Ding:
  https://github.com/shuding/liquid-glass (MIT, © Shu Ding).

SwitchLAN `js/liquid-fusion.js` adapts the SDF texture displacement approach,
normalization and SVG displacement-filter construction of the above reference,
and adds custom controls, event handling, clipping, fallbacks and UI styles for
this Windows administration application. No original external script is fetched
at runtime. The CSS (`assets/style.css`) applies glass only to decorative or
navigation elements; permission/credential content is deliberately not distorted.

MIT license reference: https://opensource.org/license/mit

This software is not affiliated with Apple, GitHub, or the upstream authors.

## Core 1.4.4 — Liquid Radar

The Radar optical layer reuses the already-present `sl-liquid-refract` SVG
displacement filter from `js/liquid-fusion.js`. Its SDF mapping approach was
adapted from `xiaofangstudio/liquid-glass-web` as described above. No additional
upstream JavaScript or remote runtime asset was introduced in 1.4.4.
The decorative refraction layer is composited **behind** the real SVG plotted
data so axes, markers, text, and chart readings are never displaced.


## Core 1.9.1 — University of Iowa Musical Instrument Samples

The airport and minimal chimes use edited and retuned notes from two recordings
in the University of Iowa Electronic Music Studios collection created by
Lawrence Fritts. Andrew Thierauf performed both recordings, with Daniel Frantz
and Will Huff credited as technicians. The University makes the recordings
available for unrestricted project use. The release includes rendered chimes.

- Collection and usage statement — https://theremin.music.uiowa.edu/mis.html
- `Vibraphone.sustain.mf.C4B4.aif` — https://theremin.music.uiowa.edu/Misvibraphone.html
- `Marimba.yarn.mf.C4B4.aif` — https://theremin.music.uiowa.edu/Mismarimba.html
