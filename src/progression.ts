import './progression.css';
import { CAMPAIGN_STAGES, TOTAL_CAMPAIGN_STAGES } from './levels';

export interface StageRecord {
  cleared: boolean;
  stars: number; // 0..3
  bestScore: number;
  fewestShots: number | null;
  bestAccuracy: number; // 0..100
  bestBullseyes: number;
  clearCount: number;
}

export interface PlayerProfile {
  stages: Record<number, StageRecord>;
  totalShots: number;
  totalHits: number;
  totalBullseyes: number;
  longestStreak: number;
  bestEndlessWave: number;
  bestEndlessScore: number;
}

export interface StageRunResult {
  stageNumber: number; // 1..TOTAL_CAMPAIGN_STAGES
  isBoss: boolean;
  stageName: string;
  score: number;
  shotsTaken: number;
  hits: number;
  bullseyes: number;
  deadCenters: number;
  maxStreak: number;
  parShots: number;
  parBullseyes: number;
  twoStarShots?: number;
}

export interface StageEvaluation {
  stars: number;
  accuracyPct: number;
  isNewBestScore: boolean;
  isNewFewestShots: boolean;
  isNewStarRecord: boolean;
  nudgeText: string;
  rank: SkillRankInfo;
}

export interface SkillRankInfo {
  title: string;
  slingshotSkin: string;
  totalStars: number;
  maxStars: number;
  nextTitle: string | null;
  starsToNext: number;
}

export interface StageFlowCallbacks {
  onSelectStage: (stageNumber: number) => void;
  onReplayStage: (stageNumber: number) => void;
  onNextStage: (nextStageNumber: number) => void;
  onStartEndless: () => void;
  onModalStateChange?: (isOpen: boolean) => void;
}

const PROFILE_STORAGE_KEY = 'slingshot-3d:profile:v2';
const LEGACY_STORAGE_KEY = 'slingshot-3d:profile:v1';
const TOTAL_STAGES = TOTAL_CAMPAIGN_STAGES; // 10 stages (8 disk + 2 bosses)
const MAX_TOTAL_STARS = TOTAL_STAGES * 3; // 30 ★

const RANK_TIERS: ReadonlyArray<{ minStars: number; title: string; slingshotSkin: string }> = [
  { minStars: 0, title: 'Novice', slingshotSkin: 'Ashwood Fork' },
  { minStars: 6, title: 'Marksman', slingshotSkin: 'Brass-Inlaid Walnut' },
  { minStars: 12, title: 'Sharpshooter', slingshotSkin: 'Obsidian Carbon Fork' },
  { minStars: 19, title: 'Deadeye', slingshotSkin: 'Gilded Ivory Fork' },
  { minStars: 26, title: 'Grandmaster', slingshotSkin: 'Celestial Jade Fork' },
];

function createEmptyStageRecord(): StageRecord {
  return {
    cleared: false,
    stars: 0,
    bestScore: 0,
    fewestShots: null,
    bestAccuracy: 0,
    bestBullseyes: 0,
    clearCount: 0,
  };
}

function createDefaultProfile(): PlayerProfile {
  const stages: Record<number, StageRecord> = {};
  for (let i = 1; i <= TOTAL_STAGES; i++) {
    stages[i] = createEmptyStageRecord();
  }
  return {
    stages,
    totalShots: 0,
    totalHits: 0,
    totalBullseyes: 0,
    longestStreak: 0,
    bestEndlessWave: 0,
    bestEndlessScore: 0,
  };
}

function sanitizeNumber(val: unknown, fallback: number, min = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, val);
}

function enforceSequentialStages(stages: Record<number, StageRecord>): void {
  let priorAllCleared = true;
  for (let i = 1; i <= TOTAL_STAGES; i++) {
    const rec = stages[i] ?? createEmptyStageRecord();
    if (!priorAllCleared) {
      stages[i] = createEmptyStageRecord();
      continue;
    }
    if (!rec.cleared) {
      // Ensure an uncleared stage cannot retain stray stars or clear counts
      stages[i] = createEmptyStageRecord();
      priorAllCleared = false;
    } else {
      stages[i] = {
        ...rec,
        stars: Math.max(1, Math.min(3, rec.stars || 1)),
        clearCount: Math.max(1, rec.clearCount || 1),
      };
    }
  }
}

