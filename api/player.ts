import {
  type ApiRequest,
  type ApiResponse,
  applyStandardHeaders,
  ensureSchema,
  getSql,
  parseDeviceId,
  parseJsonBody,
  parseUsername,
  sanitizeRankTitle,
  sanitizeSaveState,
  sanitizeTotalStars,
} from './_db.js';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  applyStandardHeaders(res);

  const sql = getSql();
  if (!sql) {
    res.status(200).json({ configured: false, exists: false });
    return;
  }

  try {
    await ensureSchema(sql);
  } catch (err) {
    console.error('Schema init failed:', err);
    res.status(500).json({ error: 'Database initialization failed' });
    return;
  }

  if (req.method === 'GET') {
    const rawId = Array.isArray(req.query.deviceId) ? req.query.deviceId[0] : req.query.deviceId;
    const deviceId = parseDeviceId(rawId);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid deviceId' });
      return;
    }

    try {
      const rows = await sql`
        SELECT device_id, username, play_time_seconds, total_stars, rank_title, save_state
        FROM players
        WHERE device_id = ${deviceId}
        LIMIT 1
      `;

      if (rows.length === 0) {
        res.status(200).json({ configured: true, exists: false });
        return;
      }

      const row = rows[0];
      const rankRows = await sql`
        SELECT COUNT(*)::int AS above_count
        FROM players
        WHERE play_time_seconds > ${Number(row.play_time_seconds)}
      `;
      const leaderboardRank = Number(rankRows[0]?.above_count ?? 0) + 1;

      res.status(200).json({
        configured: true,
        exists: true,
        player: {
          deviceId: String(row.device_id),
          username: String(row.username),
          playTimeSeconds: Number(row.play_time_seconds) || 0,
          totalStars: Number(row.total_stars) || 0,
          rankTitle: String(row.rank_title || 'Novice'),
          saveState: row.save_state ?? {},
          leaderboardRank,
        },
      });
    } catch (err) {
      console.error('GET /api/player failed:', err);
      res.status(500).json({ error: 'Failed to load player profile' });
    }
    return;
  }

  if (req.method === 'POST') {
    const body = parseJsonBody(req);
    const action = typeof body.action === 'string' ? body.action : '';
    const deviceId = parseDeviceId(body.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid deviceId' });
      return;
    }

    if (action === 'register' || action === 'rename') {
      const username = parseUsername(body.username);
      if (!username) {
        res.status(400).json({
          error: 'Username must be 2–18 characters (letters, numbers, spaces, _ or -).',
        });
        return;
      }

      const usernameLower = username.toLowerCase();
      const totalStars = sanitizeTotalStars(body.totalStars);
      const rankTitle = sanitizeRankTitle(body.rankTitle);
      const saveState = sanitizeSaveState(body.saveState);
      const saveStateJson = JSON.stringify(saveState ?? {});

      try {
        // Check username uniqueness against other devices
        const taken = await sql`
          SELECT device_id FROM players
          WHERE username_lower = ${usernameLower} AND device_id <> ${deviceId}
          LIMIT 1
        `;
        if (taken.length > 0) {
          res.status(409).json({ error: 'That username is already taken. Try another!' });
          return;
        }

        const upserted = await sql`
          INSERT INTO players (
            device_id, username, username_lower, total_stars, rank_title, save_state, updated_at, last_heartbeat_at
          )
          VALUES (
            ${deviceId}, ${username}, ${usernameLower}, ${totalStars}, ${rankTitle}, ${saveStateJson}::jsonb, NOW(), NOW()
          )
          ON CONFLICT (device_id) DO UPDATE SET
            username = EXCLUDED.username,
            username_lower = EXCLUDED.username_lower,
            total_stars = GREATEST(players.total_stars, EXCLUDED.total_stars),
            rank_title = CASE
              WHEN EXCLUDED.total_stars >= players.total_stars THEN EXCLUDED.rank_title
              ELSE players.rank_title
            END,
            save_state = CASE
              WHEN ${saveState !== null} THEN EXCLUDED.save_state
              ELSE players.save_state
            END,
            updated_at = NOW()
          RETURNING device_id, username, play_time_seconds, total_stars, rank_title, save_state
        `;

        const row = upserted[0];
        res.status(200).json({
          configured: true,
          player: {
            deviceId: String(row.device_id),
            username: String(row.username),
            playTimeSeconds: Number(row.play_time_seconds) || 0,
            totalStars: Number(row.total_stars) || 0,
            rankTitle: String(row.rank_title || 'Novice'),
            saveState: row.save_state ?? {},
          },
        });
      } catch (err) {
        console.error('POST /api/player register/rename failed:', err);
        res.status(500).json({ error: 'Could not save username' });
      }
      return;
    }

    if (action === 'heartbeat') {
      const rawDelta =
        typeof body.deltaSeconds === 'number' && Number.isFinite(body.deltaSeconds)
          ? Math.max(0, body.deltaSeconds)
          : 0;
      const totalStars = sanitizeTotalStars(body.totalStars);
      const rankTitle = sanitizeRankTitle(body.rankTitle);
      const saveState = sanitizeSaveState(body.saveState);
      const hasSaveState = saveState !== null;
      const saveStateJson = JSON.stringify(saveState ?? {});

      try {
        const existing = await sql`
          SELECT play_time_seconds,
                 EXTRACT(EPOCH FROM (NOW() - last_heartbeat_at))::double precision AS wall_elapsed
          FROM players
          WHERE device_id = ${deviceId}
          LIMIT 1
        `;

        if (existing.length === 0) {
          res.status(404).json({ error: 'Player not registered yet' });
          return;
        }

        // Anti-abuse wall-clock cap: never credit more active seconds than actual wall time + 3s grace (max 60s/heartbeat)
        const wallElapsed = Math.max(0, Number(existing[0].wall_elapsed) || 0);
        const safeDelta = Math.min(rawDelta, wallElapsed + 3, 60);

        const updated = await sql`
          UPDATE players
          SET
            play_time_seconds = play_time_seconds + ${safeDelta},
            total_stars = GREATEST(total_stars, ${totalStars}),
            rank_title = CASE WHEN ${totalStars} >= total_stars THEN ${rankTitle} ELSE rank_title END,
            save_state = CASE WHEN ${hasSaveState} THEN ${saveStateJson}::jsonb ELSE save_state END,
            updated_at = NOW(),
            last_heartbeat_at = CASE WHEN ${safeDelta} > 0 THEN NOW() ELSE last_heartbeat_at END
          WHERE device_id = ${deviceId}
          RETURNING play_time_seconds, total_stars, rank_title
        `;

        const row = updated[0];
        res.status(200).json({
          configured: true,
          playTimeSeconds: Number(row.play_time_seconds) || 0,
          creditedSeconds: safeDelta,
          totalStars: Number(row.total_stars) || 0,
          rankTitle: String(row.rank_title || 'Novice'),
        });
      } catch (err) {
        console.error('POST /api/player heartbeat failed:', err);
        res.status(500).json({ error: 'Failed to sync playtime' });
      }
      return;
    }

    res.status(400).json({ error: 'Unsupported action' });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
