import type {
  BasemapId,
  ComputedSurveyResult,
  LocalRasterUnderlay,
  ProfileResult,
  SylvaProject,
  TrilaterationResult
} from '../core/types';
import { computeAffineMatrix, computeVisibleTiles, getBasemapProvider } from '../core/basemap';
import { escapeXml, fmt } from '../core/sanitize';

export interface PrintBasemapOptions {
  basemap: BasemapId;
  basemapOpacity: number;
  localRaster: LocalRasterUnderlay | null;
}

const PAPER_MM: Record<string, { w: number; h: number }> = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
  A1: { w: 841, h: 594 }
};

export function getPaperSizeMm(paper: string, orientation: 'landscape' | 'portrait'): { w: number; h: number } {
  const base = PAPER_MM[paper] ?? PAPER_MM.A3;
  return orientation === 'portrait' ? { w: base.h, h: base.w } : { w: base.w, h: base.h };
}

function chooseNiceScale(rawDenom: number): number {
  const standard = [100, 200, 250, 500, 1000, 1500, 2000, 2500, 5000, 10000, 25000];
  for (const s of standard) {
    if (s >= rawDenom) return s;
  }
  return Math.ceil(rawDenom / 10000) * 10000;
}

export function buildPrintLayoutSvg(
  project: SylvaProject,
  computed: ComputedSurveyResult,
  trilateration: TrilaterationResult,
  lang: 'ja' | 'en' = 'ja',
  basemapOpts?: PrintBasemapOptions
): { svg: string; effectiveScale: number; widthMm: number; heightMm: number } {
  const layout = project.printLayout;
  const { w: W, h: H } = getPaperSizeMm(layout.paper, layout.orientation);
  const margin = 10;
  const innerX = margin;
  const innerY = margin;
  const innerW = W - margin * 2;
  const innerH = H - margin * 2;

  // Title block sits at bottom-right
  const tbW = Math.min(130, innerW * 0.44);
  const tbH = 38;
  const plotLeft = innerX + 6;
  const plotTop = innerY + 14;
  const plotW = innerW - 12;
  const plotH = innerH - tbH - 22;

  let minE = 0, maxE = 100, minN = 0, maxN = 100;
  if (computed.stations.length > 0) {
    minE = Math.min(...computed.stations.map((s) => s.localE));
    maxE = Math.max(...computed.stations.map((s) => s.localE));
    minN = Math.min(...computed.stations.map((s) => s.localN));
    maxN = Math.max(...computed.stations.map((s) => s.localN));
  }
  const dataW = Math.max(10, maxE - minE);
  const dataH = Math.max(10, maxN - minN);
  const padW = dataW * 1.18;
  const padH = dataH * 1.18;

  // Effective scale: 1 paper mm = (effectiveScale / 1000) meters
  const autoDenom = Math.max((padW * 1000) / plotW, (padH * 1000) / plotH);
  const effectiveScale = layout.scale === 'auto' ? chooseNiceScale(autoDenom) : layout.scale;
  const mmPerMeter = 1000 / effectiveScale;

  const centerE = (minE + maxE) / 2;
  const centerN = (minN + maxN) / 2;
  const plotCx = plotLeft + plotW / 2;
  const plotCy = plotTop + plotH / 2;

  const toX = (e: number) => plotCx + (e - centerE) * mmPerMeter;
  const toY = (n: number) => plotCy - (n - centerN) * mmPerMeter;

  const activeBasemap = layout.showBasemap && basemapOpts && basemapOpts.basemap !== 'none'
    ? basemapOpts.basemap
    : 'none';
  const bmProvider = getBasemapProvider(activeBasemap);
  const bmOpacity = basemapOpts ? Math.max(0.1, Math.min(1, basemapOpts.basemapOpacity)) : 0.78;
  const showBasemapLayer =
    activeBasemap !== 'none' &&
    (activeBasemap === 'local_raster' ? Boolean(basemapOpts?.localRaster) : Boolean(bmProvider.urlTemplate));

  const mapTop = innerY + 10;
  const mapBottom = innerY + innerH - tbH - 2;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" font-family="'BIZ UDGothic', 'BIZ UDPGothic', 'Yu Gothic UI', 'Meiryo', system-ui, sans-serif">`
  );
  parts.push(`<defs><clipPath id="plotClip"><rect x="${innerX}" y="${mapTop}" width="${innerW}" height="${mapBottom - mapTop}"/></clipPath></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  // Outer drafting border & double frame
  parts.push(`<rect x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" fill="none" stroke="#1F2933" stroke-width="0.6"/>`);
  parts.push(`<rect x="${innerX + 1.2}" y="${innerY + 1.2}" width="${innerW - 2.4}" height="${innerH - 2.4}" fill="none" stroke="#1F2933" stroke-width="0.22"/>`);

  // Sheet header strip
  parts.push(`<text x="${innerX + 5}" y="${innerY + 7.5}" font-size="4.4" font-weight="700" fill="#0F5132">${escapeXml(layout.titleBlock.drawingTitle || project.project.name)}</text>`);
  parts.push(`<text x="${innerX + innerW - 5}" y="${innerY + 7.5}" font-size="3.2" text-anchor="end" fill="#475569">${escapeXml(project.project.crs)}  |  S = 1:${effectiveScale}</text>`);
  parts.push(`<line x1="${innerX}" y1="${mapTop}" x2="${innerX + innerW}" y2="${mapTop}" stroke="#CBD5E1" stroke-width="0.25"/>`);

  // Clipped map area
  parts.push(`<g clip-path="url(#plotClip)">`);

  // Background map tiles or offline local raster
  if (showBasemapLayer && basemapOpts) {
    parts.push(`<g opacity="${fmt(bmOpacity, 2)}">`);
    if (activeBasemap === 'local_raster' && basemapOpts.localRaster) {
      const r = basemapOpts.localRaster;
      const mat = computeAffineMatrix(
        toX(r.nw.e), toY(r.nw.n),
        toX(r.ne.e), toY(r.ne.n),
        toX(r.sw.e), toY(r.sw.n)
      );
      parts.push(`<image href="${escapeXml(r.dataUrl)}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="${mat}"/>`);
    } else {
      const visBounds = {
        minE: centerE - (plotCx - innerX) / mmPerMeter,
        maxE: centerE + (innerX + innerW - plotCx) / mmPerMeter,
        minN: centerN - (mapBottom - plotCy) / mmPerMeter,
        maxN: centerN + (plotCy - mapTop) / mmPerMeter
      };
      const tiles = computeVisibleTiles(visBounds, mmPerMeter * 3.7795, project.project, activeBasemap, 36);
      for (const tile of tiles) {
        const mat = computeAffineMatrix(
          toX(tile.nw.e), toY(tile.nw.n),
          toX(tile.ne.e), toY(tile.ne.n),
          toX(tile.sw.e), toY(tile.sw.n)
        );
        parts.push(`<image href="${escapeXml(tile.url)}" x="-0.004" y="-0.004" width="1.008" height="1.008" preserveAspectRatio="none" transform="${mat}"/>`);
      }
    }
    parts.push(`</g>`);
  }

  // Metric Grid
  if (layout.showGrid) {
    const gridWorldStep = effectiveScale <= 250 ? 5 : effectiveScale <= 500 ? 10 : effectiveScale <= 1000 ? 20 : effectiveScale <= 2500 ? 50 : 100;
    const visMinE = centerE - (plotW / 2) / mmPerMeter - gridWorldStep;
    const visMaxE = centerE + (plotW / 2) / mmPerMeter + gridWorldStep;
    const visMinN = centerN - (plotH / 2) / mmPerMeter - gridWorldStep;
    const visMaxN = centerN + (plotH / 2) / mmPerMeter + gridWorldStep;
    const gridStroke = showBasemapLayer ? '#475569' : '#E2E8F0';
    const gridOp = showBasemapLayer ? ' stroke-opacity="0.32"' : '';

    for (let e = Math.floor(visMinE / gridWorldStep) * gridWorldStep; e <= visMaxE; e += gridWorldStep) {
      const px = toX(e);
      if (px >= innerX && px <= innerX + innerW) {
        parts.push(`<line x1="${fmt(px, 2)}" y1="${mapTop}" x2="${fmt(px, 2)}" y2="${mapBottom}" stroke="${gridStroke}" stroke-width="0.18"${gridOp}/>`);
      }
    }
    for (let n = Math.floor(visMinN / gridWorldStep) * gridWorldStep; n <= visMaxN; n += gridWorldStep) {
      const py = toY(n);
      if (py >= mapTop && py <= mapBottom) {
        parts.push(`<line x1="${innerX}" y1="${fmt(py, 2)}" x2="${innerX + innerW}" y2="${fmt(py, 2)}" stroke="${gridStroke}" stroke-width="0.18"${gridOp}/>`);
      }
    }
  }

  // Polygon fill & stroke
  if (computed.boundaryPolygon.length >= 3) {
    const pts = computed.boundaryPolygon.map((s) => `${fmt(toX(s.localE), 2)},${fmt(toY(s.localN), 2)}`).join(' ');
    parts.push(`<polygon points="${pts}" fill="#03AF7A" fill-opacity="0.14" stroke="#0F5132" stroke-width="0.6" stroke-linejoin="round"/>`);
  }

  // Trilateration overlay
  if (layout.showTriangles && trilateration.triangles.length > 0) {
    for (const tri of trilateration.triangles) {
      const tPts = [tri.a, tri.b, tri.c].map((s) => `${fmt(toX(s.localE), 2)},${fmt(toY(s.localN), 2)}`).join(' ');
      parts.push(`<polygon points="${tPts}" fill="none" stroke="#FF4B00" stroke-width="0.26" stroke-dasharray="1.5,1"/>`);
      parts.push(`<line x1="${fmt(toX(tri.apex.localE), 2)}" y1="${fmt(toY(tri.apex.localN), 2)}" x2="${fmt(toX(tri.footLocalE), 2)}" y2="${fmt(toY(tri.footLocalN), 2)}" stroke="#005AFF" stroke-width="0.22" stroke-dasharray="0.9,0.8"/>`);
      const cx = (toX(tri.a.localE) + toX(tri.b.localE) + toX(tri.c.localE)) / 3;
      const cy = (toY(tri.a.localN) + toY(tri.b.localN) + toY(tri.c.localN)) / 3;
      parts.push(`<text x="${fmt(cx, 2)}" y="${fmt(cy, 2)}" font-size="2.3" text-anchor="middle" fill="#B91C1C">${tri.id}</text>`);
    }
  }

  // Tie / branch lines
  for (const seg of computed.segments) {
    if (seg.type === 'branch' || seg.isTieLine) {
      parts.push(
        `<line x1="${fmt(toX(seg.fromStation.localE), 2)}" y1="${fmt(toY(seg.fromStation.localN), 2)}" x2="${fmt(toX(seg.toStation.localE), 2)}" y2="${fmt(toY(seg.toStation.localN), 2)}" stroke="#64748B" stroke-width="0.35" stroke-dasharray="1.6,1.1"/>`
      );
    }
    if (layout.showEdgeLabels) {
      const mx = (toX(seg.fromStation.localE) + toX(seg.toStation.localE)) / 2;
      const my = (toY(seg.fromStation.localN) + toY(seg.toStation.localN)) / 2;
      parts.push(
        `<text x="${fmt(mx, 2)}" y="${fmt(my - 0.8, 2)}" font-size="2.1" text-anchor="middle" fill="#334155" paint-order="stroke" stroke="#FFFFFF" stroke-width="0.7">${fmt(seg.horizDist, 2)}m</text>`
      );
    }
  }

  // Stations
  for (const st of computed.stations) {
    const px = toX(st.localE);
    const py = toY(st.localN);
    const fill = st.isMain ? '#0F5132' : '#005AFF';
    parts.push(`<circle cx="${fmt(px, 2)}" cy="${fmt(py, 2)}" r="1.1" fill="#FFFFFF" stroke="${fill}" stroke-width="0.45"/>`);
    if (layout.showLabels) {
      parts.push(
        `<text x="${fmt(px + 1.8, 2)}" y="${fmt(py - 1.2, 2)}" font-size="2.7" font-weight="700" fill="#0F172A" paint-order="stroke" stroke="#FFFFFF" stroke-width="0.8">${escapeXml(st.id)}</text>`
      );
    }
  }
  parts.push(`</g>`);

  // Attribution badge inside bottom-right of map frame when basemap is visible
  if (showBasemapLayer) {
    const attrText = lang === 'ja' ? bmProvider.attributionJa : bmProvider.attributionEn;
    if (attrText) {
      parts.push(`<text x="${innerX + innerW - 3}" y="${mapBottom - 2.2}" font-size="2.0" text-anchor="end" fill="#1E293B" paint-order="stroke" stroke="#FFFFFF" stroke-width="0.9">${escapeXml(attrText)}</text>`);
    }
  }

  // Dual True / Magnetic North Arrow (top-right inside frame)
  const naX = innerX + innerW - 16;
  const naY = innerY + 28;
  const dec = project.project.magneticDeclinationDeg;
  parts.push(`<g transform="translate(${naX},${naY})">`);
  parts.push(`<circle cx="0" cy="0" r="9.5" fill="#FFFFFF" fill-opacity="0.9" stroke="#CBD5E1" stroke-width="0.25"/>`);
  // True North
  parts.push(`<polygon points="0,-8 -1.8,-1 0,-2.4 1.8,-1" fill="#0F172A"/>`);
  parts.push(`<line x1="0" y1="8" x2="0" y2="-8" stroke="#0F172A" stroke-width="0.35"/>`);
  parts.push(`<text x="0" y="-9.2" font-size="2.4" font-weight="700" text-anchor="middle" fill="#0F172A">N</text>`);
  // Magnetic North rotated by declination (negative = West = CCW)
  parts.push(`<g transform="rotate(${dec})">`);
  parts.push(`<line x1="0" y1="0" x2="0" y2="-7.2" stroke="#FF4B00" stroke-width="0.32" stroke-dasharray="1.0,0.6"/>`);
  parts.push(`<polygon points="0,-7.5 -1.1,-4.5 1.1,-4.5" fill="#FF4B00"/>`);
  parts.push(`</g>`);
  parts.push(`<text x="0" y="12.2" font-size="1.9" text-anchor="middle" fill="#FF4B00">MN ${dec > 0 ? '+' : ''}${fmt(dec, 1)}°</text>`);
  parts.push(`</g>`);

  // Title block divider line
  const tbY = innerY + innerH - tbH;
  parts.push(`<line x1="${innerX}" y1="${tbY}" x2="${innerX + innerW}" y2="${tbY}" stroke="#1F2933" stroke-width="0.45"/>`);

  // Optional Area Summary Box (top half of bottom-left footer)
  if (layout.showAreaTable) {
    const lblArea = lang === 'ja' ? '面積 (座標法)' : 'Area (Coord)';
    const lblSlope = lang === 'ja' ? '斜面積 (三斜)' : 'Slope Area';
    const lblPerim = lang === 'ja' ? '周囲長' : 'Perimeter';
    const lblClosure = lang === 'ja' ? '閉合比' : 'Closure Ratio';
    parts.push(`<text x="${innerX + 6}" y="${tbY + 6.5}" font-size="2.55" font-weight="700" fill="#0F5132">${lblArea}: ${fmt(computed.areaM2, 2)} m² (${fmt(computed.areaHa, 4)} ha)</text>`);
    parts.push(`<text x="${innerX + 6}" y="${tbY + 11.8}" font-size="2.25" fill="#334155">${lblSlope}: ${fmt(trilateration.slopeAreaM2, 2)} m² (${fmt(trilateration.slopeAreaHa, 4)} ha)  |  ${lblPerim}: ${fmt(computed.perimeterM, 2)} m</text>`);
    const ratioTxt = computed.closure.closureRatio ? `1 / ${Math.round(computed.closure.closureRatio)}` : (computed.closure.isClosed ? 'Exact' : 'Open');
    parts.push(`<text x="${innerX + 6}" y="${tbY + 16.8}" font-size="2.15" fill="#475569">${lblClosure}: ${ratioTxt} (ΔE=${fmt(computed.closure.errE, 3)}, ΔN=${fmt(computed.closure.errN, 3)} m)</text>`);
  }

  // Graphical Scale Bar (bottom half of bottom-left footer, separated cleanly below area summary)
  const barMeters = effectiveScale <= 250 ? 10 : effectiveScale <= 500 ? 20 : effectiveScale <= 1000 ? 40 : effectiveScale <= 2500 ? 100 : 200;
  const barMm = barMeters * mmPerMeter;
  const sbX = innerX + 6;
  const sbY = layout.showAreaTable ? tbY + 26.5 : tbY + 16;
  const maxBarSpace = innerW - tbW - 18;
  if (barMm > 10 && barMm <= maxBarSpace) {
    parts.push(`<text x="${sbX}" y="${sbY - 2.0}" font-size="2.5" font-weight="700" fill="#0F172A">S = 1 : ${effectiveScale}</text>`);
    const segMm = barMm / 4;
    for (let i = 0; i < 4; i++) {
      parts.push(`<rect x="${fmt(sbX + i * segMm, 2)}" y="${sbY}" width="${fmt(segMm, 2)}" height="2.4" fill="${i % 2 === 0 ? '#0F172A' : '#FFFFFF'}" stroke="#0F172A" stroke-width="0.25"/>`);
      parts.push(`<text x="${fmt(sbX + i * segMm, 2)}" y="${sbY + 5.6}" font-size="2.0" text-anchor="${i === 0 ? 'start' : 'middle'}" fill="#334155">${(barMeters / 4) * i}</text>`);
    }
    parts.push(`<text x="${fmt(sbX + barMm, 2)}" y="${sbY + 5.6}" font-size="2.0" text-anchor="end" fill="#334155">${barMeters}m</text>`);
  }

  // Title Block (bottom-right)
  const tbX = innerX + innerW - tbW;
  parts.push(`<rect x="${tbX}" y="${tbY}" width="${tbW}" height="${tbH}" fill="#F8FAFC" stroke="#1F2933" stroke-width="0.4"/>`);
  parts.push(`<line x1="${tbX}" y1="${tbY + 10}" x2="${tbX + tbW}" y2="${tbY + 10}" stroke="#1F2933" stroke-width="0.25"/>`);
  parts.push(`<line x1="${tbX}" y1="${tbY + 19}" x2="${tbX + tbW}" y2="${tbY + 19}" stroke="#1F2933" stroke-width="0.25"/>`);
  parts.push(`<line x1="${tbX}" y1="${tbY + 28}" x2="${tbX + tbW}" y2="${tbY + 28}" stroke="#1F2933" stroke-width="0.25"/>`);
  parts.push(`<line x1="${tbX + tbW * 0.55}" y1="${tbY + 10}" x2="${tbX + tbW * 0.55}" y2="${tbY + 28}" stroke="#1F2933" stroke-width="0.25"/>`);

  const tb = layout.titleBlock;
  parts.push(`<text x="${tbX + 3}" y="${tbY + 6.8}" font-size="4.0" font-weight="700" fill="#0F172A">${escapeXml(tb.drawingTitle || project.project.name)}</text>`);
  parts.push(`<text x="${tbX + 3}" y="${tbY + 13.4}" font-size="1.8" fill="#64748B">${lang === 'ja' ? '場所 / 団地' : 'SITE'}</text>`);
  parts.push(`<text x="${tbX + 3}" y="${tbY + 17.5}" font-size="2.6" fill="#0F172A">${escapeXml(tb.siteName || project.project.location)}</text>`);
  parts.push(`<text x="${tbX + tbW * 0.55 + 3}" y="${tbY + 13.4}" font-size="1.8" fill="#64748B">${lang === 'ja' ? '林小班 / 区域' : 'COMPARTMENT'}</text>`);
  parts.push(`<text x="${tbX + tbW * 0.55 + 3}" y="${tbY + 17.5}" font-size="2.6" fill="#0F172A">${escapeXml(tb.compartment)}</text>`);
  parts.push(`<text x="${tbX + 3}" y="${tbY + 22.4}" font-size="1.8" fill="#64748B">${lang === 'ja' ? '測量者' : 'SURVEYOR'}</text>`);
  parts.push(`<text x="${tbX + 3}" y="${tbY + 26.5}" font-size="2.6" fill="#0F172A">${escapeXml(tb.surveyor || project.project.surveyor)}</text>`);
  parts.push(`<text x="${tbX + tbW * 0.55 + 3}" y="${tbY + 22.4}" font-size="1.8" fill="#64748B">${lang === 'ja' ? '測量日 / 縮尺' : 'DATE / SCALE'}</text>`);
  parts.push(`<text x="${tbX + tbW * 0.55 + 3}" y="${tbY + 26.5}" font-size="2.5" fill="#0F172A">${escapeXml(tb.surveyDate)}  1:${effectiveScale}</text>`);
  parts.push(`<text x="${tbX + 3}" y="${tbY + 34}" font-size="2.1" fill="#475569">${escapeXml(tb.remarks)}</text>`);
  parts.push(`<text x="${tbX + tbW - 3}" y="${tbY + 34}" font-size="2.0" text-anchor="end" fill="#0F5132" font-weight="700">SylvaZero</text>`);

  parts.push(`</svg>`);
  return { svg: parts.join('\n'), effectiveScale, widthMm: W, heightMm: H };
}

