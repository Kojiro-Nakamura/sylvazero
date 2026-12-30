import type { CadSubTab } from '../core/types';
import type { ProjectStore } from '../core/store';
import { CadViewport, type CursorInfo } from '../core/renderer';
import { computeCoordinateAreaRows } from '../core/compass';
import { buildProfileSvg } from '../io/svgExport';
import { exportProfileToDxf } from '../io/dxf';
import { escapeHtml, fmt, sanitizeFileName, sanitizeFiniteNumber, triggerDownload } from '../core/sanitize';
import { getLang, t } from '../i18n';

export class CadAreaWorkspace {
  public readonly root: HTMLElement;
  private readonly subtabBar: HTMLElement;
  private readonly bodyWrap: HTMLElement;
  private readonly splitPane: HTMLElement;
  private readonly leftContent: HTMLElement;
  private readonly profilePane: HTMLElement;
  public readonly viewport: CadViewport;
  private readonly store: ProjectStore;
  private readonly notify: (msg: string, isError?: boolean) => void;

  constructor(
    store: ProjectStore,
    onCursor: (info: CursorInfo) => void,
    notify: (msg: string, isError?: boolean) => void
  ) {
    this.store = store;
    this.notify = notify;

    this.root = document.createElement('div');
    this.root.className = 'workspace-pane';
    this.root.style.flexDirection = 'column';

    this.subtabBar = document.createElement('div');
    this.subtabBar.className = 'subtab-bar';
    this.root.appendChild(this.subtabBar);

    this.bodyWrap = document.createElement('div');
    this.bodyWrap.style.flex = '1';
    this.bodyWrap.style.minHeight = '0';
    this.bodyWrap.style.display = 'flex';
    this.root.appendChild(this.bodyWrap);

    this.splitPane = document.createElement('div');
    this.splitPane.className = 'workspace-pane split-responsive';
    this.leftContent = document.createElement('div');
    this.leftContent.className = 'split-left';
    const rightPane = document.createElement('div');
    rightPane.className = 'split-right';
    this.viewport = new CadViewport(store, onCursor, notify);
    rightPane.appendChild(this.viewport.root);
    this.splitPane.appendChild(this.leftContent);
    this.splitPane.appendChild(rightPane);

    this.profilePane = document.createElement('div');
    this.profilePane.className = 'profile-layout hidden';

    this.bodyWrap.appendChild(this.splitPane);
    this.bodyWrap.appendChild(this.profilePane);

    this.renderAll();
  }

  public renderAll(): void {
    const tab = this.store.ui.cadSubTab;
    this.renderSubtabs(tab);

    if (tab === 'profile') {
      this.splitPane.classList.add('hidden');
      this.profilePane.classList.remove('hidden');
      this.renderProfile();
    } else {
      this.profilePane.classList.add('hidden');
      this.splitPane.classList.remove('hidden');
      if (tab === 'coord') this.renderCoordArea();
      else this.renderTrilateration();
      this.viewport.renderLayerBar();
      this.viewport.render();
    }
  }

  public renderSelectionOnly(): void {
    const selSt = this.store.ui.selectedStationId;
    Array.from(this.leftContent.querySelectorAll('tr[data-station-id]')).forEach((tr) => {
      tr.classList.toggle('selected', (tr as HTMLElement).dataset.stationId === selSt);
    });
    this.viewport.render();
  }

