import type {
  BasemapId,
  CadSubTab,
  ComputedSurveyResult,
  CorrectionMethod,
  ImportedSurveyPayload,
  LayerVisibility,
  LocalRasterUnderlay,
  PrintLayout,
  ProfileResult,
  SurveyObservation,
  SylvaProject,
  TrilaterationResult,
  WorkspaceId
} from './types';
import { computeCompassSurvey } from './compass';
import { computeTrilateration } from './trilateration';
import { computeLongitudinalProfile } from './profile';
import { latLonToCrs } from './crs';
import { isForbiddenKey, sanitizeFiniteNumber, sanitizeStationId } from './sanitize';

const AUTOSAVE_KEY = 'sylvazero_v01_autosave';
const BASEMAP_STORAGE_KEY = 'sylvazero_v01_basemap';
const MAX_HISTORY = 100;

export function createKishuSampleProject(): SylvaProject {
  const originLat = 33.78;
  const originLon = 135.42;
  const crs = 'JGD2011_CS_VI';
  const originCrs = latLonToCrs(originLat, originLon, crs, originLat, originLon);

  const observations: SurveyObservation[] = [
    { id: 'obs_1', from: 'P1', to: 'P2', azimuthDeg: 62.8, slopeDeg: 12.0, slopeDist: 34.5, isTieLine: false },
    { id: 'obs_2', from: 'P2', to: 'P3', azimuthDeg: 115.8, slopeDeg: 8.0, slopeDist: 28.2, isTieLine: false },
    { id: 'obs_3', from: 'P3', to: 'P4', azimuthDeg: 169.8, slopeDeg: -4.0, slopeDist: 30.8, isTieLine: false },
    { id: 'obs_4', from: 'P4', to: 'P5', azimuthDeg: 212.8, slopeDeg: -11.0, slopeDist: 26.4, isTieLine: false },
    { id: 'obs_5', from: 'P5', to: 'P6', azimuthDeg: 155.8, slopeDeg: -6.0, slopeDist: 18.6, isTieLine: false },
    { id: 'obs_6', from: 'P6', to: 'P7', azimuthDeg: 261.8, slopeDeg: -9.0, slopeDist: 42.1, isTieLine: false },
    { id: 'obs_7', from: 'P7', to: 'P8', azimuthDeg: 315.8, slopeDeg: 5.0, slopeDist: 31.4, isTieLine: false },
    { id: 'obs_8', from: 'P8', to: 'P1', azimuthDeg: 10.5, slopeDeg: 2.1, slopeDist: 50.15, isTieLine: false },
    { id: 'obs_9', from: 'P1', to: 'BM1', azimuthDeg: 240.0, slopeDeg: -3.5, slopeDist: 18.5, isTieLine: true, note: '林道交点 / Road junction' }
  ];

  return {
    schemaVersion: '0.1.0',
    project: {
      name: '令和8年度 紀州モデル林分測量',
      crs,
      originLat,
      originLon,
      originEasting: originCrs.easting,
      originNorthing: originCrs.northing,
      originElevation: 120.0,
      magneticDeclinationDeg: -7.8,
      unit: 'm',
      surveyor: '森林調査班',
      surveyDate: '2026-12-30',
      location: '和歌山県日高川町'
    },
    surveys: [
      {
        id: 'srv_01',
        name: '第1林班 コンパス測量',
        type: 'compass',
        correctionMethod: 'compass_rule',
        observations
      }
    ],
    features: [
      {
        id: 'feat_parcel_01',
        name: '第1林班 対象区画',
        layer: 'boundary',
        geometryType: 'Polygon',
        pointRefs: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']
      }
    ],
    profiles: [
      {
        id: 'prof_01',
        name: '外周縦断図',
        scaleH: 500,
        scaleV: 100,
        datum: null,
        stations: [],
        plannedGradePct: null
      }
    ],
    printLayout: {
      paper: 'A3',
      orientation: 'landscape',
      scale: 'auto',
      showGrid: true,
      showLabels: true,
      showEdgeLabels: true,
      showTriangles: false,
      showAreaTable: true,
      showBasemap: true,
      titleBlock: {
        drawingTitle: '林分実測平面図',
        siteName: '紀州モデル林分',
        compartment: '第1林班 い小班',
        surveyor: '森林調査班',
        surveyDate: '2026-12-30',
        organization: 'SylvaZero Field Office',
        remarks: 'JGD2011 第6系 / 磁気偏角 -7.8° / コンパス法補正'
      }
    }
  };
}

