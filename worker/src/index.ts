interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<{ meta?: { last_row_id?: number } }>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface Env {
  TELEMETRY_DB?: D1Database;
}

interface EventBody {
  event?: string;
  gameId?: string;
  sessionId?: string;
  timestamp?: string;
  payload?: Record<string, unknown>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/events') return handlePostEvent(request, env);
    if (request.method === 'GET' && url.pathname === '/summary') return handleGetSummary(url, env);
    if (request.method === 'GET' && url.pathname === '/games') return handleGetAllGames(url, env);
    if (request.method === 'POST' && url.pathname === '/scores') return handlePostScore(request, env);
    if (request.method === 'GET' && url.pathname === '/scores') return handleGetScores(url, env);
    if (request.method === 'GET' && url.pathname === '/blind/courses') return handleGetCourses(env);
    if (request.method === 'POST' && url.pathname === '/blind/courses') return handlePostCourse(request, env);
    if (request.method === 'GET' && url.pathname === '/blind/runs') return handleGetRuns(url, env);
    if (request.method === 'POST' && url.pathname === '/blind/runs') return handlePostRun(request, env);
    if (request.method === 'GET' && url.pathname === '/health') {
      return Response.json(
        { ok: true, d1Connected: Boolean(env.TELEMETRY_DB) },
        { headers: CORS_HEADERS },
      );
    }

    return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
  },
};

async function handleGetCourses(env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  const rows = await env.TELEMETRY_DB.prepare(
    `SELECT id, title, creator_name, rounds_json, play_count, created_at
     FROM blind_courses ORDER BY id DESC LIMIT 15`,
  ).all<Record<string, string | number | null>>();

  const courses = (rows.results || []).map((r) => ({
    id: `user_${r.id}`,
    title: String(r.title),
    creatorName: String(r.creator_name),
    rounds: JSON.parse(String(r.rounds_json)),
    playCount: Number(r.play_count ?? 0),
    createdAt: String(r.created_at),
  }));
  return Response.json({ ok: true, courses }, { headers: CORS_HEADERS });
}

async function handlePostCourse(request: Request, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  try {
    const body = (await request.json()) as {
      title?: string;
      creatorName?: string;
      rounds?: Array<{
        scene?: string;
        left?: { label?: string; icon?: string; chaos?: boolean };
        right?: { label?: string; icon?: string; chaos?: boolean };
        hint?: string;
      }>;
    };
    const title = String(body.title ?? '').trim().slice(0, 40);
    const creatorName = (String(body.creatorName ?? '').trim() || '仕掛け人').slice(0, 16);
    const rounds = Array.isArray(body.rounds) ? body.rounds.slice(0, 5) : [];
    if (!title || rounds.length < 3) {
      return Response.json(
        { ok: false, error: 'title and at least 3 rounds required' },
        { status: 400, headers: CORS_HEADERS },
      );
    }
    const cleanRounds = rounds.map((r) => ({
      scene: String(r.scene ?? '日常シーン').slice(0, 24),
      left: {
        label: String(r.left?.label ?? '左').slice(0, 32),
        icon: String(r.left?.icon ?? '📦').slice(0, 4),
        chaos: Boolean(r.left?.chaos),
      },
      right: {
        label: String(r.right?.label ?? '右').slice(0, 32),
        icon: String(r.right?.icon ?? '📦').slice(0, 4),
        chaos: Boolean(r.right?.chaos),
      },
      hint: String(r.hint ?? '').slice(0, 36),
    }));
    const res = await env.TELEMETRY_DB.prepare(
      `INSERT INTO blind_courses (title, creator_name, rounds_json, play_count, created_at)
       VALUES (?, ?, ?, 0, ?)`,
    )
      .bind(title, creatorName, JSON.stringify(cleanRounds), new Date().toISOString())
      .run();
    const insertedId = res?.meta?.last_row_id ?? Date.now();
    return Response.json({ ok: true, courseId: `user_${insertedId}` }, { status: 201, headers: CORS_HEADERS });
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
  }
}

