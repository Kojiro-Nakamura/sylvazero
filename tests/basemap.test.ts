import { describe, expect, it } from 'vitest';
import {
  BASEMAP_PROVIDERS,
  computeAffineMatrix,
  computeVisibleTiles,
  lat2tileY,
  lon2tileX,
  parseWorldFile,
  tile2lat,
  tile2lon
} from '../src/core/basemap';
import { createKishuSampleProject } from '../src/core/store';

describe('Basemap Engine', () => {
  it('roundtrips Web Mercator lon/lat <-> tile indices accurately', () => {
    const z = 17;
    const lat = 33.78;
    const lon = 135.42;
    const x = lon2tileX(lon, z);
    const y = lat2tileY(lat, z);
    const lonMin = tile2lon(x, z);
    const lonMax = tile2lon(x + 1, z);
    const latMax = tile2lat(y, z);
    const latMin = tile2lat(y + 1, z);

    expect(lon).toBeGreaterThanOrEqual(lonMin);
    expect(lon).toBeLessThanOrEqual(lonMax);
    expect(lat).toBeGreaterThanOrEqual(latMin);
    expect(lat).toBeLessThanOrEqual(latMax);
  });

  it('computes projected GSI Pale tiles covering Kishu sample bounds with affine corners', () => {
    const prj = createKishuSampleProject().project;
    const bounds = { minE: -30, maxE: 90, minN: -90, maxN: 30 };
    const tiles = computeVisibleTiles(bounds, 5, prj, 'gsi_pale', 48);

    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(48);
    for (const tile of tiles) {
      expect(tile.url).toMatch(/^https:\/\/cyberjapandata\.gsi\.go\.jp\/xyz\/pale\/\d+\/\d+\/\d+\.png$/);
      // Easting increases NW -> NE; Northing decreases NW -> SW
      expect(tile.ne.e).toBeGreaterThan(tile.nw.e);
      expect(tile.sw.n).toBeLessThan(tile.nw.n);
    }

    // Verify none returns empty
    expect(computeVisibleTiles(bounds, 5, prj, 'none')).toHaveLength(0);
  });

  it('enforces maxTiles cap when zoomed way out', () => {
    const prj = createKishuSampleProject().project;
    const wide = { minE: -20000, maxE: 20000, minN: -20000, maxN: 20000 };
    const tiles = computeVisibleTiles(wide, 20, prj, 'osm', 16);
    expect(tiles.length).toBeLessThanOrEqual(16);
    expect(tiles.length).toBeGreaterThan(0);
  });

  it('computes valid SVG affine matrix string', () => {
    const mat = computeAffineMatrix(100, 200, 356, 202, 98, 456);
    expect(mat).toBe('matrix(256.0000 2.0000 -2.0000 256.0000 100.0000 200.0000)');
  });

  it('parses valid 6-line ESRI World Files and rejects malformed ones', () => {
    const wf = parseWorldFile('0.5\n0.0\n0.0\n-0.5\n-54000.25\n-246000.75\n');
    expect(wf.a).toBe(0.5);
    expect(wf.e).toBe(-0.5);
    expect(wf.c).toBe(-54000.25);
    expect(wf.f).toBe(-246000.75);
    expect(() => parseWorldFile('0.5\n0.0\nnot_a_number')).toThrow();
    expect(BASEMAP_PROVIDERS.some((p) => p.id === 'local_raster')).toBe(true);
  });
});
