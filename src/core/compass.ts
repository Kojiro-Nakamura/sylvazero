import type {
  AccuracyGrade,
  ClosureSummary,
  ComputedSegment,
  ComputedStation,
  ComputedSurveyResult,
  CoordAreaRow,
  CorrectionMethod,
  SurveyObservation
} from './types';
import { deg2rad, norm360 } from './sanitize';
import { autoDetectUtmZone, crsToLatLon, latLonToCrs } from './crs';

export interface CompassComputeOptions {
  crs: string;
  originLat: number;
  originLon: number;
  originElevation: number;
  magneticDeclinationDeg: number; // Negative = West (e.g. -7.8)
  correctionMethod: CorrectionMethod;
}

interface RawLeg {
  obs: SurveyObservation;
  index: number;
  trueAzDeg: number;
  horizDist: number;
  dE: number;
  dN: number;
  dZ: number;
}

function makeStation(
  id: string,
  order: number,
  isMain: boolean,
  rawLocalE: number,
  rawLocalN: number,
  rawLocalZ: number,
  localE: number,
  localN: number,
  localZ: number,
  originE: number,
  originN: number,
  originZ: number,
  crs: string,
  originLat: number,
  originLon: number
): ComputedStation {
  const easting = originE + localE;
  const northing = originN + localN;
  const elevation = originZ + localZ;
  const ll = crsToLatLon(easting, northing, crs, originLat, originLon);
  const utmZone = autoDetectUtmZone(ll.lat, ll.lon);
  const utm = latLonToCrs(ll.lat, ll.lon, utmZone, originLat, originLon);
  return {
    id,
    order,
    isMain,
    rawLocalE,
    rawLocalN,
    rawLocalZ,
    localE,
    localN,
    localZ,
    easting,
    northing,
    elevation,
    lat: ll.lat,
    lon: ll.lon,
    utmZone,
    utmEasting: utm.easting,
    utmNorthing: utm.northing
  };
}

export function computeCoordinateAreaRows(
  polygon: ComputedStation[],
  useCrsCoords = false
): { rows: CoordAreaRow[]; doubleAreaM2: number; areaM2: number; areaHa: number } {
  const n = polygon.length;
  if (n < 3) {
    return { rows: [], doubleAreaM2: 0, areaM2: 0, areaHa: 0 };
  }
  const rows: CoordAreaRow[] = [];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const prev = polygon[(i - 1 + n) % n];
    const curr = polygon[i];
    const next = polygon[(i + 1) % n];
    // Japanese coordinate-method convention: X = Northing, Y = Easting
    const xN = useCrsCoords ? curr.northing : curr.localN;
    const yE = useCrsCoords ? curr.easting : curr.localE;
    const prevY = useCrsCoords ? prev.easting : prev.localE;
    const nextY = useCrsCoords ? next.easting : next.localE;
    const diffY = nextY - prevY;
    const term = xN * diffY;
    sum += term;
    rows.push({
      id: curr.id,
      northingX: xN,
      eastingY: yE,
      diffY,
      term
    });
  }
  const doubleAreaM2 = Math.abs(sum);
  const areaM2 = doubleAreaM2 / 2;
  const areaHa = areaM2 / 10000;
  return { rows, doubleAreaM2, areaM2, areaHa };
}