async function handleGetRuns(url: URL, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  const courseKey = url.searchParams.get('courseKey') ?? '';
  const rows = courseKey
    ? await env.TELEMETRY_DB.prepare(
        `SELECT id, course_key, player_name, picks_json, chaos_score, created_at
         FROM blind_runs WHERE course_key = ? ORDER BY id DESC LIMIT 12`,
      )
        .bind(courseKey)
        .all<Record<string, string | number | null>>()
    : await env.TELEMETRY_DB.prepare(
        `SELECT id, course_key, player_name, picks_json, chaos_score, created_at
         FROM blind_runs ORDER BY id DESC LIMIT 12`,
      ).all<Record<string, string | number | null>>();

  const runs = (rows.results || []).map((r) => ({
    id: Number(r.id),
    courseKey: String(r.course_key),
    playerName: String(r.player_name),
    picks: JSON.parse(String(r.picks_json)),
    chaosScore: Number(r.chaos_score ?? 0),
    createdAt: String(r.created_at),
  }));
  return Response.json({ ok: true, runs }, { headers: CORS_HEADERS });
}

async function handlePostRun(request: Request, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  try {
    const body = (await request.json()) as {
      courseKey?: string;
      playerName?: string;
      picks?: unknown[];
      chaosScore?: number;
    };
    const courseKey = String(body.courseKey ?? '').trim().slice(0, 64);
    const playerName = (String(body.playerName ?? '').trim() || 'チャレンジャー').slice(0, 16);
    const picks = Array.isArray(body.picks)
      ? body.picks.slice(0, 5).map((p) => (p === 'right' ? 'right' : 'left'))
      : [];
    const chaosScore = Math.min(100, Math.max(0, Math.round(Number(body.chaosScore ?? 0))));
    if (!courseKey || picks.length === 0) {
      return Response.json({ ok: false, error: 'Invalid run payload' }, { status: 400, headers: CORS_HEADERS });
    }
    await env.TELEMETRY_DB.prepare(
      `INSERT INTO blind_runs (course_key, player_name, picks_json, chaos_score, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(courseKey, playerName, JSON.stringify(picks), chaosScore, new Date().toISOString())
      .run();

    if (courseKey.startsWith('user_')) {
      const numericId = Number(courseKey.slice(5));
      if (Number.isFinite(numericId)) {
        await env.TELEMETRY_DB.prepare(
          `UPDATE blind_courses SET play_count = play_count + 1 WHERE id = ?`,
        )
          .bind(numericId)
          .run();
      }
    }
    return Response.json({ ok: true }, { status: 201, headers: CORS_HEADERS });
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
  }
}

async function handlePostEvent(request: Request, env: Env): Promise<Response> {
  try {
    // text/plain;charset=UTF-8（CORSプリフライト回避）と application/json の両方を安全に受理
    const raw = await request.text();
    const body = JSON.parse(raw) as EventBody;
    if (!body.event || !body.gameId || !body.sessionId) {
      return Response.json(
        { ok: false, error: 'Missing required fields: event, gameId, sessionId' },
        { status: 400, headers: CORS_HEADERS },
      );
    }
    const payload = body.payload ?? {};
    const createdAt = body.timestamp ?? new Date().toISOString();
    console.log(JSON.stringify({ type: 'game_telemetry', ...body }));

    if (env.TELEMETRY_DB) {
      await env.TELEMETRY_DB.prepare(
        `INSERT INTO game_events (
          game_id, session_id, event, phase, score, duration_ms,
          time_bucket, difficulty_stage, cleared, retry_count, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          body.gameId,
          body.sessionId,
          body.event,
          typeof payload.phase === 'string' ? payload.phase : null,
          typeof payload.score === 'number' ? payload.score : null,
          typeof payload.durationMs === 'number' ? payload.durationMs : null,
          typeof payload.timeBucket === 'string' ? payload.timeBucket : null,
          typeof payload.difficultyStage === 'number' ? payload.difficultyStage : null,
          typeof payload.cleared === 'boolean' ? (payload.cleared ? 1 : 0) : null,
          typeof payload.retryCount === 'number' ? payload.retryCount : null,
          JSON.stringify(payload),
          createdAt,
        )
        .run();
    }
    return Response.json({ ok: true }, { status: 202, headers: CORS_HEADERS });
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
  }
}

