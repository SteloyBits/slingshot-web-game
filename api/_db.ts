import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

declare const process: {
  env: Record<string, string | undefined>;
};

export interface ApiRequest {
  method?: string;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): ApiResponse;
  json(payload: unknown): void;
  end(): void;
}

export interface PlayerRow {
  device_id: string;
  username: string;
  play_time_seconds: number;
  total_stars: number;
  rank_title: string;
  save_state: Record<string, unknown>;
  last_heartbeat_at: string;
}

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{16,64}$/;
const USERNAME_RE = /^[a-zA-Z0-9 _-]{2,18}$/;
const ALLOWED_RANK_TITLES = new Set([
  'Novice',
  'Marksman',
  'Sharpshooter',
  'Deadeye',
  'Grandmaster',
]);

let cachedSql: NeonQueryFunction<false, false> | null = null;
let schemaReadyPromise: Promise<void> | null = null;

export function getDatabaseUrl(): string | null {
  return (
    process.env.DATABASE_URL ??
    process.env.POSTGRES_URL ??
    process.env.POSTGRES_PRISMA_URL ??
    null
  );
}

export function getSql(): NeonQueryFunction<false, false> | null {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!cachedSql) {
    cachedSql = neon(url);
  }
  return cachedSql;
}

export async function ensureSchema(sql: NeonQueryFunction<false, false>): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS players (
          device_id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          username_lower TEXT NOT NULL UNIQUE,
          play_time_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
          total_stars INTEGER NOT NULL DEFAULT 0,
          rank_title TEXT NOT NULL DEFAULT 'Novice',
          save_state JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_players_play_time
        ON players (play_time_seconds DESC)
      `;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

export function parseDeviceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return DEVICE_ID_RE.test(trimmed) ? trimmed : null;
}

export function parseUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!USERNAME_RE.test(cleaned)) return null;
  return cleaned;
}

export function sanitizeRankTitle(raw: unknown): string {
  if (typeof raw === 'string' && ALLOWED_RANK_TITLES.has(raw)) {
    return raw;
  }
  return 'Novice';
}

export function sanitizeTotalStars(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(30, Math.floor(raw)));
}

export function sanitizeSaveState(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  try {
    const serialized = JSON.stringify(raw);
    if (serialized.length > 16384) {
      return null;
    }
    const clone = JSON.parse(serialized) as Record<string, unknown>;

    // Enforce sequential stage unlocking on server-persisted save_state (Stage N requires 1..N-1 cleared)
    if (typeof clone.stages === 'object' && clone.stages !== null && !Array.isArray(clone.stages)) {
      const stages = clone.stages as Record<string, unknown>;
      let priorAllCleared = true;
      for (let i = 1; i <= 10; i++) {
        const key = String(i);
        const entry = stages[key];
        const isObj = typeof entry === 'object' && entry !== null && !Array.isArray(entry);
        const rec = isObj ? (entry as Record<string, unknown>) : null;
        const cleared = Boolean(rec?.cleared) && priorAllCleared;
        if (!cleared) {
          priorAllCleared = false;
          stages[key] = {
            cleared: false,
            stars: 0,
            bestScore: 0,
            fewestShots: null,
            bestAccuracy: 0,
            bestBullseyes: 0,
            clearCount: 0,
          };
        }
      }
      if (!priorAllCleared) {
        clone.bestEndlessWave = 0;
        clone.bestEndlessScore = 0;
      }
    }

    return clone;
  } catch {
    return null;
  }
}

export function parseJsonBody(req: ApiRequest): Record<string, unknown> {
  if (typeof req.body === 'string') {
    try {
      const parsed: unknown = JSON.parse(req.body);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'object' && req.body !== null) {
    return req.body as Record<string, unknown>;
  }
  return {};
}

export function applyStandardHeaders(res: ApiResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}
