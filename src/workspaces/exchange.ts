import type { CoordinateMode, ImportedSurveyPayload } from '../core/types';
import type { ProjectStore } from '../core/store';
import { validateAndSanitizeProject } from '../core/store';
import { exportSurveyToDxf } from '../io/dxf';
import { exportToGeoJson, parseGeoJson } from '../io/geojson';
import { exportToSima, parseSima } from '../io/sima';
import { exportToGpx, exportToKml, parseGpx, parseKml } from '../io/gpxKml';
import { exportFieldBookCsv, parseCsvFile } from '../io/csv';
import { escapeHtml, fmt, sanitizeFileName, triggerDownload } from '../core/sanitize';
import { t } from '../i18n';

export async function parseImportedFile(file: File, activeCrs: string, magDecDeg: number): Promise<ImportedSurveyPayload> {
  const nameLower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (nameLower.endsWith('.sim') || nameLower.endsWith('.sima')) {
    return parseSima(buffer, file.name, activeCrs, magDecDeg);
  }

  const text = new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '');

  if (nameLower.endsWith('.szproj.json') || (nameLower.endsWith('.json') && text.includes('"schemaVersion"'))) {
    const parsed = validateAndSanitizeProject(JSON.parse(text));
    return {
      sourceFormat: 'szproj',
      fileName: file.name,
      name: parsed.project.name,
      observations: parsed.surveys[0].observations,
      pointCount: parsed.surveys[0].observations.length,
      previewSummary: `.szproj.json: ${parsed.project.name} (${parsed.surveys[0].observations.length} legs)`,
      fullProject: parsed
    };
  }

  if (nameLower.endsWith('.geojson') || nameLower.endsWith('.json')) {
    return parseGeoJson(text, file.name, activeCrs, magDecDeg);
  }
  if (nameLower.endsWith('.gpx')) {
    return parseGpx(text, file.name, activeCrs, magDecDeg);
  }
  if (nameLower.endsWith('.kml')) {
    return parseKml(text, file.name, activeCrs, magDecDeg);
  }
  if (nameLower.endsWith('.csv') || nameLower.endsWith('.tsv') || nameLower.endsWith('.txt')) {
    // Check if txt is actually SIMA
    if (/^G00|^A00|^A01/m.test(text)) {
      return parseSima(buffer, file.name, activeCrs, magDecDeg);
    }
    return parseCsvFile(text, file.name);
  }

  throw new Error(`Unsupported file format: ${file.name}`);
}

export class ExchangeWorkspace {
  public readonly root: HTMLElement;
  private readonly store: ProjectStore;
  private readonly notify: (msg: string, isError?: boolean) => void;
  private pendingImport: ImportedSurveyPayload | null = null;
  private dxfCoordMode: CoordinateMode = 'local';
  private dxfTriangles = false;
  private dxfLabels = true;
  private previewFmt: 'dxf' | 'geojson' | 'sima' | 'gpx' | 'kml' | 'csv' | 'szproj' = 'dxf';

  constructor(store: ProjectStore, notify: (msg: string, isError?: boolean) => void) {
    this.store = store;
    this.notify = notify;
    this.root = document.createElement('div');
    this.root.className = 'exchange-pane';
    this.renderAll();
  }

  public setPendingImport(payload: ImportedSurveyPayload): void {
    this.pendingImport = payload;
    this.renderAll();
  }

