import type {
  ComputedSurveyResult,
  CoordinateMode,
  ProfileResult,
  SylvaProject,
  TrilaterationResult
} from '../core/types';
import { fmt } from '../core/sanitize';

export interface DxfExportOptions {
  coordinateMode: CoordinateMode; // 'local' (Zuno RAPID / Jw_cad friendly) or 'crs' (1:1 public coords)
  includeTriangles: boolean;
  includeLabels: boolean;
  includeGrid?: boolean;
  textHeight?: number;
}

class DxfR12Writer {
  private lines: string[] = [];

  private push(code: number | string, value: string | number): void {
    this.lines.push(String(code), String(value));
  }

  private layerTable(layers: Array<{ name: string; color: number }>): void {
    this.push(0, 'SECTION');
    this.push(2, 'TABLES');
    this.push(0, 'TABLE');
    this.push(2, 'LAYER');
    this.push(70, layers.length);
    for (const l of layers) {
      this.push(0, 'LAYER');
      this.push(2, l.name);
      this.push(70, 0);
      this.push(62, l.color);
      this.push(6, 'CONTINUOUS');
    }
    this.push(0, 'ENDTAB');
    this.push(0, 'ENDSEC');
  }

  begin(minX: number, minY: number, maxX: number, maxY: number, layers: Array<{ name: string; color: number }>): void {
    this.push(0, 'SECTION');
    this.push(2, 'HEADER');
    this.push(9, '$ACADVER');
    this.push(1, 'AC1009'); // AutoCAD R12 for maximum CAD compatibility
    this.push(9, '$INSUNITS');
    this.push(70, 6); // meters
    this.push(9, '$EXTMIN');
    this.push(10, fmt(minX, 4));
    this.push(20, fmt(minY, 4));
    this.push(30, '0.0');
    this.push(9, '$EXTMAX');
    this.push(10, fmt(maxX, 4));
    this.push(20, fmt(maxY, 4));
    this.push(30, '0.0');
    this.push(0, 'ENDSEC');
    this.layerTable(layers);
    this.push(0, 'SECTION');
    this.push(2, 'ENTITIES');
  }

  addLine(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    layer: string,
    color?: number
  ): void {
    this.push(0, 'LINE');
    this.push(8, layer);
    if (color !== undefined) this.push(62, color);
    this.push(10, fmt(x1, 4));
    this.push(20, fmt(y1, 4));
    this.push(30, fmt(z1, 4));
    this.push(11, fmt(x2, 4));
    this.push(21, fmt(y2, 4));
    this.push(31, fmt(z2, 4));
  }

  addPolyline(
    pts: Array<{ x: number; y: number; z: number }>,
    closed: boolean,
    layer: string,
    color?: number
  ): void {
    if (pts.length < 2) return;
    // R12 POLYLINE + VERTEX + SEQEND (never LWPOLYLINE)
    this.push(0, 'POLYLINE');
    this.push(8, layer);
    if (color !== undefined) this.push(62, color);
    this.push(66, 1);
    this.push(10, '0.0');
    this.push(20, '0.0');
    this.push(30, '0.0');
    this.push(70, closed ? 1 : 0);

    for (const p of pts) {
      this.push(0, 'VERTEX');
      this.push(8, layer);
      this.push(10, fmt(p.x, 4));
      this.push(20, fmt(p.y, 4));
      this.push(30, fmt(p.z, 4));
    }
    this.push(0, 'SEQEND');
    this.push(8, layer);
  }

  addCircle(x: number, y: number, z: number, radius: number, layer: string, color?: number): void {
    this.push(0, 'CIRCLE');
    this.push(8, layer);
    if (color !== undefined) this.push(62, color);
    this.push(10, fmt(x, 4));
    this.push(20, fmt(y, 4));
    this.push(30, fmt(z, 4));
    this.push(40, fmt(radius, 4));
  }

  addText(
    text: string,
    x: number,
    y: number,
    z: number,
    height: number,
    layer: string,
    color?: number,
    rotationDeg = 0
  ): void {
    const cleanText = String(text ?? '').replace(/[\r\n]+/g, ' ');
    this.push(0, 'TEXT');
    this.push(8, layer);
    if (color !== undefined) this.push(62, color);
    this.push(10, fmt(x, 4));
    this.push(20, fmt(y, 4));
    this.push(30, fmt(z, 4));
    this.push(40, fmt(Math.max(0.05, height), 4));
    this.push(1, cleanText);
    if (Math.abs(rotationDeg) > 1e-4) {
      this.push(50, fmt(rotationDeg, 3));
    }
  }

