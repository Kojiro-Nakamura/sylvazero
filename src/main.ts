import './styles/main.css';
import type { WorkspaceId } from './core/types';
import { ProjectStore } from './core/store';
import type { CursorInfo } from './core/renderer';
import { SurveyWorkspace } from './workspaces/survey';
import { CadAreaWorkspace } from './workspaces/cadArea';
import { ExchangeWorkspace, parseImportedFile } from './workspaces/exchange';
import { PrintPlotWorkspace } from './workspaces/printPlot';
import { getLang, onLangChange, t, toggleLang } from './i18n';
import { escapeHtml, fmt, sanitizeFileName, triggerDownload } from './core/sanitize';

const LOGO_SVG = `<svg class="brand-logo" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect width="32" height="32" rx="6" fill="#0F5132"/>
  <path d="M16 5L25 22H19L16 16L13 22H7L16 5Z" fill="#FFFFFF"/>
  <rect x="14.5" y="22" width="3" height="5" fill="#F6AA00"/>
</svg>`;

class SylvaZeroApp {
  private readonly store = new ProjectStore();
  private readonly root: HTMLElement;
  private readonly headerEl: HTMLElement;
  private readonly mainEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly dropOverlay: HTMLElement;
  private readonly globalFileInput: HTMLInputElement;

  private readonly surveyWs: SurveyWorkspace;
  private readonly cadWs: CadAreaWorkspace;
  private readonly exchangeWs: ExchangeWorkspace;
  private readonly printWs: PrintPlotWorkspace;

  private lastCursor: CursorInfo | null = null;
  private toastTimer: number | null = null;
  private dragDepth = 0;

  constructor(mount: HTMLElement) {
    this.root = mount;
    this.root.innerHTML = '';

    this.headerEl = document.createElement('header');
    this.headerEl.className = 'sz-header';

    this.mainEl = document.createElement('main');
    this.mainEl.className = 'sz-main';

    this.statusEl = document.createElement('footer');
    this.statusEl.className = 'sz-status';

    this.dropOverlay = document.createElement('div');
    this.dropOverlay.className = 'global-drop-overlay hidden';

    this.globalFileInput = document.createElement('input');
    this.globalFileInput.type = 'file';
    this.globalFileInput.className = 'hidden';
    this.globalFileInput.accept = '.json,.sim,.sima,.geojson,.gpx,.kml,.csv,.tsv,.txt';

    this.root.appendChild(this.headerEl);
    this.root.appendChild(this.mainEl);
    this.root.appendChild(this.statusEl);
    this.root.appendChild(this.dropOverlay);
    this.root.appendChild(this.globalFileInput);

    const onCursor = (info: CursorInfo) => {
      this.lastCursor = info;
      this.renderStatus();
    };
    const notify = (msg: string, isError = false) => this.showToast(msg, isError);

    this.surveyWs = new SurveyWorkspace(this.store, onCursor, notify);
    this.cadWs = new CadAreaWorkspace(this.store, onCursor, notify);
    this.exchangeWs = new ExchangeWorkspace(this.store, notify);
    this.printWs = new PrintPlotWorkspace(this.store, notify);

    this.mainEl.appendChild(this.surveyWs.root);
    this.mainEl.appendChild(this.cadWs.root);
    this.mainEl.appendChild(this.exchangeWs.root);
    this.mainEl.appendChild(this.printWs.root);

    this.store.subscribe((reason) => {
      this.renderHeader();
      this.renderStatus();
      this.syncActiveWorkspacePane();
      if (reason === 'selection') {
        if (this.store.ui.workspace === 'survey') this.surveyWs.renderSelectionOnly();
        if (this.store.ui.workspace === 'cad') this.cadWs.renderSelectionOnly();
      } else {
        this.renderActiveWorkspace(reason === 'data');
      }
    });

    onLangChange(() => {
      this.renderHeader();
      this.renderStatus();
      this.renderDropOverlayText();
      this.surveyWs.renderAll();
      this.cadWs.renderAll();
      this.exchangeWs.renderAll();
      this.printWs.renderAll();
    });

    this.bindGlobalEvents();
    this.renderHeader();
    this.renderStatus();
    this.renderDropOverlayText();
    this.syncActiveWorkspacePane();
  }

