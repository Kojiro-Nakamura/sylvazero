import type { PaperOrientation, PaperSize, ScaleOption } from '../core/types';
import type { ProjectStore } from '../core/store';
import { buildPrintLayoutSvg } from '../io/svgExport';
import { exportSurveyToDxf } from '../io/dxf';
import { escapeHtml, sanitizeFileName, triggerDownload } from '../core/sanitize';
import { getLang, t } from '../i18n';

export class PrintPlotWorkspace {
  public readonly root: HTMLElement;
  private readonly settingsEl: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly store: ProjectStore;
  private readonly notify: (msg: string, isError?: boolean) => void;

  constructor(store: ProjectStore, notify: (msg: string, isError?: boolean) => void) {
    this.store = store;
    this.notify = notify;

    this.root = document.createElement('div');
    this.root.className = 'workspace-pane print-pane';

    this.settingsEl = document.createElement('div');
    this.settingsEl.className = 'print-settings';
    this.stageEl = document.createElement('div');
    this.stageEl.className = 'print-stage';

    this.root.appendChild(this.settingsEl);
    this.root.appendChild(this.stageEl);

    this.renderAll();
  }

  public renderAll(): void {
    this.renderSettings();
    this.renderPreview();
  }

  private renderPreview(): void {
    const prj = this.store.getProject();
    const { svg } = buildPrintLayoutSvg(prj, this.store.computed, this.store.trilateration, getLang(), {
      basemap: this.store.ui.basemap,
      basemapOpacity: this.store.ui.basemapOpacity,
      localRaster: this.store.ui.localRaster
    });
    this.stageEl.innerHTML = `<div class="print-sheet">${svg}</div>`;
  }