export function createBlankProject(): SylvaProject {
  const sample = createKishuSampleProject();
  sample.project.name = '新規測量案件';
  sample.project.location = '';
  sample.project.surveyor = '';
  sample.surveys[0].observations = [
    { id: 'obs_1', from: 'P1', to: 'P2', azimuthDeg: 0, slopeDeg: 0, slopeDist: 20, isTieLine: false },
    { id: 'obs_2', from: 'P2', to: 'P3', azimuthDeg: 90, slopeDeg: 0, slopeDist: 20, isTieLine: false },
    { id: 'obs_3', from: 'P3', to: 'P4', azimuthDeg: 180, slopeDeg: 0, slopeDist: 20, isTieLine: false },
    { id: 'obs_4', from: 'P4', to: 'P1', azimuthDeg: 270, slopeDeg: 0, slopeDist: 20, isTieLine: false }
  ];
  sample.printLayout.titleBlock.drawingTitle = '実測平面図';
  sample.printLayout.titleBlock.siteName = '';
  sample.printLayout.titleBlock.compartment = '';
  sample.printLayout.titleBlock.remarks = '';
  return sample;
}

function cloneProject(p: SylvaProject): SylvaProject {
  return JSON.parse(JSON.stringify(p)) as SylvaProject;
}

export function validateAndSanitizeProject(raw: unknown): SylvaProject {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid .szproj.json format: root must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  for (const k of Object.keys(obj)) {
    if (isForbiddenKey(k)) throw new Error('Forbidden key in project file.');
  }

  const base = createKishuSampleProject();
  const prj = (obj.project ?? {}) as Record<string, unknown>;
  const surveys = Array.isArray(obj.surveys) ? obj.surveys : [];
  const firstSrv = (surveys[0] ?? {}) as Record<string, unknown>;
  const obsRaw = Array.isArray(firstSrv.observations) ? firstSrv.observations : [];

  const observations: SurveyObservation[] = obsRaw.map((item, idx) => {
    const o = (item ?? {}) as Record<string, unknown>;
    return {
      id: typeof o.id === 'string' && o.id ? o.id.slice(0, 48) : `obs_${idx + 1}`,
      from: sanitizeStationId(o.from, `P${idx + 1}`),
      to: sanitizeStationId(o.to, `P${idx + 2}`),
      azimuthDeg: sanitizeFiniteNumber(o.azimuthDeg, 0, -360, 720),
      slopeDeg: sanitizeFiniteNumber(o.slopeDeg, 0, -89.9, 89.9),
      slopeDist: sanitizeFiniteNumber(o.slopeDist, 0, 0, 100000),
      isTieLine: Boolean(o.isTieLine),
      note: typeof o.note === 'string' ? o.note.slice(0, 120) : undefined
    };
  });

  const corr = firstSrv.correctionMethod;
  const correctionMethod: CorrectionMethod =
    corr === 'compass_rule' || corr === 'transit_rule' || corr === 'none' ? corr : 'compass_rule';

  const originLat = sanitizeFiniteNumber(prj.originLat, base.project.originLat, -90, 90);
  const originLon = sanitizeFiniteNumber(prj.originLon, base.project.originLon, -180, 180);
  const crs = typeof prj.crs === 'string' && prj.crs.trim() ? prj.crs.trim() : base.project.crs;
  const originCrs = latLonToCrs(originLat, originLon, crs, originLat, originLon);

  const profRaw = Array.isArray(obj.profiles) ? ((obj.profiles[0] ?? {}) as Record<string, unknown>) : {};
  const plRaw = (obj.printLayout ?? {}) as Record<string, unknown>;
  const tbRaw = (plRaw.titleBlock ?? {}) as Record<string, unknown>;

  const paper = plRaw.paper === 'A4' || plRaw.paper === 'A3' || plRaw.paper === 'A1' ? plRaw.paper : 'A3';
  const orientation = plRaw.orientation === 'portrait' ? 'portrait' : 'landscape';
  const rawScale = plRaw.scale;
  const scale =
    rawScale === 250 || rawScale === 500 || rawScale === 1000 || rawScale === 2000 || rawScale === 5000
      ? rawScale
      : 'auto';

  return {
    schemaVersion: '0.1.0',
    project: {
      name: typeof prj.name === 'string' && prj.name.trim() ? prj.name.trim().slice(0, 120) : base.project.name,
      crs,
      originLat,
      originLon,
      originEasting: originCrs.easting,
      originNorthing: originCrs.northing,
      originElevation: sanitizeFiniteNumber(prj.originElevation, 120, -500, 9000),
      magneticDeclinationDeg: sanitizeFiniteNumber(prj.magneticDeclinationDeg, 0, -45, 45),
      unit: 'm',
      surveyor: typeof prj.surveyor === 'string' ? prj.surveyor.slice(0, 80) : '',
      surveyDate: typeof prj.surveyDate === 'string' ? prj.surveyDate.slice(0, 20) : base.project.surveyDate,
      location: typeof prj.location === 'string' ? prj.location.slice(0, 120) : ''
    },
    surveys: [
      {
        id: typeof firstSrv.id === 'string' ? firstSrv.id.slice(0, 48) : 'srv_01',
        name: typeof firstSrv.name === 'string' ? firstSrv.name.slice(0, 100) : 'Survey 1',
        type: 'compass',
        correctionMethod,
        observations
      }
    ],
    features: base.features,
    profiles: [
      {
        id: 'prof_01',
        name: typeof profRaw.name === 'string' ? profRaw.name.slice(0, 80) : '外周縦断図',
        scaleH: sanitizeFiniteNumber(profRaw.scaleH, 500, 50, 10000),
        scaleV: sanitizeFiniteNumber(profRaw.scaleV, 100, 10, 5000),
        datum: typeof profRaw.datum === 'number' && Number.isFinite(profRaw.datum) ? profRaw.datum : null,
        plannedGradePct:
          typeof profRaw.plannedGradePct === 'number' && Number.isFinite(profRaw.plannedGradePct)
            ? profRaw.plannedGradePct
            : null,
        stations: []
      }
    ],
    printLayout: {
      paper,
      orientation,
      scale,
      showGrid: plRaw.showGrid !== false,
      showLabels: plRaw.showLabels !== false,
      showEdgeLabels: plRaw.showEdgeLabels !== false,
      showTriangles: Boolean(plRaw.showTriangles),
      showAreaTable: plRaw.showAreaTable !== false,
      showBasemap: plRaw.showBasemap !== false,
      titleBlock: {
        drawingTitle: typeof tbRaw.drawingTitle === 'string' ? tbRaw.drawingTitle.slice(0, 80) : base.printLayout.titleBlock.drawingTitle,
        siteName: typeof tbRaw.siteName === 'string' ? tbRaw.siteName.slice(0, 80) : '',
        compartment: typeof tbRaw.compartment === 'string' ? tbRaw.compartment.slice(0, 80) : '',
        surveyor: typeof tbRaw.surveyor === 'string' ? tbRaw.surveyor.slice(0, 80) : '',
        surveyDate: typeof tbRaw.surveyDate === 'string' ? tbRaw.surveyDate.slice(0, 20) : base.project.surveyDate,
        organization: typeof tbRaw.organization === 'string' ? tbRaw.organization.slice(0, 80) : 'SylvaZero Field Office',
        remarks: typeof tbRaw.remarks === 'string' ? tbRaw.remarks.slice(0, 200) : ''
      }
    }
  };
}