export function computeCompassSurvey(
  observations: SurveyObservation[],
  options: CompassComputeOptions
): ComputedSurveyResult {
  const validObs = observations.filter(
    (o) =>
      o.from.trim() !== '' &&
      o.to.trim() !== '' &&
      Number.isFinite(o.slopeDist) &&
      o.slopeDist >= 0 &&
      Number.isFinite(o.azimuthDeg)
  );

  const originCrs = latLonToCrs(
    options.originLat,
    options.originLon,
    options.crs,
    options.originLat,
    options.originLon
  );

  const emptyClosure: ClosureSummary = {
    isClosed: false,
    totalHorizDist: 0,
    totalSlopeDist: 0,
    errE: 0,
    errN: 0,
    errZ: 0,
    linearError: 0,
    closureRatio: null,
    accuracyGrade: 'open',
    firstStationId: '',
    lastMainStationId: '',
    rawEndLocalE: 0,
    rawEndLocalN: 0,
    rawEndLocalZ: 0
  };

  if (validObs.length === 0) {
    return {
      stations: [],
      stationMap: new Map(),
      segments: [],
      closure: emptyClosure,
      boundaryPolygon: [],
      coordAreaRows: [],
      doubleAreaM2: 0,
      areaM2: 0,
      areaHa: 0,
      perimeterM: 0,
      slopePerimeterM: 0,
      unresolvedObservations: []
    };
  }

  const dec = Number.isFinite(options.magneticDeclinationDeg) ? options.magneticDeclinationDeg : 0;
  const firstStationId = validObs[0].from.trim();

  // Separate main traverse chain from branch/tie observations
  const mainLegs: RawLeg[] = [];
  const branchLegs: RawLeg[] = [];
  let isClosed = false;

  validObs.forEach((obs, index) => {
    const trueAzDeg = norm360(obs.azimuthDeg + dec);
    const slopeRad = deg2rad(Number.isFinite(obs.slopeDeg) ? obs.slopeDeg : 0);
    const azRad = deg2rad(trueAzDeg);
    const horizDist = obs.slopeDist * Math.cos(slopeRad);
    const dE = horizDist * Math.sin(azRad);
    const dN = horizDist * Math.cos(azRad);
    const dZ = obs.slopeDist * Math.sin(slopeRad);
    const leg: RawLeg = { obs, index, trueAzDeg, horizDist, dE, dN, dZ };

    const isChained =
      mainLegs.length === 0 || (!isClosed && !obs.isTieLine && obs.from.trim() === mainLegs[mainLegs.length - 1].obs.to.trim());

    if (isChained && !obs.isTieLine) {
      mainLegs.push(leg);
      if (obs.to.trim() === firstStationId && mainLegs.length >= 2) {
        isClosed = true;
      }
    } else {
      branchLegs.push(leg);
    }
  });

  // Fallback if the very first row was marked as tie
  if (mainLegs.length === 0 && branchLegs.length > 0) {
    mainLegs.push(branchLegs.shift()!);
  }

  const totalHorizDist = mainLegs.reduce((s, l) => s + l.horizDist, 0);
  const totalSlopeDist = mainLegs.reduce((s, l) => s + l.obs.slopeDist, 0);
  const sumAbsDE = mainLegs.reduce((s, l) => s + Math.abs(l.dE), 0);
  const sumAbsDN = mainLegs.reduce((s, l) => s + Math.abs(l.dN), 0);

  const errE = mainLegs.reduce((s, l) => s + l.dE, 0);
  const errN = mainLegs.reduce((s, l) => s + l.dN, 0);
  const errZ = mainLegs.reduce((s, l) => s + l.dZ, 0);
  const linearError = Math.hypot(errE, errN);

  const closureRatio = isClosed && linearError > 1e-6 ? totalHorizDist / linearError : null;
  let accuracyGrade: AccuracyGrade = 'open';
  if (isClosed) {
    if (linearError <= 1e-6 || (closureRatio !== null && closureRatio >= 300)) {
      accuracyGrade = 'excellent';
    } else if (closureRatio !== null && closureRatio >= 100) {
      accuracyGrade = 'pass';
    } else {
      accuracyGrade = 'warn';
    }
  }

  const stations: ComputedStation[] = [];
  const stationMap = new Map<string, ComputedStation>();
  const segments: ComputedSegment[] = [];

  const firstId = mainLegs[0].obs.from.trim();
  const originSt = makeStation(
    firstId,
    0,
    true,
    0,
    0,
    0,
    0,
    0,
    0,
    originCrs.easting,
    originCrs.northing,
    options.originElevation,
    options.crs,
    options.originLat,
    options.originLon
  );
  stations.push(originSt);
  stationMap.set(firstId, originSt);

  let rawE = 0;
  let rawN = 0;
  let rawZ = 0;
  let adjE = 0;
  let adjN = 0;
  let adjZ = 0;
  let orderCounter = 1;

  mainLegs.forEach((leg, i) => {
    rawE += leg.dE;
    rawN += leg.dN;
    rawZ += leg.dZ;

    let dE = leg.dE;
    let dN = leg.dN;
    let dZ = leg.dZ;

    if (isClosed && options.correctionMethod !== 'none' && totalHorizDist > 0) {
      const wDist = leg.horizDist / totalHorizDist;
      if (options.correctionMethod === 'compass_rule') {
        // Bowditch (compass rule) adjustment
        dE -= errE * wDist;
        dN -= errN * wDist;
      } else if (options.correctionMethod === 'transit_rule') {
        const wE = sumAbsDE > 1e-9 ? Math.abs(leg.dE) / sumAbsDE : wDist;
        const wN = sumAbsDN > 1e-9 ? Math.abs(leg.dN) / sumAbsDN : wDist;
        dE -= errE * wE;
        dN -= errN * wN;
      }
      // Distribute vertical misclosure proportionally to horizontal distance
      dZ -= errZ * wDist;
    }

    adjE += dE;
    adjN += dN;
    adjZ += dZ;

    const toId = leg.obs.to.trim();
    const isClosingLeg = isClosed && options.correctionMethod !== 'none' && i === mainLegs.length - 1;
    if (isClosingLeg) {
      adjE = 0;
      adjN = 0;
      adjZ = 0;
    }

    const fromSt = stationMap.get(leg.obs.from.trim())!;
    let toSt: ComputedStation;
    if (isClosed && i === mainLegs.length - 1) {
      toSt = stationMap.get(firstId)!;
    } else if (stationMap.has(toId)) {
      toSt = stationMap.get(toId)!;
    } else {
      toSt = makeStation(
        toId,
        orderCounter++,
        true,
        rawE,
        rawN,
        rawZ,
        adjE,
        adjN,
        adjZ,
        originCrs.easting,
        originCrs.northing,
        options.originElevation,
        options.crs,
        options.originLat,
        options.originLon
      );
      stations.push(toSt);
      stationMap.set(toId, toSt);
    }

    segments.push({
      obsId: leg.obs.id,
      index: leg.index,
      from: leg.obs.from.trim(),
      to: toId,
      type: 'main',
      isTieLine: false,
      azimuthDeg: leg.obs.azimuthDeg,
      trueAzimuthDeg: leg.trueAzDeg,
      slopeDeg: leg.obs.slopeDeg,
      slopeDist: leg.obs.slopeDist,
      horizDist: leg.horizDist,
      rawDE: leg.dE,
      rawDN: leg.dN,
      rawDZ: leg.dZ,
      adjDE: dE,
      adjDN: dN,
      adjDZ: dZ,
      fromStation: fromSt,
      toStation: toSt
    });
  });

  // Iteratively resolve branch / tie observations attached to known stations
  let unresolved = [...branchLegs];
  let resolvedInPass = -1;
  while (unresolved.length > 0 && resolvedInPass !== 0) {
    resolvedInPass = 0;
    const nextUnresolved: RawLeg[] = [];
    for (const leg of unresolved) {
      const fromId = leg.obs.from.trim();
      const toId = leg.obs.to.trim();
      const fromSt = stationMap.get(fromId);
      if (fromSt) {
        let toSt = stationMap.get(toId);
        if (!toSt) {
          toSt = makeStation(
            toId,
            orderCounter++,
            false,
            fromSt.rawLocalE + leg.dE,
            fromSt.rawLocalN + leg.dN,
            fromSt.rawLocalZ + leg.dZ,
            fromSt.localE + leg.dE,
            fromSt.localN + leg.dN,
            fromSt.localZ + leg.dZ,
            originCrs.easting,
            originCrs.northing,
            options.originElevation,
            options.crs,
            options.originLat,
            options.originLon
          );
          stations.push(toSt);
          stationMap.set(toId, toSt);
        }
        segments.push({
          obsId: leg.obs.id,
          index: leg.index,
          from: fromId,
          to: toId,
          type: 'branch',
          isTieLine: leg.obs.isTieLine,
          azimuthDeg: leg.obs.azimuthDeg,
          trueAzimuthDeg: leg.trueAzDeg,
          slopeDeg: leg.obs.slopeDeg,
          slopeDist: leg.obs.slopeDist,
          horizDist: leg.horizDist,
          rawDE: leg.dE,
          rawDN: leg.dN,
          rawDZ: leg.dZ,
          adjDE: toSt.localE - fromSt.localE,
          adjDN: toSt.localN - fromSt.localN,
          adjDZ: toSt.localZ - fromSt.localZ,
          fromStation: fromSt,
          toStation: toSt
        });
        resolvedInPass++;
      } else {
        nextUnresolved.push(leg);
      }
    }
    unresolved = nextUnresolved;
  }

  // Extract boundary polygon from main traverse stations
  const boundaryPolygon: ComputedStation[] = [];
  if (mainLegs.length >= 2) {
    const seen = new Set<string>();
    for (const leg of mainLegs) {
      const id = leg.obs.from.trim();
      if (!seen.has(id)) {
        seen.add(id);
        const st = stationMap.get(id);
        if (st) boundaryPolygon.push(st);
      }
    }
    if (!isClosed) {
      const lastId = mainLegs[mainLegs.length - 1].obs.to.trim();
      if (!seen.has(lastId)) {
        const st = stationMap.get(lastId);
        if (st) boundaryPolygon.push(st);
      }
    }
  }

  const areaData = computeCoordinateAreaRows(isClosed ? boundaryPolygon : boundaryPolygon, false);

  return {
    stations,
    stationMap,
    segments,
    closure: {
      isClosed,
      totalHorizDist,
      totalSlopeDist,
      errE,
      errN,
      errZ,
      linearError,
      closureRatio,
      accuracyGrade,
      firstStationId: firstId,
      lastMainStationId: mainLegs[mainLegs.length - 1].obs.to.trim(),
      rawEndLocalE: rawE,
      rawEndLocalN: rawN,
      rawEndLocalZ: rawZ
    },
    boundaryPolygon,
    coordAreaRows: areaData.rows,
    doubleAreaM2: areaData.doubleAreaM2,
    areaM2: boundaryPolygon.length >= 3 ? areaData.areaM2 : 0,
    areaHa: boundaryPolygon.length >= 3 ? areaData.areaHa : 0,
    perimeterM: totalHorizDist,
    slopePerimeterM: totalSlopeDist,
    unresolvedObservations: unresolved.map((l) => l.obs)
  };
}