  end(): string {
    this.push(0, 'ENDSEC');
    this.push(0, 'EOF');
    // Mandatory CRLF (\r\n) for Japanese legacy CAD compatibility
    return this.lines.join('\r\n') + '\r\n';
  }
}

export function exportSurveyToDxf(
  _project: SylvaProject,
  computed: ComputedSurveyResult,
  trilateration: TrilaterationResult,
  options: DxfExportOptions
): string {
  const useCrs = options.coordinateMode === 'crs';
  const getXY = (st: { localE: number; localN: number; easting: number; northing: number }) => ({
    x: useCrs ? st.easting : st.localE,
    y: useCrs ? st.northing : st.localN
  });

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const st of computed.stations) {
    const p = getXY(st);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 100; maxY = 100;
  }
  const span = Math.max(maxX - minX, maxY - minY, 20);
  const textH = options.textHeight ?? Math.max(0.8, span * 0.025);
  const pointR = Math.max(0.25, span * 0.008);

  const w = new DxfR12Writer();
  w.begin(minX - span * 0.1, minY - span * 0.1, maxX + span * 0.1, maxY + span * 0.1, [
    { name: 'BOUNDARY', color: 3 },      // Green
    { name: 'TIE_LINES', color: 8 },     // Gray
    { name: 'STATIONS', color: 5 },      // Blue
    { name: 'LABELS', color: 7 },        // White/Black
    { name: 'EDGE_LABELS', color: 4 },   // Cyan
    { name: 'TRILATERATION', color: 1 }, // Red
    { name: 'SANSHA_HEIGHT', color: 2 }, // Yellow
    { name: 'CLOSURE_GAP', color: 6 }    // Magenta
  ]);

  // Boundary polygon (main closed loop)
  if (computed.boundaryPolygon.length >= 2) {
    const polyPts = computed.boundaryPolygon.map((st) => {
      const p = getXY(st);
      return { x: p.x, y: p.y, z: st.elevation };
    });
    w.addPolyline(polyPts, computed.closure.isClosed, 'BOUNDARY', 3);
  }

  // Branch / tie legs
  for (const seg of computed.segments) {
    if (seg.type === 'branch' || seg.isTieLine) {
      const p1 = getXY(seg.fromStation);
      const p2 = getXY(seg.toStation);
      w.addLine(p1.x, p1.y, seg.fromStation.elevation, p2.x, p2.y, seg.toStation.elevation, 'TIE_LINES', 8);
    }
    if (options.includeLabels) {
      const p1 = getXY(seg.fromStation);
      const p2 = getXY(seg.toStation);
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const mz = (seg.fromStation.elevation + seg.toStation.elevation) / 2;
      const ang = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
      const readableAng = ang > 90 || ang < -90 ? ang + 180 : ang;
      w.addText(
        `${fmt(seg.horizDist, 2)}m`,
        mx,
        my + textH * 0.35,
        mz,
        textH * 0.7,
        'EDGE_LABELS',
        4,
        readableAng
      );
    }
  }

  // Station circles & labels
  for (const st of computed.stations) {
    const p = getXY(st);
    w.addCircle(p.x, p.y, st.elevation, pointR, 'STATIONS', 5);
    if (options.includeLabels) {
      w.addText(st.id, p.x + pointR * 1.4, p.y + pointR * 1.2, st.elevation, textH, 'LABELS', 7);
    }
  }

  // Trilateration (三斜) diagonals & perpendicular heights
  if (options.includeTriangles && trilateration.triangles.length > 0) {
    const ox = useCrs && computed.stations.length > 0 ? computed.stations[0].easting - computed.stations[0].localE : 0;
    const oy = useCrs && computed.stations.length > 0 ? computed.stations[0].northing - computed.stations[0].localN : 0;
    for (const tri of trilateration.triangles) {
      const a = getXY(tri.a);
      const b = getXY(tri.b);
      const c = getXY(tri.c);
      w.addPolyline(
        [
          { x: a.x, y: a.y, z: tri.a.elevation },
          { x: b.x, y: b.y, z: tri.b.elevation },
          { x: c.x, y: c.y, z: tri.c.elevation }
        ],
        true,
        'TRILATERATION',
        1
      );
      const apex = getXY(tri.apex);
      const footX = ox + tri.footLocalE;
      const footY = oy + tri.footLocalN;
      w.addLine(apex.x, apex.y, tri.apex.elevation, footX, footY, tri.apex.elevation, 'SANSHA_HEIGHT', 2);
      if (options.includeLabels) {
        const cx = (a.x + b.x + c.x) / 3;
        const cy = (a.y + b.y + c.y) / 3;
        w.addText(
          `${tri.id} ${fmt(tri.horizAreaM2, 1)}m2`,
          cx,
          cy,
          (tri.a.elevation + tri.b.elevation + tri.c.elevation) / 3,
          textH * 0.72,
          'TRILATERATION',
          1
        );
      }
    }
  }

  return w.end();
}

