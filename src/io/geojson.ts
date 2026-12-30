import type { ComputedSurveyResult, ImportedSurveyPayload, SylvaProject } from '../core/types';
import { pointsToObservations } from '../core/compass';
import { autoDetectJgd2011Zone, getCrsDef, latLonToCrs } from '../core/crs';
import { sanitizeFiniteNumber, sanitizeStationId } from '../core/sanitize';

export function exportToGeoJson(project: SylvaProject, computed: ComputedSurveyResult): string {
  const features: Array<Record<string, unknown>> = [];

  // Boundary polygon (RFC 7946 [lon, lat, elev])
  if (computed.boundaryPolygon.length >= 3 && computed.closure.isClosed) {
    const ring = computed.boundaryPolygon.map((st) => [
      Number(st.lon.toFixed(8)),
      Number(st.lat.toFixed(8)),
      Number(st.elevation.toFixed(3))
    ]);
    ring.push([...ring[0]]);
    features.push({
      type: 'Feature',
      properties: {
        kind: 'boundary',
        name: project.project.name,
        crs: project.project.crs,
        area_m2: Number(computed.areaM2.toFixed(3)),
        area_ha: Number(computed.areaHa.toFixed(6)),
        perimeter_m: Number(computed.perimeterM.toFixed(3)),
        magnetic_declination_deg: project.project.magneticDeclinationDeg
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring]
      }
    });
  }

  // Segments as LineStrings
  for (const seg of computed.segments) {
    features.push({
      type: 'Feature',
      properties: {
        kind: seg.isTieLine ? 'tie_line' : 'traverse_leg',
        from: seg.from,
        to: seg.to,
        azimuth_deg: Number(seg.azimuthDeg.toFixed(2)),
        true_azimuth_deg: Number(seg.trueAzimuthDeg.toFixed(2)),
        slope_deg: Number(seg.slopeDeg.toFixed(2)),
        slope_dist_m: Number(seg.slopeDist.toFixed(3)),
        horiz_dist_m: Number(seg.horizDist.toFixed(3))
      },
      geometry: {
        type: 'LineString',
        coordinates: [
          [Number(seg.fromStation.lon.toFixed(8)), Number(seg.fromStation.lat.toFixed(8)), Number(seg.fromStation.elevation.toFixed(3))],
          [Number(seg.toStation.lon.toFixed(8)), Number(seg.toStation.lat.toFixed(8)), Number(seg.toStation.elevation.toFixed(3))]
        ]
      }
    });
  }

  // Stations as Points
  for (const st of computed.stations) {
    features.push({
      type: 'Feature',
      properties: {
        kind: 'station',
        id: st.id,
        is_main: st.isMain,
        local_e_m: Number(st.localE.toFixed(3)),
        local_n_m: Number(st.localN.toFixed(3)),
        easting_m: Number(st.easting.toFixed(3)),
        northing_m: Number(st.northing.toFixed(3)),
        elevation_m: Number(st.elevation.toFixed(3)),
        utm_zone: st.utmZone
      },
      geometry: {
        type: 'Point',
        coordinates: [
          Number(st.lon.toFixed(8)),
          Number(st.lat.toFixed(8)),
          Number(st.elevation.toFixed(3))
        ]
      }
    });
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: project.project.name,
      features
    },
    null,
    2
  );
}

