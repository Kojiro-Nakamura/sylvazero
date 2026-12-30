import type { ComputedSurveyResult, ImportedSurveyPayload, SurveyObservation, SylvaProject } from '../core/types';
import { fmt, makeId, sanitizeFiniteNumber, sanitizeStationId } from '../core/sanitize';

function csvCell(val: string | number | boolean): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports field book & computed coordinates as UTF-8 CSV with BOM (Excel Japan safe).
 */
export function exportFieldBookCsv(_project: SylvaProject, computed: ComputedSurveyResult): string {
  const header = [
    'From',
    'To',
    'Azimuth_Deg',
    'TrueAzimuth_Deg',
    'Slope_Deg',
    'SlopeDist_m',
    'HorizDist_m',
    'IsTieLine',
    'To_LocalE_m',
    'To_LocalN_m',
    'To_Elevation_m',
    'To_CRS_X_North_m',
    'To_CRS_Y_East_m',
    'To_Lat',
    'To_Lon'
  ].join(',');

  const rows = computed.segments.map((seg) =>
    [
      csvCell(seg.from),
      csvCell(seg.to),
      fmt(seg.azimuthDeg, 2),
      fmt(seg.trueAzimuthDeg, 2),
      fmt(seg.slopeDeg, 2),
      fmt(seg.slopeDist, 3),
      fmt(seg.horizDist, 3),
      seg.isTieLine ? 'true' : 'false',
      fmt(seg.toStation.localE, 3),
      fmt(seg.toStation.localN, 3),
      fmt(seg.toStation.elevation, 3),
      fmt(seg.toStation.northing, 3),
      fmt(seg.toStation.easting, 3),
      seg.toStation.lat.toFixed(8),
      seg.toStation.lon.toFixed(8)
    ].join(',')
  );

  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses CSV or TSV (e.g., copy-paste straight from Excel or Google Sheets).
 * Accepts columns: From, To, AzimuthDeg, SlopeDeg, SlopeDist[, IsTieLine]
 */
export function parseFieldBookRows(text: string): SurveyObservation[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const observations: SurveyObservation[] = [];

  for (let i = 0; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], delimiter);
    if (cols.length < 5) continue;

    // Skip header row if numeric columns aren't numbers
    const azTry = Number(cols[2]);
    const sdTry = Number(cols[4]);
    if (i === 0 && (!Number.isFinite(azTry) || !Number.isFinite(sdTry))) {
      continue;
    }

    const from = sanitizeStationId(cols[0], `P${i + 1}`);
    const to = sanitizeStationId(cols[1], `P${i + 2}`);
    const azimuthDeg = sanitizeFiniteNumber(cols[2], 0, -360, 720);
    const slopeDeg = sanitizeFiniteNumber(cols[3], 0, -89.9, 89.9);
    const slopeDist = sanitizeFiniteNumber(cols[4], 0, 0, 100000);
    const tieRaw = (cols[5] ?? '').toLowerCase();
    const isTieLine = tieRaw === 'true' || tieRaw === '1' || tieRaw === 'yes' || tieRaw === 'tie' || tieRaw === '連絡線';

    observations.push({
      id: makeId('obs'),
      from,
      to,
      azimuthDeg,
      slopeDeg,
      slopeDist,
      isTieLine
    });
  }

  return observations;
}

export function parseCsvFile(text: string, fileName: string): ImportedSurveyPayload {
  const observations = parseFieldBookRows(text);
  if (observations.length === 0) {
    throw new Error('CSV/TSV requires at least 5 columns: From, To, Azimuth, Slope, SlopeDist.');
  }
  const stationSet = new Set<string>();
  observations.forEach((o) => {
    stationSet.add(o.from);
    stationSet.add(o.to);
  });
  return {
    sourceFormat: 'csv',
    fileName,
    name: fileName.replace(/\.(csv|tsv|txt)$/i, ''),
    observations,
    pointCount: stationSet.size,
    previewSummary: `CSV: ${observations.length} legs (${stationSet.size} stations)`
  };
}
