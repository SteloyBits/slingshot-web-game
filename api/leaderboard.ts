import {
  type ApiRequest,
  type ApiResponse,
  applyStandardHeaders,
  ensureSchema,
  getSql,
  parseDeviceId,
} from './_db.js';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  applyStandardHeaders(res);

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const sql = getSql();
  if (!sql) {
    res.status(200).json({ configured: false, entries: [], totalPlayers: 0, currentPlayer: null });
    return;
  }

  const rawId = Array.isArray(req.query.deviceId) ? req.query.deviceId[0] : req.query.deviceId;
  const deviceId = parseDeviceId(rawId);

  try {
    await ensureSchema(sql);

    const topRows = await sql`
      SELECT device_id, username, play_time_seconds, total_stars, rank_title
      FROM players
      ORDER BY play_time_seconds DESC, updated_at ASC
      LIMIT 10
    `;

    const countRows = await sql`
      SELECT COUNT(*)::int AS total_players FROM players
    `;
    const totalPlayers = Number(countRows[0]?.total_players ?? 0);

    const entries = topRows.map((row, idx) => ({
      rank: idx + 1,
      username: String(row.username),
      playTimeSeconds: Number(row.play_time_seconds) || 0,
      totalStars: Number(row.total_stars) || 0,
      rankTitle: String(row.rank_title || 'Novice'),
      isCurrentDevice: deviceId !== null && String(row.device_id) === deviceId,
    }));

    let currentPlayer: {
      rank: number;
      username: string;
      playTimeSeconds: number;
      totalStars: number;
      rankTitle: string;
      secondsToTopTen: number;
    } | null = null;

    if (deviceId) {
      const meRows = await sql`
        SELECT username, play_time_seconds, total_stars, rank_title
        FROM players
        WHERE device_id = ${deviceId}
        LIMIT 1
      `;
      if (meRows.length > 0) {
        const me = meRows[0];
        const myTime = Number(me.play_time_seconds) || 0;
        const aboveRows = await sql`
          SELECT COUNT(*)::int AS above_count
          FROM players
          WHERE play_time_seconds > ${myTime}
        `;
        const myRank = Number(aboveRows[0]?.above_count ?? 0) + 1;
        const tenthTime =
          entries.length >= 10 ? entries[9].playTimeSeconds : 0;
        const secondsToTopTen = myRank > 10 ? Math.max(1, Math.ceil(tenthTime - myTime)) : 0;

        currentPlayer = {
          rank: myRank,
          username: String(me.username),
          playTimeSeconds: myTime,
          totalStars: Number(me.total_stars) || 0,
          rankTitle: String(me.rank_title || 'Novice'),
          secondsToTopTen,
        };
      }
    }

    res.status(200).json({
      configured: true,
      totalPlayers,
      entries,
      currentPlayer,
    });
  } catch (err) {
    console.error('GET /api/leaderboard failed:', err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
}
