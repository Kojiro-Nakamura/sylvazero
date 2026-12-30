import { describe, expect, it } from 'vitest';
import { computeTrilateration } from '../src/core/trilateration';
import { computeCoordinateAreaRows } from '../src/core/compass';
import type { ComputedStation } from '../src/core/types';

function st(id: string, e: number, n: number, z = 0): ComputedStation {
  return {
    id, order: 0, isMain: true,
    rawLocalE: e, rawLocalN: n, rawLocalZ: z,
    localE: e, localN: n, localZ: z,
    easting: e, northing: n, elevation: z,
    lat: 33.78, lon: 135.42,
    utmZone: 'UTM_53N', utmEasting: 0, utmNorthing: 0
  };
}

describe('Trilateration (三斜求積)', () => {
  it('matches coordinate-method area on a concave L-shaped polygon', () => {
    // L-shape: 20x20 square minus 10x10 corner -> area = 300 m²
    const poly = [
      st('P1', 0, 0, 0),
      st('P2', 20, 0, 0),
      st('P3', 20, 10, 0),
      st('P4', 10, 10, 0),
      st('P5', 10, 20, 0),
      st('P6', 0, 20, 0)
    ];
    const coord = computeCoordinateAreaRows(poly, false);
    const tri = computeTrilateration(poly);

    expect(tri.triangles).toHaveLength(4);
    expect(coord.areaM2).toBeCloseTo(300, 6);
    expect(tri.horizAreaM2).toBeCloseTo(300, 6);
    expect(tri.slopeAreaM2).toBeCloseTo(300, 6);
  });

  it('computes 3D slope surface area accurately on a tilted plane', () => {
    // 10m x 10m horizontal square rising 10m over 10m East (45° slope -> factor sqrt(2))
    const poly = [
      st('P1', 0, 0, 0),
      st('P2', 10, 0, 10),
      st('P3', 10, 10, 10),
      st('P4', 0, 10, 0)
    ];
    const tri = computeTrilateration(poly);
    expect(tri.horizAreaM2).toBeCloseTo(100, 6);
    expect(tri.slopeAreaM2).toBeCloseTo(100 * Math.SQRT2, 4);
    expect(tri.avgSlopeDeg).toBeCloseTo(45, 2);
  });
});
