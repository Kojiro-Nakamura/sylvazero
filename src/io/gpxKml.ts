import type { ComputedSurveyResult, ImportedSurveyPayload, SylvaProject } from '../core/types';
import { pointsToObservations } from '../core/compass';
import { autoDetectJgd2011Zone, latLonToCrs } from '../core/crs';
import { escapeXml, fmt, sanitizeFiniteNumber, sanitizeStationId } from '../core/sanitize';

export function exportToGpx(project: SylvaProject, computed: ComputedSurveyResult): string {
  const name = escapeXml(project.project.name);
  const wpts = computed.stations
    .map(
      (st) =>
        `  <wpt lat="${st.lat.toFixed(8)}" lon="${st.lon.toFixed(8)}"><ele>${fmt(st.elevation, 2)}</ele><name>${escapeXml(st.id)}</name></wpt>`
    )
    .join('\n');

  const trkPts = (computed.closure.isClosed && computed.boundaryPolygon.length >= 3
    ? [...computed.boundaryPolygon, computed.boundaryPolygon[0]]
    : computed.boundaryPolygon
  )
    .map(
      (st) =>
        `      <trkpt lat="${st.lat.toFixed(8)}" lon="${st.lon.toFixed(8)}"><ele>${fmt(st.elevation, 2)}</ele></trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="SylvaZero v0.1" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${name}</name></metadata>
${wpts}
  <trk>
    <name>${name}</name>
    <trkseg>
${trkPts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function exportToKml(project: SylvaProject, computed: ComputedSurveyResult): string {
  const name = escapeXml(project.project.name);
  const placemarks: string[] = [];

  if (computed.boundaryPolygon.length >= 3 && computed.closure.isClosed) {
    const coords = [...computed.boundaryPolygon, computed.boundaryPolygon[0]]
      .map((st) => `${st.lon.toFixed(8)},${st.lat.toFixed(8)},${fmt(st.elevation, 2)}`)
      .join(' ');
    placemarks.push(`    <Placemark>
      <name>${name}</name>
      <description>Area: ${fmt(computed.areaM2, 2)} m2 (${fmt(computed.areaHa, 4)} ha)</description>
      <Style><LineStyle><color>ff32510f</color><width>2</width></LineStyle><PolyStyle><color>407aaf03</color></PolyStyle></Style>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon>
    </Placemark>`);
  } else if (computed.boundaryPolygon.length >= 2) {
    const coords = computed.boundaryPolygon
      .map((st) => `${st.lon.toFixed(8)},${st.lat.toFixed(8)},${fmt(st.elevation, 2)}`)
      .join(' ');
    placemarks.push(`    <Placemark>
      <name>${name}</name>
      <LineString><coordinates>${coords}</coordinates></LineString>
    </Placemark>`);
  }

  for (const st of computed.stations) {
    placemarks.push(`    <Placemark><name>${escapeXml(st.id)}</name><Point><coordinates>${st.lon.toFixed(8)},${st.lat.toFixed(8)},${fmt(st.elevation, 2)}</coordinates></Point></Placemark>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${name}</name>
${placemarks.join('\n')}
  </Document>
</kml>
`;
}

export function parseGpx(
  xmlText: string,
  fileName: string,
  targetCrs?: string,
  magDecDeg = 0
): ImportedSurveyPayload {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid GPX XML syntax.');
  }

  const trkpts = Array.from(doc.querySelectorAll('trkpt'));
  const wpts = Array.from(doc.querySelectorAll('wpt'));
  const sourceNodes = trkpts.length >= 2 ? trkpts : wpts;

  const coords = sourceNodes.map((el, idx) => ({
    id: sanitizeStationId(el.querySelector('name')?.textContent || `G${idx + 1}`),
    lat: sanitizeFiniteNumber(el.getAttribute('lat'), NaN),
    lon: sanitizeFiniteNumber(el.getAttribute('lon'), NaN),
    ele: sanitizeFiniteNumber(el.querySelector('ele')?.textContent, 0)
  })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));

  if (coords.length < 2) {
    throw new Error('GPX contains fewer than 2 valid track/waypoint coordinates.');
  }

  const origin = coords[0];
  const crs = targetCrs ?? (origin.lon > 122 && origin.lon < 155 && origin.lat > 20 && origin.lat < 46
    ? autoDetectJgd2011Zone(origin.lat, origin.lon)
    : 'UTM_53N');

  const isClosed =
    coords.length >= 3 &&
    Math.hypot(origin.lat - coords[coords.length - 1].lat, origin.lon - coords[coords.length - 1].lon) < 1e-6;
  const ring = isClosed ? coords.slice(0, -1) : coords;

  const projected = ring.map((c) => {
    const xy = latLonToCrs(c.lat, c.lon, crs, origin.lat, origin.lon);
    return { id: c.id, easting: xy.easting, northing: xy.northing, elevation: c.ele };
  });

  const observations = pointsToObservations(projected, isClosed, magDecDeg);
  const name = doc.querySelector('metadata > name, trk > name')?.textContent?.trim() || fileName.replace(/\.gpx$/i, '');

  return {
    sourceFormat: 'gpx',
    fileName,
    name,
    crs,
    originLat: origin.lat,
    originLon: origin.lon,
    originElevation: origin.ele,
    observations,
    pointCount: projected.length,
    previewSummary: `GPX: ${projected.length} pts / ${observations.length} legs (${isClosed ? 'Closed' : 'Open'})`
  };
}

export function parseKml(
  xmlText: string,
  fileName: string,
  targetCrs?: string,
  magDecDeg = 0
): ImportedSurveyPayload {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid KML XML syntax.');
  }

  const polyCoords = doc.querySelector('Polygon coordinates, LinearRing coordinates')?.textContent;
  const lineCoords = doc.querySelector('LineString coordinates')?.textContent;
  const rawText = polyCoords || lineCoords;
  let coords: Array<{ id: string; lat: number; lon: number; ele: number }> = [];
  let isClosed = Boolean(polyCoords);

  if (rawText) {
    coords = rawText
      .trim()
      .split(/\s+/)
      .map((tuple, idx) => {
        const parts = tuple.split(',');
        return {
          id: sanitizeStationId(`K${idx + 1}`),
          lon: sanitizeFiniteNumber(parts[0], NaN),
          lat: sanitizeFiniteNumber(parts[1], NaN),
          ele: sanitizeFiniteNumber(parts[2], 0)
        };
      })
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  } else {
    const pms = Array.from(doc.querySelectorAll('Placemark'));
    coords = pms
      .map((pm, idx) => {
        const ptText = pm.querySelector('Point coordinates')?.textContent?.trim();
        if (!ptText) return null;
        const parts = ptText.split(',');
        return {
          id: sanitizeStationId(pm.querySelector('name')?.textContent || `K${idx + 1}`),
          lon: sanitizeFiniteNumber(parts[0], NaN),
          lat: sanitizeFiniteNumber(parts[1], NaN),
          ele: sanitizeFiniteNumber(parts[2], 0)
        };
      })
      .filter((p): p is { id: string; lat: number; lon: number; ele: number } => p !== null && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    isClosed = coords.length >= 3;
  }

  if (
    isClosed &&
    coords.length > 2 &&
    Math.hypot(coords[0].lat - coords[coords.length - 1].lat, coords[0].lon - coords[coords.length - 1].lon) < 1e-7
  ) {
    coords.pop();
  }

  if (coords.length < 2) {
    throw new Error('KML contains fewer than 2 valid coordinates.');
  }

  const origin = coords[0];
  const crs = targetCrs ?? (origin.lon > 122 && origin.lon < 155 && origin.lat > 20 && origin.lat < 46
    ? autoDetectJgd2011Zone(origin.lat, origin.lon)
    : 'UTM_53N');

  const projected = coords.map((c) => {
    const xy = latLonToCrs(c.lat, c.lon, crs, origin.lat, origin.lon);
    return { id: c.id, easting: xy.easting, northing: xy.northing, elevation: c.ele };
  });

  const observations = pointsToObservations(projected, isClosed, magDecDeg);
  const name = doc.querySelector('Document > name, Placemark > name')?.textContent?.trim() || fileName.replace(/\.kml$/i, '');

  return {
    sourceFormat: 'kml',
    fileName,
    name,
    crs,
    originLat: origin.lat,
    originLon: origin.lon,
    originElevation: origin.ele,
    observations,
    pointCount: projected.length,
    previewSummary: `KML: ${projected.length} pts / ${observations.length} legs (${isClosed ? 'Closed' : 'Open'})`
  };
}
