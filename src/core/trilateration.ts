import type { ComputedStation, TriangleItem, TrilaterationResult } from './types';
import { rad2deg } from './sanitize';

function signedArea2D(pts: ComputedStation[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    s += a.localE * b.localN - b.localE * a.localN;
  }
  return s / 2;
}

function cross2D(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  const c1 = cross2D(ax, ay, bx, by, px, py);
  const c2 = cross2D(bx, by, cx, cy, px, py);
  const c3 = cross2D(cx, cy, ax, ay, px, py);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

function buildTriangleItem(
  idx: number,
  a: ComputedStation,
  b: ComputedStation,
  c: ComputedStation
): TriangleItem {
  const ab = Math.hypot(b.localE - a.localE, b.localN - a.localN);
  const bc = Math.hypot(c.localE - b.localE, c.localN - b.localN);
  const ca = Math.hypot(a.localE - c.localE, a.localN - c.localN);

  // Pick longest edge as base for classical Japanese 三斜求積 readability
  let baseFrom = a;
  let baseTo = b;
  let apex = c;
  let baseLen = ab;

  if (bc >= ab && bc >= ca) {
    baseFrom = b;
    baseTo = c;
    apex = a;
    baseLen = bc;
  } else if (ca >= ab && ca >= bc) {
    baseFrom = c;
    baseTo = a;
    apex = b;
    baseLen = ca;
  }

  const dx = baseTo.localE - baseFrom.localE;
  const dy = baseTo.localN - baseFrom.localN;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 1e-12
    ? ((apex.localE - baseFrom.localE) * dx + (apex.localN - baseFrom.localN) * dy) / lenSq
    : 0;
  const footLocalE = baseFrom.localE + t * dx;
  const footLocalN = baseFrom.localN + t * dy;
  const heightM = Math.hypot(apex.localE - footLocalE, apex.localN - footLocalN);
  const horizAreaM2 = 0.5 * baseLen * heightM;

  // 3D slope surface area using cross product |(B - A) × (C - A)| / 2
  const ux = b.localE - a.localE;
  const uy = b.localN - a.localN;
  const uz = b.localZ - a.localZ;
  const vx = c.localE - a.localE;
  const vy = c.localN - a.localN;
  const vz = c.localZ - a.localZ;

  const cx3 = uy * vz - uz * vy;
  const cy3 = uz * vx - ux * vz;
  const cz3 = ux * vy - uy * vx;
  const normLen = Math.hypot(cx3, cy3, cz3);
  const slopeAreaM2 = 0.5 * normLen;
  const cosSlope = normLen > 1e-12 ? Math.min(1, Math.abs(cz3) / normLen) : 1;
  const slopeDeg = rad2deg(Math.acos(cosSlope));

  return {
    id: `T${idx + 1}`,
    a,
    b,
    c,
    baseFrom,
    baseTo,
    apex,
    footLocalE,
    footLocalN,
    baseLengthM: baseLen,
    heightM,
    horizAreaM2,
    slopeAreaM2,
    slopeDeg
  };
}

/**
 * Automatic ear-clipping trilateration (三斜求積) for arbitrary simple polygons.
 * Handles both convex and concave parcels cleanly.
 */
export function computeTrilateration(polygon: ComputedStation[]): TrilaterationResult {
  if (polygon.length < 3) {
    return {
      triangles: [],
      horizAreaM2: 0,
      horizAreaHa: 0,
      slopeAreaM2: 0,
      slopeAreaHa: 0,
      avgSlopeFactor: 1,
      avgSlopeDeg: 0
    };
  }

  // Deduplicate adjacent identical vertices
  const cleaned: ComputedStation[] = [];
  for (const st of polygon) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(st.localE - prev.localE, st.localN - prev.localN) > 1e-6) {
      cleaned.push(st);
    }
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(
      cleaned[0].localE - cleaned[cleaned.length - 1].localE,
      cleaned[0].localN - cleaned[cleaned.length - 1].localN
    ) <= 1e-6
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) {
    return {
      triangles: [],
      horizAreaM2: 0,
      horizAreaHa: 0,
      slopeAreaM2: 0,
      slopeAreaHa: 0,
      avgSlopeFactor: 1,
      avgSlopeDeg: 0
    };
  }

  // Normalize winding to CCW for ear-clipping
  const ring = signedArea2D(cleaned) < 0 ? [...cleaned].reverse() : [...cleaned];
  const indices = ring.map((_, i) => i);
  const triangles: TriangleItem[] = [];

  let guard = 0;
  const maxIter = ring.length * ring.length + 16;

  while (indices.length > 3 && guard < maxIter) {
    guard++;
    let clipped = false;
    for (let i = 0; i < indices.length; i++) {
      const iPrev = indices[(i - 1 + indices.length) % indices.length];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % indices.length];
      const a = ring[iPrev];
      const b = ring[iCurr];
      const c = ring[iNext];

      const cross = cross2D(a.localE, a.localN, b.localE, b.localN, c.localE, c.localN);
      if (cross <= 1e-9) continue; // reflex or collinear

      let hasInside = false;
      for (let j = 0; j < indices.length; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        const p = ring[idx];
        if (pointInTriangle(p.localE, p.localN, a.localE, a.localN, b.localE, b.localN, c.localE, c.localN)) {
          hasInside = true;
          break;
        }
      }

      if (!hasInside) {
        triangles.push(buildTriangleItem(triangles.length, a, b, c));
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }

    if (!clipped) {
      // Degenerate/self-intersecting fallback: simple fan from vertex 0
      break;
    }
  }

  if (indices.length === 3) {
    triangles.push(
      buildTriangleItem(triangles.length, ring[indices[0]], ring[indices[1]], ring[indices[2]])
    );
  } else if (triangles.length === 0 && ring.length >= 3) {
    for (let i = 1; i < ring.length - 1; i++) {
      triangles.push(buildTriangleItem(triangles.length, ring[0], ring[i], ring[i + 1]));
    }
  }

  const horizAreaM2 = triangles.reduce((s, t) => s + t.horizAreaM2, 0);
  const slopeAreaM2 = triangles.reduce((s, t) => s + t.slopeAreaM2, 0);
  const avgSlopeFactor = horizAreaM2 > 1e-9 ? slopeAreaM2 / horizAreaM2 : 1;
  const avgSlopeDeg = rad2deg(Math.acos(Math.min(1, 1 / Math.max(1, avgSlopeFactor))));

  return {
    triangles,
    horizAreaM2,
    horizAreaHa: horizAreaM2 / 10000,
    slopeAreaM2,
    slopeAreaHa: slopeAreaM2 / 10000,
    avgSlopeFactor,
    avgSlopeDeg
  };
}
