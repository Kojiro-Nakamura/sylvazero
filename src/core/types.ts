export type WorkspaceId = 'survey' | 'cad' | 'exchange' | 'print';
export type CadSubTab = 'coord' | 'trilateration' | 'profile';
export type CorrectionMethod = 'compass_rule' | 'transit_rule' | 'none';
export type PaperSize = 'A4' | 'A3' | 'A1';
export type PaperOrientation = 'landscape' | 'portrait';
export type ScaleOption = 'auto' | 250 | 500 | 1000 | 2000 | 5000;
export type CoordinateMode = 'local' | 'crs';
export type Lang = 'ja' | 'en';
export type ThemeMode = 'light' | 'dark';
export type BasemapId =
  | 'none'
  | 'gsi_pale'
  | 'gsi_std'
  | 'gsi_photo'
  | 'gsi_hillshade'
  | 'gsi_slope'
  | 'osm'
  | 'local_raster';

export interface LocalRasterUnderlay {
  name: string;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  nw: { e: number; n: number }; // Local meters relative to project origin
  ne: { e: number; n: number };
  sw: { e: number; n: number };
  hasWorldFile: boolean;
}

export interface ProjectMeta {
  name: string;
  crs: string; // e.g., 'JGD2011_CS_VI', 'UTM_53N', 'LOCAL'
  originLat: number;
  originLon: number;
  originEasting: number;
  originNorthing: number;
  originElevation: number;
  magneticDeclinationDeg: number; // Negative = West (e.g. -7.8 in Japan)
  unit: 'm';
  surveyor: string;
  surveyDate: string;
  location: string;
}

export interface SurveyObservation {
  id: string;
  from: string;
  to: string;
  azimuthDeg: number; // Magnetic azimuth if declination applied, otherwise grid/true
  slopeDeg: number;   // Vertical/elevation angle in degrees (+ up, - down)
  slopeDist: number;  // Slope distance in meters
  isTieLine: boolean; // If true, dashed branch/tie leg excluded from main boundary polygon
  note?: string;
}

export interface SurveyData {
  id: string;
  name: string;
  type: 'compass' | 'gnss' | 'coordinate';
  correctionMethod: CorrectionMethod;
  observations: SurveyObservation[];
  stations?: Array<{
    id: string;
    azimuthDeg?: number;
    slopeDeg?: number;
    slopeDist?: number;
    easting?: number;
    northing?: number;
    z?: number;
  }>;
}

export interface GeoFeature {
  id: string;
  name: string;
  layer: string;
  geometryType: 'Polygon' | 'LineString' | 'Point';
  pointRefs: string[];
  coords?: Array<[number, number, number]>;
  trilateration?: {
    triangles: Array<{ a: string; b: string; c: string; horizAreaM2: number; slopeAreaM2: number }>;
    slopeAreaM2: number;
    horizAreaM2: number;
  };
}

export interface ProfileSettings {
  id: string;
  name: string;
  scaleH: number; // e.g., 500 for 1:500
  scaleV: number; // e.g., 100 for 1:100
  datum?: number | null; // null = auto
  stations: Array<{
    id: string;
    chainage: number;
    elevation: number;
    plannedElevation?: number | null;
  }>;
  plannedGradePct?: number | null;
}

export interface TitleBlock {
  drawingTitle: string;
  siteName: string;
  compartment: string;
  surveyor: string;
  surveyDate: string;
  organization: string;
  remarks: string;
}

export interface PrintLayout {
  paper: PaperSize;
  orientation: PaperOrientation;
  scale: ScaleOption;
  showGrid: boolean;
  showLabels: boolean;
  showEdgeLabels: boolean;
  showTriangles: boolean;
  showAreaTable: boolean;
  showBasemap: boolean;
  titleBlock: TitleBlock;
}

export interface SylvaProject {
  schemaVersion: '0.1.0';
  project: ProjectMeta;
  surveys: SurveyData[];
  features: GeoFeature[];
  profiles: ProfileSettings[];
  printLayout: PrintLayout;
}

export interface ComputedStation {
  id: string;
  order: number;
  isMain: boolean;
  rawLocalE: number;
  rawLocalN: number;
  rawLocalZ: number;
  localE: number; // +East from origin station (m)
  localN: number; // +North from origin station (m)
  localZ: number; // +Up from origin station (m)
  easting: number; // Projected Easting (m)
  northing: number; // Projected Northing (m)
  elevation: number; // Orthometric/assumed elevation (m)
  lat: number; // WGS84 latitude (deg)
  lon: number; // WGS84 longitude (deg)
  utmZone: string;
  utmEasting: number;
  utmNorthing: number;
}

