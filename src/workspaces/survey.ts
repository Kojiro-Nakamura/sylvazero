import type { CorrectionMethod } from '../core/types';
import type { ProjectStore } from '../core/store';
import { CadViewport, type CursorInfo } from '../core/renderer';
import { ALL_CRS_LIST, estimateJapanMagDeclinationDeg } from '../core/crs';
import { createBlankProject, createKishuSampleProject } from '../core/store';
import { parseFieldBookRows } from '../io/csv';
import { escapeHtml, fmt, makeId, sanitizeFiniteNumber, sanitizeStationId } from '../core/sanitize';
import { getLang, t } from '../i18n';

export class SurveyWorkspace {
  public readonly root: HTMLElement;
  private readonly leftPane: HTMLElement;
  private readonly rightPane: HTMLElement;
  private readonly metaEl: HTMLElement;
  private readonly teleEl: HTMLElement;
  private readonly toolbarEl: HTMLElement;
  private readonly tableBody: HTMLTableSectionElement;
  private readonly hintEl: HTMLElement;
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
    this.root.className = 'workspace-pane split-responsive';

    this.leftPane = document.createElement('div');
    this.leftPane.className = 'split-left';

    this.metaEl = document.createElement('div');
    this.leftPane.appendChild(this.metaEl);

    this.teleEl = document.createElement('div');
    this.teleEl.className = 'telemetry-ribbon';
    this.leftPane.appendChild(this.teleEl);

    this.toolbarEl = document.createElement('div');
    this.toolbarEl.className = 'grid-toolbar';
    this.leftPane.appendChild(this.toolbarEl);

    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    const table = document.createElement('table');
    table.className = 'sz-table';
    table.innerHTML = `<thead id="sz-survey-thead"></thead><tbody></tbody>`;
    this.tableBody = table.querySelector('tbody')!;
    scroll.appendChild(table);
    this.leftPane.appendChild(scroll);

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'grid-footer-hint';
    this.leftPane.appendChild(this.hintEl);

    this.rightPane = document.createElement('div');
    this.rightPane.className = 'split-right';
    this.viewport = new CadViewport(store, onCursor, notify);
    this.rightPane.appendChild(this.viewport.root);

    this.root.appendChild(this.leftPane);
    this.root.appendChild(this.rightPane);

    this.tableBody.addEventListener('paste', (e) => {
      const txt = e.clipboardData?.getData('text/plain') ?? '';
      if (txt.includes('\n') || txt.includes('\t')) {
        const parsed = parseFieldBookRows(txt);
        if (parsed.length > 0) {
          e.preventDefault();
          this.store.mutate((d) => {
            d.surveys[0].observations.push(...parsed);
          });
          this.notify(t('messages.pasteSuccess', { n: parsed.length }));
        }
      }
    });