  private renderSettings(): void {
    const prj = this.store.getProject();
    const pl = prj.printLayout;
    const tb = pl.titleBlock;

    this.settingsEl.innerHTML = `
      <div>
        <div class="print-section-title">${escapeHtml(t('print.paper'))} / ${escapeHtml(t('print.scale'))}</div>
        <div class="field-row" style="padding:0;background:transparent;border:none;grid-template-columns:1fr 1fr;">
          <div class="field">
            <label for="f4-paper">${escapeHtml(t('print.paper'))}</label>
            <select id="f4-paper">
              <option value="A4"${pl.paper === 'A4' ? ' selected' : ''}>A4 (297×210)</option>
              <option value="A3"${pl.paper === 'A3' ? ' selected' : ''}>A3 (420×297)</option>
              <option value="A1"${pl.paper === 'A1' ? ' selected' : ''}>A1 (841×594)</option>
            </select>
          </div>
          <div class="field">
            <label for="f4-ori">${escapeHtml(t('print.orientation'))}</label>
            <select id="f4-ori">
              <option value="landscape"${pl.orientation === 'landscape' ? ' selected' : ''}>${escapeHtml(t('print.landscape'))}</option>
              <option value="portrait"${pl.orientation === 'portrait' ? ' selected' : ''}>${escapeHtml(t('print.portrait'))}</option>
            </select>
          </div>
        </div>
        <div class="field" style="margin-top:6px;">
          <label for="f4-scale">${escapeHtml(t('print.scale'))}</label>
          <select id="f4-scale">
            <option value="auto"${pl.scale === 'auto' ? ' selected' : ''}>${escapeHtml(t('print.scaleAuto'))}</option>
            ${[250, 500, 1000, 2000, 5000].map((s) => `<option value="${s}"${pl.scale === s ? ' selected' : ''}>1 : ${s}</option>`).join('')}
          </select>
        </div>
      </div>

      <div>
        <div class="print-section-title">${escapeHtml(t('print.options'))}</div>
        <div class="check-grid">
          <label class="check-item"><input type="checkbox" id="f4-grid"${pl.showGrid ? ' checked' : ''} /> ${escapeHtml(t('print.showGrid'))}</label>
          <label class="check-item"><input type="checkbox" id="f4-labels"${pl.showLabels ? ' checked' : ''} /> ${escapeHtml(t('print.showLabels'))}</label>
          <label class="check-item"><input type="checkbox" id="f4-edges"${pl.showEdgeLabels ? ' checked' : ''} /> ${escapeHtml(t('print.showEdgeLabels'))}</label>
          <label class="check-item"><input type="checkbox" id="f4-tri"${pl.showTriangles ? ' checked' : ''} /> ${escapeHtml(t('print.showTriangles'))}</label>
          <label class="check-item"><input type="checkbox" id="f4-area"${pl.showAreaTable ? ' checked' : ''} /> ${escapeHtml(t('print.showAreaTable'))}</label>
          <label class="check-item"><input type="checkbox" id="f4-basemap"${pl.showBasemap ? ' checked' : ''} /> ${escapeHtml(t('print.showBasemap'))}</label>
        </div>
      </div>

      <div>
        <div class="print-section-title">${escapeHtml(t('print.titleBlock'))}</div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          <div class="field">
            <label for="f4-tb-title">${escapeHtml(t('print.drawingTitle'))}</label>
            <input id="f4-tb-title" value="${escapeHtml(tb.drawingTitle)}" />
          </div>
          <div class="field">
            <label for="f4-tb-site">${escapeHtml(t('print.siteName'))}</label>
            <input id="f4-tb-site" value="${escapeHtml(tb.siteName)}" />
          </div>
          <div class="field">
            <label for="f4-tb-comp">${escapeHtml(t('print.compartment'))}</label>
            <input id="f4-tb-comp" value="${escapeHtml(tb.compartment)}" />
          </div>
          <div class="field-row" style="padding:0;background:transparent;border:none;grid-template-columns:1fr 1fr;">
            <div class="field">
              <label for="f4-tb-surv">${escapeHtml(t('print.surveyor'))}</label>
              <input id="f4-tb-surv" value="${escapeHtml(tb.surveyor)}" />
            </div>
            <div class="field">
              <label for="f4-tb-date">${escapeHtml(t('print.surveyDate'))}</label>
              <input id="f4-tb-date" value="${escapeHtml(tb.surveyDate)}" />
            </div>
          </div>
          <div class="field">
            <label for="f4-tb-rem">${escapeHtml(t('print.remarks'))}</label>
            <textarea id="f4-tb-rem" rows="2">${escapeHtml(tb.remarks)}</textarea>
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:6px;margin-top:auto;padding-top:6px;">
        <button id="f4-print" type="button" class="btn btn-primary">${escapeHtml(t('actions.printPdf'))}</button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <button id="f4-dl-svg" type="button" class="btn">${escapeHtml(t('actions.download'))} SVG</button>
          <button id="f4-dl-dxf" type="button" class="btn">${escapeHtml(t('actions.download'))} DXF</button>
        </div>
      </div>
    `;

    const bind = (sel: string, fn: (el: HTMLElement) => void) => {
      const el = this.settingsEl.querySelector(sel) as HTMLElement | null;
      if (el) el.addEventListener('change', () => fn(el));
    };

    bind('#f4-paper', (el) => this.store.updatePrintLayout({ paper: (el as HTMLSelectElement).value as PaperSize }));
    bind('#f4-ori', (el) => this.store.updatePrintLayout({ orientation: (el as HTMLSelectElement).value as PaperOrientation }));
    bind('#f4-scale', (el) => {
      const raw = (el as HTMLSelectElement).value;
      const scale: ScaleOption = raw === 'auto' ? 'auto' : (Number(raw) as ScaleOption);
      this.store.updatePrintLayout({ scale });
    });
    bind('#f4-grid', (el) => this.store.updatePrintLayout({ showGrid: (el as HTMLInputElement).checked }));
    bind('#f4-labels', (el) => this.store.updatePrintLayout({ showLabels: (el as HTMLInputElement).checked }));
    bind('#f4-edges', (el) => this.store.updatePrintLayout({ showEdgeLabels: (el as HTMLInputElement).checked }));
    bind('#f4-tri', (el) => this.store.updatePrintLayout({ showTriangles: (el as HTMLInputElement).checked }));
    bind('#f4-area', (el) => this.store.updatePrintLayout({ showAreaTable: (el as HTMLInputElement).checked }));
    bind('#f4-basemap', (el) => this.store.updatePrintLayout({ showBasemap: (el as HTMLInputElement).checked }));

    const bindTb = (sel: string, key: keyof typeof tb) => {
      const el = this.settingsEl.querySelector(sel) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el) return;
      el.addEventListener('input', () => {
        this.store.mutate((d) => {
          d.printLayout.titleBlock[key] = el.value;
        }, false);
      });
    };
    bindTb('#f4-tb-title', 'drawingTitle');
    bindTb('#f4-tb-site', 'siteName');
    bindTb('#f4-tb-comp', 'compartment');
    bindTb('#f4-tb-surv', 'surveyor');
    bindTb('#f4-tb-date', 'surveyDate');
    bindTb('#f4-tb-rem', 'remarks');

    this.settingsEl.querySelector('#f4-print')?.addEventListener('click', () => window.print());
    this.settingsEl.querySelector('#f4-dl-svg')?.addEventListener('click', () => {
      const { svg, effectiveScale } = buildPrintLayoutSvg(this.store.getProject(), this.store.computed, this.store.trilateration, getLang(), {
        basemap: this.store.ui.basemap,
        basemapOpacity: this.store.ui.basemapOpacity,
        localRaster: this.store.ui.localRaster
      });
      const fname = `${sanitizeFileName(prj.project.name)}_1-${effectiveScale}.svg`;
      triggerDownload(svg, fname, 'image/svg+xml;charset=utf-8');
      this.notify(fname);
    });
    this.settingsEl.querySelector('#f4-dl-dxf')?.addEventListener('click', () => {
      const dxf = exportSurveyToDxf(this.store.getProject(), this.store.computed, this.store.trilateration, {
        coordinateMode: 'local',
        includeTriangles: pl.showTriangles,
        includeLabels: pl.showLabels
      });
      const fname = `${sanitizeFileName(prj.project.name)}.dxf`;
      triggerDownload(dxf, fname, 'application/dxf');
      this.notify(fname);
    });
  }
}
