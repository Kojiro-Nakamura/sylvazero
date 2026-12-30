import type {
  BasemapId,
  ComputedStation,
  LayerVisibility
} from './types';
import type { ProjectStore } from './store';
import {
  BASEMAP_PROVIDERS,
  buildLocalRasterUnderlay,
  computeAffineMatrix,
  computeVisibleTiles,
  getBasemapProvider
} from './basemap';
import { crsToLatLon } from './crs';
import { escapeHtml, fmt } from './sanitize';
import { getLang, t } from '../i18n';

export interface CursorInfo {
  localE: number;
  localN: number;
  easting: number;
  northing: number;
  lat: number;
  lon: number;
  zoomPxPerM: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function chooseGridStep(pxPerM: number): number {
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
  for (const s of steps) {
    if (s * pxPerM >= 46) return s;
  }
  return 1000;
}

export class CadViewport {
  public readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly basemapGroup: SVGGElement;
  private readonly vectorGroup: SVGGElement;
  private readonly layerToolbar: HTMLElement;
  private readonly inspectorPill: HTMLElement;
  private readonly scaleBarEl: HTMLElement;
  private readonly attributionEl: HTMLElement;
  private readonly compassEl: SVGSVGElement;
  private readonly rasterInput: HTMLInputElement;
  private readonly store: ProjectStore;
  private readonly onCursor?: (info: CursorInfo) => void;
  private readonly onNotify?: (msg: string, isError?: boolean) => void;

  // Camera state: center in local world meters (E, N), scale in px/m
  private camE = 0;
  private camN = 0;
  private zoom = 6; // px per meter
  private hasAutoFit = false;
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private panStartCamE = 0;
  private panStartCamN = 0;
  private resizeObs: ResizeObserver | null = null;
  private hoveredId: string | null = null;
  private tileNodes = new Map<string, SVGImageElement>();
  private localRasterNode: SVGImageElement | null = null;
  private localRasterHref = '';

  constructor(
    store: ProjectStore,
    onCursor?: (info: CursorInfo) => void,
    onNotify?: (msg: string, isError?: boolean) => void
  ) {
    this.store = store;
    this.onCursor = onCursor;
    this.onNotify = onNotify;

    this.root = document.createElement('div');
    this.root.className = 'cad-viewport';

    this.layerToolbar = document.createElement('div');
    this.layerToolbar.className = 'cad-layer-bar';
    this.root.appendChild(this.layerToolbar);

    this.svg = svgEl('svg', { class: 'cad-svg', tabindex: '0' });
    this.basemapGroup = svgEl('g', { class: 'cad-basemap-layer' });
    this.vectorGroup = svgEl('g', { class: 'cad-vector-layer' });
    this.svg.appendChild(this.basemapGroup);
    this.svg.appendChild(this.vectorGroup);
    this.root.appendChild(this.svg);

    this.inspectorPill = document.createElement('div');
    this.inspectorPill.className = 'cad-inspector hidden';
    this.root.appendChild(this.inspectorPill);

    this.compassEl = svgEl('svg', { class: 'cad-compass', viewBox: '-28 -28 56 56' });
    this.root.appendChild(this.compassEl);

    this.scaleBarEl = document.createElement('div');
    this.scaleBarEl.className = 'cad-scalebar';
    this.root.appendChild(this.scaleBarEl);

    this.attributionEl = document.createElement('div');
    this.attributionEl.className = 'cad-attribution hidden';
    this.root.appendChild(this.attributionEl);

    this.rasterInput = document.createElement('input');
    this.rasterInput.type = 'file';
    this.rasterInput.multiple = true;
    this.rasterInput.accept = 'image/*,.pgw,.jgw,.tfw,.wld,.txt';
    this.rasterInput.className = 'hidden';
    this.rasterInput.addEventListener('change', () => this.handleRasterFiles());
    this.root.appendChild(this.rasterInput);

    this.bindEvents();
    this.renderLayerBar();
    this.fit();
  }