export interface UIState {
  workspace: WorkspaceId;
  cadSubTab: CadSubTab;
  selectedStationId: string | null;
  selectedObsId: string | null;
  layers: LayerVisibility;
  basemap: BasemapId;
  basemapOpacity: number;
  localRaster: LocalRasterUnderlay | null;
  lastSavedAt: string | null;
  useCrsInCoordTable: boolean;
}

const VALID_BASEMAPS: Set<BasemapId> = new Set([
  'none', 'gsi_pale', 'gsi_std', 'gsi_photo', 'gsi_hillshade', 'gsi_slope', 'osm', 'local_raster'
]);

function loadSavedBasemap(): BasemapId {
  try {
    const v = localStorage.getItem(BASEMAP_STORAGE_KEY) as BasemapId | null;
    if (v && VALID_BASEMAPS.has(v) && v !== 'local_raster') return v;
  } catch {
    // Ignore storage errors
  }
  return 'gsi_pale';
}

type Listener = (reason: 'data' | 'ui' | 'selection') => void;

export class ProjectStore {
  private data: SylvaProject;
  private undoStack: SylvaProject[] = [];
  private redoStack: SylvaProject[] = [];
  private listeners = new Set<Listener>();
  private autosaveTimer: number | null = null;

  public computed: ComputedSurveyResult;
  public trilateration: TrilaterationResult;
  public profile: ProfileResult;

