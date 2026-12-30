import type { ComputedSegment, ProfileResult, ProfileStationRow } from './types';
import { rad2deg } from './sanitize';

export function computeLongitudinalProfile(
  segments: ComputedSegment[],
  plannedGradePct: number | null = null,
  customDatum: number | null = null
): ProfileResult {
  const mainSegments = segments.filter((s) => s.type === 'main' && !s.isTieLine);
  if (mainSegments.length === 0) {
    return {
      rows: [],
      totalLength: 0,
      minElev: 0,
      maxElev: 0,
      autoDatum: 0,
      elevGain: 0,
      elevLoss: 0,
      maxGradePct: 0
    };
  }

  const rows: ProfileStationRow[] = [];
  let chainage = 0;
  let elevGain = 0;
  let elevLoss = 0;
  let maxGradePct = 0;

  const startSt = mainSegments[0].fromStation;
  rows.push({
    index: 0,
    id: startSt.id,
    singleDist: 0,
    chainage: 0,
    groundElev: startSt.elevation,
    plannedElev: plannedGradePct !== null ? startSt.elevation : null,
    cutFill: plannedGradePct !== null ? 0 : null,
    gradePct: null,
    slopeDeg: null
  });

  for (let i = 0; i < mainSegments.length; i++) {
    const seg = mainSegments[i];
    const hd = seg.horizDist;
    chainage += hd;
    const prevGround = rows[rows.length - 1].groundElev;
    const currGround = seg.toStation.elevation;
    const dZ = currGround - prevGround;
    if (dZ > 0) elevGain += dZ;
    else elevLoss += Math.abs(dZ);

    const gradePct = hd > 1e-6 ? (dZ / hd) * 100 : 0;
    const slopeDeg = hd > 1e-6 ? rad2deg(Math.atan2(dZ, hd)) : 0;
    maxGradePct = Math.max(maxGradePct, Math.abs(gradePct));

    const plannedElev =
      plannedGradePct !== null ? startSt.elevation + (plannedGradePct / 100) * chainage : null;
    const cutFill = plannedElev !== null ? plannedElev - currGround : null;

    rows.push({
      index: i + 1,
      id: seg.to,
      singleDist: hd,
      chainage,
      groundElev: currGround,
      plannedElev,
      cutFill,
      gradePct,
      slopeDeg
    });
  }

  const allElevs = rows.flatMap((r) =>
    r.plannedElev !== null ? [r.groundElev, r.plannedElev] : [r.groundElev]
  );
  const minElev = Math.min(...allElevs);
  const maxElev = Math.max(...allElevs);
  const autoDatum =
    customDatum !== null && Number.isFinite(customDatum)
      ? customDatum
      : Math.floor((minElev - 2) / 5) * 5;

  return {
    rows,
    totalLength: chainage,
    minElev,
    maxElev,
    autoDatum,
    elevGain,
    elevLoss,
    maxGradePct
  };
}
