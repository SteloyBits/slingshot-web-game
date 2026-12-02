import './settings.css';

export interface GameSettings {
  audioEnabled: boolean;
  showFps: boolean;
  showTrajectoryGuide: boolean;
  dynamicGuideWeaning: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  audioEnabled: true,
  showFps: false,
  showTrajectoryGuide: true,
  dynamicGuideWeaning: true,
};

type SettingKey = keyof GameSettings;

interface SettingRowControl {
  key: SettingKey;
  switchBtn: HTMLButtonElement;
  stateText: HTMLSpanElement;
}

interface SettingDescriptor {
  key: SettingKey;
  label: string;
  description: string;
}

const STORAGE_KEY = 'slingshot-3d:settings:v1';
const SVG_NS = 'http://www.w3.org/2000/svg';
const FPS_REFRESH_INTERVAL = 0.18;
const FPS_EMA_ALPHA = 0.12;

const SETTING_DESCRIPTORS: readonly SettingDescriptor[] = [
  {
    key: 'audioEnabled',
    label: 'Audio',
    description: 'Launch, shatter, and wave sound effects',
  },
  {
    key: 'showFps',
    label: 'FPS Counter',
    description: 'Display live frame rate in the HUD',
  },
  {
    key: 'showTrajectoryGuide',
    label: 'Gravity Guide Line',
    description: 'Show ballistic arc while aiming (Off = +25% Marksman Bonus)',
  },
  {
    key: 'dynamicGuideWeaning',
    label: 'Stage Guide Weaning',
    description: 'Shorten guide on harder stages (Off = Always Full Guide)',
  },
];

function sanitizePartialSettings(input: unknown): Partial<GameSettings> {
  if (typeof input !== 'object' || input === null) {
    return {};
  }
  const record = input as Record<string, unknown>;
  const result: Partial<GameSettings> = {};
  if (typeof record.audioEnabled === 'boolean') {
    result.audioEnabled = record.audioEnabled;
  }
  if (typeof record.showFps === 'boolean') {
    result.showFps = record.showFps;
  }
  if (typeof record.showTrajectoryGuide === 'boolean') {
    result.showTrajectoryGuide = record.showTrajectoryGuide;
  }
  if (typeof record.dynamicGuideWeaning === 'boolean') {
    result.dynamicGuideWeaning = record.dynamicGuideWeaning;
  }
  return result;
}

function loadStoredSettings(): Partial<GameSettings> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {};
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizePartialSettings(parsed);
  } catch {
    return {};
  }
}

function saveStoredSettings(settings: GameSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors (e.g. private browsing or quota exceeded)
  }
}

function createGearSvg(className?: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) {
    svg.setAttribute('class', className);
  }

  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '3');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .67.39 1.27 1 1.51.16.07.34.11.51.11H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z'
  );

  svg.append(circle, path);
  return svg;
}

function createCloseSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.25');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const line1 = document.createElementNS(SVG_NS, 'line');
  line1.setAttribute('x1', '18');
  line1.setAttribute('y1', '6');
  line1.setAttribute('x2', '6');
  line1.setAttribute('y2', '18');

  const line2 = document.createElementNS(SVG_NS, 'line');
  line2.setAttribute('x1', '6');
  line2.setAttribute('y1', '6');
  line2.setAttribute('x2', '18');
  line2.setAttribute('y2', '18');

  svg.append(line1, line2);
  return svg;
}

