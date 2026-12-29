interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<unknown>;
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

    // 1. イベント受信: POST /events
    if (request.method === 'POST' && url.pathname === '/events') {
      return handlePostEvent(request, env);
    }

    // 2. 分析サマリー取得: GET /summary?gameId=gravity-flip-60&days=7
    if (request.method === 'GET' && url.pathname === '/summary') {
      return handleGetSummary(url, env);
    }

    // 3. 全ゲーム横断サマリー: GET /games?days=7
    if (request.method === 'GET' && url.pathname === '/games') {
      return handleGetAllGames(url, env);
    }

    // 4. ヘルスチェック
    if (request.method === 'GET' && url.pathname === '/health') {
      return Response.json(
        { ok: true, d1Connected: Boolean(env.TELEMETRY_DB) },
        { headers: CORS_HEADERS },
      );
    }

    return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
  },
};

async function handlePostEvent(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as EventBody;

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
          typeof payload.difficultyStage === 'number'
            ? payload.difficultyStage
            : null,
          typeof payload.cleared === 'boolean' ? (payload.cleared ? 1 : 0) : null,
          typeof payload.retryCount === 'number' ? payload.retryCount : null,
          JSON.stringify(payload),
          createdAt,
        )
        .run();
    }

    return Response.json({ ok: true }, { status: 202, headers: CORS_HEADERS });
  } catch {
    return Response.json(
      { ok: false, error: 'Invalid JSON' },
      { status: 400, headers: CORS_HEADERS },
    );
  }
}

async function handleGetSummary(url: URL, env: Env): Promise<Response> {
  if (!env.TELEMETRY_DB) {
    return Response.json(
      {
        ok: false,
        error: 'TELEMETRY_DB (Cloudflare D1) is not bound yet. See worker/wrangler.toml.',
      },
      { status: 503, headers: CORS_HEADERS },
    );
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
    FROM game_events
    WHERE game_id = ? AND created_at >= ?`,
  )
    .bind(gameId, sinceIso)
    .first<Record<string, number | null>>();

  const deathBuckets = await env.TELEMETRY_DB.prepare(
    `SELECT COALESCE(time_bucket, 'unknown') AS bucket, COUNT(*) AS count
     FROM game_events
     WHERE game_id = ? AND event = 'game_over' AND created_at >= ?
     GROUP BY bucket
     ORDER BY bucket`,
  )
    .bind(gameId, sinceIso)
    .all<{ bucket: string; count: number }>();

  const abandonBuckets = await env.TELEMETRY_DB.prepare(
    `SELECT
       COALESCE(phase, 'unknown') AS phase,
       COALESCE(time_bucket, 'unknown') AS bucket,
       COUNT(*) AS count
     FROM game_events
     WHERE game_id = ? AND event = 'session_abandon' AND created_at >= ?
     GROUP BY phase, bucket
     ORDER BY count DESC`,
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
    return Response.json(
      { ok: false, error: 'TELEMETRY_DB is not bound' },
      { status: 503, headers: CORS_HEADERS },
    );
  }

  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days') ?? '7')));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const rows = await env.TELEMETRY_DB.prepare(
    `SELECT
      game_id,
      COUNT(DISTINCT CASE WHEN event = 'page_open' THEN session_id END) AS sessions_opened,
      COUNT(DISTINCT CASE WHEN event = 'game_start' THEN session_id END) AS sessions_played,
      SUM(CASE WHEN event = 'game_start' THEN 1 ELSE 0 END) AS total_plays,
      SUM(CASE WHEN event = 'retry' THEN 1 ELSE 0 END) AS total_retries,
      SUM(CASE WHEN event = 'game_over' THEN 1 ELSE 0 END) AS total_game_overs,
      SUM(CASE WHEN event = 'game_over' AND cleared = 1 THEN 1 ELSE 0 END) AS total_clears,
      AVG(CASE WHEN event = 'game_over' THEN duration_ms END) AS avg_duration_ms,
      MAX(created_at) AS last_event_at
    FROM game_events
    WHERE created_at >= ? AND game_id != 'healthcheck'
    GROUP BY game_id
    ORDER BY total_plays DESC`,
  )
    .bind(sinceIso)
    .all<Record<string, string | number | null>>();

  const games = rows.results.map((r) => {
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

  return Response.json(
    { ok: true, windowDays: days, games },
    { headers: CORS_HEADERS },
  );
}
