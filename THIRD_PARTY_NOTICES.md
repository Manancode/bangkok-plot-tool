# Third-party notices

This file lists the third-party code and data used by the Bangkok zone ย.5 plot tool.
Own code in this repository is MIT licensed. See LICENSE.

## Clipper2 (upstream)

Clipper2 is used for polygon clipping and offsetting in the envelope kernel.
Upstream project: https://github.com/AngusJohnson/Clipper2
License text fetched from https://raw.githubusercontent.com/AngusJohnson/Clipper2/main/LICENSE
and shipped verbatim in this repository as CLIPPER_BSL_LICENSE.txt.
License: Boost Software License 1.0 (BSL-1.0).
Copyright notice in the upstream source headers: Copyright Angus Johnson 2010-2025,
with the license at https://www.boost.org/LICENSE_1_0.txt

## clipper2-wasm (WebAssembly port wrapper, vendored build)

The vendored files src/vendor/clipper2z.js and src/vendor/clipper2z.wasm are the
ES build files from npm package clipper2-wasm version 0.4.0.
Package page: https://www.npmjs.com/package/clipper2-wasm/v/0.4.0
Package manifest fetched from https://cdn.jsdelivr.net/npm/clipper2-wasm@0.4.0/package.json
reports license BSL-1.0, author Erik Sombroek, repository https://github.com/ErikSom/Clipper2-WASM
The same BSL-1.0 text applies. See CLIPPER_BSL_LICENSE.txt.

## Mapbox GL Draw 1.5.0

Used to draw and finish plot polygons on the map.
Package page: https://www.npmjs.com/package/@mapbox/mapbox-gl-draw/v/1.5.0
Package manifest fetched from https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-draw@1.5.0/package.json
reports license ISC. Files used: dist/mapbox-gl-draw.js and dist/mapbox-gl-draw.css
from https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-draw@1.5.0/dist/mapbox-gl-draw.js
and https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-draw@1.5.0/dist/mapbox-gl-draw.css

ISC License text fetched from https://cdn.jsdelivr.net/npm/@mapbox/mapbox-gl-draw@1.5.0/LICENSE

Copyright (c) Mapbox

All rights reserved.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE
OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE SOFTWARE OR
THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Lucide icons

Toolbar icons are inline SVG path copies from npm package lucide-static version 1.90.0.
Package manifest fetched from https://cdn.jsdelivr.net/npm/lucide-static@1.90.0/package.json
reports license ISC.
Icon files fetched from https://cdn.jsdelivr.net/npm/lucide-static@1.90.0/icons/<name>.svg
with names used: move, pen-tool, check, undo-2, box, flag, milestone, crosshair, menu.
Attribution per icon used, from the Lucide license file at
https://cdn.jsdelivr.net/npm/lucide-static@1.90.0/LICENSE
Copyright (c) 2026 Lucide Icons and Contributors

ISC License text fetched from the same Lucide LICENSE file:

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE SOFTWARE OR
THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The Lucide LICENSE file also states that some Lucide icons are derived from the
Feather project under the MIT License. The icons used here that appear in that
Feather-derived list in the Lucide LICENSE file are: check, crosshair, move.
Feather MIT text from the same fetched Lucide LICENSE file:

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS
ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## MapLibre GL JS 4.7.1

Copyright (c) 2023, MapLibre contributors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of MapLibre GL JS nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING, BUT NOT LIMITED TO,
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The pinned package also contains code from mapbox-gl-js v1.13 and earlier,
Copyright (c) 2020, Mapbox, under BSD-3-Clause. Package manifest fetched from
https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/package.json reports license BSD-3-Clause.

## OpenStreetMap data

Live surroundings are fetched from the OpenStreetMap Overpass API at runtime.
Bundled sample surroundings are derived from OpenStreetMap data for the demo area.
OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