  public ui: UIState = {
    workspace: 'survey',
    cadSubTab: 'coord',
    selectedStationId: null,
    selectedObsId: null,
    layers: {
      grid: true,
      traverse: true,
      boundaryFill: true,
      stationLabels: true,
      edgeLabels: true,
      triangles: false,
      closureVector: true
    },
    basemap: loadSavedBasemap(),
    basemapOpacity: 0.78,
    localRaster: null,
    lastSavedAt: null,
    useCrsInCoordTable: false
  };

  constructor() {
    this.data = this.loadInitial();
    const res = this.recompute();
    this.computed = res.computed;
    this.trilateration = res.trilateration;
    this.profile = res.profile;
  }

  private loadInitial(): SylvaProject {
    try {
      const saved = localStorage.getItem(AUTOSAVE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return validateAndSanitizeProject(parsed);
      }
    } catch {
      // Fallback to Kishu model sample
    }
    return createKishuSampleProject();
  }

  private recompute(): {
    computed: ComputedSurveyResult;
    trilateration: TrilaterationResult;
    profile: ProfileResult;
  } {
    const srv = this.data.surveys[0];
    const computed = computeCompassSurvey(srv.observations, {
      crs: this.data.project.crs,
      originLat: this.data.project.originLat,
      originLon: this.data.project.originLon,
      originElevation: this.data.project.originElevation,
      magneticDeclinationDeg: this.data.project.magneticDeclinationDeg,
      correctionMethod: srv.correctionMethod
    });
    const trilateration = computeTrilateration(computed.boundaryPolygon);
    const profCfg = this.data.profiles[0];
    const profile = computeLongitudinalProfile(
      computed.segments,
      profCfg?.plannedGradePct ?? null,
      profCfg?.datum ?? null
    );
    return { computed, trilateration, profile };
  }

  private syncAndNotify(reason: 'data' | 'ui' | 'selection', scheduleSave = true): void {
    if (reason === 'data') {
      const res = this.recompute();
      this.computed = res.computed;
      this.trilateration = res.trilateration;
      this.profile = res.profile;
      // Keep originEasting/Northing synced in snapshot
      const originCrs = latLonToCrs(
        this.data.project.originLat,
        this.data.project.originLon,
        this.data.project.crs,
        this.data.project.originLat,
        this.data.project.originLon
      );
      this.data.project.originEasting = originCrs.easting;
      this.data.project.originNorthing = originCrs.northing;

      if (scheduleSave) {
        this.scheduleAutosave();
      }
    }
    for (const l of this.listeners) {
      l(reason);
    }
  }

