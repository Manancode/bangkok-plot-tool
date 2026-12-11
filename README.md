# Bangkok zone ย.5 envelope tool

This tool draws a building envelope for a Bangkok plot in residential zone ย.5. You draw the plot on a real map. You mark the road facing frontage. You set the facing road width and a probe height. The tool then shows the allowed envelope, a live compliance checklist, two concept massings, and surrounding buildings from live OpenStreetMap data with a bundled sample fallback.

## Live demo

Live demo URL: https://manancode.github.io/bangkok-plot-tool/

No screenshots are committed in this repository. The live demo above is the visual reference.

## Run locally

Serve this directory with any static file server. Open `index.html` in a browser.

Run the node tests with `npm test`. Expect 70 tests passing.

Run the local browser check with `npm run check`. The check starts a local static server. It drives the page in headless Chrome through Playwright. It draws a plot, marks frontage, changes road width and toggles, reads the checklists and design equations, and tests live surroundings plus the sample fallback by aborting Overpass requests. It prints one JSON line and writes local screenshots such as `surroundings-live.png` into this directory. Those screenshots match the `*.png` rule in `.gitignore`, so they stay out of git.

There are no npm dependencies and no bundler. MapLibre GL JS 4.7.1 loads from a pinned jsDelivr CDN URL.

## How to use

1. Draw the plot. Click the map to add vertices. Close the plot with Close plot, a double click, or a click near the first vertex. Drag a vertex dot after closing to move it.
2. Mark frontage. Choose Mark frontage, then click near the road facing edge. Choose Mark rear to mark a rear edge the same way.
3. Set the road slider. The facing road width runs from 3 to 40 metres. It drives the clause 50 front setback band readout and the envelope.
4. Set probe height. Probe height is a test building height for the checklist and the height mask. It is not a proposal.
5. Toggle law layers. The four toggles are clause 50 front setback, clause 54 openings proxy, clause 55 around proxy, and clause 49 height feasibility. Every toggle change recomputes the envelope and the checklist.
6. Read the checklist. Rows cover FAR cap, OSR, Bangkok open space, front setback, side and rear proxy, height cap, and the large condo gate.
7. Compare designs. Design A slab is the envelope slab. Design B tower is the compact tower with an extra 3.000 m inset on all sides. That inset is a design parameter, not a law distance.
8. Use View 3D. The button toggles the map pitch between 0 and 60 degrees so the selected design extrudes in 3D.

## Rules basis and simplifications

Working basis is Ministerial Regulation for the Bangkok Comprehensive Plan B.E. 2556 (MR56) clause 12 for zone ย.5. The panel note reads "Working basis MR56 2556, extension instrument unverified." The extension instrument is unverified.

FAR maximum is 4 to 1 under MR56 clause 12(1). Maximum total floor area is 4 times plot land area. FAR bonus under MR56 clauses 51 to 57 is excluded.

OSR minimum is 7.5 percent under MR56 clause 12(2). Required open area at the FAR cap is 0.075 times the FAR cap area. At least 50 percent of that open space must be permeable for planting. The checklist shows the permeable required number. It does not map planting.

Bangkok open space under Bangkok Building Control Ordinance clause 52(1) is at least 30 percent of land area. The checklist shows it as its own row.

Front setback follows Bangkok Building Control Ordinance clause 50. Road width under 10 metres gives at least 6 metres from the road centreline. Road width from 10 to 20 metres inclusive gives one tenth of road width from the road boundary. Road width over 20 metres gives at least 2 metres from the road boundary. The front boundary is assumed to coincide with the road boundary for the centreline conversion. That assumption is stated here because the conversion depends on it.

Height follows Bangkok Building Control Ordinance clause 49. The panel label reads "Clause 49 height uses a simplified conservative model, not a surveyed permit calculation." The model offsets the far alignment outward from each marked front edge by the road width. It then caps uniform height at 2 times the minimum distance from footprint sample points to that alignment.

Side and rear distances are proxies. Clause 54 openings proxy gives 2 metres up to 9 metres probe height and 3 metres over 9 metres. Clause 55 around proxy gives 1 metre up to 15 metres and 2 metres over 15 metres. The panel label reads "Side and rear distances are a clause 54 and clause 55 proxy. No generic rear setback is modeled."

Large condo gate under MR56 clause 12(11) applies to collective residential over 10000 square metres. It needs road right of way at least 30 metres or transit within 500 metres. No transit input exists in this tool. The gate row never passes on road width alone without its assumption label. The row text states that the road width input is used as a right-of-way proxy only in the gate row. That proxy also applies only in the gate row.

Floor height is an assumption input. The default is 3.0 metres per floor. It is labeled as an assumption in the panel, in each design equation, and in checklist rows that show a floor count or a design height. It is never presented as law.