export function parseGeoJson(
  text: string,
  fileName: string,
  targetCrs?: string,
  magDecDeg = 0
): ImportedSurveyPayload {
  const data = JSON.parse(text) as Record<string, unknown>;
  const featureList: Array<Record<string, unknown>> =
    data.type === 'FeatureCollection' && Array.isArray(data.features)
      ? (data.features as Array<Record<string, unknown>>)
      : data.type === 'Feature'
        ? [data]
        : [{ type: 'Feature', properties: {}, geometry: data }];

  let rawCoords: Array<[number, number, number]> = [];
  let isClosed = false;
  let featureName = typeof data.name === 'string' ? data.name : fileName.replace(/\.(geo)?json$/i, '');

  // Priority: Polygon -> LineString -> Point collection
  const poly = featureList.find((f) => (f.geometry as Record<string, unknown>)?.type === 'Polygon');
  const mpoly = featureList.find((f) => (f.geometry as Record<string, unknown>)?.type === 'MultiPolygon');
  const line = featureList.find((f) => (f.geometry as Record<string, unknown>)?.type === 'LineString');

  if (poly) {
    const geom = poly.geometry as { coordinates: number[][][] };
    const ring = geom.coordinates?.[0] ?? [];
    rawCoords = ring.map((c) => [
      sanitizeFiniteNumber(c[0], 0),
      sanitizeFiniteNumber(c[1], 0),
      sanitizeFiniteNumber(c[2], 0)
    ]);
    isClosed = true;
    const props = poly.properties as Record<string, unknown> | undefined;
    if (typeof props?.name === 'string' && props.name.trim()) featureName = props.name.trim();
  } else if (mpoly) {
    const geom = mpoly.geometry as { coordinates: number[][][][] };
    const ring = geom.coordinates?.[0]?.[0] ?? [];
    rawCoords = ring.map((c) => [
      sanitizeFiniteNumber(c[0], 0),
      sanitizeFiniteNumber(c[1], 0),
      sanitizeFiniteNumber(c[2], 0)
    ]);
    isClosed = true;
  } else if (line) {
    const geom = line.geometry as { coordinates: number[][] };
    rawCoords = (geom.coordinates ?? []).map((c) => [
      sanitizeFiniteNumber(c[0], 0),
      sanitizeFiniteNumber(c[1], 0),
      sanitizeFiniteNumber(c[2], 0)
    ]);
  } else {
    for (const f of featureList) {
      const geom = f.geometry as { type?: string; coordinates?: number[] } | undefined;
      if (geom?.type === 'Point' && Array.isArray(geom.coordinates)) {
        rawCoords.push([
          sanitizeFiniteNumber(geom.coordinates[0], 0),
          sanitizeFiniteNumber(geom.coordinates[1], 0),
          sanitizeFiniteNumber(geom.coordinates[2], 0)
        ]);
      }
    }
    if (rawCoords.length >= 3) isClosed = true;
  }

  // Strip duplicate closing coordinate if present
  if (
    isClosed &&
    rawCoords.length > 2 &&
    Math.hypot(
      rawCoords[0][0] - rawCoords[rawCoords.length - 1][0],
      rawCoords[0][1] - rawCoords[rawCoords.length - 1][1]
    ) < 1e-9
  ) {
    rawCoords.pop();
  }

  if (rawCoords.length < 2) {
    throw new Error('GeoJSON contains fewer than 2 valid coordinates.');
  }

  const originLon = rawCoords[0][0];
  const originLat = rawCoords[0][1];
  const originElev = rawCoords[0][2];
  const crs = targetCrs ?? (originLon > 122 && originLon < 155 && originLat > 20 && originLat < 46
    ? autoDetectJgd2011Zone(originLat, originLon)
    : getCrsDef('UTM_53N').id);

  const projected = rawCoords.map((c, idx) => {
    const xy = latLonToCrs(c[1], c[0], crs, originLat, originLon);
    return {
      id: sanitizeStationId(`P${idx + 1}`),
      easting: xy.easting,
      northing: xy.northing,
      elevation: c[2]
    };
  });

  const observations = pointsToObservations(projected, isClosed, magDecDeg);

  return {
    sourceFormat: 'geojson',
    fileName,
    name: featureName,
    crs,
    originLat,
    originLon,
    originElevation: originElev,
    observations,
    pointCount: projected.length,
    previewSummary: `GeoJSON: ${projected.length} pts / ${observations.length} legs (${isClosed ? 'Closed' : 'Open'})`
  };
}
