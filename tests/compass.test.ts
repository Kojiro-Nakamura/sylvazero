import { describe, expect, it } from 'vitest';
import { computeCompassSurvey, pointsToObservations } from '../src/core/compass';
import type { SurveyObservation } from '../src/core/types';

describe('Compass Traverse Engine', () => {
  it('computes exact area and zero error for a 20m x 30m closed rectangle', () => {
    const obs: SurveyObservation[] = [
      { id: '1', from: 'P1', to: 'P2', azimuthDeg: 0, slopeDeg: 0, slopeDist: 30, isTieLine: false },
      { id: '2', from: 'P2', to: 'P3', azimuthDeg: 90, slopeDeg: 0, slopeDist: 20, isTieLine: false },
      { id: '3', from: 'P3', to: 'P4', azimuthDeg: 180, slopeDeg: 0, slopeDist: 30, isTieLine: false },
      { id: '4', from: 'P4', to: 'P1', azimuthDeg: 270, slopeDeg: 0, slopeDist: 20, isTieLine: false }
    ];
    const res = computeCompassSurvey(obs, {
      crs: 'JGD2011_CS_VI',
      originLat: 33.78,
      originLon: 135.42,
      originElevation: 100,
      magneticDeclinationDeg: 0,
      correctionMethod: 'compass_rule'
    });

    expect(res.closure.isClosed).toBe(true);
    expect(res.closure.linearError).toBeCloseTo(0, 6);
    expect(res.perimeterM).toBeCloseTo(100, 6);
    expect(res.areaM2).toBeCloseTo(600, 6);
    expect(res.areaHa).toBeCloseTo(0.06, 6);
  });

  it('applies Bowditch closure adjustment and handles tie lines separately', () => {
    const obs: SurveyObservation[] = [
      { id: '1', from: 'P1', to: 'P2', azimuthDeg: 0, slopeDeg: 0, slopeDist: 30, isTieLine: false },
      { id: '2', from: 'P2', to: 'P3', azimuthDeg: 90, slopeDeg: 0, slopeDist: 20, isTieLine: false },
      { id: '3', from: 'P3', to: 'P4', azimuthDeg: 180, slopeDeg: 0, slopeDist: 30, isTieLine: false },
      { id: '4', from: 'P4', to: 'P1', azimuthDeg: 270, slopeDeg: 0, slopeDist: 19.6, isTieLine: false }, // 0.4 m gap
      { id: '5', from: 'P1', to: 'BM1', azimuthDeg: 225, slopeDeg: -5, slopeDist: 10, isTieLine: true }
    ];
    const raw = computeCompassSurvey(obs, {
      crs: 'LOCAL',
      originLat: 0,
      originLon: 0,
      originElevation: 50,
      magneticDeclinationDeg: 0,
      correctionMethod: 'none'
    });
    expect(raw.closure.isClosed).toBe(true);
    expect(raw.closure.linearError).toBeCloseTo(0.4, 4);
    expect(raw.closure.closureRatio).toBeCloseTo(99.6 / 0.4, 1);
    expect(raw.boundaryPolygon).toHaveLength(4);
    expect(raw.stationMap.has('BM1')).toBe(true);

    const adj = computeCompassSurvey(obs, {
      crs: 'LOCAL',
      originLat: 0,
      originLon: 0,
      originElevation: 50,
      magneticDeclinationDeg: 0,
      correctionMethod: 'compass_rule'
    });
    const lastSeg = adj.segments.find((s) => s.obsId === '4')!;
    expect(lastSeg.toStation.localE).toBeCloseTo(0, 6);
    expect(lastSeg.toStation.localN).toBeCloseTo(0, 6);
  });

  it('inverse-calculates observations from points accurately', () => {
    const pts = [
      { id: 'A', easting: 0, northing: 0, elevation: 100 },
      { id: 'B', easting: 20, northing: 0, elevation: 104 },
      { id: 'C', easting: 20, northing: 15, elevation: 102 }
    ];
    const obs = pointsToObservations(pts, true, -7.5);
    const res = computeCompassSurvey(obs, {
      crs: 'LOCAL',
      originLat: 0,
      originLon: 0,
      originElevation: 100,
      magneticDeclinationDeg: -7.5,
      correctionMethod: 'none'
    });
    expect(res.areaM2).toBeCloseTo(150, 1);
  });
});