  public renderAll(): void {
    const prj = this.store.getProject();
    const c = this.store.computed;
    const baseName = sanitizeFileName(prj.project.name, 'sylvazero');

    const getPreviewText = (): string => {
      switch (this.previewFmt) {
        case 'dxf':
          return exportSurveyToDxf(prj, c, this.store.trilateration, {
            coordinateMode: this.dxfCoordMode,
            includeTriangles: this.dxfTriangles,
            includeLabels: this.dxfLabels
          });
        case 'geojson':
          return exportToGeoJson(prj, c);
        case 'sima':
          return exportToSima(prj, c);
        case 'gpx':
          return exportToGpx(prj, c);
        case 'kml':
          return exportToKml(prj, c);
        case 'csv':
          return exportFieldBookCsv(prj, c);
        case 'szproj':
          return this.store.serializeProject();
      }
    };

    const previewSnippet = getPreviewText().split(/\r?\n/).slice(0, 26).join('\n');

    const pendingHtml = this.pendingImport
      ? `
        <div class="import-preview">
          <strong>${escapeHtml(t('exchange.previewTitle'))}: ${escapeHtml(this.pendingImport.fileName)}</strong>
          <span class="mono" style="font-size:11px">${escapeHtml(this.pendingImport.previewSummary)}</span>
          <div class="inline-flex-ctrl">
            <button id="ex-apply-import" type="button" class="btn btn-primary btn-sm">${escapeHtml(t('actions.applyImport'))}</button>
            <button id="ex-cancel-import" type="button" class="btn btn-sm">${escapeHtml(t('actions.cancel'))}</button>
          </div>
        </div>
      `
      : '';

    const stationRows = c.stations
      .map(
        (st) => `
        <tr>
          <td><strong>${escapeHtml(st.id)}</strong></td>
          <td class="num">${fmt(st.localE, 3)}, ${fmt(st.localN, 3)}, ${fmt(st.elevation, 2)}</td>
          <td class="num">X ${fmt(st.northing, 3)} / Y ${fmt(st.easting, 3)}</td>
          <td class="num">${escapeHtml(st.utmZone)} E ${fmt(st.utmEasting, 2)} N ${fmt(st.utmNorthing, 2)}</td>
          <td class="num">${st.lat.toFixed(6)}, ${st.lon.toFixed(6)}</td>
        </tr>`
      )
      .join('');

    this.root.innerHTML = `
      <div class="ex-grid">
        <div class="card">
          <div class="card-header">
            <span>${escapeHtml(t('exchange.dropTitle'))}</span>
          </div>
          <div class="card-body">
            <div id="ex-dropzone" class="drop-zone">
              <div class="drop-title">${escapeHtml(t('exchange.dropTitle'))}</div>
              <div class="drop-hint">${escapeHtml(t('exchange.dropHint'))}</div>
              <button id="ex-pick-btn" type="button" class="btn btn-primary">${escapeHtml(t('exchange.chooseFile'))}</button>
              <input id="ex-file-input" type="file" class="hidden" accept=".json,.sim,.sima,.geojson,.gpx,.kml,.csv,.tsv,.txt" />
            </div>
            ${pendingHtml}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <span>${escapeHtml(t('exchange.exportTitle'))}</span>
            <span class="mono" style="font-size:10.5px;color:var(--text-muted)">${escapeHtml(baseName)}.*</span>
          </div>
          <div class="card-body">
            <div class="field-row" style="padding:6px 8px;border:1px solid var(--border);border-radius:4px;margin-bottom:8px;">
              <div class="field" style="grid-column: span 2;">
                <label for="ex-dxf-mode">${escapeHtml(t('exchange.dxfMode'))}</label>
                <select id="ex-dxf-mode">
                  <option value="local"${this.dxfCoordMode === 'local' ? ' selected' : ''}>${escapeHtml(t('exchange.dxfLocal'))}</option>
                  <option value="crs"${this.dxfCoordMode === 'crs' ? ' selected' : ''}>${escapeHtml(t('exchange.dxfCrs'))}</option>
                </select>
              </div>
              <div class="field" style="justify-content:center;gap:4px;">
                <label class="check-item"><input type="checkbox" id="ex-dxf-tri"${this.dxfTriangles ? ' checked' : ''} /> ${escapeHtml(t('exchange.dxfTriangles'))}</label>
                <label class="check-item"><input type="checkbox" id="ex-dxf-lbl"${this.dxfLabels ? ' checked' : ''} /> ${escapeHtml(t('exchange.dxfLabels'))}</label>
              </div>
            </div>

            <div class="export-btns">
              <button type="button" class="btn btn-primary" data-export="dxf">DXF R12 (.dxf)</button>
              <button type="button" class="btn" data-export="geojson">GeoJSON (.geojson)</button>
              <button type="button" class="btn" data-export="sima">SIMA (.sim)</button>
              <button type="button" class="btn" data-export="gpx">GPX (.gpx)</button>
              <button type="button" class="btn" data-export="kml">KML (.kml)</button>
              <button type="button" class="btn" data-export="csv">CSV Excel (.csv)</button>
              <button type="button" class="btn" data-export="szproj">Project (.szproj.json)</button>
            </div>
            <div class="tip-box">${escapeHtml(t('exchange.dxfTip'))}</div>

            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px;font-size:11px;font-weight:700;color:var(--text-muted)">
              <span>${escapeHtml(t('exchange.livePreview'))} (${this.previewFmt.toUpperCase()})</span>
              <select id="ex-preview-sel" class="btn btn-sm">
                ${(['dxf', 'geojson', 'sima', 'gpx', 'kml', 'csv', 'szproj'] as const).map((k) => `<option value="${k}"${this.previewFmt === k ? ' selected' : ''}>${k.toUpperCase()}</option>`).join('')}
              </select>
            </div>
            <div class="code-preview">${escapeHtml(previewSnippet)}</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span>${escapeHtml(t('exchange.reprojTitle'))}</span>
          <span class="mono" style="font-size:11px;color:var(--text-muted)">${escapeHtml(prj.project.crs)}</span>
        </div>
        <div class="table-scroll" style="max-height:300px">
          <table class="sz-table">
            <thead>
              <tr>
                <th>${escapeHtml(t('cad.station'))}</th>
                <th class="num">${escapeHtml(t('exchange.localEN'))}</th>
                <th class="num">${escapeHtml(t('exchange.jgdXY'))}</th>
                <th class="num">${escapeHtml(t('exchange.utmEN'))}</th>
                <th class="num">${escapeHtml(t('exchange.wgs84'))}</th>
              </tr>
            </thead>
            <tbody>${stationRows}</tbody>
          </table>
        </div>
      </div>
    `;

    const dz = this.root.querySelector('#ex-dropzone')!;
    const fileInput = this.root.querySelector('#ex-file-input') as HTMLInputElement;
    this.root.querySelector('#ex-pick-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput.click();
    });
    dz.addEventListener('click', () => fileInput.click());
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dz.classList.remove('dragover');
      const file = (e as DragEvent).dataTransfer?.files?.[0];
      if (file) await this.handleFile(file);
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (file) await this.handleFile(file);
      fileInput.value = '';
    });

    this.root.querySelector('#ex-apply-import')?.addEventListener('click', () => {
      if (!this.pendingImport) return;
      this.store.applyImportedPayload(this.pendingImport);
      this.notify(`${t('messages.importSuccess')}: ${this.pendingImport.fileName}`);
      this.pendingImport = null;
      this.renderAll();
    });
    this.root.querySelector('#ex-cancel-import')?.addEventListener('click', () => {
      this.pendingImport = null;
      this.renderAll();
    });

    this.root.querySelector('#ex-dxf-mode')?.addEventListener('change', (e) => {
      this.dxfCoordMode = (e.target as HTMLSelectElement).value as CoordinateMode;
      this.previewFmt = 'dxf';
      this.renderAll();
    });
    this.root.querySelector('#ex-dxf-tri')?.addEventListener('change', (e) => {
      this.dxfTriangles = (e.target as HTMLInputElement).checked;
      this.previewFmt = 'dxf';
      this.renderAll();
    });
    this.root.querySelector('#ex-dxf-lbl')?.addEventListener('change', (e) => {
      this.dxfLabels = (e.target as HTMLInputElement).checked;
      this.previewFmt = 'dxf';
      this.renderAll();
    });
    this.root.querySelector('#ex-preview-sel')?.addEventListener('change', (e) => {
      this.previewFmt = (e.target as HTMLSelectElement).value as typeof this.previewFmt;
      this.renderAll();
    });

    Array.from(this.root.querySelectorAll('[data-export]')).forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmtKey = (btn as HTMLElement).dataset.export as typeof this.previewFmt;
        this.previewFmt = fmtKey;
        const content = getPreviewText();
        const extMap: Record<typeof fmtKey, [string, string]> = {
          dxf: ['dxf', 'application/dxf'],
          geojson: ['geojson', 'application/geo+json;charset=utf-8'],
          sima: ['sim', 'text/plain;charset=utf-8'],
          gpx: ['gpx', 'application/gpx+xml;charset=utf-8'],
          kml: ['kml', 'application/vnd.google-earth.kml+xml;charset=utf-8'],
          csv: ['csv', 'text/csv;charset=utf-8'],
          szproj: ['szproj.json', 'application/json;charset=utf-8']
        };
        const [ext, mime] = extMap[fmtKey];
        const fname = `${baseName}.${ext}`;
        triggerDownload(content, fname, mime);
        this.notify(`${t('actions.download')}: ${fname}`);
        this.renderAll();
      });
    });
  }

  private async handleFile(file: File): Promise<void> {
    try {
      const p = this.store.getProject().project;
      const payload = await parseImportedFile(file, p.crs, p.magneticDeclinationDeg);
      this.pendingImport = payload;
      this.renderAll();
    } catch (err) {
      this.notify(`${t('messages.importError')}: ${(err as Error).message}`, true);
    }
  }
}