function loadProfile(): PlayerProfile {
  const base = createDefaultProfile();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return base;
    const raw =
      window.localStorage.getItem(PROFILE_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return base;
    const rec = parsed as Record<string, unknown>;

    base.totalShots = Math.floor(sanitizeNumber(rec.totalShots, 0));
    base.totalHits = Math.floor(sanitizeNumber(rec.totalHits, 0));
    base.totalBullseyes = Math.floor(sanitizeNumber(rec.totalBullseyes, 0));
    base.longestStreak = Math.floor(sanitizeNumber(rec.longestStreak, 0));
    base.bestEndlessWave = Math.floor(sanitizeNumber(rec.bestEndlessWave, 0));
    base.bestEndlessScore = Math.floor(sanitizeNumber(rec.bestEndlessScore, 0));

    if (typeof rec.stages === 'object' && rec.stages !== null) {
      const stagesObj = rec.stages as Record<string, unknown>;
      for (let i = 1; i <= TOTAL_STAGES; i++) {
        const key = String(i);
        if (!Object.hasOwn(stagesObj, key)) continue;
        const entry = stagesObj[key];
        if (typeof entry !== 'object' || entry === null) continue;
        const sr = entry as Record<string, unknown>;
        base.stages[i] = {
          cleared: Boolean(sr.cleared),
          stars: Math.min(3, Math.floor(sanitizeNumber(sr.stars, 0))),
          bestScore: Math.floor(sanitizeNumber(sr.bestScore, 0)),
          fewestShots:
            typeof sr.fewestShots === 'number' && Number.isFinite(sr.fewestShots) && sr.fewestShots > 0
              ? Math.floor(sr.fewestShots)
              : null,
          bestAccuracy: Math.min(100, Math.round(sanitizeNumber(sr.bestAccuracy, 0))),
          bestBullseyes: Math.floor(sanitizeNumber(sr.bestBullseyes, 0)),
          clearCount: Math.floor(sanitizeNumber(sr.clearCount, 0)),
        };
      }
    }
    enforceSequentialStages(base.stages);
    if (!base.stages[TOTAL_STAGES]?.cleared) {
      base.bestEndlessWave = 0;
      base.bestEndlessScore = 0;
    }
  } catch {
    return base;
  }
  return base;
}

function saveProfile(profile: PlayerProfile): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function computeSkillRank(profile: PlayerProfile): SkillRankInfo {
  let totalStars = 0;
  for (let i = 1; i <= TOTAL_STAGES; i++) {
    totalStars += profile.stages[i]?.stars ?? 0;
  }

  let currentIdx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (totalStars >= RANK_TIERS[i].minStars) {
      currentIdx = i;
    }
  }

  const nextTier = currentIdx + 1 < RANK_TIERS.length ? RANK_TIERS[currentIdx + 1] : null;
  return {
    title: RANK_TIERS[currentIdx].title,
    slingshotSkin: RANK_TIERS[currentIdx].slingshotSkin,
    totalStars,
    maxStars: MAX_TOTAL_STARS,
    nextTitle: nextTier ? nextTier.title : null,
    starsToNext: nextTier ? Math.max(0, nextTier.minStars - totalStars) : 0,
  };
}

function evaluateRun(run: StageRunResult): { stars: number; accuracyPct: number; nudgeText: string } {
  const accuracyPct =
    run.shotsTaken > 0 ? Math.min(100, Math.round((run.hits / run.shotsTaken) * 100)) : 100;

  if (run.isBoss) {
    const twoStarLimit = run.twoStarShots ?? 5;
    let stars = 1;
    if (run.shotsTaken <= run.parShots) {
      stars = 3;
    } else if (run.shotsTaken <= twoStarLimit) {
      stars = 2;
    }

    let nudgeText: string;
    if (stars === 3) {
      nudgeText = 'Perfected! ★★★ Architect Destroyer!';
    } else if (stars === 2) {
      const diff = run.shotsTaken - run.parShots;
      nudgeText = `${diff} shot${diff === 1 ? '' : 's'} away from ★★★ (Par ${run.parShots})!`;
    } else {
      const diff = run.shotsTaken - twoStarLimit;
      nudgeText = `Unroot footings with a fast barrage — ${diff} fewer shot${diff === 1 ? '' : 's'} for ★★!`;
    }
    return { stars, accuracyPct, nudgeText };
  }

  // Regular target stages (infinite shots, graded on Par + Accuracy + Bullseyes)
  const metParShots = run.shotsTaken <= run.parShots;
  const metBullseyes = run.bullseyes >= run.parBullseyes;
  let stars = 1;
  if (metParShots && metBullseyes) {
    stars = 3;
  } else if (run.shotsTaken <= run.parShots + 2 || accuracyPct >= 70) {
    stars = 2;
  }

  let nudgeText: string;
  if (stars === 3) {
    nudgeText = 'Perfected! ★★★ Deadeye Mastery!';
  } else if (metParShots && !metBullseyes) {
    const need = run.parBullseyes - run.bullseyes;
    nudgeText = `Right on Par! Just ${need} more Bullseye${need === 1 ? '' : 's'} for ★★★!`;
  } else if (!metParShots && metBullseyes) {
    const over = run.shotsTaken - run.parShots;
    nudgeText = `${over} shot${over === 1 ? '' : 's'} away from ★★★ (Par ${run.parShots})!`;
  } else if (stars === 2) {
    const over = Math.max(1, run.shotsTaken - run.parShots);
    nudgeText = `${over} fewer shot${over === 1 ? '' : 's'} & ${run.parBullseyes} Bullseyes for ★★★!`;
  } else {
    nudgeText = `Clear in ≤ ${run.parShots + 2} shots or 70% accuracy for ★★!`;
  }

  return { stars, accuracyPct, nudgeText };
}

function createStarSpan(filled: boolean, animated = false, delayMs = 0): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `prog-star ${filled ? 'is-filled' : 'is-empty'}${animated ? ' is-animated' : ''}`;
  span.textContent = '★';
  if (animated) {
    span.style.animationDelay = `${delayMs}ms`;
  }
  return span;
}

