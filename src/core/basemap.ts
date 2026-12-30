import type { BasemapId, LocalRasterUnderlay, ProjectMeta } from './types';
import { crsToLatLon, latLonToCrs } from './crs';
import { deg2rad } from './sanitize';

export interface BasemapProvider {
  id: BasemapId;
  urlTemplate?: string;
  maxZoom: number;
  labelJa: string;
  labelEn: string;
  attributionJa: string;
  attributionEn: string;
  attributionUrl?: string;
}

export const BASEMAP_PROVIDERS: BasemapProvider[] = [
  {
    id: 'none',
    maxZoom: 18,
    labelJa: '背景なし',
    labelEn: 'None',
    attributionJa: '',
    attributionEn: ''
  },
  {
    id: 'gsi_pale',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
    maxZoom: 18,
    labelJa: '地理院 淡色地図',
    labelEn: 'GSI Pale',
    attributionJa: '出典: 国土地理院 (地理院タイル)',
    attributionEn: 'Source: GSI Japan',
    attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html'
  },
  {
    id: 'gsi_std',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png',
    maxZoom: 18,
    labelJa: '地理院 標準地図',
    labelEn: 'GSI Standard',
    attributionJa: '出典: 国土地理院 (地理院タイル)',
    attributionEn: 'Source: GSI Japan',
    attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html'
  },
  {
    id: 'gsi_photo',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    maxZoom: 18,
    labelJa: '地理院 空中写真',
    labelEn: 'GSI Aerial',
    attributionJa: '出典: 国土地理院 (地理院タイル)',
    attributionEn: 'Source: GSI Japan',
    attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html'
  },
  {
    id: 'gsi_hillshade',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/hillshademap/{z}/{x}/{y}.png',
    maxZoom: 16,
    labelJa: '地理院 陰影起伏',
    labelEn: 'GSI Hillshade',
    attributionJa: '出典: 国土地理院 (地理院タイル)',
    attributionEn: 'Source: GSI Japan',
    attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html'
  },
  {
    id: 'gsi_slope',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/slopemap/{z}/{x}/{y}.png',
    maxZoom: 15,
    labelJa: '地理院 傾斜量図',
    labelEn: 'GSI Slope',
    attributionJa: '出典: 国土地理院 (地理院タイル)',
    attributionEn: 'Source: GSI Japan',
    attributionUrl: 'https://maps.gsi.go.jp/development/ichiran.html'
  },
  {
    id: 'osm',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    labelJa: 'OpenStreetMap',
    labelEn: 'OpenStreetMap',
    attributionJa: '© OpenStreetMap contributors',
    attributionEn: '© OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright'
  },
  {
    id: 'local_raster',
    maxZoom: 22,
    labelJa: 'ローカル画像 (オフライン)',
    labelEn: 'Local Image (Offline)',
    attributionJa: 'ローカル背景画像',
    attributionEn: 'Local Raster Image'
  }
];

export function getBasemapProvider(id: BasemapId): BasemapProvider {
  return BASEMAP_PROVIDERS.find((p) => p.id === id) ?? BASEMAP_PROVIDERS[0];
}

export interface LocalBounds {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
}

export interface ProjectedTile {
  key: string;
  z: number;
  x: number;
  y: number;
  url: string;
  nw: { e: number; n: number }; // Local meters relative to project origin
  ne: { e: number; n: number };
  sw: { e: number; n: number };
}

const MAX_MERCATOR_LAT = 85.05112878;

function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function lon2tileX(lonDeg: number, z: number): number {
  const n = Math.pow(2, z);
  return Math.floor(((lonDeg + 180) / 360) * n);
}

export function lat2tileY(latDeg: number, z: number): number {
  const latRad = deg2rad(clampLat(latDeg));
  const n = Math.pow(2, z);
  return Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
}

