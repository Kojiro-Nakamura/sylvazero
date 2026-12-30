import { describe, expect, it } from 'vitest';
import {
  autoDetectJgd2011Zone,
  autoDetectUtmZone,
  crsToLatLon,
  estimateJapanMagDeclinationDeg,
  JGD2011_CRS_LIST,
  latLonToCrs
} from '../src/core/crs';

describe('CRS Engine (GRS80 Gauss-Krüger)', () => {
  it('contains all 19 JGD2011 Plane Rectangular systems', () => {
    expect(JGD2011_CRS_LIST).toHaveLength(19);
    expect(JGD2011_CRS_LIST[0].epsg).toBe(6669);
    expect(JGD2011_CRS_LIST[5].id).toBe('JGD2011_CS_VI');
    expect(JGD2011_CRS_LIST[18].epsg).toBe(6687);
  });

  it('roundtrips JGD2011 CS VI (Wakayama) to < 1 mm precision', () => {
    const lat = 33.78123456;
    const lon = 135.42987654;
    const proj = latLonToCrs(lat, lon, 'JGD2011_CS_VI');
    expect(proj.northing).toBeLessThan(0); // South of 36°N
    expect(proj.easting).toBeLessThan(0);  // West of 136°E

    const back = crsToLatLon(proj.easting, proj.northing, 'JGD2011_CS_VI');
    const errMeters = Math.hypot((back.lat - lat) * 111111, (back.lon - lon) * 111111 * Math.cos((lat * Math.PI) / 180));
    expect(errMeters).toBeLessThan(0.001);
  });

  it('roundtrips JGD2011 CS IX (Tokyo) and CS XII (Hokkaido) to < 1 mm', () => {
    const samples: Array<[number, number, string]> = [
      [35.6895, 139.6917, 'JGD2011_CS_IX'],
      [43.7706, 142.365, 'JGD2011_CS_XII'],
      [26.2124, 127.6809, 'JGD2011_CS_XV']
    ];
    for (const [lat, lon, crs] of samples) {
      const p = latLonToCrs(lat, lon, crs);
      const back = crsToLatLon(p.easting, p.northing, crs);
      const errMeters = Math.hypot((back.lat - lat) * 111111, (back.lon - lon) * 111111 * Math.cos((lat * Math.PI) / 180));
      expect(errMeters).toBeLessThan(0.001);
    }
  });

  it('roundtrips UTM 53N and 17S to < 1 mm', () => {
    const cases: Array<[number, number, string]> = [
      [33.78, 135.42, 'UTM_53N'],
      [-23.55, -46.63, 'UTM_23S']
    ];
    for (const [lat, lon, crs] of cases) {
      const p = latLonToCrs(lat, lon, crs);
      const back = crsToLatLon(p.easting, p.northing, crs);
      const errMeters = Math.hypot((back.lat - lat) * 111111, (back.lon - lon) * 111111 * Math.cos((lat * Math.PI) / 180));
      expect(errMeters).toBeLessThan(0.001);
    }
    expect(autoDetectUtmZone(33.78, 135.42)).toBe('UTM_53N');
    expect(autoDetectJgd2011Zone(33.78, 135.42)).toBe('JGD2011_CS_VI');
  });

  it('estimates GSI magnetic declination for Wakayama near -7.8 deg', () => {
    const dec = estimateJapanMagDeclinationDeg(33.78, 135.42);
    expect(dec).toBeLessThan(-6.5);
    expect(dec).toBeGreaterThan(-9.0);
  });
});
