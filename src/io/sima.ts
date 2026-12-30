import type { ComputedSurveyResult, ImportedSurveyPayload, SylvaProject } from '../core/types';
import { pointsToObservations } from '../core/compass';
import { crsToLatLon } from '../core/crs';
import { fmt, sanitizeFiniteNumber, sanitizeStationId } from '../core/sanitize';

/**
 * Decodes ArrayBuffer trying UTF-8 (fatal) first, then Shift-JIS fallback (for Japanese SIMA files).
 */
export function decodeJapaneseText(buffer: ArrayBuffer): { text: string; encoding: string } {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { text: utf8.replace(/^\uFEFF/, ''), encoding: 'UTF-8' };
  } catch {
    try {
      const sjis = new TextDecoder('shift_jis').decode(buffer);
      return { text: sjis, encoding: 'Shift-JIS' };
    } catch {
      return { text: new TextDecoder('utf-8').decode(buffer), encoding: 'UTF-8 (lossy)' };
    }
  }
}

/**
 * Parses Japanese SIMA (.sim) coordinate (A01) and parcel loop (D00/B01) records.
 * Axis convention: SIMA X = Northing (北), Y = Easting (東), Z = Elevation.
 */
export function parseSima(
  textOrBuffer: string | ArrayBuffer,
  fileName: string,
  crs = 'JGD2011_CS_VI',
  magDecDeg = 0
): ImportedSurveyPayload {
  const decoded =
    typeof textOrBuffer === 'string'
      ? { text: textOrBuffer.replace(/^\uFEFF/, ''), encoding: 'UTF-8' }
      : decodeJapaneseText(textOrBuffer);

  const lines = decoded.text.split(/\r?\n/);
  const pointMap = new Map<string, { id: string; northing: number; easting: number; elevation: number }>();
  const orderedPoints: Array<{ id: string; northing: number; easting: number; elevation: number }> = [];
  const loopIds: string[] = [];
  let inParcel = false;
  let surveyName = fileName.replace(/\.(sim|sima|txt)$/i, '');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim());
    const rec = cols[0].toUpperCase();

    if (rec === 'G00' && cols[2]) {
      surveyName = cols[2];
    } else if (rec === 'A01' && cols.length >= 5) {
      // A01, No, PointName, X(North), Y(East), Z
      const id = sanitizeStationId(cols[2] || `P${orderedPoints.length + 1}`);
      const northing = sanitizeFiniteNumber(cols[3], NaN);
      const easting = sanitizeFiniteNumber(cols[4], NaN);
      const elevation = cols.length >= 6 ? sanitizeFiniteNumber(cols[5], 0) : 0;
      if (Number.isFinite(northing) && Number.isFinite(easting)) {
        const pt = { id, northing, easting, elevation };
        pointMap.set(id, pt);
        orderedPoints.push(pt);
      }
    } else if (rec === 'D00') {
      inParcel = true;
    } else if (rec === 'D99') {
      inParcel = false;
    } else if (rec === 'B01' && inParcel && cols[2]) {
      loopIds.push(sanitizeStationId(cols[2]));
    }
  }

  let seq = orderedPoints;
  let isClosed = false;
  if (loopIds.length >= 3) {
    const mapped = loopIds
      .map((id) => pointMap.get(id))
      .filter((p): p is { id: string; northing: number; easting: number; elevation: number } => Boolean(p));
    if (mapped.length >= 3) {
      seq = mapped;
      isClosed = true;
    }
  } else if (orderedPoints.length >= 3) {
    isClosed = true;
  }

  if (seq.length < 2) {
    throw new Error('SIMA file contains fewer than 2 valid A01 coordinate records.');
  }

  const origin = seq[0];
  const originLL = crsToLatLon(origin.easting, origin.northing, crs);
  const observations = pointsToObservations(seq, isClosed, magDecDeg);

  return {
    sourceFormat: 'sima',
    fileName,
    encodingUsed: decoded.encoding,
    name: surveyName,
    crs,
    originLat: originLL.lat,
    originLon: originLL.lon,
    originElevation: origin.elevation,
    observations,
    pointCount: seq.length,
    previewSummary: `SIMA (${decoded.encoding}): ${seq.length} pts / ${observations.length} legs (${isClosed ? 'Closed' : 'Open'})`
  };
}

/**
 * Exports standard Japanese SIMA (.sim) text with X=Northing, Y=Easting, Z=Elevation.
 */
export function exportToSima(project: SylvaProject, computed: ComputedSurveyResult): string {
  const lines: string[] = [];
  const safeName = project.project.name.replace(/[,\r\n]/g, ' ');
  lines.push(`G00,01,${safeName},`);
  lines.push(`Z00,CRS=${project.project.crs},`);
  lines.push('A00,');

  computed.stations.forEach((st, idx) => {
    const num = idx + 1;
    const id = st.id.replace(/[,\r\n]/g, '_');
    // SIMA uses X = Northing (北), Y = Easting (東)
    lines.push(`A01,${num},${id},${fmt(st.northing, 3)},${fmt(st.easting, 3)},${fmt(st.elevation, 3)},`);
  });
  lines.push('A99,');

  if (computed.boundaryPolygon.length >= 3) {
    lines.push(`D00,1,${safeName},1,`);
    computed.boundaryPolygon.forEach((st, idx) => {
      const stIdx = computed.stations.findIndex((s) => s.id === st.id);
      const num = stIdx >= 0 ? stIdx + 1 : idx + 1;
      lines.push(`B01,${num},${st.id.replace(/[,\r\n]/g, '_')},`);
    });
    lines.push('D99,');
  }

  return lines.join('\r\n') + '\r\n';
}