export function tile2lon(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

export function tile2lat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/**
 * Computes SVG affine transform mapping unit square [0..1]x[0..1] (NW->NE, NW->SW)
 * to projected target coordinates (e.g., screen px or print mm).
 */
export function computeAffineMatrix(
  nwX: number,
  nwY: number,
  neX: number,
  neY: number,
  swX: number,
  swY: number
): string {
  const a = neX - nwX;
  const b = neY - nwY;
  const c = swX - nwX;
  const d = swY - nwY;
  return `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${nwX.toFixed(4)} ${nwY.toFixed(4)})`;
}

/**
 * Computes XYZ Web Mercator tiles covering `boundsLocal`, projected accurately into
 * project-local meters with NW, NE, and SW corners (preserving meridian convergence).
 */
export function computeVisibleTiles(
  boundsLocal: LocalBounds,
  pxPerMeter: number,
  project: ProjectMeta,
  basemapId: BasemapId,
  maxTiles = 48
): ProjectedTile[] {
  const provider = getBasemapProvider(basemapId);
  if (!provider.urlTemplate) return [];

  const originE = project.originEasting;
  const originN = project.originNorthing;

  const corners = [
    crsToLatLon(originE + boundsLocal.minE, originN + boundsLocal.maxN, project.crs, project.originLat, project.originLon),
    crsToLatLon(originE + boundsLocal.maxE, originN + boundsLocal.maxN, project.crs, project.originLat, project.originLon),
    crsToLatLon(originE + boundsLocal.minE, originN + boundsLocal.minN, project.crs, project.originLat, project.originLon),
    crsToLatLon(originE + boundsLocal.maxE, originN + boundsLocal.minN, project.crs, project.originLat, project.originLon)
  ];

  const minLat = Math.min(...corners.map((c) => c.lat));
  const maxLat = Math.max(...corners.map((c) => c.lat));
  const minLon = Math.min(...corners.map((c) => c.lon));
  const maxLon = Math.max(...corners.map((c) => c.lon));

  if (!Number.isFinite(minLat) || !Number.isFinite(maxLat) || !Number.isFinite(minLon) || !Number.isFinite(maxLon)) {
    return [];
  }

  const centerLat = clampLat((minLat + maxLat) / 2);
  const cosLat = Math.max(0.01, Math.cos(deg2rad(centerLat)));
  const rawZ = Math.log2(156543.03392 * cosLat * Math.max(0.001, pxPerMeter));
  let renderZ = Math.max(2, Math.min(provider.maxZoom, Math.round(rawZ)));

  const tileRangeForZ = (z: number) => {
    const maxIdx = Math.pow(2, z) - 1;
    const xMin = Math.max(0, Math.min(maxIdx, lon2tileX(minLon, z)));
    const xMax = Math.max(0, Math.min(maxIdx, lon2tileX(maxLon, z)));
    const yMin = Math.max(0, Math.min(maxIdx, lat2tileY(maxLat, z)));
    const yMax = Math.max(0, Math.min(maxIdx, lat2tileY(minLat, z)));
    return { xMin, xMax, yMin, yMax, count: (xMax - xMin + 1) * (yMax - yMin + 1) };
  };

  let range = tileRangeForZ(renderZ);
  while (range.count > maxTiles && renderZ > 2) {
    renderZ--;
    range = tileRangeForZ(renderZ);
  }

  const tiles: ProjectedTile[] = [];
  for (let x = range.xMin; x <= range.xMax; x++) {
    for (let y = range.yMin; y <= range.yMax; y++) {
      const nwCrs = latLonToCrs(tile2lat(y, renderZ), tile2lon(x, renderZ), project.crs, project.originLat, project.originLon);
      const neCrs = latLonToCrs(tile2lat(y, renderZ), tile2lon(x + 1, renderZ), project.crs, project.originLat, project.originLon);
      const swCrs = latLonToCrs(tile2lat(y + 1, renderZ), tile2lon(x, renderZ), project.crs, project.originLat, project.originLon);
      const url = provider.urlTemplate
        .replace('{z}', String(renderZ))
        .replace('{x}', String(x))
        .replace('{y}', String(y));
      tiles.push({
        key: `${basemapId}:${renderZ}:${x}:${y}`,
        z: renderZ,
        x,
        y,
        url,
        nw: { e: nwCrs.easting - originE, n: nwCrs.northing - originN },
        ne: { e: neCrs.easting - originE, n: neCrs.northing - originN },
        sw: { e: swCrs.easting - originE, n: swCrs.northing - originN }
      });
    }
  }
  return tiles;
}

export interface WorldFileParams {
  a: number; // pixel size in X (Easting) direction
  d: number; // rotation about Y axis
  b: number; // rotation about X axis
  e: number; // pixel size in Y (Northing) direction (usually negative)
  c: number; // X (Easting) coordinate of center of upper-left pixel
  f: number; // Y (Northing) coordinate of center of upper-left pixel
}

/**
 * Parses standard 6-line ESRI World File (.pgw / .jgw / .tfw / .wld).
 */
export function parseWorldFile(text: string): WorldFileParams {
  const nums = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 6)
    .map((l) => Number(l));

  if (nums.length < 6 || nums.some((n) => !Number.isFinite(n))) {
    throw new Error('World file must contain 6 finite numeric lines (A, D, B, E, C, F).');
  }
  return { a: nums[0], d: nums[1], b: nums[2], e: nums[3], c: nums[4], f: nums[5] };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1000, height: img.naturalHeight || 1000 });
    img.onerror = () => reject(new Error('Failed to decode raster image.'));
    img.src = dataUrl;
  });
}