  private renderSubtabs(active: CadSubTab): void {
    const items: Array<{ id: CadSubTab; label: string }> = [
      { id: 'coord', label: t('cad.tabCoord') },
      { id: 'trilateration', label: t('cad.tabTri') },
      { id: 'profile', label: t('cad.tabProfile') }
    ];
    this.subtabBar.innerHTML = items
      .map(
        (it) =>
          `<button type="button" class="subtab${it.id === active ? ' active' : ''}" data-tab="${it.id}">${escapeHtml(it.label)}</button>`
      )
      .join('');
    Array.from(this.subtabBar.querySelectorAll('[data-tab]')).forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.setCadSubTab((btn as HTMLElement).dataset.tab as CadSubTab);
      });
    });
  }

  private renderCoordArea(): void {
    const c = this.store.computed;
    const useCrs = this.store.ui.useCrsInCoordTable;
    const areaData = computeCoordinateAreaRows(c.boundaryPolygon, useCrs);

    const rowsHtml = areaData.rows
      .map(
        (r) => `
        <tr data-station-id="${escapeHtml(r.id)}" class="${r.id === this.store.ui.selectedStationId ? 'selected' : ''}">
          <td><strong>${escapeHtml(r.id)}</strong></td>
          <td class="num">${fmt(r.northingX, 3)}</td>
          <td class="num">${fmt(r.eastingY, 3)}</td>
          <td class="num">${fmt(r.diffY, 3)}</td>
          <td class="num">${fmt(r.term, 2)}</td>
        </tr>`
      )
      .join('');

    this.leftContent.innerHTML = `
      <div class="telemetry-ribbon">
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.area'))}</span>
          <span class="tele-val">${fmt(areaData.areaM2, 2)} m²</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">ha</span>
          <span class="tele-val">${fmt(areaData.areaHa, 4)} ha</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('cad.doubleArea'))}</span>
          <span class="tele-val">${fmt(areaData.doubleAreaM2, 2)}</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.perimeter'))}</span>
          <span class="tele-val">${fmt(c.perimeterM, 2)} m</span>
        </div>
      </div>
      <div class="grid-toolbar">
        <div class="grid-toolbar-group">
          <button type="button" id="f2-coord-local" class="btn btn-sm${!useCrs ? ' btn-primary' : ''}">${escapeHtml(t('cad.useLocal'))}</button>
          <button type="button" id="f2-coord-crs" class="btn btn-sm${useCrs ? ' btn-primary' : ''}">${escapeHtml(t('cad.useCrs'))}</button>
        </div>
        <span class="mono" style="font-size:10.5px;color:var(--text-muted)">${escapeHtml(this.store.getProject().project.crs)}</span>
      </div>
      <div class="table-scroll">
        <table class="sz-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('cad.station'))}</th>
              <th class="num">${escapeHtml(t('cad.northingX'))}</th>
              <th class="num">${escapeHtml(t('cad.eastingY'))}</th>
              <th class="num">${escapeHtml(t('cad.diffY'))}</th>
              <th class="num">${escapeHtml(t('cad.term'))}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="4">${escapeHtml(t('cad.doubleArea'))} / 2</td>
              <td class="num">${fmt(areaData.areaM2, 2)} m²</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    this.leftContent.querySelector('#f2-coord-local')?.addEventListener('click', () => {
      this.store.ui.useCrsInCoordTable = false;
      this.renderCoordArea();
    });
    this.leftContent.querySelector('#f2-coord-crs')?.addEventListener('click', () => {
      this.store.ui.useCrsInCoordTable = true;
      this.renderCoordArea();
    });
    Array.from(this.leftContent.querySelectorAll('tr[data-station-id]')).forEach((tr) => {
      tr.addEventListener('click', () => {
        this.store.selectStation((tr as HTMLElement).dataset.stationId ?? null);
      });
    });
  }

  private renderTrilateration(): void {
    const tri = this.store.trilateration;
    const rowsHtml = tri.triangles
      .map(
        (item) => `
        <tr>
          <td><strong>${escapeHtml(item.id)}</strong></td>
          <td class="mono">${escapeHtml(`${item.a.id}-${item.b.id}-${item.c.id}`)}</td>
          <td class="num">${fmt(item.baseLengthM, 2)}</td>
          <td class="num">${fmt(item.heightM, 2)}</td>
          <td class="num">${fmt(item.horizAreaM2, 2)}</td>
          <td class="num">${fmt(item.slopeAreaM2, 2)}</td>
          <td class="num">${fmt(item.slopeDeg, 1)}°</td>
        </tr>`
      )
      .join('');

    this.leftContent.innerHTML = `
      <div class="telemetry-ribbon">
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.area'))}</span>
          <span class="tele-val">${fmt(tri.horizAreaM2, 2)} m²</span>
          <span class="tele-sub mono">${fmt(tri.horizAreaHa, 4)} ha</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.slopeArea'))}</span>
          <span class="tele-val">${fmt(tri.slopeAreaM2, 2)} m²</span>
          <span class="tele-sub mono">${fmt(tri.slopeAreaHa, 4)} ha</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.slopeFactor'))}</span>
          <span class="tele-val">${fmt(tri.avgSlopeFactor, 4)}</span>
          <span class="tele-sub mono">1 / cos θ</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.avgSlope'))}</span>
          <span class="tele-val">${fmt(tri.avgSlopeDeg, 1)}°</span>
          <span class="tele-sub mono">${tri.triangles.length} tris</span>
        </div>
      </div>
      <div class="table-scroll">
        <table class="sz-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('cad.triId'))}</th>
              <th>${escapeHtml(t('cad.vertices'))}</th>
              <th class="num">${escapeHtml(t('cad.base'))}</th>
              <th class="num">${escapeHtml(t('cad.height'))}</th>
              <th class="num">${escapeHtml(t('cad.horizAreaM2'))}</th>
              <th class="num">${escapeHtml(t('cad.slopeAreaM2'))}</th>
              <th class="num">${escapeHtml(t('cad.slopeDeg'))}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="4">${escapeHtml(t('cad.total'))}</td>
              <td class="num">${fmt(tri.horizAreaM2, 2)}</td>
              <td class="num">${fmt(tri.slopeAreaM2, 2)}</td>
              <td class="num">${fmt(tri.avgSlopeDeg, 1)}°</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
  }

  private renderProfile(): void {
    const prj = this.store.getProject();
    const profCfg = prj.profiles[0] ?? { id: 'prof_01', name: 'Profile', scaleH: 500, scaleV: 100, datum: null, stations: [], plannedGradePct: null };
    const p = this.store.profile;
    const isDark = document.documentElement.dataset.theme === 'dark';
    const svgMarkup = buildProfileSvg(p, profCfg.scaleH, profCfg.scaleV, getLang(), isDark);

    const rowsHtml = p.rows
      .map(
        (r) => `
        <tr>
          <td><strong>${escapeHtml(r.id)}</strong></td>
          <td class="num">${fmt(r.singleDist, 2)}</td>
          <td class="num">${fmt(r.chainage, 2)}</td>
          <td class="num">${fmt(r.groundElev, 2)}</td>
          <td class="num">${r.plannedElev !== null ? fmt(r.plannedElev, 2) : '—'}</td>
          <td class="num" style="color:${r.cutFill === null ? 'inherit' : r.cutFill >= 0 ? 'var(--cud-blue)' : 'var(--cud-vermilion)'}">${r.cutFill !== null ? `${r.cutFill >= 0 ? '+' : ''}${fmt(r.cutFill, 2)}` : '—'}</td>
          <td class="num">${r.gradePct !== null ? `${r.gradePct >= 0 ? '+' : ''}${fmt(r.gradePct, 2)}%` : '—'}</td>
          <td class="num">${r.slopeDeg !== null ? `${fmt(r.slopeDeg, 1)}°` : '—'}</td>
        </tr>`
      )
      .join('');

    this.profilePane.innerHTML = `
      <div class="grid-toolbar">
        <div class="grid-toolbar-group">
          <label class="inline-flex-ctrl" style="font-size:11px;font-weight:700;color:var(--text-muted)">
            ${escapeHtml(t('cad.scaleH'))}
            <select id="prof-sh" class="btn btn-sm">
              ${[100, 200, 250, 500, 1000, 2000].map((v) => `<option value="${v}"${profCfg.scaleH === v ? ' selected' : ''}>1:${v}</option>`).join('')}
            </select>
          </label>
          <label class="inline-flex-ctrl" style="font-size:11px;font-weight:700;color:var(--text-muted)">
            ${escapeHtml(t('cad.scaleV'))}
            <select id="prof-sv" class="btn btn-sm">
              ${[50, 100, 200, 500].map((v) => `<option value="${v}"${profCfg.scaleV === v ? ' selected' : ''}>1:${v}</option>`).join('')}
            </select>
          </label>
          <label class="inline-flex-ctrl" style="font-size:11px;font-weight:700;color:var(--text-muted)">
            ${escapeHtml(t('cad.plannedGrade'))}
            <input id="prof-grade" type="number" step="0.5" placeholder="${escapeHtml(t('cad.plannedGradeAuto'))}" class="mono" style="width:74px;padding:2px 5px;border:1px solid var(--border);border-radius:3px;background:var(--surface);color:var(--text)" value="${profCfg.plannedGradePct ?? ''}" />
          </label>
        </div>
        <div class="grid-toolbar-group">
          <button id="prof-dl-svg" type="button" class="btn btn-sm">${escapeHtml(t('cad.exportProfileSvg'))}</button>
          <button id="prof-dl-dxf" type="button" class="btn btn-primary btn-sm">${escapeHtml(t('cad.exportProfileDxf'))}</button>
        </div>
      </div>
      <div class="telemetry-ribbon">
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('metrics.perimeter'))}</span>
          <span class="tele-val">${fmt(p.totalLength, 2)} m</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('cad.elevGain'))}</span>
          <span class="tele-val">+${fmt(p.elevGain, 2)} m</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('cad.elevLoss'))}</span>
          <span class="tele-val">-${fmt(p.elevLoss, 2)} m</span>
        </div>
        <div class="tele-cell">
          <span class="tele-label">${escapeHtml(t('cad.maxGrade'))}</span>
          <span class="tele-val">${fmt(p.maxGradePct, 1)}%</span>
        </div>
      </div>
      <div class="profile-chart-wrap">${svgMarkup}</div>
      <div class="profile-table-wrap">
        <table class="sz-table">
          <thead>
            <tr>
              <th>${escapeHtml(t('cad.station'))}</th>
              <th class="num">${escapeHtml(t('cad.singleDist'))}</th>
              <th class="num">${escapeHtml(t('cad.chainage'))}</th>
              <th class="num">${escapeHtml(t('cad.groundElev'))}</th>
              <th class="num">${escapeHtml(t('cad.plannedElev'))}</th>
              <th class="num">${escapeHtml(t('cad.cutFill'))}</th>
              <th class="num">${escapeHtml(t('cad.gradePct'))}</th>
              <th class="num">${escapeHtml(t('cad.slopeDeg'))}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    this.profilePane.querySelector('#prof-sh')?.addEventListener('change', (e) => {
      const val = Number((e.target as HTMLSelectElement).value);
      this.store.mutate((d) => { d.profiles[0].scaleH = val; }, false);
    });
    this.profilePane.querySelector('#prof-sv')?.addEventListener('change', (e) => {
      const val = Number((e.target as HTMLSelectElement).value);
      this.store.mutate((d) => { d.profiles[0].scaleV = val; }, false);
    });
    this.profilePane.querySelector('#prof-grade')?.addEventListener('change', (e) => {
      const raw = (e.target as HTMLInputElement).value.trim();
      const val = raw === '' ? null : sanitizeFiniteNumber(raw, 0, -50, 50);
      this.store.mutate((d) => { d.profiles[0].plannedGradePct = val; }, false);
    });
    this.profilePane.querySelector('#prof-dl-svg')?.addEventListener('click', () => {
      const svgOut = buildProfileSvg(p, profCfg.scaleH, profCfg.scaleV, getLang(), false);
      const base = sanitizeFileName(prj.project.name, 'sylvazero');
      triggerDownload(svgOut, `${base}_profile.svg`, 'image/svg+xml;charset=utf-8');
      this.notify(`${base}_profile.svg`);
    });
    this.profilePane.querySelector('#prof-dl-dxf')?.addEventListener('click', () => {
      const dxfOut = exportProfileToDxf(p, profCfg.scaleH, profCfg.scaleV);
      const base = sanitizeFileName(prj.project.name, 'sylvazero');
      triggerDownload(dxfOut, `${base}_profile.dxf`, 'application/dxf');
      this.notify(`${base}_profile.dxf`);
    });
  }
}