  private renderDropOverlayText(): void {
    this.dropOverlay.textContent = t('messages.dropOverlay');
  }

  private renderHeader(): void {
    const ws = this.store.ui.workspace;
    const prj = this.store.getProject();
    const isDark = document.documentElement.dataset.theme === 'dark';
    const tabs: Array<{ id: WorkspaceId; key: string; label: string }> = [
      { id: 'survey', key: 'F1', label: t('nav.survey') },
      { id: 'cad', key: 'F2', label: t('nav.cad') },
      { id: 'exchange', key: 'F3', label: t('nav.exchange') },
      { id: 'print', key: 'F4', label: t('nav.print') }
    ];

    this.headerEl.innerHTML = `
      <div class="brand-group">
        ${LOGO_SVG}
        <span class="brand-title">${escapeHtml(t('app.name'))}</span>
        <span class="brand-ver">${escapeHtml(t('app.version'))}</span>
        <input id="hdr-prj-name" class="project-name-input" value="${escapeHtml(prj.project.name)}" aria-label="${escapeHtml(t('project.name'))}" />
      </div>
      <nav class="ws-tabs" aria-label="Workspaces">
        ${tabs
          .map(
            (tb) =>
              `<button type="button" class="ws-tab${tb.id === ws ? ' active' : ''}" data-ws="${tb.id}"><span class="ws-fkey">${tb.key}</span><span>${escapeHtml(tb.label)}</span></button>`
          )
          .join('')}
      </nav>
      <div class="header-actions">
        <button id="hdr-undo" type="button" class="hdr-btn" title="${escapeHtml(t('actions.undo'))} (Ctrl+Z)"${this.store.canUndo() ? '' : ' disabled'}>↶</button>
        <button id="hdr-redo" type="button" class="hdr-btn" title="${escapeHtml(t('actions.redo'))} (Ctrl+Y)"${this.store.canRedo() ? '' : ' disabled'}>↷</button>
        <button id="hdr-open" type="button" class="hdr-btn">${escapeHtml(t('actions.open'))}</button>
        <button id="hdr-save" type="button" class="hdr-btn" title="Save .szproj.json (Ctrl+S)">${escapeHtml(t('actions.save'))}</button>
        <button id="hdr-theme" type="button" class="hdr-btn">${isDark ? '☀' : '☾'}</button>
        <button id="hdr-lang" type="button" class="hdr-btn lang-btn">${getLang() === 'ja' ? 'EN' : 'JA'}</button>
      </div>
    `;

    this.headerEl.querySelector('#hdr-prj-name')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLInputElement).value.trim() || 'SylvaZero';
      this.store.mutate((d) => { d.project.name = val; });
    });
    Array.from(this.headerEl.querySelectorAll('[data-ws]')).forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.setWorkspace((btn as HTMLElement).dataset.ws as WorkspaceId);
      });
    });
    this.headerEl.querySelector('#hdr-undo')?.addEventListener('click', () => this.store.undo());
    this.headerEl.querySelector('#hdr-redo')?.addEventListener('click', () => this.store.redo());
    this.headerEl.querySelector('#hdr-open')?.addEventListener('click', () => this.globalFileInput.click());
    this.headerEl.querySelector('#hdr-save')?.addEventListener('click', () => this.saveProjectFile());
    this.headerEl.querySelector('#hdr-theme')?.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      this.renderHeader();
      this.surveyWs.viewport.render();
      this.cadWs.viewport.render();
      if (this.store.ui.workspace === 'cad' && this.store.ui.cadSubTab === 'profile') {
        this.cadWs.renderAll();
      }
    });
    this.headerEl.querySelector('#hdr-lang')?.addEventListener('click', () => {
      toggleLang();
    });
  }

  private renderStatus(): void {
    const prj = this.store.getProject().project;
    const saved = this.store.ui.lastSavedAt
      ? `${t('app.autosaved')} ${this.store.ui.lastSavedAt}`
      : t('app.autosaved');

    const coordTxt = this.lastCursor
      ? `E ${fmt(this.lastCursor.localE, 2)} / N ${fmt(this.lastCursor.localN, 2)} m  ·  X ${fmt(this.lastCursor.northing, 2)} Y ${fmt(this.lastCursor.easting, 2)}  ·  ${this.lastCursor.lat.toFixed(5)}, ${this.lastCursor.lon.toFixed(5)}`
      : `${prj.crs} · ${prj.originLat.toFixed(4)}, ${prj.originLon.toFixed(4)}`;

    this.statusEl.innerHTML = `
      <div class="status-left">
        <span><span class="offline-dot"></span>${escapeHtml(t('app.offlineBadge'))}</span>
        <span class="mono">${escapeHtml(coordTxt)}</span>
      </div>
      <div class="status-right">
        <span class="mono">${this.store.computed.stations.length} pts · ${fmt(this.store.computed.areaM2, 1)} m²</span>
        <span>${escapeHtml(saved)}</span>
      </div>
    `;
  }

  private syncActiveWorkspacePane(): void {
    const ws = this.store.ui.workspace;
    this.surveyWs.root.classList.toggle('hidden', ws !== 'survey');
    this.cadWs.root.classList.toggle('hidden', ws !== 'cad');
    this.exchangeWs.root.classList.toggle('hidden', ws !== 'exchange');
    this.printWs.root.classList.toggle('hidden', ws !== 'print');
  }

  private renderActiveWorkspace(isDataChange: boolean): void {
    const ws = this.store.ui.workspace;
    if (ws === 'survey' || isDataChange) this.surveyWs.renderAll();
    if (ws === 'cad' || isDataChange) this.cadWs.renderAll();
    if (ws === 'exchange' || isDataChange) this.exchangeWs.renderAll();
    if (ws === 'print' || isDataChange) this.printWs.renderAll();
  }

  private saveProjectFile(): void {
    const prj = this.store.getProject();
    const fname = `${sanitizeFileName(prj.project.name)}.szproj.json`;
    triggerDownload(this.store.serializeProject(), fname, 'application/json;charset=utf-8');
    this.showToast(`${t('actions.save')}: ${fname}`);
  }

  private bindGlobalEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F1') { e.preventDefault(); this.store.setWorkspace('survey'); }
      else if (e.key === 'F2') { e.preventDefault(); this.store.setWorkspace('cad'); }
      else if (e.key === 'F3') { e.preventDefault(); this.store.setWorkspace('exchange'); }
      else if (e.key === 'F4') { e.preventDefault(); this.store.setWorkspace('print'); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        this.saveProjectFile();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          this.store.undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          this.store.redo();
        }
      } else if (e.key.toLowerCase() === 'f') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          if (this.store.ui.workspace === 'survey') this.surveyWs.viewport.fit();
          else if (this.store.ui.workspace === 'cad') this.cadWs.viewport.fit();
        }
      }
    });

    this.globalFileInput.addEventListener('change', async () => {
      const file = this.globalFileInput.files?.[0];
      if (file) await this.handleGlobalFile(file);
      this.globalFileInput.value = '';
    });

    window.addEventListener('dragenter', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        this.dragDepth++;
        this.dropOverlay.classList.remove('hidden');
      }
    });
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    });
    window.addEventListener('dragleave', () => {
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) this.dropOverlay.classList.add('hidden');
    });
    window.addEventListener('drop', async (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      this.dragDepth = 0;
      this.dropOverlay.classList.add('hidden');
      const file = e.dataTransfer.files[0];
      await this.handleGlobalFile(file);
    });
  }

  private async handleGlobalFile(file: File): Promise<void> {
    try {
      const p = this.store.getProject().project;
      const payload = await parseImportedFile(file, p.crs, p.magneticDeclinationDeg);
      this.exchangeWs.setPendingImport(payload);
      this.store.setWorkspace('exchange');
    } catch (err) {
      this.showToast(`${t('messages.importError')}: ${(err as Error).message}`, true);
    }
  }

  private showToast(msg: string, isError = false): void {
    document.querySelectorAll('.sz-toast').forEach((el) => el.remove());
    const toast = document.createElement('div');
    toast.className = `sz-toast${isError ? ' error' : ''}`;
    toast.textContent = msg;
    document.body.appendChild(toast);
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.remove(), 2600);
  }
}

const mount = document.getElementById('app');
if (mount) {
  new SylvaZeroApp(mount);
}
