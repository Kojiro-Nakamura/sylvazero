# SylvaZero

**The offline, single-HTML CAD & GIS workstation for forestry and land surveying.**  
Zero installation. Zero server. Zero external CDN dependencies. Open one `.html` file and work anywhere—from air-gapped government PCs to deep mountain forests.

---

## Why SylvaZero?

Commercial CAD and GIS suites cost thousands of dollars per seat, demand constant internet licenses, and bloat simple field workflows. **SylvaZero** packs core surveying, area calculation, longitudinal profiling, and geospatial format conversion into **a single portable HTML file**.

- **100% Offline & Single-File:** Double-click `sylvazero.html` in any modern browser (`file://`). Your data never leaves your machine (`localStorage` + `.szproj.json`).
- **Keyboard-First, High-Density UI:** Built for field engineers and administrators—fast spreadsheet-style entry (`Enter` to advance & auto-append legs, `Esc` to cancel, `Ctrl+V` paste from Excel/Sheets), Color Universal Design (CUD) palette, and `BIZ UDGothic` font stack.
- **Native Interoperability:** Convert and inspect industry & national surveying formats directly in the browser:
  - **Global:** `GeoJSON` (RFC 7946), `DXF` (AutoCAD R12 / `AC1009`), `SVG`, `GPX`, `KML`, `CSV` (Excel UTF-8 BOM)
  - **Japan Surveying & Cadastral Standards:** `SIMA (.sim)` (UTF-8 / Shift-JIS), JGD2011 Plane Rectangular CS I–XIX (EPSG:6669–6687); *planned v0.2:* Chiseki Format 2000 & MOJ Map XML (法務省地図XML)
- **Optional Online & Offline Basemaps:** Zero-dependency SVG tile overlay (5 GSI Japan layers including Pale, Standard, Aerial, Hillshade, Slope + OpenStreetMap) with exact meridian-convergence affine transforms, opacity slider, and offline local image + ESRI world-file (`.pgw/.jgw/.tfw/.wld`) support. Choose `None` for zero network calls.
- **Instant Bilingual Switch:** One-click `JA / EN` toggle with embedded translation dictionaries.

## Core Workspaces

1. **`[F1] Survey`** — Compass traverse input with slope reduction, GSI magnetic declination estimation, Bowditch (compass rule) / Transit closure adjustment, tie/branch lines, real-time closure accuracy telemetry (`1/N`), and live SVG CAD viewport.
2. **`[F2] CAD & Area`** — Formal coordinate-method area table (座標法求積), automatic ear-clipping trilateration (三斜求積) with both horizontal and 3D slope surface area, and longitudinal profile (縦断図) generator with DXF/SVG export.
3. **`[F3] Exchange`** — Drag-and-drop multi-format viewer & importer (`.sim`, `.geojson`, `.gpx`, `.kml`, `.csv`, `.szproj.json`), simultaneous CRS coordinate table (`Local`, `JGD2011 CS I–XIX`, `UTM`, `WGS84`), and live preview exporters (including Zuno RAPID / Jw_cad safe DXF R12 Local Origin mode).
4. **`[F4] Print & Plot`** — True-to-scale A4/A3/A1 print layouts with optional basemap overlay & attribution, drafting border, graphical scale bar, dual True/Magnetic North arrow, coordinate/area summary box, and customizable title block exportable to SVG / DXF / PDF (via Print).

## Quick Start

### End Users
1. **Use Online (Zero Setup):** Open the live app at [https://kojiro-nakamura.github.io/sylvazero/](https://kojiro-nakamura.github.io/sylvazero/).
2. **Use 100% Offline:** Download `sylvazero.html` from [Releases](https://github.com/Kojiro-Nakamura/sylvazero/releases) (or [direct HTML](https://kojiro-nakamura.github.io/sylvazero/sylvazero.html)) and double-click it in Chrome, Edge, Firefox, or Safari—no internet required.

### Developers
```bash
npm install
npm test        # Run Vitest unit tests (CRS, compass, trilateration, IO)
npm run build   # Compile TypeScript & bundle single dist/sylvazero.html
npm run dev     # Start local Vite dev server
```

## Roadmap

- [x] **v0.1 (MVP):** Unified `.szproj.json` schema + `[F1]` Compass survey grid + `[F2]` Coordinate area / Trilateration / Longitudinal profile + `[F3]` SIMA/GeoJSON/GPX/KML/CSV/DXF R12 exchange + `[F4]` True-scale print studio + JA/EN toggle
- [ ] **v0.2:** Chiseki Format 2000, MOJ Map XML (法務省地図XML), Shift-JIS binary DXF export option (ANSI_932) & MDB import
- [ ] **v0.3:** Interactive manual trilateration edge editing, planned grade line (計画高) cut/fill editing, multi-parcel management
- [ ] **v1.0:** Advanced forestry legend composer, raster/GeoTIFF underlay (offline local file), full English & Japanese field manual

## License

MIT License — free for personal, municipal, NGO, and commercial use.