A panel note states that the MR55 largest floor denominator conflict is unresolved in this tool. The tool does not resolve it silently.

## Architecture

`src/context.mjs` owns surroundings data. It builds the Overpass query, converts building ways to features, and returns live data or the sample fallback.

`src/envelope.mjs` is the pure geometry kernel. It insets a plot ring by front, side, and rear distances and returns polygon area and validity.

`src/clipper-envelope.mjs` runs the vendored Clipper2 kernel. Its arc tolerance is 10 units at scale 1000, which equals 1 cm.

`src/geo.mjs` converts between longitude latitude and local metres. Local x is east and local y is north.

`src/rules.mjs` owns every law number and formula. It imports nothing from map or UI code.

`src/designs.mjs` is pure. It generates Design A and Design B footprints, floor counts, heights, and checklists from envelope and cap inputs.

`src/main.mjs` owns the page. It runs the browser timing table, wires map interaction and controls, computes the envelope and designs, and renders the surroundings layer and label.

`src/sample-surroundings.mjs` holds the bundled sample buildings. It imports in Node tests with no fetch.

## Data and limitations

Live surroundings come from the public Overpass API. The query fetches building ways only. Multipolygon relation buildings are omitted. That omission is a labeled simplification.

Building height comes from the `height` tag when present and between 0 and 200 metres. Otherwise height is `building:levels` times 3 metres. Otherwise height is 3 metres.

An empty live response is a success at zero buildings. The label reads "Surroundings: Live OpenStreetMap (0 buildings in this area)" in that state.

The sample layer renders on load, before any plot exists. It also renders on any live error. The initial sample label reads "Surroundings: Sample fallback (600 buildings, bundled demo area near Rama 9)" with the real bundled count. The failure sample label reads "Surroundings: Sample fallback (600 buildings, live fetch failed: <reason>)" with the real bundled count and the failure reason.

Live labels stay unchanged in form. Live success reads "Surroundings: Live OpenStreetMap (<count> buildings)".

Public Overpass capacity and rate limits can make the live fetch slow or fail. The page allows 55000 ms for a live call. A timeout or failure then renders the sample layer and shows the reason in the label.

The primary map style is the OpenFreeMap Liberty style. If that style fails in code, the page falls back to the MapLibre demo style. If both styles fail, an error banner shows while the timing table and controls stay usable.

### Sample snapshot provenance

The bundled sample is an OpenStreetMap snapshot via Overpass. Capture date is 2026-12-10. The capture bbox is south 13.752407, west 100.5613, north 13.759593, east 100.5687. The capture converted 703 way elements. The bundled file keeps 600 features after cap pruning 103.

## Sources

| Source | Link |
| --- | --- |
| MR56 Bangkok comprehensive plan, full PDF | https://download.asa.or.th/03media/04law/cpa/mr56-bma-full.pdf |
| MR55 plan PDF | https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf |
| Bangkok Building Control Ordinance B.E. 2544 PDF | https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf |
| BMA Open Policy revision status, policy 061 | https://openpolicy.bangkok.go.th/policy/061 |
| OpenStreetMap Overpass API wiki | https://wiki.openstreetmap.org/wiki/Overpass_API |
| OpenFreeMap | https://openfreemap.org/ |
| OpenFreeMap Liberty style JSON | https://tiles.openfreemap.org/styles/liberty |
| MapLibre GL JS | https://maplibre.org/maplibre-gl-js/ |
| MapLibre GL JS 4.7.1 package metadata on jsDelivr | https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/package.json |
| MapLibre GL JS 4.7.1 license text on jsDelivr | https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/LICENSE.txt |
| OpenStreetMap `building:levels` key wiki | https://wiki.openstreetmap.org/wiki/Key:building:levels |

## Licenses

Own code in this repository is MIT licensed. The full text is in the `LICENSE` file. Copyright 2026 Manann Arora.

Map data is OpenStreetMap contributors under the Open Data Commons Open Database License 1.0 (ODbL 1.0). Attribution is required. The app map shows attribution through the map attribution control.

Tiles and style follow OpenFreeMap and OpenMapTiles terms on their sites. Attribution is shown in the app through the map attribution control.

MapLibre GL JS is used from the pinned CDN package maplibre-gl 4.7.1. The `license` field in https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/package.json reads `BSD-3-Clause`. The license text at https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/LICENSE.txt is the BSD 3-Clause text with copyright 2023 MapLibre contributors. That is the verified license statement for this dependency. No license name in this section is guessed.

Public Overpass API use is subject to the public instance usage policy and rate limits. See the Public Overpass API instances section at https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances .
