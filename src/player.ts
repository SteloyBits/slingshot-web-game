import './player.css';
import type { PlayerProfile, SkillRankInfo } from './progression';

export interface LeaderboardEntry {
  rank: number;
  username: string;
  playTimeSeconds: number;
  totalStars: number;
  rankTitle: string;
  isCurrentDevice: boolean;
}

export interface PlayerSessionCallbacks {
  getProfile: () => PlayerProfile;
  getRank: () => SkillRankInfo;
  onCloudProfileLoaded: (cloudProfile: unknown) => void;
  onModalStateChange?: (isOpen: boolean) => void;
  onPlayerUpdated?: (username: string | null, playTimeSeconds: number) => void;
}

interface LocalPlayerCache {
  deviceId: string;
  username: string | null;
  playTimeSeconds: number;
}

const DEVICE_ID_KEY = 'slingshot-3d:device-id:v1';
const LOCAL_PLAYER_KEY = 'slingshot-3d:player-local:v1';
const USERNAME_RE = /^[a-zA-Z0-9 _-]{2,18}$/;
const IDLE_TIMEOUT_MS = 60_000;
const HEARTBEAT_INTERVAL_SEC = 15;
const LOCAL_SAVE_INTERVAL_SEC = 5;

function generateDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch {
    // Fallback below
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return `dev_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getOrCreateDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{16,64}$/.test(existing)) {
      return existing;
    }
    const created = generateDeviceId();
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateDeviceId();
  }
}

function loadLocalPlayerCache(deviceId: string): LocalPlayerCache {
  const fallback: LocalPlayerCache = { deviceId, username: null, playTimeSeconds: 0 };
  try {
    const raw = window.localStorage.getItem(LOCAL_PLAYER_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return fallback;
    const rec = parsed as Record<string, unknown>;
    const username =
      typeof rec.username === 'string' && USERNAME_RE.test(rec.username.trim())
        ? rec.username.trim()
        : null;
    const playTimeSeconds =
      typeof rec.playTimeSeconds === 'number' && Number.isFinite(rec.playTimeSeconds)
        ? Math.max(0, rec.playTimeSeconds)
        : 0;
    return { deviceId, username, playTimeSeconds };
  } catch {
    return fallback;
  }
}

function saveLocalPlayerCache(cache: LocalPlayerCache): void {
  try {
    window.localStorage.setItem(LOCAL_PLAYER_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota / private mode
  }
}

export function formatPlayTime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

function stopCanvasEvents(el: HTMLElement): void {
  const stop = (e: Event): void => {
    e.stopPropagation();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('mousedown', stop);
  el.addEventListener('touchstart', stop, { passive: true });
}

export class PlayerSession {
  private readonly deviceId: string;
  private username: string | null = null;
  private playTimeSeconds = 0;
  private unsyncedSeconds = 0;
  private localSaveAccum = 0;
  private lastActivityMs = performance.now();
  private cloudConfigured = true;
  private heartbeatInFlight = false;
  private isRegisteredInCloud = false;

  private readonly callbacks: PlayerSessionCallbacks;
  private readonly backdropEl: HTMLDivElement;
  private readonly modalEl: HTMLDivElement;
  private activeModal: 'none' | 'onboarding' | 'leaderboard' = 'none';
  private renameMode = false;

  private readonly onUserActivity: () => void;
  private readonly onVisibilityChange: () => void;
  private readonly onPageHide: () => void;
  private readonly onWindowKeyDown: (e: KeyboardEvent) => void;

  constructor(callbacks: PlayerSessionCallbacks) {
    this.callbacks = callbacks;
    this.deviceId = getOrCreateDeviceId();

    const cached = loadLocalPlayerCache(this.deviceId);
    this.username = cached.username;
    this.playTimeSeconds = cached.playTimeSeconds;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'player-backdrop';
    this.backdropEl.setAttribute('aria-hidden', 'true');
    stopCanvasEvents(this.backdropEl);

    this.modalEl = document.createElement('div');
    this.modalEl.className = 'player-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.backdropEl.appendChild(this.modalEl);

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl && this.activeModal === 'leaderboard') {
        this.close();
      }
    });

    this.onUserActivity = (): void => {
      this.lastActivityMs = performance.now();
    };

    this.onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        this.flushHeartbeat(true);
      } else {
        this.lastActivityMs = performance.now();
      }
    };

    this.onPageHide = (): void => {
      this.flushHeartbeat(true);
    };

    this.onWindowKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && this.activeModal === 'leaderboard') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      }
    };

    window.addEventListener('pointerdown', this.onUserActivity, { passive: true });
    window.addEventListener('pointermove', this.onUserActivity, { passive: true });
    window.addEventListener('pointerup', this.onUserActivity, { passive: true });
    window.addEventListener('keydown', this.onUserActivity);
    window.addEventListener('keydown', this.onWindowKeyDown);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.onPageHide);

    document.body.appendChild(this.backdropEl);
  }

  public isOpen(): boolean {
    return this.activeModal !== 'none';
  }

  public getUsername(): string | null {
    return this.username;
  }

  public getPlayTimeSeconds(): number {
    return this.playTimeSeconds;
  }

  /** Hydrate device save state from Neon Postgres; prompt for username if first time on this device. */
  public async init(): Promise<void> {
    try {
      const resp = await fetch(`/api/player?deviceId=${encodeURIComponent(this.deviceId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          configured?: boolean;
          exists?: boolean;
          player?: {
            username: string;
            playTimeSeconds: number;
            saveState?: unknown;
          };
        };
        if (data.configured === false) {
          this.cloudConfigured = false;
        } else if (data.exists && data.player) {
          this.cloudConfigured = true;
          this.isRegisteredInCloud = true;
          this.username = data.player.username;
          this.playTimeSeconds = Math.max(this.playTimeSeconds, data.player.playTimeSeconds || 0);
          this.persistLocal();
          if (data.player.saveState) {
            this.callbacks.onCloudProfileLoaded(data.player.saveState);
          }
          this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
          return;
        } else if (data.configured && !data.exists && this.username) {
          // Locally cached username exists (e.g. played before DB connected) — auto-register into Neon!
          await this.registerInCloud(this.username, 'register');
          this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
          return;
        }
      } else {
        this.cloudConfigured = false;
      }
    } catch {
      this.cloudConfigured = false;
    }

    this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
    if (!this.username) {
      this.openOnboardingModal();
    }
  }

  /** Counts active gameplay time only (visible tab, no modal open, not idle > 60s). */
  public tickActiveTime(dt: number, isAnyModalOpen: boolean): void {
    if (!this.username || dt <= 0) return;
    if (document.visibilityState !== 'visible') return;
    if (isAnyModalOpen || this.isOpen()) return;
    if (performance.now() - this.lastActivityMs > IDLE_TIMEOUT_MS) return;

    this.playTimeSeconds += dt;
    this.unsyncedSeconds += dt;
    this.localSaveAccum += dt;

    if (this.localSaveAccum >= LOCAL_SAVE_INTERVAL_SEC) {
      this.localSaveAccum = 0;
      this.persistLocal();
      this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
    }

    if (this.unsyncedSeconds >= HEARTBEAT_INTERVAL_SEC) {
      this.flushHeartbeat(false);
    }
  }

  /** Immediately pushes the latest stage/endless save state + any pending active time to Neon Postgres. */
  public syncSaveStateNow(): void {
    this.persistLocal();
    if (!this.username) return;
    this.flushHeartbeat(false, true);
  }

  private persistLocal(): void {
    saveLocalPlayerCache({
      deviceId: this.deviceId,
      username: this.username,
      playTimeSeconds: this.playTimeSeconds,
    });
  }

  private flushHeartbeat(useBeacon: boolean, forceSync = false): void {
    this.persistLocal();
    if (!this.username || !this.cloudConfigured) return;
    if (!forceSync && this.unsyncedSeconds < 1) return;
    if (!useBeacon && this.heartbeatInFlight) return;

    const deltaToSend = this.unsyncedSeconds;
    const rank = this.callbacks.getRank();
    const payload = {
      action: 'heartbeat',
      deviceId: this.deviceId,
      deltaSeconds: Number(deltaToSend.toFixed(2)),
      totalStars: rank.totalStars,
      rankTitle: rank.title,
      saveState: this.callbacks.getProfile(),
    };

    if (useBeacon) {
      this.unsyncedSeconds = 0;
      const serialized = JSON.stringify(payload);
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([serialized], { type: 'application/json' });
          navigator.sendBeacon('/api/player', blob);
          return;
        }
      } catch {
        // Fall through to keepalive fetch
      }
      void fetch('/api/player', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
        keepalive: true,
      }).catch(() => {});
      return;
    }

    if (!this.isRegisteredInCloud) {
      void this.registerInCloud(this.username, 'register');
      return;
    }

    this.heartbeatInFlight = true;
    this.unsyncedSeconds = 0;

    void fetch('/api/player', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(async (resp) => {
        if (!resp.ok) {
          // Restore unsynced time if server wasn't reachable
          if (resp.status >= 500) {
            this.unsyncedSeconds += deltaToSend;
          }
          return;
        }
        const data = (await resp.json()) as {
          configured?: boolean;
          playTimeSeconds?: number;
        };
        if (data.configured === false) {
          this.cloudConfigured = false;
          return;
        }
        if (typeof data.playTimeSeconds === 'number' && Number.isFinite(data.playTimeSeconds)) {
          this.playTimeSeconds = Math.max(this.playTimeSeconds, data.playTimeSeconds);
          this.persistLocal();
          this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
        }
      })
      .catch(() => {
        this.unsyncedSeconds += deltaToSend;
      })
      .finally(() => {
        this.heartbeatInFlight = false;
      });
  }

  private async registerInCloud(
    candidateName: string,
    action: 'register' | 'rename'
  ): Promise<{ ok: boolean; error?: string }> {
    const rank = this.callbacks.getRank();
    try {
      const resp = await fetch('/api/player', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          deviceId: this.deviceId,
          username: candidateName,
          totalStars: rank.totalStars,
          rankTitle: rank.title,
          saveState: this.callbacks.getProfile(),
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        configured?: boolean;
        error?: string;
        player?: { username: string; playTimeSeconds: number };
      };

      if (resp.status === 409) {
        return { ok: false, error: data.error ?? 'That username is already taken.' };
      }
      if (!resp.ok) {
        if (resp.status === 404 || resp.status >= 500) {
          // Local dev or database not connected yet — allow offline local save cleanly
          this.cloudConfigured = false;
          return { ok: true };
        }
        return { ok: false, error: data.error ?? 'Could not save username.' };
      }

      if (data.configured === false) {
        this.cloudConfigured = false;
        return { ok: true };
      }

      this.cloudConfigured = true;
      this.isRegisteredInCloud = true;
      if (data.player) {
        this.username = data.player.username;
        this.playTimeSeconds = Math.max(this.playTimeSeconds, data.player.playTimeSeconds || 0);
      }
      return { ok: true };
    } catch {
      this.cloudConfigured = false;
      return { ok: true };
    }
  }

  public openOnboardingModal(): void {
    this.activeModal = 'onboarding';
    this.modalEl.textContent = '';

    const eyebrow = document.createElement('div');
    eyebrow.className = 'player-eyebrow';
    eyebrow.textContent = 'WELCOME TO THE RANGE';

    const title = document.createElement('h2');
    title.className = 'player-title';
    title.textContent = 'Choose Your Username';

    const desc = document.createElement('p');
    desc.className = 'player-desc';
    desc.textContent =
      'Your username is linked to this device to save your progress and track your spot on the Top 10 active playtime leaderboard.';

    const form = document.createElement('form');
    form.className = 'player-form';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'player-input';
    input.placeholder = 'Enter username (2–18 chars)';
    input.maxLength = 18;
    input.autocomplete = 'username';
    input.required = true;
    input.value = this.username ?? '';

    const errorEl = document.createElement('div');
    errorEl.className = 'player-error';
    errorEl.setAttribute('role', 'alert');

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'player-btn player-btn--primary';
    submitBtn.textContent = 'Start Playing →';

    form.append(input, errorEl, submitBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const cleaned = input.value.trim().replace(/\s+/g, ' ');
      if (!USERNAME_RE.test(cleaned)) {
        errorEl.textContent = 'Use 2–18 letters, numbers, spaces, _ or -.';
        input.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';
      errorEl.textContent = '';

      void this.registerInCloud(cleaned, 'register').then((res) => {
        if (!res.ok) {
          errorEl.textContent = res.error ?? 'Could not save username.';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Start Playing →';
          input.focus();
          return;
        }
        this.username = cleaned;
        this.lastActivityMs = performance.now();
        this.persistLocal();
        this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
        this.close();
      });
    });

    this.modalEl.append(eyebrow, title, desc, form);
    this.openBackdrop();
    window.setTimeout(() => input.focus(), 60);
  }

  public openLeaderboard(): void {
    if (!this.username) {
      this.openOnboardingModal();
      return;
    }

    // Push any recent active playtime before fetching Top 10 so your time is fresh!
    if (this.unsyncedSeconds >= 2) {
      this.flushHeartbeat(false);
    }

    this.activeModal = 'leaderboard';
    this.renameMode = false;
    this.renderLeaderboardLoading();
    this.openBackdrop();
    void this.fetchAndRenderLeaderboard();
  }

  private renderLeaderboardLoading(): void {
    this.modalEl.textContent = '';
    this.modalEl.append(this.buildLeaderboardHeader());

    const loading = document.createElement('div');
    loading.className = 'player-loading';
    loading.textContent = 'Loading Top 10 Playtime Leaderboard...';
    this.modalEl.appendChild(loading);
  }

  private buildLeaderboardHeader(): HTMLElement {
    const topBar = document.createElement('div');
    topBar.className = 'player-top-bar';

    const left = document.createElement('div');
    const eyebrow = document.createElement('div');
    eyebrow.className = 'player-eyebrow';
    eyebrow.textContent = 'TOP 10 BY ACTIVE PLAYTIME';
    const title = document.createElement('h2');
    title.className = 'player-title';
    title.textContent = 'Class Leaderboard';
    left.append(eyebrow, title);

    const rightBtns = document.createElement('div');
    rightBtns.className = 'player-header-actions';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'player-icon-btn';
    refreshBtn.setAttribute('aria-label', 'Refresh leaderboard');
    refreshBtn.textContent = '↻';
    refreshBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.fetchAndRenderLeaderboard();
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'player-icon-btn';
    closeBtn.setAttribute('aria-label', 'Close leaderboard');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    rightBtns.append(refreshBtn, closeBtn);
    topBar.append(left, rightBtns);
    return topBar;
  }

  private async fetchAndRenderLeaderboard(): Promise<void> {
    try {
      const resp = await fetch(`/api/leaderboard?deviceId=${encodeURIComponent(this.deviceId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      if (!resp.ok) {
        this.renderLeaderboardContent(false, [], 0, null);
        return;
      }

      const data = (await resp.json()) as {
        configured?: boolean;
        totalPlayers?: number;
        entries?: LeaderboardEntry[];
        currentPlayer?: {
          rank: number;
          username: string;
          playTimeSeconds: number;
          totalStars: number;
          rankTitle: string;
          secondsToTopTen: number;
        } | null;
      };

      if (this.activeModal !== 'leaderboard') return;

      this.cloudConfigured = data.configured !== false;
      this.renderLeaderboardContent(
        this.cloudConfigured,
        data.entries ?? [],
        data.totalPlayers ?? 0,
        data.currentPlayer ?? null
      );
    } catch {
      if (this.activeModal !== 'leaderboard') return;
      this.cloudConfigured = false;
      this.renderLeaderboardContent(false, [], 0, null);
    }
  }

  private renderLeaderboardContent(
    configured: boolean,
    entries: LeaderboardEntry[],
    totalPlayers: number,
    currentPlayer: {
      rank: number;
      username: string;
      playTimeSeconds: number;
      totalStars: number;
      rankTitle: string;
      secondsToTopTen: number;
    } | null
  ): void {
    this.modalEl.textContent = '';
    this.modalEl.appendChild(this.buildLeaderboardHeader());

    // Current device identity bar + Rename option
    const meBar = document.createElement('div');
    meBar.className = 'player-me-bar';

    const meInfo = document.createElement('div');
    meInfo.className = 'player-me-info';
    const meName = document.createElement('span');
    meName.className = 'player-me-name';
    meName.textContent = this.username ?? 'Guest';
    const meTime = document.createElement('span');
    meTime.className = 'player-me-time';
    meTime.textContent = `Active time: ${formatPlayTime(this.playTimeSeconds)}`;
    meInfo.append(meName, meTime);

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'player-link-btn';
    renameBtn.textContent = this.renameMode ? 'Cancel' : 'Rename';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.renameMode = !this.renameMode;
      this.renderLeaderboardContent(configured, entries, totalPlayers, currentPlayer);
    });

    meBar.append(meInfo, renameBtn);
    this.modalEl.appendChild(meBar);

    if (this.renameMode) {
      const form = document.createElement('form');
      form.className = 'player-rename-form';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'player-input player-input--compact';
      input.maxLength = 18;
      input.value = this.username ?? '';
      input.placeholder = 'New username';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'player-btn player-btn--primary player-btn--compact';
      saveBtn.textContent = 'Save';

      const errEl = document.createElement('div');
      errEl.className = 'player-error';

      const row = document.createElement('div');
      row.className = 'player-rename-row';
      row.append(input, saveBtn);
      form.append(row, errEl);

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const cleaned = input.value.trim().replace(/\s+/g, ' ');
        if (!USERNAME_RE.test(cleaned)) {
          errEl.textContent = 'Use 2–18 letters, numbers, spaces, _ or -.';
          return;
        }
        saveBtn.disabled = true;
        saveBtn.textContent = '...';
        void this.registerInCloud(cleaned, 'rename').then((res) => {
          if (!res.ok) {
            errEl.textContent = res.error ?? 'Could not rename.';
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save';
            return;
          }
          this.username = cleaned;
          this.renameMode = false;
          this.persistLocal();
          this.callbacks.onPlayerUpdated?.(this.username, this.playTimeSeconds);
          void this.fetchAndRenderLeaderboard();
        });
      });

      this.modalEl.appendChild(form);
    }

    if (!configured) {
      const notice = document.createElement('div');
      notice.className = 'player-notice';
      notice.textContent =
        'Local Save Mode — connect Neon Postgres in Vercel Storage to enable the live class Top 10 leaderboard.';
      this.modalEl.appendChild(notice);

      // Show local device entry so the player still sees their own active playtime
      const rank = this.callbacks.getRank();
      const localList = document.createElement('div');
      localList.className = 'player-lb-list';
      localList.appendChild(
        this.createLeaderboardRow({
          rank: 1,
          username: this.username ?? 'You',
          playTimeSeconds: this.playTimeSeconds,
          totalStars: rank.totalStars,
          rankTitle: rank.title,
          isCurrentDevice: true,
        })
      );
      this.modalEl.appendChild(localList);
      return;
    }

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'player-loading';
      empty.textContent = 'No playtime recorded yet — start shooting to claim #1!';
      this.modalEl.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'player-lb-list';
    for (const entry of entries) {
      list.appendChild(this.createLeaderboardRow(entry));
    }
    this.modalEl.appendChild(list);

    // If player is outside Top 10, highlight their position & gap to #10
    if (currentPlayer && currentPlayer.rank > 10) {
      const gap = document.createElement('div');
      gap.className = 'player-gap-banner';
      gap.textContent = `Your Rank: #${currentPlayer.rank} of ${totalPlayers} · ${formatPlayTime(currentPlayer.secondsToTopTen)} behind #10!`;
      this.modalEl.appendChild(gap);
    } else if (totalPlayers > 0) {
      const foot = document.createElement('div');
      foot.className = 'player-footnote';
      foot.textContent = `${totalPlayers} player${totalPlayers === 1 ? '' : 's'} on the range · Active play time pauses when idle or tabbed out`;
      this.modalEl.appendChild(foot);
    }
  }

  private createLeaderboardRow(entry: LeaderboardEntry): HTMLDivElement {
    const row = document.createElement('div');
    row.className = `player-lb-row${entry.isCurrentDevice ? ' is-me' : ''}`;

    const rankEl = document.createElement('div');
    rankEl.className = 'player-lb-rank';
    rankEl.textContent =
      entry.rank === 1
        ? '🥇'
        : entry.rank === 2
          ? '🥈'
          : entry.rank === 3
            ? '🥉'
            : `#${entry.rank}`;

    const nameWrap = document.createElement('div');
    nameWrap.className = 'player-lb-user';

    const nameRow = document.createElement('div');
    nameRow.className = 'player-lb-name';
    nameRow.textContent = entry.username;
    if (entry.isCurrentDevice) {
      const youTag = document.createElement('span');
      youTag.className = 'player-you-tag';
      youTag.textContent = 'YOU';
      nameRow.appendChild(youTag);
    }

    const meta = document.createElement('div');
    meta.className = 'player-lb-meta';
    meta.textContent = `${entry.rankTitle} · ${entry.totalStars}★`;

    nameWrap.append(nameRow, meta);

    const timeEl = document.createElement('div');
    timeEl.className = 'player-lb-time';
    timeEl.textContent = formatPlayTime(entry.playTimeSeconds);

    row.append(rankEl, nameWrap, timeEl);
    return row;
  }

  private openBackdrop(): void {
    this.backdropEl.classList.add('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'false');
    this.callbacks.onModalStateChange?.(true);
  }

  public close(): void {
    if (this.activeModal === 'none') return;
    this.activeModal = 'none';
    this.renameMode = false;
    this.backdropEl.classList.remove('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'true');
    this.callbacks.onModalStateChange?.(false);
  }

  public dispose(): void {
    this.flushHeartbeat(true);
    window.removeEventListener('pointerdown', this.onUserActivity);
    window.removeEventListener('pointermove', this.onUserActivity);
    window.removeEventListener('pointerup', this.onUserActivity);
    window.removeEventListener('keydown', this.onUserActivity);
    window.removeEventListener('keydown', this.onWindowKeyDown);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.onPageHide);
    this.backdropEl.remove();
  }
}