    this.renderAll();
  }

  public renderAll(): void {
    this.renderMeta();
    this.renderTelemetry();
    this.renderToolbar();
    this.renderTableHeader();
    this.renderTableRows();
    this.hintEl.textContent = t('grid.hint');
    this.viewport.renderLayerBar();
    this.viewport.render();
  }

  public renderSelectionOnly(): void {
    const selObs = this.store.ui.selectedObsId;
    const selSt = this.store.ui.selectedStationId;
    Array.from(this.tableBody.querySelectorAll('tr')).forEach((tr) => {
      const isSel = tr.dataset.obsId === selObs || (selSt !== null && tr.dataset.toId === selSt);
      tr.classList.toggle('selected', isSel);
    });
    this.viewport.render();
  }

  private renderMeta(): void {
    const prj = this.store.getProject();
    const lang = getLang();
    const crsOpts = ALL_CRS_LIST.map((c) => {
      const lbl = lang === 'ja' ? c.labelJa : c.labelEn;
      return `<option value="${escapeHtml(c.id)}"${c.id === prj.project.crs ? ' selected' : ''}>${escapeHtml(lbl)}</option>`;
    }).join('');

    const corr = prj.surveys[0].correctionMethod;
    this.metaEl.innerHTML = `
      <div class="field-row">
        <div class="field" style="grid-column: span 2;">
          <label for="f1-crs">${escapeHtml(t('project.crs'))}</label>
          <select id="f1-crs">${crsOpts}</select>
        </div>
        <div class="field">
          <label for="f1-corr">${escapeHtml(t('project.correction'))}</label>
          <select id="f1-corr">
            <option value="compass_rule"${corr === 'compass_rule' ? ' selected' : ''}>${escapeHtml(t('project.corrCompass'))}</option>
            <option value="transit_rule"${corr === 'transit_rule' ? ' selected' : ''}>${escapeHtml(t('project.corrTransit'))}</option>
            <option value="none"${corr === 'none' ? ' selected' : ''}>${escapeHtml(t('project.corrNone'))}</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="f1-lat">${escapeHtml(t('project.originLat'))}</label>
          <input id="f1-lat" type="number" step="0.0001" class="mono" value="${prj.project.originLat}" />
        </div>
        <div class="field">
          <label for="f1-lon">${escapeHtml(t('project.originLon'))}</label>
          <input id="f1-lon" type="number" step="0.0001" class="mono" value="${prj.project.originLon}" />
        </div>
        <div class="field">
          <label for="f1-elev">${escapeHtml(t('project.originElev'))}</label>
          <input id="f1-elev" type="number" step="0.1" class="mono" value="${prj.project.originElevation}" />
        </div>
        <div class="field">
          <label for="f1-dec">${escapeHtml(t('project.magDec'))}</label>
          <div class="inline-flex-ctrl">
            <input id="f1-dec" type="number" step="0.1" class="mono" value="${prj.project.magneticDeclinationDeg}" />
            <button id="f1-auto-dec" type="button" class="btn btn-sm" title="GSI">${escapeHtml(t('actions.autoDeclination'))}</button>
          </div>
        </div>
      </div>
    `;

    this.metaEl.querySelector('#f1-crs')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      this.store.mutate((d) => { d.project.crs = val; });
    });
    this.metaEl.querySelector('#f1-corr')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as CorrectionMethod;
      this.store.setCorrectionMethod(val);
    });
    this.metaEl.querySelector('#f1-lat')?.addEventListener('change', (e) => {
      const val = sanitizeFiniteNumber((e.target as HTMLInputElement).value, 33.78, -90, 90);
      this.store.mutate((d) => { d.project.originLat = val; });
    });
    this.metaEl.querySelector('#f1-lon')?.addEventListener('change', (e) => {
      const val = sanitizeFiniteNumber((e.target as HTMLInputElement).value, 135.42, -180, 180);
      this.store.mutate((d) => { d.project.originLon = val; });
    });
    this.metaEl.querySelector('#f1-elev')?.addEventListener('change', (e) => {
      const val = sanitizeFiniteNumber((e.target as HTMLInputElement).value, 0, -500, 9000);
      this.store.mutate((d) => { d.project.originElevation = val; });
    });
    this.metaEl.querySelector('#f1-dec')?.addEventListener('change', (e) => {
      const val = sanitizeFiniteNumber((e.target as HTMLInputElement).value, 0, -45, 45);
      this.store.mutate((d) => { d.project.magneticDeclinationDeg = val; });
    });
    this.metaEl.querySelector('#f1-auto-dec')?.addEventListener('click', () => {
      const p = this.store.getProject().project;
      const dec = estimateJapanMagDeclinationDeg(p.originLat, p.originLon);
      this.store.mutate((d) => { d.project.magneticDeclinationDeg = dec; });
      this.notify(`${t('project.magDec')}: ${dec}°`);
    });
  }

  private renderTelemetry(): void {
    const c = this.store.computed;
    const cl = c.closure;
    const gradeLabel = t(`metrics.${cl.accuracyGrade}`);
    const ratioText = cl.isClosed
      ? cl.closureRatio ? `1 / ${Math.round(cl.closureRatio)}` : 'Exact'
      : '—';

    this.teleEl.innerHTML = `
      <div class="tele-cell">
        <span class="tele-label">${escapeHtml(t('metrics.area'))}</span>
        <span class="tele-val">${fmt(c.areaM2, 1)} m²</span>
        <span class="tele-sub mono">${fmt(c.areaHa, 4)} ha</span>
      </div>
      <div class="tele-cell">
        <span class="tele-label">${escapeHtml(t('metrics.perimeter'))}</span>
        <span class="tele-val">${fmt(c.perimeterM, 2)} m</span>
        <span class="tele-sub mono">${escapeHtml(t('metrics.slopePerimeter'))}: ${fmt(c.slopePerimeterM, 2)}</span>
      </div>
      <div class="tele-cell">
        <span class="tele-label">${escapeHtml(t('metrics.closureErr'))}</span>
        <span class="tele-val">${fmt(cl.linearError, 3)} m</span>
        <span class="tele-sub mono">ΔE ${fmt(cl.errE, 2)} ΔN ${fmt(cl.errN, 2)}</span>
      </div>
      <div class="tele-cell">
        <span class="tele-label">${escapeHtml(t('metrics.closureRatio'))}</span>
        <span class="tele-val">${escapeHtml(ratioText)}<span class="grade-badge grade-${cl.accuracyGrade}">${escapeHtml(gradeLabel)}</span></span>
        <span class="tele-sub mono">ΔZ ${fmt(cl.errZ, 2)} m</span>
      </div>
    `;
  }

  private renderToolbar(): void {
    this.toolbarEl.innerHTML = `
      <div class="grid-toolbar-group">
        <button id="f1-add-row" type="button" class="btn btn-primary btn-sm">+ ${escapeHtml(t('actions.addRow'))}</button>
        <button id="f1-paste" type="button" class="btn btn-sm">${escapeHtml(t('actions.pasteCsv'))}</button>
      </div>
      <div class="grid-toolbar-group">
        <button id="f1-sample" type="button" class="btn btn-sm">${escapeHtml(t('actions.resetSample'))}</button>
        <button id="f1-new" type="button" class="btn btn-sm">${escapeHtml(t('actions.newBlank'))}</button>
      </div>
    `;

    this.toolbarEl.querySelector('#f1-add-row')?.addEventListener('click', () => this.appendLeg(true));
    this.toolbarEl.querySelector('#f1-paste')?.addEventListener('click', () => {
      const text = window.prompt(t('messages.pastePrompt'));
      if (!text) return;
      const rows = parseFieldBookRows(text);
      if (rows.length === 0) {
        this.notify(t('messages.pasteEmpty'), true);
        return;
      }
      this.store.mutate((d) => {
        d.surveys[0].observations.push(...rows);
      });
      this.notify(t('messages.pasteSuccess', { n: rows.length }));
    });
    this.toolbarEl.querySelector('#f1-sample')?.addEventListener('click', () => {
      this.store.loadProject(createKishuSampleProject());
      this.viewport.fit();
      this.notify(t('actions.resetSample'));
    });
    this.toolbarEl.querySelector('#f1-new')?.addEventListener('click', () => {
      this.store.loadProject(createBlankProject());
      this.viewport.fit();
      this.notify(t('actions.newBlank'));
    });
  }

  private renderTableHeader(): void {
    const thead = this.leftPane.querySelector('#sz-survey-thead')!;
    thead.innerHTML = `
      <tr>
        <th style="width:28px">${escapeHtml(t('grid.no'))}</th>
        <th>${escapeHtml(t('grid.from'))}</th>
        <th>${escapeHtml(t('grid.to'))}</th>
        <th class="num">${escapeHtml(t('grid.azimuth'))}</th>
        <th class="num">${escapeHtml(t('grid.slope'))}</th>
        <th class="num">${escapeHtml(t('grid.slopeDist'))}</th>
        <th class="num">${escapeHtml(t('grid.horizDist'))}</th>
        <th style="width:42px;text-align:center">${escapeHtml(t('grid.tie'))}</th>
        <th style="width:28px"></th>
      </tr>
    `;
  }

  private renderTableRows(): void {
    const obsList = this.store.getObservations();
    const segByObs = new Map(this.store.computed.segments.map((s) => [s.obsId, s]));
    const selObs = this.store.ui.selectedObsId;
    const selSt = this.store.ui.selectedStationId;

    this.tableBody.innerHTML = '';

    obsList.forEach((obs, rowIdx) => {
      const seg = segByObs.get(obs.id);
      const tr = document.createElement('tr');
      tr.dataset.obsId = obs.id;
      tr.dataset.toId = obs.to;
      if (obs.id === selObs || (selSt !== null && obs.to === selSt)) {
        tr.classList.add('selected');
      }

      const hd = seg ? fmt(seg.horizDist, 2) : fmt(obs.slopeDist * Math.cos((obs.slopeDeg * Math.PI) / 180), 2);
      tr.innerHTML = `
        <td class="num readonly">${rowIdx + 1}</td>
        <td><input class="cell-input" data-row="${rowIdx}" data-col="0" data-field="from" value="${escapeHtml(obs.from)}" /></td>
        <td><input class="cell-input" data-row="${rowIdx}" data-col="1" data-field="to" value="${escapeHtml(obs.to)}" /></td>
        <td><input class="cell-input num" data-row="${rowIdx}" data-col="2" data-field="azimuthDeg" value="${fmt(obs.azimuthDeg, 1)}" /></td>
        <td><input class="cell-input num" data-row="${rowIdx}" data-col="3" data-field="slopeDeg" value="${fmt(obs.slopeDeg, 1)}" /></td>
        <td><input class="cell-input num" data-row="${rowIdx}" data-col="4" data-field="slopeDist" value="${fmt(obs.slopeDist, 2)}" /></td>
        <td class="num readonly">${hd}</td>
        <td style="text-align:center"><input type="checkbox" data-field="isTieLine"${obs.isTieLine ? ' checked' : ''} aria-label="${escapeHtml(t('grid.tie'))}" /></td>
        <td style="text-align:center"><button type="button" class="row-del-btn" data-del="${rowIdx}" title="Delete">✕</button></td>
      `;

      tr.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (this.store.ui.selectedObsId !== obs.id) {
          this.store.selectObservation(obs.id);
        }
      });

      const inputs = Array.from(tr.querySelectorAll('input.cell-input')) as HTMLInputElement[];
      inputs.forEach((inp) => {
        let initialVal = inp.value;
        inp.addEventListener('focus', () => {
          initialVal = inp.value;
          inp.select();
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            inp.value = initialVal;
            inp.blur();
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            this.commitCell(rowIdx, inp.dataset.field!, inp.value);
            const col = Number(inp.dataset.col);
            const targetRow = e.shiftKey ? (col === 0 ? rowIdx - 1 : rowIdx) : (col === 4 ? rowIdx + 1 : rowIdx);
            const targetCol = e.shiftKey ? (col === 0 ? 4 : col - 1) : (col === 4 ? 0 : col + 1);
            if (!e.shiftKey && targetRow >= this.store.getObservations().length) {
              this.appendLeg(true);
            } else {
              this.focusCell(Math.max(0, targetRow), targetCol);
            }
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const col = Number(inp.dataset.col);
            const nextRow = e.key === 'ArrowDown' ? rowIdx + 1 : rowIdx - 1;
            if (nextRow >= 0 && nextRow < this.store.getObservations().length) {
              e.preventDefault();
              this.commitCell(rowIdx, inp.dataset.field!, inp.value);
              this.focusCell(nextRow, col);
            }
          }
        });
        inp.addEventListener('change', () => {
          this.commitCell(rowIdx, inp.dataset.field!, inp.value);
        });
      });

      tr.querySelector('input[data-field="isTieLine"]')?.addEventListener('change', (e) => {
        const checked = (e.target as HTMLInputElement).checked;
        this.store.mutate((d) => {
          d.surveys[0].observations[rowIdx].isTieLine = checked;
        });
      });

      tr.querySelector('[data-del]')?.addEventListener('click', () => {
        this.store.mutate((d) => {
          d.surveys[0].observations.splice(rowIdx, 1);
        });
      });

      this.tableBody.appendChild(tr);
    });
  }

  private commitCell(rowIdx: number, field: string, rawValue: string): boolean {
    const obs = this.store.getObservations()[rowIdx];
    if (!obs) return false;

    if (field === 'from') {
      const v = sanitizeStationId(rawValue, obs.from);
      if (v === obs.from) return false;
      this.store.mutate((d) => { d.surveys[0].observations[rowIdx].from = v; }, true);
      return true;
    } else if (field === 'to') {
      const v = sanitizeStationId(rawValue, obs.to);
      if (v === obs.to) return false;
      this.store.mutate((d) => { d.surveys[0].observations[rowIdx].to = v; }, true);
      return true;
    } else if (field === 'azimuthDeg') {
      const v = sanitizeFiniteNumber(rawValue, obs.azimuthDeg, -360, 720);
      if (Math.abs(v - obs.azimuthDeg) <= 1e-6) return false;
      this.store.mutate((d) => { d.surveys[0].observations[rowIdx].azimuthDeg = v; }, true);
      return true;
    } else if (field === 'slopeDeg') {
      const v = sanitizeFiniteNumber(rawValue, obs.slopeDeg, -89.9, 89.9);
      if (Math.abs(v - obs.slopeDeg) <= 1e-6) return false;
      this.store.mutate((d) => { d.surveys[0].observations[rowIdx].slopeDeg = v; }, true);
      return true;
    } else if (field === 'slopeDist') {
      const v = sanitizeFiniteNumber(rawValue, obs.slopeDist, 0, 100000);
      if (Math.abs(v - obs.slopeDist) <= 1e-6) return false;
      this.store.mutate((d) => { d.surveys[0].observations[rowIdx].slopeDist = v; }, true);
      return true;
    }
    return false;
  }

  private appendLeg(focusNew = false): void {
    const list = this.store.getObservations();
    const lastMain = [...list].reverse().find((o) => !o.isTieLine) ?? list[list.length - 1];
    const fromId = lastMain ? lastMain.to : 'P1';
    const nextNum = list.length + 2;
    const toId = `P${nextNum}`;
    const newIdx = list.length;

    this.store.mutate((d) => {
      d.surveys[0].observations.push({
        id: makeId('obs'),
        from: fromId,
        to: toId,
        azimuthDeg: 0,
        slopeDeg: 0,
        slopeDist: 10,
        isTieLine: false
      });
    });

    if (focusNew) {
      requestAnimationFrame(() => this.focusCell(newIdx, 2));
    }
  }

  private focusCell(rowIdx: number, colIdx: number): void {
    const el = this.tableBody.querySelector(
      `input.cell-input[data-row="${rowIdx}"][data-col="${colIdx}"]`
    ) as HTMLInputElement | null;
    if (el) {
      el.focus();
      el.select();
    }
  }
}