/**
 * Inverse-calculate compass observations from a sequence of projected local/CRS points.
 * Useful when importing SIMA / GeoJSON / GPX / KML polygons into F1.
 */
export function pointsToObservations(
  points: Array<{ id: string; easting: number; northing: number; elevation: number }>,
  closeLoop: boolean,
  magneticDeclinationDeg = 0
): SurveyObservation[] {
  const obs: SurveyObservation[] = [];
  if (points.length < 2) return obs;
  const count = closeLoop ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dE = b.easting - a.easting;
    const dN = b.northing - a.northing;
    const dZ = b.elevation - a.elevation;
    const hd = Math.hypot(dE, dN);
    const sd = Math.hypot(hd, dZ);
    const trueAzDeg = norm360((Math.atan2(dE, dN) * 180) / Math.PI);
    const magAzDeg = norm360(trueAzDeg - magneticDeclinationDeg);
    const slopeDeg = sd > 1e-9 ? (Math.atan2(dZ, hd) * 180) / Math.PI : 0;
    obs.push({
      id: `imp_${i + 1}`,
      from: a.id,
      to: b.id,
      azimuthDeg: Math.round(magAzDeg * 100) / 100,
      slopeDeg: Math.round(slopeDeg * 100) / 100,
      slopeDist: Math.round(sd * 1000) / 1000,
      isTieLine: false
    });
  }
  return obs;
}