  private scheduleAutosave(): void {
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
    }
    this.autosaveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(this.data));
        const now = new Date();
        this.ui.lastSavedAt = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
        for (const l of this.listeners) l('ui');
      } catch {
        // Ignore quota errors on restricted file:// environments
      }
    }, 350);
  }

  public getProject(): SylvaProject {
    return this.data;
  }

  public getObservations(): SurveyObservation[] {
    return this.data.surveys[0].observations;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public mutate(mutator: (draft: SylvaProject) => void, recordUndo = true): void {
    if (recordUndo) {
      this.undoStack.push(cloneProject(this.data));
      if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
      this.redoStack = [];
    }
    mutator(this.data);
    this.syncAndNotify('data');
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): void {
    if (this.undoStack.length === 0) return;
    this.redoStack.push(cloneProject(this.data));
    this.data = this.undoStack.pop()!;
    this.syncAndNotify('data');
  }

  public redo(): void {
    if (this.redoStack.length === 0) return;
    this.undoStack.push(cloneProject(this.data));
    this.data = this.redoStack.pop()!;
    this.syncAndNotify('data');
  }

  public setWorkspace(ws: WorkspaceId): void {
    this.ui.workspace = ws;
    if (ws === 'cad' && this.ui.cadSubTab === 'trilateration') {
      this.ui.layers.triangles = true;
    }
    this.syncAndNotify('ui', false);
  }

  public setCadSubTab(tab: CadSubTab): void {
    this.ui.cadSubTab = tab;
    if (tab === 'trilateration') {
      this.ui.layers.triangles = true;
    }
    this.syncAndNotify('ui', false);
  }

  public toggleLayer(key: keyof LayerVisibility): void {
    this.ui.layers[key] = !this.ui.layers[key];
    this.syncAndNotify('ui', false);
  }

  public setBasemap(id: BasemapId): void {
    this.ui.basemap = id;
    if (id !== 'local_raster') {
      try {
        localStorage.setItem(BASEMAP_STORAGE_KEY, id);
      } catch {
        // Ignore storage errors
      }
    }
    this.syncAndNotify('ui', false);
  }

  public setBasemapOpacity(opacity: number): void {
    this.ui.basemapOpacity = Math.max(0.1, Math.min(1, opacity));
    this.syncAndNotify('ui', false);
  }

  public setLocalRaster(raster: LocalRasterUnderlay | null): void {
    this.ui.localRaster = raster;
    if (raster) {
      this.ui.basemap = 'local_raster';
    }
    this.syncAndNotify('ui', false);
  }

  public selectStation(stationId: string | null): void {
    this.ui.selectedStationId = stationId;
    if (stationId) {
      const seg = this.computed.segments.find((s) => s.to === stationId) ??
        this.computed.segments.find((s) => s.from === stationId);
      this.ui.selectedObsId = seg?.obsId ?? null;
    }
    this.syncAndNotify('selection', false);
  }

  public selectObservation(obsId: string | null): void {
    this.ui.selectedObsId = obsId;
    if (obsId) {
      const obs = this.getObservations().find((o) => o.id === obsId);
      this.ui.selectedStationId = obs?.to ?? null;
    }
    this.syncAndNotify('selection', false);
  }

  public setCorrectionMethod(method: CorrectionMethod): void {
    this.mutate((d) => {
      d.surveys[0].correctionMethod = method;
    });
  }

  public loadProject(project: SylvaProject): void {
    this.undoStack.push(cloneProject(this.data));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
    this.data = cloneProject(project);
    this.ui.selectedStationId = null;
    this.ui.selectedObsId = null;
    this.syncAndNotify('data');
  }

  public applyImportedPayload(payload: ImportedSurveyPayload): void {
    if (payload.fullProject) {
      this.loadProject(payload.fullProject);
      return;
    }
    this.mutate((d) => {
      if (payload.name) d.project.name = payload.name;
      if (payload.crs) d.project.crs = payload.crs;
      if (typeof payload.originLat === 'number') d.project.originLat = payload.originLat;
      if (typeof payload.originLon === 'number') d.project.originLon = payload.originLon;
      if (typeof payload.originElevation === 'number') d.project.originElevation = payload.originElevation;
      if (typeof payload.magneticDeclinationDeg === 'number') {
        d.project.magneticDeclinationDeg = payload.magneticDeclinationDeg;
      }
      d.surveys[0].observations = payload.observations.map((o) => ({ ...o }));
      // When importing coordinate-derived data, default to exact (no Bowditch warp) or compass_rule
      d.surveys[0].correctionMethod = payload.sourceFormat === 'csv' ? 'compass_rule' : 'none';
      d.printLayout.titleBlock.siteName = payload.name ?? d.printLayout.titleBlock.siteName;
    });
  }

  public updatePrintLayout(patch: Partial<PrintLayout>): void {
    this.mutate((d) => {
      d.printLayout = {
        ...d.printLayout,
        ...patch,
        titleBlock: patch.titleBlock
          ? { ...d.printLayout.titleBlock, ...patch.titleBlock }
          : d.printLayout.titleBlock
      };
    }, false);
  }

  public serializeProject(): string {
    // Sync feature pointRefs & trilateration summary into exported JSON
    const snapshot = cloneProject(this.data);
    snapshot.features = [
      {
        id: 'feat_parcel_01',
        name: snapshot.project.name,
        layer: 'boundary',
        geometryType: 'Polygon',
        pointRefs: this.computed.boundaryPolygon.map((s) => s.id),
        coords: this.computed.boundaryPolygon.map((s) => [
          Number(s.lon.toFixed(8)),
          Number(s.lat.toFixed(8)),
          Number(s.elevation.toFixed(3))
        ]),
        trilateration: {
          triangles: this.trilateration.triangles.map((t) => ({
            a: t.a.id,
            b: t.b.id,
            c: t.c.id,
            horizAreaM2: Number(t.horizAreaM2.toFixed(3)),
            slopeAreaM2: Number(t.slopeAreaM2.toFixed(3))
          })),
          slopeAreaM2: Number(this.trilateration.slopeAreaM2.toFixed(3)),
          horizAreaM2: Number(this.trilateration.horizAreaM2.toFixed(3))
        }
      }
    ];
    return JSON.stringify(snapshot, null, 2);
  }
}
