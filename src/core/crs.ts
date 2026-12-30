import type { CrsDef } from './types';
import { deg2rad, rad2deg } from './sanitize';

// GRS80 Ellipsoid constants (used by JGD2011 and WGS84 within < 1 mm)
const GRS80_A = 6378137.0;
const GRS80_INV_F = 298.257222101;
const GRS80_F = 1 / GRS80_INV_F;
const N = GRS80_F / (2 - GRS80_F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N3 * N;
const N5 = N4 * N;
const N6 = N5 * N;

// Kawase / Krüger 5th-order Transverse Mercator series coefficients
const A_HAT = (GRS80_A / (1 + N)) * (1 + N2 / 4 + N4 / 64 + N6 / 256);

const ALPHA = [
  0,
  N / 2 - (2 * N2) / 3 + (5 * N3) / 16 + (41 * N4) / 180 - (127 * N5) / 288,
  (13 * N2) / 48 - (3 * N3) / 5 + (557 * N4) / 1440 + (281 * N5) / 630,
  (61 * N3) / 240 - (103 * N4) / 140 + (15061 * N5) / 26880,
  (49561 * N4) / 161280 - (179 * N5) / 168,
  (34729 * N5) / 80640
];

const BETA = [
  0,
  N / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360 - (81 * N5) / 512,
  N2 / 48 + N3 / 15 - (437 * N4) / 1440 + (46 * N5) / 105,
  (17 * N3) / 480 - (37 * N4) / 840 - (209 * N5) / 4480,
  (4397 * N4) / 161280 - (11 * N5) / 504,
  (4583 * N5) / 161280
];

const DELTA = [
  0,
  2 * N - (2 * N2) / 3 - 2 * N3 + (116 * N4) / 45 + (26 * N5) / 45,
  (7 * N2) / 3 - (8 * N3) / 5 - (227 * N4) / 45 + (2704 * N5) / 315,
  (56 * N3) / 15 - (136 * N4) / 35 - (1262 * N5) / 105,
  (4279 * N4) / 630 - (332 * N5) / 35,
  (4174 * N5) / 315
];

const K_E = (2 * Math.sqrt(N)) / (1 + N);

function meridianArc(latRad: number, scaleFactor: number): number {
  const sinPhi = Math.sin(latRad);
  const t = Math.sinh(Math.atanh(sinPhi) - K_E * Math.atanh(K_E * sinPhi));
  const xi = Math.atan(t);
  let sum = xi;
  for (let j = 1; j <= 5; j++) {
    sum += ALPHA[j] * Math.sin(2 * j * xi);
  }
  return scaleFactor * A_HAT * sum;
}

export function transverseMercatorForward(
  latDeg: number,
  lonDeg: number,
  originLatDeg: number,
  originLonDeg: number,
  scaleFactor: number,
  falseEasting = 0,
  falseNorthing = 0
): { easting: number; northing: number } {
  const phi = deg2rad(latDeg);
  const lam = deg2rad(lonDeg - originLonDeg);
  const phi0 = deg2rad(originLatDeg);

  const sinPhi = Math.sin(phi);
  const t = Math.sinh(Math.atanh(sinPhi) - K_E * Math.atanh(K_E * sinPhi));
  const xiP = Math.atan2(t, Math.cos(lam));
  const etaP = Math.atanh(Math.sin(lam) / Math.hypot(1, t));

  let xi = xiP;
  let eta = etaP;
  for (let j = 1; j <= 5; j++) {
    xi += ALPHA[j] * Math.sin(2 * j * xiP) * Math.cosh(2 * j * etaP);
    eta += ALPHA[j] * Math.cos(2 * j * xiP) * Math.sinh(2 * j * etaP);
  }

  const s0 = meridianArc(phi0, scaleFactor);
  const northing = scaleFactor * A_HAT * xi - s0 + falseNorthing;
  const easting = scaleFactor * A_HAT * eta + falseEasting;

  return { easting, northing };
}

export function transverseMercatorInverse(
  easting: number,
  northing: number,
  originLatDeg: number,
  originLonDeg: number,
  scaleFactor: number,
  falseEasting = 0,
  falseNorthing = 0
): { lat: number; lon: number } {
  const phi0 = deg2rad(originLatDeg);
  const s0 = meridianArc(phi0, scaleFactor);
  const denom = scaleFactor * A_HAT;

  const xi = (northing - falseNorthing + s0) / denom;
  const eta = (easting - falseEasting) / denom;

  let xiP = xi;
  let etaP = eta;
  for (let j = 1; j <= 5; j++) {
    xiP -= BETA[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaP -= BETA[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }

  const chi = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
  let phi = chi;
  for (let j = 1; j <= 5; j++) {
    phi += DELTA[j] * Math.sin(2 * j * chi);
  }

  const lam = Math.atan2(Math.sinh(etaP), Math.cos(xiP));
  return {
    lat: rad2deg(phi),
    lon: originLonDeg + rad2deg(lam)
  };
}

// GSI JGD2011 Plane Rectangular Coordinate Systems I–XIX (EPSG:6669–6687)
const JGD2011_ORIGINS: Array<[number, string, number, number, string, string]> = [
  [1, 'I', 33.0, 129.5, '長崎・鹿児島南西諸島', 'Nagasaki, Kagoshima SW Islands'],
  [2, 'II', 33.0, 131.0, '福岡・佐賀・熊本・大分・宮崎・鹿児島', 'Kyushu (Fukuoka, Saga, Kumamoto, Oita, Miyazaki, Kagoshima)'],
  [3, 'III', 36.0, 132 + 10 / 60, '山口・島根・広島', 'Yamaguchi, Shimane, Hiroshima'],
  [4, 'IV', 33.0, 133.5, '香川・愛媛・徳島・高知', 'Shikoku'],
  [5, 'V', 36.0, 134 + 20 / 60, '兵庫・鳥取・岡山', 'Hyogo, Tottori, Okayama'],
  [6, 'VI', 36.0, 136.0, '京都・大阪・福井・滋賀・三重・奈良・和歌山', 'Kansai (Wakayama, Nara, Osaka, Kyoto, Mie, Shiga, Fukui)'],
  [7, 'VII', 36.0, 137 + 10 / 60, '石川・富山・岐阜・愛知', 'Ishikawa, Toyama, Gifu, Aichi'],
  [8, 'VIII', 36.0, 138.5, '新潟・長野・山梨・静岡', 'Niigata, Nagano, Yamanashi, Shizuoka'],
  [9, 'IX', 36.0, 139 + 50 / 60, '東京・福島・栃木・茨城・埼玉・千葉・群馬・神奈川', 'Kanto & Fukushima'],
  [10, 'X', 40.0, 140 + 50 / 60, '青森・秋田・山形・岩手・宮城', 'Tohoku (North)'],
  [11, 'XI', 44.0, 140.25, '北海道(小樽・札幌・函館 等)', 'Hokkaido (West)'],
  [12, 'XII', 44.0, 142.25, '北海道(旭川・帯広 等)', 'Hokkaido (Central)'],
  [13, 'XIII', 44.0, 144.25, '北海道(北見・釧路・網走 等)', 'Hokkaido (East)'],
  [14, 'XIV', 26.0, 142.0, '小笠原諸島', 'Ogasawara Islands'],
  [15, 'XV', 26.0, 127.5, '沖縄本島', 'Okinawa Main Island'],
  [16, 'XVI', 26.0, 124.0, '先島諸島', 'Sakishima Islands'],
  [17, 'XVII', 26.0, 131.0, '大東諸島', 'Daito Islands'],
  [18, 'XVIII', 20.0, 136.0, '沖ノ鳥島', 'Okinotorishima'],
  [19, 'XIX', 26.0, 154.0, '南鳥島', 'Minamitorishima']
];

export const JGD2011_CRS_LIST: CrsDef[] = JGD2011_ORIGINS.map(([num, roman, lat, lon, prefsJa, prefsEn]) => ({
  id: `JGD2011_CS_${roman}`,
  type: 'jgd2011',
  epsg: 6668 + num,
  zone: num,
  originLatDeg: lat,
  originLonDeg: lon,
  scaleFactor: 0.9999,
  falseEasting: 0,
  falseNorthing: 0,
  labelJa: `JGD2011 第${num}系 (${roman}) — ${prefsJa}`,
  labelEn: `JGD2011 CS ${roman} (EPSG:${6668 + num}) — ${prefsEn}`
}));

export const UTM_PRESET_LIST: CrsDef[] = [51, 52, 53, 54, 55, 56].map((z) => ({
  id: `UTM_${z}N`,
  type: 'utm',
  epsg: 32600 + z,
  zone: z,
  hemisphere: 'N',
  originLatDeg: 0,
  originLonDeg: (z - 1) * 6 - 180 + 3,
  scaleFactor: 0.9996,
  falseEasting: 500000,
  falseNorthing: 0,
  labelJa: `UTM ゾーン ${z}N (EPSG:${32600 + z})`,
  labelEn: `UTM Zone ${z}N (EPSG:${32600 + z})`
}));

export const LOCAL_CRS: CrsDef = {
  id: 'LOCAL',
  type: 'local',
  originLatDeg: 0,
  originLonDeg: 0,
  scaleFactor: 1,
  falseEasting: 0,
  falseNorthing: 0,
  labelJa: '任意ローカル座標系 (m)',
  labelEn: 'Local Metric Plane (m)'
};

export const ALL_CRS_LIST: CrsDef[] = [...JGD2011_CRS_LIST, ...UTM_PRESET_LIST, LOCAL_CRS];

export function getCrsDef(crsId: string): CrsDef {
  const found = ALL_CRS_LIST.find((c) => c.id === crsId);
  if (found) return found;

  // Support dynamic UTM zones e.g. UTM_17S or UTM_32N
  const utmMatch = /^UTM_(\d{1,2})([NS])$/i.exec(crsId);
  if (utmMatch) {
    const zone = Math.min(60, Math.max(1, parseInt(utmMatch[1], 10)));
    const hemi = utmMatch[2].toUpperCase() as 'N' | 'S';
    const epsg = (hemi === 'N' ? 32600 : 32700) + zone;
    return {
      id: `UTM_${zone}${hemi}`,
      type: 'utm',
      epsg,
      zone,
      hemisphere: hemi,
      originLatDeg: 0,
      originLonDeg: (zone - 1) * 6 - 180 + 3,
      scaleFactor: 0.9996,
      falseEasting: 500000,
      falseNorthing: hemi === 'S' ? 10000000 : 0,
      labelJa: `UTM ゾーン ${zone}${hemi} (EPSG:${epsg})`,
      labelEn: `UTM Zone ${zone}${hemi} (EPSG:${epsg})`
    };
  }

  return JGD2011_CRS_LIST[5]; // Default CS VI
}

export function autoDetectUtmZone(latDeg: number, lonDeg: number): string {
  const zone = Math.min(60, Math.max(1, Math.floor((lonDeg + 180) / 6) + 1));
  const hemi = latDeg >= 0 ? 'N' : 'S';
  return `UTM_${zone}${hemi}`;
}

export function autoDetectJgd2011Zone(latDeg: number, lonDeg: number): string {
  if (latDeg < 22) return 'JGD2011_CS_XVIII';
  if (lonDeg > 150) return 'JGD2011_CS_XIX';
  if (latDeg < 28) {
    if (lonDeg < 125.5) return 'JGD2011_CS_XVI';
    if (lonDeg < 129.5) return 'JGD2011_CS_XV';
    if (lonDeg < 135) return 'JGD2011_CS_XVII';
    return 'JGD2011_CS_XIV';
  }
  if (latDeg > 41.4) {
    if (lonDeg < 141.3) return 'JGD2011_CS_XI';
    if (lonDeg < 143.25) return 'JGD2011_CS_XII';
    return 'JGD2011_CS_XIII';
  }
  if (latDeg > 37.8 && lonDeg > 139.2) return 'JGD2011_CS_X';
  if (lonDeg < 130.1) return 'JGD2011_CS_I';
  if (lonDeg < 132.0 && latDeg < 34.3) return 'JGD2011_CS_II';
  if (lonDeg < 133.4 && latDeg >= 34.1) return 'JGD2011_CS_III';
  if (lonDeg < 134.8 && latDeg < 34.5) return 'JGD2011_CS_IV';
  if (lonDeg < 135.1) return 'JGD2011_CS_V';
  if (lonDeg < 136.7) return 'JGD2011_CS_VI';
  if (lonDeg < 137.9) return 'JGD2011_CS_VII';
  if (lonDeg < 139.1) return 'JGD2011_CS_VIII';
  return 'JGD2011_CS_IX';
}

export function latLonToCrs(
  latDeg: number,
  lonDeg: number,
  crsId: string,
  localOriginLat = 33.78,
  localOriginLon = 135.42
): { easting: number; northing: number } {
  const def = getCrsDef(crsId);
  if (def.type === 'local') {
    const latPerM = 1 / 111111;
    const cosLat = Math.max(Math.abs(Math.cos(deg2rad(localOriginLat))), 1e-6);
    const lonPerM = latPerM / cosLat;
    return {
      easting: (lonDeg - localOriginLon) / lonPerM,
      northing: (latDeg - localOriginLat) / latPerM
    };
  }
  return transverseMercatorForward(
    latDeg,
    lonDeg,
    def.originLatDeg,
    def.originLonDeg,
    def.scaleFactor,
    def.falseEasting,
    def.falseNorthing
  );
}

export function crsToLatLon(
  easting: number,
  northing: number,
  crsId: string,
  localOriginLat = 33.78,
  localOriginLon = 135.42
): { lat: number; lon: number } {
  const def = getCrsDef(crsId);
  if (def.type === 'local') {
    const latPerM = 1 / 111111;
    const cosLat = Math.max(Math.abs(Math.cos(deg2rad(localOriginLat))), 1e-6);
    const lonPerM = latPerM / cosLat;
    return {
      lat: localOriginLat + northing * latPerM,
      lon: localOriginLon + easting * lonPerM
    };
  }
  return transverseMercatorInverse(
    easting,
    northing,
    def.originLatDeg,
    def.originLonDeg,
    def.scaleFactor,
    def.falseEasting,
    def.falseNorthing
  );
}

/**
 * GSI Japan magnetic declination approximation (adapted from Compass2GIS).
 * Returns SIGNED degrees: negative for West declination (standard across Japan),
 * e.g. Wakayama ~ -7.8°.
 */
export function estimateJapanMagDeclinationDeg(latDeg: number, lonDeg: number): number {
  const dPhi = latDeg - 37.0;
  const dLam = lonDeg - 138.0;
  const westArcMin =
    501.0 +
    22.31 * dPhi -
    7.85 * dLam +
    0.54 * dPhi * dPhi -
    0.7 * dPhi * dLam -
    0.14 * dLam * dLam;
  return Math.round((-westArcMin / 60.0) * 100) / 100;
}

export function formatDms(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const mFull = (abs - d) * 60;
  const m = Math.floor(mFull);
  const s = (mFull - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(2).padStart(5, '0')}″${hemi}`;
}