export function buildProfileSvg(
  profile: ProfileResult,
  scaleH: number,
  scaleV: number,
  lang: 'ja' | 'en' = 'ja',
  isDark = false
): string {
  const fg = isDark ? '#E2E8F0' : '#0F172A';
  const muted = isDark ? '#94A3B8' : '#475569';
  const gridCol = isDark ? '#334155' : '#E2E8F0';
  const bg = isDark ? '#0F172A' : '#FFFFFF';
  const groundCol = '#03AF7A';
  const plannedCol = '#FF4B00';

  const W = 900;
  const bandH = 22;
  const bands = lang === 'ja'
    ? ['測点', '単距離(m)', '追加距離(m)', '地盤高(m)', '勾配(%)']
    : ['Station', 'Single(m)', 'Chainage(m)', 'Ground(m)', 'Grade(%)'];
  const leftPad = 114;
  const rightPad = 36;
  const topPad = 28;
  const plotH = 210;
  const H = topPad + plotH + bands.length * bandH + 16;

  if (profile.rows.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 200"><rect width="${W}" height="200" fill="${bg}"/><text x="${W / 2}" y="100" text-anchor="middle" fill="${muted}" font-size="14">${lang === 'ja' ? '縦断図データがありません' : 'No profile stations available'}</text></svg>`;
  }

  const totalL = Math.max(10, profile.totalLength);
  const datum = profile.autoDatum;
  const elevSpan = Math.max(4, profile.maxElev - datum + 3);
  const plotW = W - leftPad - rightPad;

  const toX = (ch: number) => leftPad + (ch / totalL) * plotW;
  const toY = (z: number) => topPad + plotH - ((z - datum) / elevSpan) * plotH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" font-family="'BIZ UDGothic', 'BIZ UDPGothic', system-ui, sans-serif">`
  );
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${bg}"/>`);

  // Header info
  const exag = fmt(scaleH / Math.max(1, scaleV), 1);
  parts.push(`<text x="${leftPad}" y="18" font-size="12" font-weight="700" fill="${fg}">${lang === 'ja' ? '縦断図' : 'Longitudinal Profile'}  |  H 1:${scaleH}  V 1:${scaleV}  (${exag}×)  |  DL = ${fmt(datum, 1)} m</text>`);

  // Horizontal elevation grid lines
  const stepZ = elevSpan > 40 ? 10 : elevSpan > 16 ? 5 : 2;
  for (let z = Math.ceil(datum / stepZ) * stepZ; z <= datum + elevSpan; z += stepZ) {
    const py = toY(z);
    if (py < topPad || py > topPad + plotH) continue;
    parts.push(`<line x1="${leftPad}" y1="${fmt(py, 1)}" x2="${W - rightPad}" y2="${fmt(py, 1)}" stroke="${gridCol}" stroke-width="1"/>`);
    parts.push(`<text x="${leftPad - 8}" y="${fmt(py + 4, 1)}" font-size="10.5" text-anchor="end" fill="${muted}">${fmt(z, 0)}m</text>`);
  }

  // Area under ground line
  const areaPts = [
    `${fmt(toX(profile.rows[0].chainage), 1)},${topPad + plotH}`,
    ...profile.rows.map((r) => `${fmt(toX(r.chainage), 1)},${fmt(toY(r.groundElev), 1)}`),
    `${fmt(toX(profile.rows[profile.rows.length - 1].chainage), 1)},${topPad + plotH}`
  ].join(' ');
  parts.push(`<polygon points="${areaPts}" fill="${groundCol}" fill-opacity="0.12"/>`);

  // Vertical drop lines & plot frame
  const bandTop = topPad + plotH;
  parts.push(`<line x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${bandTop + bands.length * bandH}" stroke="${fg}" stroke-width="1.2"/>`);
  parts.push(`<line x1="${leftPad - 102}" y1="${bandTop}" x2="${W - rightPad}" y2="${bandTop}" stroke="${fg}" stroke-width="1.2"/>`);
  parts.push(`<line x1="${leftPad - 102}" y1="${bandTop}" x2="${leftPad - 102}" y2="${bandTop + bands.length * bandH}" stroke="${fg}" stroke-width="1"/>`);

  bands.forEach((lbl, i) => {
    const y = bandTop + (i + 1) * bandH;
    parts.push(`<line x1="${leftPad - 102}" y1="${y}" x2="${W - rightPad}" y2="${y}" stroke="${gridCol}" stroke-width="1"/>`);
    parts.push(`<text x="${leftPad - 95}" y="${y - 7}" font-size="10.5" font-weight="600" fill="${fg}">${escapeXml(lbl)}</text>`);
  });

  // Ground line polyline
  const gPts = profile.rows.map((r) => `${fmt(toX(r.chainage), 1)},${fmt(toY(r.groundElev), 1)}`).join(' ');
  parts.push(`<polyline points="${gPts}" fill="none" stroke="${groundCol}" stroke-width="2.4" stroke-linejoin="round"/>`);

  // Planned grade line
  const planned = profile.rows.filter((r) => r.plannedElev !== null);
  if (planned.length >= 2) {
    const pPts = planned.map((r) => `${fmt(toX(r.chainage), 1)},${fmt(toY(r.plannedElev as number), 1)}`).join(' ');
    parts.push(`<polyline points="${pPts}" fill="none" stroke="${plannedCol}" stroke-width="2" stroke-dasharray="6,4"/>`);
  }

  // Station drop lines & labels (skip overlapping data band labels gently)
  let lastLabelX = -999;
  profile.rows.forEach((r, idx) => {
    const px = toX(r.chainage);
    const py = toY(r.groundElev);
    parts.push(`<line x1="${fmt(px, 1)}" y1="${fmt(py, 1)}" x2="${fmt(px, 1)}" y2="${bandTop + bands.length * bandH}" stroke="${gridCol}" stroke-width="0.9" stroke-dasharray="2,2"/>`);
    parts.push(`<circle cx="${fmt(px, 1)}" cy="${fmt(py, 1)}" r="3.4" fill="${bg}" stroke="${groundCol}" stroke-width="2"/>`);

    const isFirst = idx === 0;
    const isLast = idx === profile.rows.length - 1;
    if (isFirst || isLast || px - lastLabelX >= 42) {
      lastLabelX = px;
      const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
      const tx = isFirst ? px + 4 : isLast ? px - 4 : px;
      parts.push(`<text x="${fmt(tx, 1)}" y="${bandTop + bandH - 7}" font-size="10.5" font-weight="700" text-anchor="${anchor}" fill="${fg}">${escapeXml(r.id)}</text>`);
      parts.push(`<text x="${fmt(tx, 1)}" y="${bandTop + bandH * 2 - 7}" font-size="10" text-anchor="${anchor}" fill="${muted}">${fmt(r.singleDist, 1)}</text>`);
      parts.push(`<text x="${fmt(tx, 1)}" y="${bandTop + bandH * 3 - 7}" font-size="10" text-anchor="${anchor}" fill="${muted}">${fmt(r.chainage, 1)}</text>`);
      parts.push(`<text x="${fmt(tx, 1)}" y="${bandTop + bandH * 4 - 7}" font-size="10" text-anchor="${anchor}" fill="${fg}">${fmt(r.groundElev, 2)}</text>`);
      if (r.gradePct !== null) {
        const gc = Math.abs(r.gradePct) > 15 ? '#FF4B00' : '#005AFF';
        parts.push(`<text x="${fmt(tx, 1)}" y="${bandTop + bandH * 5 - 7}" font-size="9.5" text-anchor="${anchor}" fill="${gc}">${r.gradePct >= 0 ? '+' : ''}${fmt(r.gradePct, 1)}%</text>`);
      }
    }
  });

  parts.push(`</svg>`);
  return parts.join('\n');
}