/**
 * Builds an offline local raster underlay from an image file and optional ESRI World File.
 * If no world file is provided, fits the image centered behind `fallbackBounds` preserving aspect ratio.
 */
export async function buildLocalRasterUnderlay(
  imageFile: File,
  worldFileText: string | null,
  fallbackBounds: LocalBounds,
  project: ProjectMeta
): Promise<LocalRasterUnderlay> {
  const dataUrl = await readFileAsDataUrl(imageFile);
  const { width, height } = await getImageDimensions(dataUrl);

  if (worldFileText && worldFileText.trim().length > 0) {
    const wf = parseWorldFile(worldFileText);
    // ESRI world files specify center of upper-left pixel (0,0), so outer edge starts at (-0.5, -0.5)
    const pt = (col: number, row: number) => ({
      e: wf.a * col + wf.b * row + wf.c - project.originEasting,
      n: wf.d * col + wf.e * row + wf.f - project.originNorthing
    });
    return {
      name: imageFile.name,
      dataUrl,
      widthPx: width,
      heightPx: height,
      nw: pt(-0.5, -0.5),
      ne: pt(width - 0.5, -0.5),
      sw: pt(-0.5, height - 0.5),
      hasWorldFile: true
    };
  }

  // Auto-fit behind current survey bounds preserving aspect ratio
  const cx = (fallbackBounds.minE + fallbackBounds.maxE) / 2;
  const cy = (fallbackBounds.minN + fallbackBounds.maxN) / 2;
  const bW = Math.max(20, (fallbackBounds.maxE - fallbackBounds.minE) * 1.35);
  const bH = Math.max(20, (fallbackBounds.maxN - fallbackBounds.minN) * 1.35);
  const aspect = width / Math.max(1, height);
  let wM = bW;
  let hM = bW / aspect;
  if (hM < bH) {
    hM = bH;
    wM = bH * aspect;
  }

  return {
    name: imageFile.name,
    dataUrl,
    widthPx: width,
    heightPx: height,
    nw: { e: cx - wM / 2, n: cy + hM / 2 },
    ne: { e: cx + wM / 2, n: cy + hM / 2 },
    sw: { e: cx - wM / 2, n: cy - hM / 2 },
    hasWorldFile: false
  };
}
