# SylvaZero Architecture (`v0.1.0`)

## 1. Two-Stage Build & Single-File Distribution

Development stays modular in strict TypeScript (`src/`), while `vite-plugin-singlefile` compiles and inlines all JS and CSS into a single offline-ready artifact:

- **Input:** `src/` (zero runtime npm dependencies)
- **Output:** `dist/sylvazero.html` (no external CDN, no webfont network requests, works via `file://`)

## 2. Coordinate Axis Discipline

To prevent classic GIS/surveying axis-swap bugs between mathematical East/North planes and Japanese public coordinates:

| Layer | First Axis | Second Axis | Third Axis |
| --- | --- | --- | --- |
| **Internal Core (`src/core/`)** | `easting` (+East) | `northing` (+North) | `elevation` (+Up) |
| **SVG Viewport (`src/core/renderer.ts`)** | `svgX = easting` | `svgY = -northing` | — |
| **JGD2011 / SIMA Display & Export** | `X = northing` (北) | `Y = easting` (東) | `Z = elevation` |
| **DXF R12 (`src/io/dxf.ts`)** | `10`/`11` = `easting` | `20`/`21` = `northing` | `30`/`31` = `elevation` |
| **GeoJSON (`RFC 7946`)** | `coord[0] = lon` | `coord[1] = lat` | `coord[2] = elevation` |

## 3. Unified `.szproj.json` Schema (`0.1.0`)

```json
{
  "schemaVersion": "0.1.0",
  "project": {
    "name": "令和8年度 紀州モデル林分測量",
    "crs": "JGD2011_CS_VI",
    "originLat": 33.78,
    "originLon": 135.42,
    "originEasting": 0,
    "originNorthing": 0,
    "originElevation": 120.0,
    "magneticDeclinationDeg": -7.8,
    "unit": "m",
    "surveyor": "",
    "surveyDate": "2026-12-30",
    "location": "和歌山県"
  },
  "surveys": [],
  "features": [],
  "profiles": [],
  "printLayout": {
    "paper": "A3",
    "orientation": "landscape",
    "scale": "auto",
    "showGrid": true,
    "showLabels": true,
    "showTriangles": false,
    "showAreaTable": true,
    "titleBlock": {}
  }
}
```

## 4. Gauss-Krüger Transverse Mercator Engine (`src/core/crs.ts`)

Pure TypeScript GRS80 (`a = 6378137`, `1/f = 298.257222101`) Kawase/Krüger 5th-order series implementation covering:
- **JGD2011 Plane Rectangular CS I–XIX** (`EPSG:6669–6687`, `m0 = 0.9999`)
- **UTM Zones 1–60 N/S** (`m0 = 0.9996`, false easting `500000`, false northing `10000000` for south)
- **LOCAL** metric plane

Roundtrip accuracy is verified below `1 mm` (`0.001 m`) in unit tests.

## 5. DXF R12 Compatibility Rules (`AC1009`)

Incorporating lessons from Japanese CAD interoperability testing (`sansha-app/zuno_rapid_dxf_insights.md`):
- Use `LINE`, `POLYLINE` + `VERTEX` + `SEQEND`, `CIRCLE`, and `TEXT` only (never `LWPOLYLINE`).
- Always emit explicit Z coordinates (`30`/`31`, default `0.0`).
- Use CRLF (`\r\n`) line endings.
- Default to **Local Origin (0,0)** so CAD software like Zuno RAPID and Jw_cad computes paper extents and scales cleanly; offer an explicit toggle for **CRS 1:1 Coordinates**.

## 6. Migration Roadmap from Existing Tools (`v0.2`–`v1.0`)

| Source Repo | Existing Module | Target in SylvaZero | Planned Version |
| --- | --- | --- | --- |
| `Compass2GIS` | `src/surveyMath.js`, `src/dxfProfile.js`, `src/mdbReader.js` | `src/core/compass.ts` (done v0.1), `src/io/dxf.ts` (done v0.1), `src/io/mdb.ts` | v0.1 / v0.2 |
| `GNSS2GIS` | `src/utils/PolygonDetector.js`, `src/utils/PrintExportBuilder.js` | `src/core/topology.ts`, `src/workspaces/printPlot.ts` | v0.2 / v0.3 |
| `sansha-app` | `src/utils/geometry.js`, `src/utils/dxfExport.js` (ANSI_932 Shift-JIS) | `src/core/trilateration.ts` (interactive editing), Shift-JIS DXF encoder | v0.2 / v0.3 |
| `SIMA_CF2K_HCXMLtoGIS` | CF2K & MOJ Map XML parsers | `src/io/cf2k.ts`, `src/io/mojXml.ts` | v0.2 |
| `hoanrin-hanrei-sakuzu` | Forestry legend symbols & GeoTIFF tile processor | `src/workspaces/printPlot.ts`, `src/io/geotiff.ts` | v1.0 |