async function handlePostScore(request: Request, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  try {
    const body = (await request.json()) as {
      gameId?: string;
      playerName?: string;
      score?: number;
      cleared?: boolean;
      metaText?: string;
    };
    const gameId = typeof body.gameId === 'string' ? body.gameId.trim().slice(0, 64) : '';
    const rawName = typeof body.playerName === 'string' ? body.playerName.trim() : '';
    const playerName = (rawName || 'PLAYER').slice(0, 16);
    const score = Math.floor(Number(body.score));
    const cleared = body.cleared ? 1 : 0;
    const metaText = typeof body.metaText === 'string' ? body.metaText.trim().slice(0, 80) : null;
    if (!gameId || !Number.isFinite(score) || score < 0 || score > 100_000_000) {
      return Response.json({ ok: false, error: 'Invalid score payload' }, { status: 400, headers: CORS_HEADERS });
    }
    await env.TELEMETRY_DB.prepare(
      `INSERT INTO leaderboard_scores (game_id, player_name, score, cleared, meta_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(gameId, playerName, score, cleared, metaText, new Date().toISOString())
      .run();

    const rankRow = await env.TELEMETRY_DB.prepare(
      `SELECT COUNT(*) + 1 AS rank FROM leaderboard_scores WHERE game_id = ? AND score > ?`,
    )
      .bind(gameId, score)
      .first<Record<string, number>>();

    return Response.json(
      { ok: true, rank: Number(rankRow?.rank ?? 1), playerName, score },
      { status: 201, headers: CORS_HEADERS },
    );
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
  }
}

async function handleGetScores(url: URL, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  const gameId = url.searchParams.get('gameId') ?? 'gravity-flip-60';
  const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit') ?? '10')));
  const rows = await env.TELEMETRY_DB.prepare(
    `SELECT id, player_name, score, cleared, meta_text, created_at
     FROM leaderboard_scores WHERE game_id = ? ORDER BY score DESC, created_at ASC LIMIT ?`,
  )
    .bind(gameId, limit)
    .all<Record<string, string | number | null>>();

  return Response.json(
    {
      ok: true,
      gameId,
      scores: (rows.results || []).map((r, i) => ({
        rank: i + 1,
        playerName: String(r.player_name),
        score: Number(r.score),
        cleared: Boolean(r.cleared),
        metaText: r.meta_text ? String(r.meta_text) : '',
        createdAt: String(r.created_at),
      })),
    },
    { headers: CORS_HEADERS },
  );
}

async function handleGetSummary(url: URL, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  const gameId = url.searchParams.get('gameId') ?? 'gravity-flip-60';
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days') ?? '7')));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const funnel = await env.TELEMETRY_DB.prepare(
    `SELECT
      COUNT(DISTINCT CASE WHEN event = 'page_open' THEN session_id END) AS sessions_opened,
      COUNT(DISTINCT CASE WHEN event = 'game_start' THEN session_id END) AS sessions_played,
      SUM(CASE WHEN event = 'game_start' THEN 1 ELSE 0 END) AS total_plays,
      SUM(CASE WHEN event = 'retry' THEN 1 ELSE 0 END) AS total_retries,
      SUM(CASE WHEN event = 'game_over' THEN 1 ELSE 0 END) AS total_game_overs,
      SUM(CASE WHEN event = 'game_over' AND cleared = 1 THEN 1 ELSE 0 END) AS total_clears,
      AVG(CASE WHEN event = 'game_over' THEN duration_ms END) AS avg_duration_ms
    FROM game_events WHERE game_id = ? AND created_at >= ?`,
  )
    .bind(gameId, sinceIso)
    .first<Record<string, number | null>>();

  const deathBuckets = await env.TELEMETRY_DB.prepare(
    `SELECT COALESCE(time_bucket, 'unknown') AS bucket, COUNT(*) AS count
     FROM game_events WHERE game_id = ? AND event = 'game_over' AND created_at >= ?
     GROUP BY bucket ORDER BY bucket`,
  )
    .bind(gameId, sinceIso)
    .all<{ bucket: string; count: number }>();

  const abandonBuckets = await env.TELEMETRY_DB.prepare(
    `SELECT COALESCE(phase, 'unknown') AS phase, COALESCE(time_bucket, 'unknown') AS bucket, COUNT(*) AS count
     FROM game_events WHERE game_id = ? AND event = 'session_abandon' AND created_at >= ?
     GROUP BY phase, bucket ORDER BY count DESC`,
  )
    .bind(gameId, sinceIso)
    .all<{ phase: string; bucket: string; count: number }>();

  const opened = Number(funnel?.sessions_opened ?? 0);
  const played = Number(funnel?.sessions_played ?? 0);
  const plays = Number(funnel?.total_plays ?? 0);
  const retries = Number(funnel?.total_retries ?? 0);
  const gameOvers = Number(funnel?.total_game_overs ?? 0);
  const clears = Number(funnel?.total_clears ?? 0);

  return Response.json(
    {
      ok: true,
      gameId,
      windowDays: days,
      metrics: {
        sessionsOpened: opened,
        sessionsPlayed: played,
        titleDropoffRate: opened > 0 ? Number(((opened - played) / opened).toFixed(3)) : 0,
        totalPlays: plays,
        totalRetries: retries,
        retryRate: plays > 0 ? Number((retries / plays).toFixed(3)) : 0,
        clearRate: gameOvers > 0 ? Number((clears / gameOvers).toFixed(3)) : 0,
        avgDurationSec: funnel?.avg_duration_ms
          ? Number((Number(funnel.avg_duration_ms) / 1000).toFixed(2))
          : 0,
      },
      deathByTimeBucket: deathBuckets.results,
      abandonByPhaseAndBucket: abandonBuckets.results,
    },
    { headers: CORS_HEADERS },
  );
}

async function handleGetAllGames(url: URL, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json({ ok: false, error: 'D1 not bound' }, { status: 503, headers: CORS_HEADERS });
  }
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days') ?? '7')));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const rows = await env.TELEMETRY_DB.prepare(
    `SELECT game_id,
      COUNT(DISTINCT CASE WHEN event = 'page_open' THEN session_id END) AS sessions_opened,
      COUNT(DISTINCT CASE WHEN event = 'game_start' THEN session_id END) AS sessions_played,
      SUM(CASE WHEN event = 'game_start' THEN 1 ELSE 0 END) AS total_plays,
      SUM(CASE WHEN event = 'retry' THEN 1 ELSE 0 END) AS total_retries,
      SUM(CASE WHEN event = 'game_over' THEN 1 ELSE 0 END) AS total_game_overs,
      SUM(CASE WHEN event = 'game_over' AND cleared = 1 THEN 1 ELSE 0 END) AS total_clears,
      AVG(CASE WHEN event = 'game_over' THEN duration_ms END) AS avg_duration_ms,
      MAX(created_at) AS last_event_at
    FROM game_events WHERE created_at >= ? AND game_id != 'healthcheck'
    GROUP BY game_id ORDER BY total_plays DESC`,
  )
    .bind(sinceIso)
    .all<Record<string, string | number | null>>();

  const games = (rows.results || []).map((r) => {
    const opened = Number(r.sessions_opened ?? 0);
    const played = Number(r.sessions_played ?? 0);
    const plays = Number(r.total_plays ?? 0);
    const retries = Number(r.total_retries ?? 0);
    const gameOvers = Number(r.total_game_overs ?? 0);
    const clears = Number(r.total_clears ?? 0);
    return {
      gameId: String(r.game_id),
      lastEventAt: r.last_event_at ? String(r.last_event_at) : null,
      metrics: {
        sessionsOpened: opened,
        sessionsPlayed: played,
        titleDropoffRate: opened > 0 ? Number(((opened - played) / opened).toFixed(3)) : 0,
        totalPlays: plays,
        totalRetries: retries,
        retryRate: plays > 0 ? Number((retries / plays).toFixed(3)) : 0,
        clearRate: gameOvers > 0 ? Number((clears / gameOvers).toFixed(3)) : 0,
        avgDurationSec: r.avg_duration_ms
          ? Number((Number(r.avg_duration_ms) / 1000).toFixed(2))
          : 0,
      },
    };
  });

  return Response.json({ ok: true, windowDays: days, games }, { headers: CORS_HEADERS });
}