function stopCanvasPropagation(el: HTMLElement): void {
  const stop = (e: Event): void => {
    e.stopPropagation();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('mousedown', stop);
  el.addEventListener('touchstart', stop, { passive: true });
}

export class ProgressionManager {
  private profile: PlayerProfile;
  private readonly callbacks: StageFlowCallbacks;

  private readonly backdropEl: HTMLDivElement;
  private readonly modalEl: HTMLDivElement;
  private activeView: 'none' | 'summary' | 'stages' = 'none';
  private activeStageNumber = 1;
  private isCurrentlyEndless = false;
  private currentSummaryStage = 1;
  private currentNextStage = 2;

  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(callbacks: StageFlowCallbacks) {
    this.profile = loadProfile();
    this.callbacks = callbacks;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'prog-backdrop';
    this.backdropEl.setAttribute('aria-hidden', 'true');
    stopCanvasPropagation(this.backdropEl);

    this.modalEl = document.createElement('div');
    this.modalEl.className = 'prog-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.modalEl.setAttribute('aria-modal', 'true');
    this.backdropEl.appendChild(this.modalEl);

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl && this.activeView === 'stages') {
        this.close();
      }
    });

    this.onKeyDown = (e: KeyboardEvent): void => {
      if (this.activeView === 'none') return;
      if (e.key === 'Escape' && this.activeView === 'stages') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      } else if (this.activeView === 'summary') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopImmediatePropagation();
          const next = this.currentNextStage;
          this.close();
          this.callbacks.onNextStage(next);
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          e.stopImmediatePropagation();
          const replay = this.currentSummaryStage;
          this.close();
          this.callbacks.onReplayStage(replay);
        }
      }
    };
    window.addEventListener('keydown', this.onKeyDown);

    document.body.appendChild(this.backdropEl);
  }

  public isOpen(): boolean {
    return this.activeView !== 'none';
  }

  public getProfile(): PlayerProfile {
    return this.profile;
  }

  public getRank(): SkillRankInfo {
    return computeSkillRank(this.profile);
  }

  public getStageRecord(stageNumber: number): StageRecord {
    return this.profile.stages[stageNumber] ?? createEmptyStageRecord();
  }

  /** Highest campaign stage unlocked (Stage 1 initially; Stage N requires Stages 1..N-1 cleared). */
  public getHighestUnlockedStage(): number {
    let unlocked = 1;
    for (let i = 1; i < TOTAL_STAGES; i++) {
      if (this.getStageRecord(i).cleared) {
        unlocked = i + 1;
      } else {
        break;
      }
    }
    return unlocked;
  }

  /** Active frontier stage to drop returning players onto (first uncleared stage, or Stage 1 if campaign complete). */
  public getCurrentFrontierStage(): number {
    for (let i = 1; i <= TOTAL_STAGES; i++) {
      if (!this.getStageRecord(i).cleared) {
        return i;
      }
    }
    return 1;
  }

  /** True iff stageNumber is within 1..TOTAL_STAGES and every prior stage has been cleared. */
  public isStageUnlocked(stageNumber: number): boolean {
    if (!Number.isInteger(stageNumber) || stageNumber < 1 || stageNumber > TOTAL_STAGES) {
      return false;
    }
    return stageNumber <= this.getHighestUnlockedStage();
  }

  /** Endless Mastery Mode unlocks only after all 10 campaign stages have been cleared in order. */
  public isEndlessUnlocked(): boolean {
    return this.isStageUnlocked(TOTAL_STAGES) && this.getStageRecord(TOTAL_STAGES).cleared;
  }

  /** Safely merges a cloud-stored save_state JSONB profile with local progress, preserving best records. */
  public mergeCloudProfile(rawCloud: unknown): void {
    if (typeof rawCloud !== 'object' || rawCloud === null) return;
    const rec = rawCloud as Record<string, unknown>;

    this.profile.totalShots = Math.max(
      this.profile.totalShots,
      Math.floor(sanitizeNumber(rec.totalShots, 0))
    );
    this.profile.totalHits = Math.max(
      this.profile.totalHits,
      Math.floor(sanitizeNumber(rec.totalHits, 0))
    );
    this.profile.totalBullseyes = Math.max(
      this.profile.totalBullseyes,
      Math.floor(sanitizeNumber(rec.totalBullseyes, 0))
    );
    this.profile.longestStreak = Math.max(
      this.profile.longestStreak,
      Math.floor(sanitizeNumber(rec.longestStreak, 0))
    );
    this.profile.bestEndlessWave = Math.max(
      this.profile.bestEndlessWave,
      Math.floor(sanitizeNumber(rec.bestEndlessWave, 0))
    );
    this.profile.bestEndlessScore = Math.max(
      this.profile.bestEndlessScore,
      Math.floor(sanitizeNumber(rec.bestEndlessScore, 0))
    );

    if (typeof rec.stages === 'object' && rec.stages !== null) {
      const stagesObj = rec.stages as Record<string, unknown>;
      for (let i = 1; i <= TOTAL_STAGES; i++) {
        const key = String(i);
        if (!Object.hasOwn(stagesObj, key)) continue;
        const entry = stagesObj[key];
        if (typeof entry !== 'object' || entry === null) continue;
        const sr = entry as Record<string, unknown>;
        const local = this.profile.stages[i] ?? createEmptyStageRecord();
        const cloudShots =
          typeof sr.fewestShots === 'number' && Number.isFinite(sr.fewestShots) && sr.fewestShots > 0
            ? Math.floor(sr.fewestShots)
            : null;

        this.profile.stages[i] = {
          cleared: local.cleared || Boolean(sr.cleared),
          stars: Math.max(local.stars, Math.min(3, Math.floor(sanitizeNumber(sr.stars, 0)))),
          bestScore: Math.max(local.bestScore, Math.floor(sanitizeNumber(sr.bestScore, 0))),
          fewestShots:
            local.fewestShots === null
              ? cloudShots
              : cloudShots === null
                ? local.fewestShots
                : Math.min(local.fewestShots, cloudShots),
          bestAccuracy: Math.max(
            local.bestAccuracy,
            Math.min(100, Math.round(sanitizeNumber(sr.bestAccuracy, 0)))
          ),
          bestBullseyes: Math.max(
            local.bestBullseyes,
            Math.floor(sanitizeNumber(sr.bestBullseyes, 0))
          ),
          clearCount: Math.max(local.clearCount, Math.floor(sanitizeNumber(sr.clearCount, 0))),
        };
      }
    }

    enforceSequentialStages(this.profile.stages);
    if (!this.isEndlessUnlocked()) {
      this.profile.bestEndlessWave = 0;
      this.profile.bestEndlessScore = 0;
    }

    saveProfile(this.profile);
  }

  public recordEndlessWaveClear(
    waveCleared: number,
    cumulativeScore: number,
    waveShots: number,
    waveHits: number,
    waveBullseyes: number,
    maxStreak: number
  ): { isNewBestWave: boolean; isNewBestScore: boolean } {
    const isNewBestWave = waveCleared > this.profile.bestEndlessWave;
    const isNewBestScore = cumulativeScore > this.profile.bestEndlessScore;

    this.profile.bestEndlessWave = Math.max(this.profile.bestEndlessWave, waveCleared);
    this.profile.bestEndlessScore = Math.max(this.profile.bestEndlessScore, cumulativeScore);
    this.profile.totalShots += waveShots;
    this.profile.totalHits += waveHits;
    this.profile.totalBullseyes += waveBullseyes;
    this.profile.longestStreak = Math.max(this.profile.longestStreak, maxStreak);

    saveProfile(this.profile);
    return { isNewBestWave, isNewBestScore };
  }

  public recordStageClear(run: StageRunResult): StageEvaluation {
    const { stars, accuracyPct, nudgeText } = evaluateRun(run);
    const prev = this.profile.stages[run.stageNumber] ?? createEmptyStageRecord();
    const canUnlock = this.isStageUnlocked(run.stageNumber);

    const isNewBestScore = run.score > prev.bestScore;
    const isNewFewestShots = prev.fewestShots === null || run.shotsTaken < prev.fewestShots;
    const isNewStarRecord = stars > prev.stars;

    if (canUnlock) {
      this.profile.stages[run.stageNumber] = {
        cleared: true,
        stars: Math.max(prev.stars, stars),
        bestScore: Math.max(prev.bestScore, run.score),
        fewestShots:
          prev.fewestShots === null ? run.shotsTaken : Math.min(prev.fewestShots, run.shotsTaken),
        bestAccuracy: Math.max(prev.bestAccuracy, accuracyPct),
        bestBullseyes: Math.max(prev.bestBullseyes, run.bullseyes),
        clearCount: prev.clearCount + 1,
      };
    }

    this.profile.totalShots += run.shotsTaken;
    this.profile.totalHits += run.hits;
    this.profile.totalBullseyes += run.bullseyes;
    this.profile.longestStreak = Math.max(this.profile.longestStreak, run.maxStreak);

    saveProfile(this.profile);

    return {
      stars,
      accuracyPct,
      isNewBestScore,
      isNewFewestShots,
      isNewStarRecord,
      nudgeText,
      rank: this.getRank(),
    };
  }

  public showStageSummary(run: StageRunResult, evaluation: StageEvaluation): void {
    this.activeView = 'summary';
    this.currentSummaryStage = run.stageNumber;
    this.currentNextStage = run.stageNumber < TOTAL_STAGES ? run.stageNumber + 1 : 1;

    this.modalEl.textContent = '';

    const header = document.createElement('div');
    header.className = 'prog-header';

    const badge = document.createElement('div');
    badge.className = 'prog-eyebrow';
    badge.textContent = run.isBoss
      ? run.stageNumber === TOTAL_STAGES
        ? 'FINAL BOSS TOPPLED'
        : 'MID-BOSS TOPPLED'
      : `STAGE ${run.stageNumber} CLEARED`;

    const title = document.createElement('h2');
    title.className = 'prog-title';
    title.textContent = run.stageName;

    header.append(badge, title);

    const starsRow = document.createElement('div');
    starsRow.className = 'prog-stars-row';
    starsRow.setAttribute('aria-label', `${evaluation.stars} out of 3 stars`);
    for (let i = 1; i <= 3; i++) {
      starsRow.appendChild(createStarSpan(i <= evaluation.stars, true, (i - 1) * 140));
    }

    const nudge = document.createElement('div');
    nudge.className = `prog-nudge ${evaluation.stars === 3 ? 'is-perfect' : ''}`;
    nudge.textContent = evaluation.nudgeText;

    const statsGrid = document.createElement('div');
    statsGrid.className = 'prog-stats-grid';

    statsGrid.append(
      this.createStatTile(
        'STAGE SCORE',
        String(run.score),
        evaluation.isNewBestScore ? 'NEW BEST!' : undefined
      ),
      this.createStatTile(
        'SHOTS / PAR',
        `${run.shotsTaken} / ${run.parShots}`,
        evaluation.isNewFewestShots ? 'BEST PACE!' : undefined
      ),
      this.createStatTile(
        run.isBoss ? 'MAX STREAK' : 'ACCURACY',
        run.isBoss ? `${run.maxStreak}×` : `${evaluation.accuracyPct}%`
      ),
      this.createStatTile(
        run.isBoss ? 'FORK SKIN' : 'BULLSEYES',
        run.isBoss ? evaluation.rank.slingshotSkin : `${run.bullseyes}`
      )
    );

    const rankBox = this.createRankBar(evaluation.rank);

    const actions = document.createElement('div');
    actions.className = 'prog-actions';

    const stagesBtn = document.createElement('button');
    stagesBtn.type = 'button';
    stagesBtn.className = 'prog-btn prog-btn--ghost';
    stagesBtn.textContent = 'Stages';
    stagesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openStageSelect(this.currentSummaryStage, false);
    });

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'prog-btn prog-btn--secondary';
    replayBtn.textContent = evaluation.stars < 3 ? 'Replay for ★★★ (R)' : 'Replay (R)';
    replayBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const stage = this.currentSummaryStage;
      this.close();
      this.callbacks.onReplayStage(stage);
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'prog-btn prog-btn--primary';

    if (run.stageNumber < TOTAL_STAGES) {
      const nextStageDef = CAMPAIGN_STAGES[run.stageNumber];
      nextBtn.textContent =
        nextStageDef.stageType === 'boss'
          ? `Challenge ${nextStageDef.name} →`
          : `Stage ${nextStageDef.level} →`;
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = this.currentNextStage;
        this.close();
        this.callbacks.onNextStage(next);
      });
    } else {
      nextBtn.textContent = 'Try Endless Mode →';
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        this.callbacks.onStartEndless();
      });
    }

    actions.append(stagesBtn, replayBtn, nextBtn);

    this.modalEl.append(header, starsRow, nudge, statsGrid, rankBox, actions);
    this.openBackdrop();
  }

  public openStageSelect(currentStageNumber: number, isEndless = false): void {
    this.activeStageNumber = currentStageNumber;
    this.isCurrentlyEndless = isEndless;
    this.activeView = 'stages';
    this.modalEl.textContent = '';

    const highestUnlocked = this.getHighestUnlockedStage();
    const endlessUnlocked = this.isEndlessUnlocked();

    const topBar = document.createElement('div');
    topBar.className = 'prog-top-bar';

    const titleWrap = document.createElement('div');
    const eyebrow = document.createElement('div');
    eyebrow.className = 'prog-eyebrow';
    eyebrow.textContent = endlessUnlocked
      ? 'CAMPAIGN COMPLETE · ALL STAGES UNLOCKED'
      : `STAGE ${highestUnlocked} OF ${TOTAL_STAGES} UNLOCKED`;
    const title = document.createElement('h2');
    title.className = 'prog-title';
    title.textContent = 'Range Mastery';
    titleWrap.append(eyebrow, title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'prog-close-btn';
    closeBtn.setAttribute('aria-label', 'Close stage select');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    topBar.append(titleWrap, closeBtn);

    const rank = this.getRank();
    const rankBox = this.createRankBar(rank);

    // Endless Mastery Mode card (locked until all 10 campaign stages are cleared in order)
    const endlessCard = document.createElement('button');
    endlessCard.type = 'button';
    endlessCard.className = `prog-stage-card is-endless${this.isCurrentlyEndless && endlessUnlocked ? ' is-current' : ''}${!endlessUnlocked ? ' is-locked' : ''}`;
    endlessCard.disabled = !endlessUnlocked;
    endlessCard.setAttribute('aria-disabled', String(!endlessUnlocked));

    const eLeft = document.createElement('div');
    eLeft.className = 'prog-stage-info';
    const eLabel = document.createElement('div');
    eLabel.className = 'prog-stage-label prog-stage-label--endless';
    eLabel.textContent = !endlessUnlocked
      ? 'ENDLESS MASTERY · LOCKED'
      : this.isCurrentlyEndless
        ? 'ENDLESS MASTERY · PLAYING'
        : 'ENDLESS MASTERY MODE';
    const eName = document.createElement('div');
    eName.className = 'prog-stage-name';
    eName.textContent = 'Procedural Infinite Range';
    const eSub = document.createElement('div');
    eSub.className = 'prog-stage-sub';
    eSub.textContent = 'Escalating seeded waves, shifting winds & Par efficiency bonuses';
    eLeft.append(eLabel, eName, eSub);

    const eRight = document.createElement('div');
    eRight.className = 'prog-stage-meta';
    if (endlessUnlocked) {
      const eBestWave = document.createElement('div');
      eBestWave.className = 'prog-endless-badge';
      eBestWave.textContent =
        this.profile.bestEndlessWave > 0 ? `Wave ${this.profile.bestEndlessWave}` : 'Play ∞';
      const eBestScore = document.createElement('div');
      eBestScore.className = 'prog-stage-best';
      eBestScore.textContent =
        this.profile.bestEndlessScore > 0
          ? `Best ${this.profile.bestEndlessScore}`
          : 'Infinite shots';
      eRight.append(eBestWave, eBestScore);
    } else {
      const lockBadge = document.createElement('div');
      lockBadge.className = 'prog-lock-badge';
      lockBadge.textContent = '🔒 LOCKED';
      const lockReq = document.createElement('div');
      lockReq.className = 'prog-stage-best';
      lockReq.textContent = `Clear Stage ${TOTAL_STAGES} first`;
      eRight.append(lockBadge, lockReq);
    }
    endlessCard.append(eLeft, eRight);

    endlessCard.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!endlessUnlocked) return;
      this.close();
      this.callbacks.onStartEndless();
    });

    // All 10 Campaign stages (sequentially unlocked)
    const list = document.createElement('div');
    list.className = 'prog-stage-list';

    for (const stage of CAMPAIGN_STAGES) {
      const rec = this.getStageRecord(stage.level);
      const isBoss = stage.stageType === 'boss';
      const isUnlocked = this.isStageUnlocked(stage.level);
      list.appendChild(
        this.createStageCard({
          stageNumber: stage.level,
          label: isBoss ? stage.bossLabel : `Stage ${stage.level}`,
          name: stage.name,
          subtitle: isBoss
            ? stage.subtitle
            : `Par ${stage.parShots} · ${stage.parBullseyes} bullseye${stage.parBullseyes === 1 ? '' : 's'} · Guide ${Math.round(stage.guideFraction * 100)}%`,
          record: rec,
          isBoss,
          isUnlocked,
          isCurrent: isUnlocked && !this.isCurrentlyEndless && stage.level === this.activeStageNumber,
        })
      );
    }

    const lifetime = document.createElement('div');
    lifetime.className = 'prog-lifetime';
    const overallAcc =
      this.profile.totalShots > 0
        ? Math.min(100, Math.round((this.profile.totalHits / this.profile.totalShots) * 100))
        : 0;
    lifetime.textContent = `Career: ${this.profile.totalBullseyes} Bullseyes · Best Streak ${this.profile.longestStreak}× · ${overallAcc}% Hit Rate`;

    if (endlessUnlocked) {
      this.modalEl.append(topBar, rankBox, endlessCard, list, lifetime);
    } else {
      this.modalEl.append(topBar, rankBox, list, endlessCard, lifetime);
    }
    this.openBackdrop();
  }

  private createStageCard(opts: {
    stageNumber: number;
    label: string;
    name: string;
    subtitle: string;
    record: StageRecord;
    isBoss: boolean;
    isUnlocked: boolean;
    isCurrent: boolean;
  }): HTMLButtonElement {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `prog-stage-card${opts.isBoss ? ' is-boss' : ''}${opts.isCurrent ? ' is-current' : ''}${!opts.isUnlocked ? ' is-locked' : ''}`;
    card.disabled = !opts.isUnlocked;
    card.setAttribute('aria-disabled', String(!opts.isUnlocked));

    const left = document.createElement('div');
    left.className = 'prog-stage-info';

    const labelRow = document.createElement('div');
    labelRow.className = 'prog-stage-label';
    labelRow.textContent = !opts.isUnlocked
      ? `${opts.label} · Locked`
      : opts.isCurrent
        ? `${opts.label} · Playing`
        : opts.label;

    const nameEl = document.createElement('div');
    nameEl.className = 'prog-stage-name';
    nameEl.textContent = opts.name;

    const subEl = document.createElement('div');
    subEl.className = 'prog-stage-sub';
    subEl.textContent = opts.subtitle;

    left.append(labelRow, nameEl, subEl);

    const right = document.createElement('div');
    right.className = 'prog-stage-meta';

    if (opts.isUnlocked) {
      const stars = document.createElement('div');
      stars.className = 'prog-stage-stars';
      for (let i = 1; i <= 3; i++) {
        stars.appendChild(createStarSpan(i <= opts.record.stars));
      }

      const bestEl = document.createElement('div');
      bestEl.className = 'prog-stage-best';
      bestEl.textContent = opts.record.cleared
        ? `Best ${opts.record.bestScore} · ${opts.record.fewestShots ?? '-'} shots`
        : 'Ready to play';

      right.append(stars, bestEl);
    } else {
      const lockBadge = document.createElement('div');
      lockBadge.className = 'prog-lock-badge';
      lockBadge.textContent = '🔒 LOCKED';

      const reqEl = document.createElement('div');
      reqEl.className = 'prog-stage-best';
      reqEl.textContent = `Clear Stage ${opts.stageNumber - 1} first`;

      right.append(lockBadge, reqEl);
    }

    card.append(left, right);

    card.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!opts.isUnlocked) return;
      this.close();
      this.callbacks.onSelectStage(opts.stageNumber);
    });

    return card;
  }

  private createStatTile(label: string, value: string, tag?: string): HTMLDivElement {
    const tile = document.createElement('div');
    tile.className = 'prog-stat-tile';

    const lbl = document.createElement('span');
    lbl.className = 'prog-stat-label';
    lbl.textContent = label;

    const val = document.createElement('span');
    val.className = 'prog-stat-value';
    val.textContent = value;

    tile.append(lbl, val);

    if (tag) {
      const badge = document.createElement('span');
      badge.className = 'prog-stat-tag';
      badge.textContent = tag;
      tile.appendChild(badge);
    }

    return tile;
  }

  private createRankBar(rank: SkillRankInfo): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'prog-rank-box';

    const row = document.createElement('div');
    row.className = 'prog-rank-row';

    const left = document.createElement('span');
    left.className = 'prog-rank-title';
    left.textContent = `${rank.title} · ${rank.slingshotSkin}`;

    const right = document.createElement('span');
    right.className = 'prog-rank-next';
    right.textContent = rank.nextTitle
      ? `${rank.totalStars} / ${rank.maxStars} ★ · ${rank.starsToNext}★ to ${rank.nextTitle}`
      : `${rank.totalStars} / ${rank.maxStars} ★ · Max Rank!`;

    row.append(left, right);

    const track = document.createElement('div');
    track.className = 'prog-rank-track';
    const fill = document.createElement('div');
    fill.className = 'prog-rank-fill';
    fill.style.width = `${Math.round((rank.totalStars / Math.max(1, rank.maxStars)) * 100)}%`;
    track.appendChild(fill);

    wrap.append(row, track);
    return wrap;
  }

  private openBackdrop(): void {
    this.backdropEl.classList.add('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'false');
    this.callbacks.onModalStateChange?.(true);
  }

  public close(): void {
    if (this.activeView === 'none') return;
    this.activeView = 'none';
    this.backdropEl.classList.remove('is-open');
    this.backdropEl.setAttribute('aria-hidden', 'true');
    this.callbacks.onModalStateChange?.(false);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.backdropEl.remove();
  }
}