export function exportProfileToDxf(
  profile: ProfileResult,
  scaleH = 500,
  scaleV = 100
): string {
  const ratio = Math.max(0.5, scaleH / Math.max(1, scaleV)); // vertical exaggeration
  const datum = profile.autoDatum;
  const totalL = Math.max(profile.totalLength, 10);
  const maxPlotY = Math.max(10, (profile.maxElev - datum) * ratio + 6);

  const w = new DxfR12Writer();
  w.begin(-15, -24, totalL + 10, maxPlotY + 8, [
    { name: 'FRAME', color: 7 },
    { name: 'GROUND', color: 3 },
    { name: 'PLANNED', color: 1 },
    { name: 'DROPLINE', color: 8 },
    { name: 'TEXT', color: 7 }
  ]);

  const bandTop = 0;
  const bandH = 4.5;
  const bandLabels = ['Station', 'Single(m)', 'Chainage(m)', 'Ground(m)', 'Grade(%)'];

  // Frame & data bands
  w.addLine(-12, bandTop, 0, totalL, bandTop, 0, 'FRAME', 7);
  for (let b = 0; b <= bandLabels.length; b++) {
    const y = bandTop - b * bandH;
    w.addLine(-12, y, 0, totalL, y, 0, 'FRAME', 7);
    if (b < bandLabels.length) {
      w.addText(bandLabels[b], -11.5, y - bandH * 0.68, 0, 1.4, 'TEXT', 7);
    }
  }
  w.addLine(-12, bandTop, 0, -12, bandTop - bandLabels.length * bandH, 0, 'FRAME', 7);
  w.addLine(0, bandTop, 0, 0, maxPlotY, 0, 'FRAME', 7);
  w.addText(`DL=${fmt(datum, 1)}m (H 1:${scaleH} / V 1:${scaleV})`, 0.8, 1.0, 0, 1.5, 'TEXT', 7);

  // Elevation grid lines
  const stepElev = profile.maxElev - datum > 40 ? 10 : profile.maxElev - datum > 15 ? 5 : 2;
  for (let z = Math.ceil(datum / stepElev) * stepElev; z <= profile.maxElev + stepElev; z += stepElev) {
    const y = (z - datum) * ratio;
    if (y > 0 && y < maxPlotY) {
      w.addLine(0, y, 0, totalL, y, 0, 'DROPLINE', 8);
      w.addText(`${fmt(z, 0)}`, -6, y - 0.5, 0, 1.3, 'TEXT', 7);
    }
  }

  // Ground line & planned line
  const groundPts = profile.rows.map((r) => ({ x: r.chainage, y: (r.groundElev - datum) * ratio, z: 0 }));
  w.addPolyline(groundPts, false, 'GROUND', 3);

  const plannedPts = profile.rows
    .filter((r) => r.plannedElev !== null)
    .map((r) => ({ x: r.chainage, y: ((r.plannedElev as number) - datum) * ratio, z: 0 }));
  if (plannedPts.length >= 2) {
    w.addPolyline(plannedPts, false, 'PLANNED', 1);
  }

  for (const r of profile.rows) {
    const py = (r.groundElev - datum) * ratio;
    w.addLine(r.chainage, py, 0, r.chainage, bandTop - bandLabels.length * bandH, 0, 'DROPLINE', 8);
    w.addText(r.id, r.chainage + 0.4, -bandH * 0.68, 0, 1.25, 'TEXT', 7);
    w.addText(fmt(r.singleDist, 2), r.chainage + 0.4, -bandH * 1.68, 0, 1.15, 'TEXT', 7);
    w.addText(fmt(r.chainage, 2), r.chainage + 0.4, -bandH * 2.68, 0, 1.15, 'TEXT', 7);
    w.addText(fmt(r.groundElev, 2), r.chainage + 0.4, -bandH * 3.68, 0, 1.15, 'TEXT', 7);
    if (r.gradePct !== null) {
      w.addText(`${fmt(r.gradePct, 1)}%`, r.chainage + 0.4, -bandH * 4.68, 0, 1.15, 'TEXT', 7);
    }
  }

  return w.end();
}