function isolatePointerEvents(el: HTMLElement): void {
  const stop = (e: Event): void => {
    e.stopPropagation();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('mousedown', stop);
  el.addEventListener('touchstart', stop, { passive: true });
}

export class SettingsUI {
  private settings: GameSettings;
  private readonly onChange?: (settings: GameSettings) => void;
  private openState = false;
  private disposed = false;

  // FPS smoothing state
  private smoothedDt = 0;
  private fpsAccumulatedTime = 0;
  private displayedFps = 0;
  private hasFpsSample = false;

  // Mounted DOM elements
  private readonly dockEl: HTMLDivElement;
  private readonly fpsPillEl: HTMLDivElement;
  private readonly fpsValueEl: HTMLSpanElement;
  private readonly triggerBtn: HTMLButtonElement;
  private readonly backdropEl: HTMLDivElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly rowControls: SettingRowControl[] = [];

  private previouslyFocusedEl: HTMLElement | null = null;
  private readonly handleWindowKeyDown: (e: KeyboardEvent) => void;

  constructor(
    initialSettings?: Partial<GameSettings>,
    onChange?: (settings: GameSettings) => void
  ) {
    this.onChange = onChange;

    const sanitizedInitial = sanitizePartialSettings(initialSettings);
    const saved = loadStoredSettings();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...sanitizedInitial,
      ...saved,
    };

    // Floating dock (FPS pill + Settings toggle button)
    this.dockEl = document.createElement('div');
    this.dockEl.className = 'settings-dock';

    // FPS counter pill
    this.fpsPillEl = document.createElement('div');
    this.fpsPillEl.className = 'settings-fps-pill';
    this.fpsPillEl.setAttribute('role', 'status');
    this.fpsPillEl.setAttribute('aria-label', 'Frames per second');

    const fpsDot = document.createElement('span');
    fpsDot.className = 'settings-fps-dot';
    fpsDot.setAttribute('aria-hidden', 'true');

    const fpsLabel = document.createElement('span');
    fpsLabel.className = 'settings-fps-label';
    fpsLabel.textContent = 'FPS';

    this.fpsValueEl = document.createElement('span');
    this.fpsValueEl.className = 'settings-fps-value';
    this.fpsValueEl.textContent = '--';

    this.fpsPillEl.append(fpsDot, fpsLabel, this.fpsValueEl);
    isolatePointerEvents(this.fpsPillEl);

    // Settings trigger button
    this.triggerBtn = document.createElement('button');
    this.triggerBtn.type = 'button';
    this.triggerBtn.className = 'settings-trigger-btn';
    this.triggerBtn.setAttribute('aria-label', 'Settings');
    this.triggerBtn.setAttribute('aria-haspopup', 'dialog');
    this.triggerBtn.setAttribute('aria-expanded', 'false');

    const triggerIcon = createGearSvg('settings-gear-icon');
    const triggerLabel = document.createElement('span');
    triggerLabel.className = 'settings-trigger-label';
    triggerLabel.textContent = 'Settings';
    this.triggerBtn.append(triggerIcon, triggerLabel);
    isolatePointerEvents(this.triggerBtn);

    this.triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });

    this.dockEl.append(this.fpsPillEl, this.triggerBtn);

    // Settings modal backdrop & dialog
    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'settings-backdrop';
    this.backdropEl.setAttribute('aria-hidden', 'true');
    isolatePointerEvents(this.backdropEl);

    this.backdropEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    const modalEl = document.createElement('div');
    modalEl.className = 'settings-modal';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-labelledby', 'settings-dialog-title');

    // Header
    const headerEl = document.createElement('div');
    headerEl.className = 'settings-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'settings-title-group';

    const titleBadge = document.createElement('span');
    titleBadge.className = 'settings-title-badge';
    titleBadge.append(createGearSvg());

    const titleTextWrap = document.createElement('div');
    const titleEl = document.createElement('h2');
    titleEl.id = 'settings-dialog-title';
    titleEl.className = 'settings-title';
    titleEl.textContent = 'Settings';

    const subtitleEl = document.createElement('p');
    subtitleEl.className = 'settings-subtitle';
    subtitleEl.textContent = 'Range & HUD Preferences';
    titleTextWrap.append(titleEl, subtitleEl);

    titleGroup.append(titleBadge, titleTextWrap);

    this.closeBtn = document.createElement('button');
    this.closeBtn.type = 'button';
    this.closeBtn.className = 'settings-close-btn';
    this.closeBtn.setAttribute('aria-label', 'Close settings');
    this.closeBtn.append(createCloseSvg());
    this.closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    headerEl.append(titleGroup, this.closeBtn);

    // Body with toggle switches
    const bodyEl = document.createElement('div');
    bodyEl.className = 'settings-body';

    for (const desc of SETTING_DESCRIPTORS) {
      const row = this.createSettingRow(desc);
      bodyEl.append(row);
    }

    // Footer
    const footerEl = document.createElement('div');
    footerEl.className = 'settings-footer';

    const hintEl = document.createElement('span');
    hintEl.className = 'settings-hint';
    hintEl.textContent = 'Press Esc to close';

    const actionsEl = document.createElement('div');
    actionsEl.className = 'settings-footer-actions';

    const resetDefaultsBtn = document.createElement('button');
    resetDefaultsBtn.type = 'button';
    resetDefaultsBtn.className = 'settings-footer-btn settings-footer-btn--secondary';
    resetDefaultsBtn.textContent = 'Defaults';
    resetDefaultsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.applySettings({ ...DEFAULT_SETTINGS });
    });

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'settings-footer-btn settings-footer-btn--primary';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    actionsEl.append(resetDefaultsBtn, doneBtn);
    footerEl.append(hintEl, actionsEl);

    modalEl.append(headerEl, bodyEl, footerEl);
    this.backdropEl.append(modalEl);

    // Global Escape listener
    this.handleWindowKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && this.openState) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      }
    };
    window.addEventListener('keydown', this.handleWindowKeyDown);

    // Mount to document body
    document.body.append(this.dockEl, this.backdropEl);
    this.syncUi();
  }

  private createSettingRow(desc: SettingDescriptor): HTMLDivElement {
    const rowEl = document.createElement('div');
    rowEl.className = 'settings-row';

    const labelId = `settings-label-${desc.key}`;
    const descId = `settings-desc-${desc.key}`;

    const infoEl = document.createElement('div');
    infoEl.className = 'settings-row-info';

    const labelEl = document.createElement('span');
    labelEl.id = labelId;
    labelEl.className = 'settings-row-label';
    labelEl.textContent = desc.label;

    const descEl = document.createElement('span');
    descEl.id = descId;
    descEl.className = 'settings-row-desc';
    descEl.textContent = desc.description;

    infoEl.append(labelEl, descEl);

    const controlEl = document.createElement('div');
    controlEl.className = 'settings-row-control';

    const stateText = document.createElement('span');
    stateText.className = 'settings-state-text';
    stateText.setAttribute('aria-hidden', 'true');

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'settings-switch';
    switchBtn.setAttribute('role', 'switch');
    switchBtn.setAttribute('aria-labelledby', labelId);
    switchBtn.setAttribute('aria-describedby', descId);

    const thumb = document.createElement('span');
    thumb.className = 'settings-switch-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    switchBtn.append(thumb);

    switchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSetting(desc.key);
    });

    controlEl.append(stateText, switchBtn);
    rowEl.append(infoEl, controlEl);

    this.rowControls.push({ key: desc.key, switchBtn, stateText });
    return rowEl;
  }

  private toggleSetting(key: SettingKey): void {
    if (this.disposed) return;
    this.applySettings({
      ...this.settings,
      [key]: !this.settings[key],
    });
  }

  private applySettings(next: GameSettings): void {
    const changed =
      next.audioEnabled !== this.settings.audioEnabled ||
      next.showFps !== this.settings.showFps ||
      next.showTrajectoryGuide !== this.settings.showTrajectoryGuide;

    this.settings = { ...next };
    saveStoredSettings(this.settings);
    this.syncUi();

    if (changed && this.onChange) {
      this.onChange(this.getSettings());
    }
  }

  private syncUi(): void {
    for (const control of this.rowControls) {
      const enabled = this.settings[control.key];
      control.switchBtn.setAttribute('aria-checked', String(enabled));
      control.stateText.textContent = enabled ? 'On' : 'Off';
      control.stateText.classList.toggle('is-on', enabled);
    }

    this.fpsPillEl.classList.toggle('is-hidden', !this.settings.showFps);
    this.fpsPillEl.setAttribute('aria-hidden', String(!this.settings.showFps));
    if (this.settings.showFps) {
      this.renderFpsValue();
    }
  }

  private renderFpsValue(): void {
    if (!this.hasFpsSample) {
      this.fpsValueEl.textContent = '--';
      this.fpsPillEl.removeAttribute('data-level');
      return;
    }

    this.fpsValueEl.textContent = String(this.displayedFps);
    const level =
      this.displayedFps >= 50 ? 'good' : this.displayedFps >= 30 ? 'warn' : 'low';
    this.fpsPillEl.setAttribute('data-level', level);
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(): void {
    if (this.disposed || this.openState) return;
    this.openState = true;
    this.previouslyFocusedEl =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    this.backdropEl.classList.add('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'false');
    this.triggerBtn.setAttribute('aria-expanded', 'true');
    this.closeBtn.focus({ preventScroll: true });
  }

  public close(): void {
    if (this.disposed || !this.openState) return;
    this.openState = false;

    this.backdropEl.classList.remove('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'true');
    this.triggerBtn.setAttribute('aria-expanded', 'false');

    if (this.previouslyFocusedEl && this.previouslyFocusedEl.isConnected) {
      this.previouslyFocusedEl.focus({ preventScroll: true });
    } else {
      this.triggerBtn.focus({ preventScroll: true });
    }
    this.previouslyFocusedEl = null;
  }

  public toggle(): void {
    if (this.openState) {
      this.close();
    } else {
      this.open();
    }
  }

  public updateFps(frameDeltaSeconds: number): void {
    if (this.disposed || !Number.isFinite(frameDeltaSeconds) || frameDeltaSeconds <= 0) {
      return;
    }

    const clampedDt = Math.max(frameDeltaSeconds, 0.001);
    if (!this.hasFpsSample) {
      this.smoothedDt = clampedDt;
      this.hasFpsSample = true;
      this.displayedFps = Math.round(1 / this.smoothedDt);
      this.fpsAccumulatedTime = 0;
      if (this.settings.showFps) {
        this.renderFpsValue();
      }
      return;
    }

    this.smoothedDt = this.smoothedDt * (1 - FPS_EMA_ALPHA) + clampedDt * FPS_EMA_ALPHA;
    this.fpsAccumulatedTime += frameDeltaSeconds;

    if (this.fpsAccumulatedTime >= FPS_REFRESH_INTERVAL) {
      this.fpsAccumulatedTime = 0;
      const nextFps = Math.round(1 / this.smoothedDt);
      if (nextFps !== this.displayedFps) {
        this.displayedFps = nextFps;
        if (this.settings.showFps) {
          this.renderFpsValue();
        }
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.openState = false;
    window.removeEventListener('keydown', this.handleWindowKeyDown);
    this.dockEl.remove();
    this.backdropEl.remove();
  }
}
