import { describe, expect, it } from 'vitest';
import { createKishuSampleProject } from '../src/core/store';
import { computeCompassSurvey } from '../src/core/compass';
import { computeTrilateration } from '../src/core/trilateration';
import { computeLongitudinalProfile } from '../src/core/profile';
import { exportProfileToDxf, exportSurveyToDxf } from '../src/io/dxf';
import { exportToGeoJson, parseGeoJson } from '../src/io/geojson';
import { exportToSima, parseSima } from '../src/io/sima';
import { exportFieldBookCsv, parseFieldBookRows } from '../src/io/csv';
import { buildPrintLayoutSvg } from '../src/io/svgExport';

function buildFixture() {
  const prj = createKishuSampleProject();
  const computed = computeCompassSurvey(prj.surveys[0].observations, {
    crs: prj.project.crs,
    originLat: prj.project.originLat,
    originLon: prj.project.originLon,
    originElevation: prj.project.originElevation,
    magneticDeclinationDeg: prj.project.magneticDeclinationDeg,
    correctionMethod: prj.surveys[0].correctionMethod
  });
  const tri = computeTrilateration(computed.boundaryPolygon);
  const prof = computeLongitudinalProfile(computed.segments);
  return { prj, computed, tri, prof };
}

describe('Geospatial & CAD IO Engines', () => {
  it('exports strict AutoCAD R12 DXF with CRLF, explicit Z, and no LWPOLYLINE', () => {
    const { prj, computed, tri, prof } = buildFixture();
    const dxf = exportSurveyToDxf(prj, computed, tri, {
      coordinateMode: 'local',
      includeTriangles: true,
      includeLabels: true
    });
    expect(dxf).toContain('AC1009');
    expect(dxf).toContain('\r\n');
    expect(dxf).toContain('POLYLINE');
    expect(dxf).toContain('VERTEX');
    expect(dxf).toContain('SEQEND');
    expect(dxf).not.toContain('LWPOLYLINE');
    expect(dxf).toContain('\r\n30\r\n');

    const profDxf = exportProfileToDxf(prof, 500, 100);
    expect(profDxf).toContain('AC1009');
    expect(profDxf).toContain('GROUND');
  });

  it('roundtrips SIMA (.sim) preserving X=Northing, Y=Easting axes', () => {
    const { prj, computed } = buildFixture();
    const sima = exportToSima(prj, computed);
    expect(sima).toContain('G00,01,');
    expect(sima).toContain('A01,1,P1,');
    expect(sima).toContain('D00,1,');

    const parsed = parseSima(sima, 'test.sim', prj.project.crs, 0);
    expect(parsed.pointCount).toBe(computed.boundaryPolygon.length);
    const reComputed = computeCompassSurvey(parsed.observations, {
      crs: prj.project.crs,
      originLat: parsed.originLat!,
      originLon: parsed.originLon!,
      originElevation: parsed.originElevation!,
      magneticDeclinationDeg: 0,
      correctionMethod: 'none'
    });
    expect(reComputed.areaM2).toBeCloseTo(computed.areaM2, 0);
  });

  it('roundtrips GeoJSON preserving parcel area', () => {
    const { prj, computed } = buildFixture();
    const gj = exportToGeoJson(prj, computed);
    const parsed = parseGeoJson(gj, 'test.geojson', prj.project.crs, 0);
    const reComputed = computeCompassSurvey(parsed.observations, {
      crs: prj.project.crs,
      originLat: parsed.originLat!,
      originLon: parsed.originLon!,
      originElevation: parsed.originElevation!,
      magneticDeclinationDeg: 0,
      correctionMethod: 'none'
    });
    expect(Math.abs(reComputed.areaM2 - computed.areaM2)).toBeLessThan(2.0);
  });

  it('exports BOM CSV and parses TSV/CSV rows', () => {
    const { prj, computed } = buildFixture();
    const csv = exportFieldBookCsv(prj, computed);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const pasted = `P1\tP2\t45\t5\t20\nP2\tP3\t135\t0\t15`;
    const rows = parseFieldBookRows(pasted);
    expect(rows).toHaveLength(2);
    expect(rows[0].azimuthDeg).toBe(45);
    expect(rows[1].slopeDist).toBe(15);
  });

  it('generates true-scale SVG print layout', () => {
    const { prj, computed, tri } = buildFixture();
    const out = buildPrintLayoutSvg(prj, computed, tri, 'ja');
    expect(out.svg).toContain('width="420mm"');
    expect(out.svg).toContain('height="297mm"');
    expect(out.svg).toContain('SylvaZero');
    expect(out.effectiveScale).toBeGreaterThanOrEqual(100);
  });
});