  private async handleRasterFiles(): Promise<void> {
    const files = Array.from(this.rasterInput.files ?? []);
    this.rasterInput.value = '';
    if (files.length === 0) return;

    const imgFile = files.find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name));
    const wfFile = files.find((f) => /\.(pgw|jgw|tfw|wld|txt)$/i.test(f.name));
    if (!imgFile) {
      this.onNotify?.('PNG/JPG/WebP image file required.', true);
      return;
    }

    try {
      const wfText = wfFile ? await wfFile.text() : null;
      const stations = this.store.computed.stations;
      let minE = -20, maxE = 80, minN = -80, maxN = 20;
      if (stations.length > 0) {
        minE = Math.min(...stations.map((s) => s.localE));
        maxE = Math.max(...stations.map((s) => s.localE));
        minN = Math.min(...stations.map((s) => s.localN));
        maxN = Math.max(...stations.map((s) => s.localN));
      }
      const raster = await buildLocalRasterUnderlay(imgFile, wfText, { minE, maxE, minN, maxN }, this.store.getProject().project);
      this.store.setLocalRaster(raster);
      const wfNote = raster.hasWorldFile ? t('basemap.worldFileApplied') : t('basemap.noWorldFile');
      this.onNotify?.(`${t('basemap.imageLoaded', { name: imgFile.name })} — ${wfNote}`);
    } catch (err) {
      this.onNotify?.((err as Error).message, true);
    }
  }

  private bindEvents(): void {
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      const target = e.target as Element;
      const stationNode = target.closest('[data-station-id]');
      if (stationNode && e.button === 0) {
        const sid = stationNode.getAttribute('data-station-id');
        if (sid) {
          this.store.selectStation(sid);
          return;
        }
      }
      this.isPanning = true;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panStartCamE = this.camE;
      this.panStartCamN = this.camN;
      this.svg.setPointerCapture(e.pointerId);
      this.svg.classList.add('grabbing');
    });

    this.svg.addEventListener('pointermove', (e) => {
      const rect = this.svg.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (this.isPanning) {
        const dx = e.clientX - this.panStartX;
        const dy = e.clientY - this.panStartY;
        this.camE = this.panStartCamE - dx / this.zoom;
        this.camN = this.panStartCamN + dy / this.zoom;
        this.render();
      }

      if (this.onCursor && rect.width > 0 && rect.height > 0) {
        const localE = this.camE + (sx - rect.width / 2) / this.zoom;
        const localN = this.camN - (sy - rect.height / 2) / this.zoom;
        const prj = this.store.getProject().project;
        const easting = prj.originEasting + localE;
        const northing = prj.originNorthing + localN;
        const ll = crsToLatLon(easting, northing, prj.crs, prj.originLat, prj.originLon);
        this.onCursor({
          localE,
          localN,
          easting,
          northing,
          lat: ll.lat,
          lon: ll.lon,
          zoomPxPerM: this.zoom
        });
      }
    });

    const endPan = () => {
      this.isPanning = false;
      this.svg.classList.remove('grabbing');
    };
    this.svg.addEventListener('pointerup', endPan);
    this.svg.addEventListener('pointercancel', endPan);

    this.svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.svg.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const worldEBefore = this.camE + (sx - rect.width / 2) / this.zoom;
        const worldNBefore = this.camN - (sy - rect.height / 2) / this.zoom;

        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        this.zoom = Math.min(200, Math.max(0.15, this.zoom * factor));

        this.camE = worldEBefore - (sx - rect.width / 2) / this.zoom;
        this.camN = worldNBefore + (sy - rect.height / 2) / this.zoom;
        this.render();
      },
      { passive: false }
    );

    this.svg.addEventListener('dblclick', () => this.fit());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => {
        if (!this.hasAutoFit) {
          this.fit();
        } else {
          this.render();
        }
      });
      this.resizeObs.observe(this.root);
    }
  }

  public dispose(): void {
    this.resizeObs?.disconnect();
  }

  public renderLayerBar(): void {
    const layers = this.store.ui.layers;
    const basemapId = this.store.ui.basemap;
    const lang = getLang();
    const defs: Array<{ key: keyof LayerVisibility; label: string }> = [
      { key: 'grid', label: t('layers.grid') },
      { key: 'traverse', label: t('layers.traverse') },
      { key: 'boundaryFill', label: t('layers.boundaryFill') },
      { key: 'stationLabels', label: t('layers.stationLabels') },
      { key: 'edgeLabels', label: t('layers.edgeLabels') },
      { key: 'triangles', label: t('layers.triangles') },
      { key: 'closureVector', label: t('layers.closureVector') }
    ];

    this.layerToolbar.innerHTML = '';
    for (const d of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `layer-chip${layers[d.key] ? ' active' : ''}`;
      btn.textContent = d.label;
      btn.addEventListener('click', () => {
        this.store.toggleLayer(d.key);
      });
      this.layerToolbar.appendChild(btn);
    }

    // Basemap control group
    const bmWrap = document.createElement('span');
    bmWrap.className = 'basemap-ctrl';
    const bmSelect = document.createElement('select');
    bmSelect.className = 'basemap-select';
    bmSelect.title = t('basemap.label');
    bmSelect.setAttribute('aria-label', t('basemap.label'));
    for (const p of BASEMAP_PROVIDERS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = lang === 'ja' ? p.labelJa : p.labelEn;
      if (p.id === basemapId) opt.selected = true;
      bmSelect.appendChild(opt);
    }
    bmSelect.addEventListener('change', () => {
      const next = bmSelect.value as BasemapId;
      this.store.setBasemap(next);
      if (next === 'local_raster' && !this.store.ui.localRaster) {
        this.rasterInput.click();
      }
    });
    bmWrap.appendChild(bmSelect);

    if (basemapId !== 'none') {
      const op = document.createElement('input');
      op.type = 'range';
      op.className = 'basemap-opacity';
      op.min = '20';
      op.max = '100';
      op.value = String(Math.round(this.store.ui.basemapOpacity * 100));
      op.title = `${t('basemap.opacity')}: ${op.value}%`;
      op.setAttribute('aria-label', t('basemap.opacity'));
      op.addEventListener('input', () => {
        const val = Number(op.value) / 100;
        op.title = `${t('basemap.opacity')}: ${op.value}%`;
        this.basemapGroup.setAttribute('opacity', fmt(val, 2));
        this.store.ui.basemapOpacity = val;
      });
      op.addEventListener('change', () => {
        this.store.setBasemapOpacity(Number(op.value) / 100);
      });
      bmWrap.appendChild(op);
    }

    if (basemapId === 'local_raster') {
      const imgBtn = document.createElement('button');
      imgBtn.type = 'button';
      imgBtn.className = 'btn btn-sm';
      imgBtn.style.padding = '1px 5px';
      imgBtn.style.fontSize = '10.5px';
      imgBtn.textContent = t('basemap.loadImage');
      imgBtn.addEventListener('click', () => this.rasterInput.click());
      bmWrap.appendChild(imgBtn);
    }
    this.layerToolbar.appendChild(bmWrap);

    const fitBtn = document.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'layer-chip fit-btn';
    fitBtn.textContent = `⌖ ${t('actions.fit')}`;
    fitBtn.title = 'Fit View (F)';
    fitBtn.addEventListener('click', () => this.fit());
    this.layerToolbar.appendChild(fitBtn);
  }

  public fit(): void {
    const rect = this.root.getBoundingClientRect();
    const w = Math.max(240, rect.width || 640);
    const h = Math.max(200, rect.height || 480);
    const stations = this.store.computed.stations;
    if (stations.length === 0) {
      this.camE = 0;
      this.camN = 0;
      this.zoom = 6;
      this.render();
      return;
    }

    let minE = Infinity, maxE = -Infinity, minN = Infinity, maxN = -Infinity;
    for (const s of stations) {
      minE = Math.min(minE, s.localE);
      maxE = Math.max(maxE, s.localE);
      minN = Math.min(minN, s.localN);
      maxN = Math.max(maxN, s.localN);
    }
    const spanE = Math.max(12, maxE - minE);
    const spanN = Math.max(12, maxN - minN);
    this.camE = (minE + maxE) / 2;
    this.camN = (minN + maxN) / 2;
    this.zoom = Math.min((w * 0.76) / spanE, (h * 0.74) / spanN);
    this.zoom = Math.min(120, Math.max(0.25, this.zoom));
    if (rect.width > 0 && rect.height > 0) {
      this.hasAutoFit = true;
    }
    this.render();
  }

  private renderBasemap(w: number, h: number, toScreenX: (e: number) => number, toScreenY: (n: number) => number): boolean {
    const basemapId = this.store.ui.basemap;
    const provider = getBasemapProvider(basemapId);
    const prj = this.store.getProject().project;
    const lang = getLang();

    if (basemapId === 'none') {
      this.basemapGroup.style.display = 'none';
      this.clearTileNodes();
      this.clearLocalRasterNode();
      this.attributionEl.classList.add('hidden');
      return false;
    }

    this.basemapGroup.setAttribute('opacity', fmt(this.store.ui.basemapOpacity, 2));

    if (basemapId === 'local_raster') {
      this.clearTileNodes();
      const raster = this.store.ui.localRaster;
      if (!raster) {
        this.basemapGroup.style.display = 'none';
        this.clearLocalRasterNode();
        this.attributionEl.classList.add('hidden');
        return false;
      }
      this.basemapGroup.style.display = '';
      if (!this.localRasterNode) {
        this.localRasterNode = svgEl('image', {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          preserveAspectRatio: 'none'
        });
        this.basemapGroup.appendChild(this.localRasterNode);
      }
      if (this.localRasterHref !== raster.dataUrl) {
        this.localRasterNode.setAttribute('href', raster.dataUrl);
        this.localRasterHref = raster.dataUrl;
      }
      const mat = computeAffineMatrix(
        toScreenX(raster.nw.e), toScreenY(raster.nw.n),
        toScreenX(raster.ne.e), toScreenY(raster.ne.n),
        toScreenX(raster.sw.e), toScreenY(raster.sw.n)
      );
      this.localRasterNode.setAttribute('transform', mat);
      this.attributionEl.classList.remove('hidden');
      this.attributionEl.textContent = `${lang === 'ja' ? provider.attributionJa : provider.attributionEn}: ${raster.name}`;
      return true;
    }

    // Online XYZ tiles
    this.clearLocalRasterNode();
    if (!provider.urlTemplate) {
      this.basemapGroup.style.display = 'none';
      this.clearTileNodes();
      this.attributionEl.classList.add('hidden');
      return false;
    }

    this.basemapGroup.style.display = '';
    const visBounds = {
      minE: this.camE - w / (2 * this.zoom),
      maxE: this.camE + w / (2 * this.zoom),
      minN: this.camN - h / (2 * this.zoom),
      maxN: this.camN + h / (2 * this.zoom)
    };
    const tiles = computeVisibleTiles(visBounds, this.zoom, prj, basemapId, 48);
    const activeKeys = new Set<string>();

    for (const tile of tiles) {
      activeKeys.add(tile.key);
      let node = this.tileNodes.get(tile.key);
      if (!node) {
        node = svgEl('image', {
          href: tile.url,
          x: -0.004,
          y: -0.004,
          width: 1.008,
          height: 1.008,
          preserveAspectRatio: 'none',
          'data-tile-key': tile.key
        });
        this.tileNodes.set(tile.key, node);
        this.basemapGroup.appendChild(node);
      }
      const mat = computeAffineMatrix(
        toScreenX(tile.nw.e), toScreenY(tile.nw.n),
        toScreenX(tile.ne.e), toScreenY(tile.ne.n),
        toScreenX(tile.sw.e), toScreenY(tile.sw.n)
      );
      node.setAttribute('transform', mat);
    }

    for (const [k, node] of this.tileNodes.entries()) {
      if (!activeKeys.has(k)) {
        node.remove();
        this.tileNodes.delete(k);
      }
    }

    const attrText = lang === 'ja' ? provider.attributionJa : provider.attributionEn;
    if (attrText) {
      this.attributionEl.classList.remove('hidden');
      if (provider.attributionUrl) {
        this.attributionEl.innerHTML = `<a href="${escapeHtml(provider.attributionUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(attrText)}</a>`;
      } else {
        this.attributionEl.textContent = attrText;
      }
    } else {
      this.attributionEl.classList.add('hidden');
    }
    return true;
  }

  private clearTileNodes(): void {
    for (const node of this.tileNodes.values()) node.remove();
    this.tileNodes.clear();
  }

  private clearLocalRasterNode(): void {
    if (this.localRasterNode) {
      this.localRasterNode.remove();
      this.localRasterNode = null;
      this.localRasterHref = '';
    }
  }

  public render(): void {
    const rect = this.root.getBoundingClientRect();
    const w = Math.max(200, rect.width || 640);
    const h = Math.max(160, rect.height || 480);
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const toScreenX = (e: number) => w / 2 + (e - this.camE) * this.zoom;
    const toScreenY = (n: number) => h / 2 - (n - this.camN) * this.zoom;

    const hasBasemap = this.renderBasemap(w, h, toScreenX, toScreenY);
    this.vectorGroup.innerHTML = '';

    const layers = this.store.ui.layers;
    const computed = this.store.computed;
    const tri = this.store.trilateration;
    const selectedId = this.store.ui.selectedStationId;
    const isDark = document.documentElement.dataset.theme === 'dark';

    const gridColor = isDark ? '#334155' : (hasBasemap ? '#475569' : '#E2E8F0');
    const gridMajor = isDark ? '#64748B' : (hasBasemap ? '#1E293B' : '#CBD5E1');
    const gridOpacity = hasBasemap ? '0.38' : '1';
    const axisLabel = isDark ? '#CBD5E1' : (hasBasemap ? '#1E293B' : '#64748B');
    const textMain = isDark ? '#F1F5F9' : '#0F172A';
    const textStroke = isDark ? '#0B1220' : '#FFFFFF';
    const primaryLine = isDark ? '#10B981' : '#0F5132';
    const fillCol = '#03AF7A';

    // 1. Adaptive metric grid
    if (layers.grid) {
      const g = svgEl('g');
      const step = chooseGridStep(this.zoom);
      const minE = this.camE - w / (2 * this.zoom) - step;
      const maxE = this.camE + w / (2 * this.zoom) + step;
      const minN = this.camN - h / (2 * this.zoom) - step;
      const maxN = this.camN + h / (2 * this.zoom) + step;

      for (let e = Math.floor(minE / step) * step; e <= maxE; e += step) {
        const sx = toScreenX(e);
        const isOrigin = Math.abs(e) < 1e-6;
        g.appendChild(
          svgEl('line', {
            x1: sx, y1: 0, x2: sx, y2: h,
            stroke: isOrigin ? gridMajor : gridColor,
            'stroke-opacity': gridOpacity,
            'stroke-width': isOrigin ? 1.4 : 1
          })
        );
        if (sx > 28 && sx < w - 28) {
          const lbl = svgEl('text', {
            x: sx + 3, y: h - 6,
            fill: axisLabel,
            'font-size': 10,
            class: 'mono-svg',
            stroke: hasBasemap ? textStroke : 'none',
            'stroke-width': hasBasemap ? 2.5 : 0,
            'paint-order': 'stroke'
          });
          lbl.textContent = `${fmt(e, step < 1 ? 1 : 0)}m`;
          g.appendChild(lbl);
        }
      }
      for (let n = Math.floor(minN / step) * step; n <= maxN; n += step) {
        const sy = toScreenY(n);
        const isOrigin = Math.abs(n) < 1e-6;
        g.appendChild(
          svgEl('line', {
            x1: 0, y1: sy, x2: w, y2: sy,
            stroke: isOrigin ? gridMajor : gridColor,
            'stroke-opacity': gridOpacity,
            'stroke-width': isOrigin ? 1.4 : 1
          })
        );
        if (sy > 40 && sy < h - 22) {
          const lbl = svgEl('text', {
            x: 6, y: sy - 3,
            fill: axisLabel,
            'font-size': 10,
            class: 'mono-svg',
            stroke: hasBasemap ? textStroke : 'none',
            'stroke-width': hasBasemap ? 2.5 : 0,
            'paint-order': 'stroke'
          });
          lbl.textContent = `${fmt(n, step < 1 ? 1 : 0)}m`;
          g.appendChild(lbl);
        }
      }
      this.vectorGroup.appendChild(g);
    }

    // 2. Boundary Polygon fill
    if (layers.boundaryFill && computed.boundaryPolygon.length >= 3) {
      const pts = computed.boundaryPolygon
        .map((s) => `${toScreenX(s.localE).toFixed(1)},${toScreenY(s.localN).toFixed(1)}`)
        .join(' ');
      this.vectorGroup.appendChild(
        svgEl('polygon', {
          points: pts,
          fill: fillCol,
          'fill-opacity': isDark ? 0.16 : 0.12,
          stroke: 'none'
        })
      );
    }

    // 3. Trilateration mesh (三斜網)
    if (layers.triangles && tri.triangles.length > 0) {
      const tg = svgEl('g');
      for (const item of tri.triangles) {
        const pts = [item.a, item.b, item.c]
          .map((s) => `${toScreenX(s.localE).toFixed(1)},${toScreenY(s.localN).toFixed(1)}`)
          .join(' ');
        tg.appendChild(
          svgEl('polygon', {
            points: pts,
            fill: '#F6AA00',
            'fill-opacity': 0.06,
            stroke: '#FF4B00',
            'stroke-width': 1.2,
            'stroke-dasharray': '5,3'
          })
        );
        // Perpendicular height h
        const ax = toScreenX(item.apex.localE);
        const ay = toScreenY(item.apex.localN);
        const fx = toScreenX(item.footLocalE);
        const fy = toScreenY(item.footLocalN);
        tg.appendChild(
          svgEl('line', {
            x1: ax, y1: ay, x2: fx, y2: fy,
            stroke: '#005AFF',
            'stroke-width': 1.3,
            'stroke-dasharray': '3,3'
          })
        );
        // Small foot marker dot
        tg.appendChild(
          svgEl('circle', {
            cx: fx, cy: fy, r: 2.6,
            fill: '#005AFF'
          })
        );
        // Triangle label at centroid
        const cx = (toScreenX(item.a.localE) + toScreenX(item.b.localE) + toScreenX(item.c.localE)) / 3;
        const cy = (toScreenY(item.a.localN) + toScreenY(item.b.localN) + toScreenY(item.c.localN)) / 3;
        const tLbl = svgEl('text', {
          x: cx, y: cy,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          fill: '#FF4B00',
          'font-size': 11,
          'font-weight': 700,
          stroke: textStroke,
          'stroke-width': 3,
          'paint-order': 'stroke'
        });
        tLbl.textContent = `${item.id} (${fmt(item.horizAreaM2, 0)}m²)`;
        tg.appendChild(tLbl);
      }
      this.vectorGroup.appendChild(tg);
    }

    // 4. Traverse & tie segments
    if (layers.traverse) {
      const lg = svgEl('g');
      for (const seg of computed.segments) {
        const x1 = toScreenX(seg.fromStation.localE);
        const y1 = toScreenY(seg.fromStation.localN);
        const x2 = toScreenX(seg.toStation.localE);
        const y2 = toScreenY(seg.toStation.localN);
        const isTie = seg.type === 'branch' || seg.isTieLine;
        const isSelObs = seg.obsId === this.store.ui.selectedObsId;

        lg.appendChild(
          svgEl('line', {
            x1, y1, x2, y2,
            stroke: isSelObs ? '#005AFF' : isTie ? (isDark ? '#94A3B8' : '#64748B') : primaryLine,
            'stroke-width': isSelObs ? 3.2 : isTie ? 1.8 : 2.3,
            'stroke-dasharray': isTie ? '6,4' : 'none',
            'stroke-linecap': 'round'
          })
        );

        if (layers.edgeLabels && Math.hypot(x2 - x1, y2 - y1) > 40) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
          const flip = ang > 90 || ang < -90 ? ang + 180 : ang;
          const lbl = svgEl('text', {
            x: mx, y: my - 5,
            transform: `rotate(${flip.toFixed(1)}, ${mx.toFixed(1)}, ${my.toFixed(1)})`,
            'text-anchor': 'middle',
            fill: isDark ? '#CBD5E1' : '#334155',
            'font-size': 10,
            class: 'mono-svg',
            stroke: textStroke,
            'stroke-width': 3,
            'paint-order': 'stroke'
          });
          lbl.textContent = `${fmt(seg.horizDist, 1)}m`;
          lg.appendChild(lbl);
        }
      }
      this.vectorGroup.appendChild(lg);
    }

    // 5. Closure gap vector (when closed & unadjusted, or visibly offset)
    if (
      layers.closureVector &&
      computed.closure.isClosed &&
      computed.closure.linearError > 0.002 &&
      this.store.getProject().surveys[0].correctionMethod === 'none'
    ) {
      const start = computed.stationMap.get(computed.closure.firstStationId);
      if (start) {
        const sx = toScreenX(start.localE);
        const sy = toScreenY(start.localN);
        const ex = toScreenX(computed.closure.rawEndLocalE);
        const ey = toScreenY(computed.closure.rawEndLocalN);
        this.vectorGroup.appendChild(
          svgEl('line', {
            x1: ex, y1: ey, x2: sx, y2: sy,
            stroke: '#FF4B00',
            'stroke-width': 2.2,
            'stroke-dasharray': '3,2'
          })
        );
        this.vectorGroup.appendChild(
          svgEl('circle', {
            cx: ex, cy: ey, r: 4.5,
            fill: '#FF4B00',
            stroke: '#FFFFFF',
            'stroke-width': 1.5
          })
        );
      }
    }

    // 6. Stations & labels
    const ng = svgEl('g');
    for (const st of computed.stations) {
      const sx = toScreenX(st.localE);
      const sy = toScreenY(st.localN);
      const isSelected = st.id === selectedId || st.id === this.hoveredId;
      const strokeCol = isSelected ? '#FF4B00' : st.isMain ? primaryLine : '#005AFF';

      const nodeGroup = svgEl('g', {
        class: 'cad-node',
        'data-station-id': st.id
      });
      // Larger invisible hit target for easy clicking
      nodeGroup.appendChild(svgEl('circle', { cx: sx, cy: sy, r: 12, fill: 'transparent' }));
      if (isSelected) {
        nodeGroup.appendChild(
          svgEl('circle', {
            cx: sx, cy: sy, r: 9.5,
            fill: '#FF4B00',
            'fill-opacity': 0.18,
            stroke: '#FF4B00',
            'stroke-width': 1.4
          })
        );
      }
      nodeGroup.appendChild(
        svgEl('circle', {
          cx: sx, cy: sy, r: st.isMain ? 5 : 4.2,
          fill: isDark ? '#0F172A' : '#FFFFFF',
          stroke: strokeCol,
          'stroke-width': isSelected ? 2.6 : 2
        })
      );

      if (layers.stationLabels) {
        const lbl = svgEl('text', {
          x: sx + 9, y: sy - 7,
          fill: isSelected ? '#FF4B00' : textMain,
          'font-size': isSelected ? 12.5 : 11.5,
          'font-weight': 700,
          stroke: textStroke,
          'stroke-width': 3.5,
          'paint-order': 'stroke'
        });
        lbl.textContent = st.id;
        nodeGroup.appendChild(lbl);
      }

      nodeGroup.addEventListener('pointerenter', () => {
        this.hoveredId = st.id;
        this.showInspector(st);
      });
      nodeGroup.addEventListener('pointerleave', () => {
        this.hoveredId = null;
        if (this.store.ui.selectedStationId) {
          const sel = this.store.computed.stationMap.get(this.store.ui.selectedStationId);
          if (sel) this.showInspector(sel);
          else this.inspectorPill.classList.add('hidden');
        } else {
          this.inspectorPill.classList.add('hidden');
        }
      });

      ng.appendChild(nodeGroup);
    }
    this.vectorGroup.appendChild(ng);

    // Sync inspector with selected station
    if (selectedId && !this.hoveredId) {
      const sel = computed.stationMap.get(selectedId);
      if (sel) this.showInspector(sel);
      else this.inspectorPill.classList.add('hidden');
    } else if (!this.hoveredId) {
      this.inspectorPill.classList.add('hidden');
    }

    this.renderCompassAndScale(isDark);
  }

  private showInspector(st: ComputedStation): void {
    this.inspectorPill.classList.remove('hidden');
    this.inspectorPill.innerHTML = `
      <strong>${escapeHtml(st.id)}</strong>
      <span class="mono">E ${fmt(st.localE, 2)} / N ${fmt(st.localN, 2)} / Z ${fmt(st.elevation, 2)}m</span>
      <span class="mono dim">${st.lat.toFixed(6)}, ${st.lon.toFixed(6)}</span>
    `;
  }

  private renderCompassAndScale(isDark: boolean): void {
    const dec = this.store.getProject().project.magneticDeclinationDeg;
    const fg = isDark ? '#E2E8F0' : '#0F172A';
    this.compassEl.innerHTML = `
      <circle cx="0" cy="0" r="21" fill="${isDark ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.88)'}" stroke="${isDark ? '#334155' : '#CBD5E1'}" stroke-width="1"/>
      <line x1="0" y1="15" x2="0" y2="-16" stroke="${fg}" stroke-width="1.2"/>
      <polygon points="0,-17 -4,-7 0,-10 4,-7" fill="${fg}"/>
      <text x="0" y="-19" text-anchor="middle" font-size="7.5" font-weight="700" fill="${fg}">N</text>
      <g transform="rotate(${dec})">
        <line x1="0" y1="0" x2="0" y2="-14" stroke="#FF4B00" stroke-width="1.2" stroke-dasharray="2.5,1.5"/>
        <polygon points="0,-15 -2.6,-9 2.6,-9" fill="#FF4B00"/>
      </g>
      <text x="0" y="19" text-anchor="middle" font-size="6.8" font-weight="600" fill="#FF4B00">MN ${dec > 0 ? '+' : ''}${fmt(dec, 1)}°</text>
    `;

    // Scale bar: pick nice meter length around 80-120px wide
    const targetM = 100 / this.zoom;
    const niceSteps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
    let barM = niceSteps[niceSteps.length - 1];
    for (const s of niceSteps) {
      if (s >= targetM * 0.65) {
        barM = s;
        break;
      }
    }
    const barPx = Math.max(36, Math.min(180, barM * this.zoom));
    this.scaleBarEl.innerHTML = `
      <div class="sb-bar" style="width:${Math.round(barPx)}px"></div>
      <div class="sb-label mono">0 — ${barM} m</div>
    `;
  }
}