export interface ComputedSegment {
  obsId: string;
  index: number;
  from: string;
  to: string;
  type: 'main' | 'branch';
  isTieLine: boolean;
  azimuthDeg: number;
  trueAzimuthDeg: number;
  slopeDeg: number;
  slopeDist: number;
  horizDist: number;
  rawDE: number;
  rawDN: number;
  rawDZ: number;
  adjDE: number;
  adjDN: number;
  adjDZ: number;
  fromStation: ComputedStation;
  toStation: ComputedStation;
}

export type AccuracyGrade = 'excellent' | 'pass' | 'warn' | 'open';

export interface ClosureSummary {
  isClosed: boolean;
  totalHorizDist: number;
  totalSlopeDist: number;
  errE: number;
  errN: number;
  errZ: number;
  linearError: number;
  closureRatio: number | null; // e.g., 420 means 1/420
  accuracyGrade: AccuracyGrade;
  firstStationId: string;
  lastMainStationId: string;
  rawEndLocalE: number;
  rawEndLocalN: number;
  rawEndLocalZ: number;
}

export interface CoordAreaRow {
  id: string;
  northingX: number; // Japanese X = North (local or CRS)
  eastingY: number;  // Japanese Y = East (local or CRS)
  diffY: number;     // Y_{i+1} - Y_{i-1}
  term: number;      // X_i * (Y_{i+1} - Y_{i-1})
}

export interface ComputedSurveyResult {
  stations: ComputedStation[];
  stationMap: Map<string, ComputedStation>;
  segments: ComputedSegment[];
  closure: ClosureSummary;
  boundaryPolygon: ComputedStation[]; // Ordered vertices (excluding repeated closing vertex)
  coordAreaRows: CoordAreaRow[];
  doubleAreaM2: number;
  areaM2: number;
  areaHa: number;
  perimeterM: number;
  slopePerimeterM: number;
  unresolvedObservations: SurveyObservation[];
}

export interface TriangleItem {
  id: string;
  a: ComputedStation;
  b: ComputedStation;
  c: ComputedStation;
  baseFrom: ComputedStation;
  baseTo: ComputedStation;
  apex: ComputedStation;
  footLocalE: number;
  footLocalN: number;
  baseLengthM: number;
  heightM: number;
  horizAreaM2: number;
  slopeAreaM2: number;
  slopeDeg: number;
}

export interface TrilaterationResult {
  triangles: TriangleItem[];
  horizAreaM2: number;
  horizAreaHa: number;
  slopeAreaM2: number;
  slopeAreaHa: number;
  avgSlopeFactor: number;
  avgSlopeDeg: number;
}

export interface ProfileStationRow {
  index: number;
  id: string;
  singleDist: number;
  chainage: number;
  groundElev: number;
  plannedElev: number | null;
  cutFill: number | null; // planned - ground (+ fill, - cut)
  gradePct: number | null;
  slopeDeg: number | null;
}

export interface ProfileResult {
  rows: ProfileStationRow[];
  totalLength: number;
  minElev: number;
  maxElev: number;
  autoDatum: number;
  elevGain: number;
  elevLoss: number;
  maxGradePct: number;
}

export interface LayerVisibility {
  grid: boolean;
  traverse: boolean;
  boundaryFill: boolean;
  stationLabels: boolean;
  edgeLabels: boolean;
  triangles: boolean;
  closureVector: boolean;
}

export interface CrsDef {
  id: string;
  type: 'jgd2011' | 'utm' | 'local';
  epsg?: number;
  zone?: number;
  hemisphere?: 'N' | 'S';
  originLatDeg: number;
  originLonDeg: number;
  scaleFactor: number;
  falseEasting: number;
  falseNorthing: number;
  labelJa: string;
  labelEn: string;
}

export interface ImportedSurveyPayload {
  sourceFormat: 'szproj' | 'sima' | 'geojson' | 'gpx' | 'kml' | 'csv';
  fileName: string;
  encodingUsed?: string;
  name?: string;
  crs?: string;
  originLat?: number;
  originLon?: number;
  originElevation?: number;
  magneticDeclinationDeg?: number;
  observations: SurveyObservation[];
  pointCount: number;
  previewSummary: string;
  fullProject?: SylvaProject;
}
