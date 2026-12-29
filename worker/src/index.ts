export interface Env {
  // 将来的に D1 や Analytics Engine / KV をバインドして集計する
  // TELEMETRY_DB: D1Database;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default {
  async fetch(request: Request, _env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/events') {
      return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
    }

    try {
      const body = (await request.json()) as {
        event?: string;
        gameId?: string;
        sessionId?: string;
        timestamp?: string;
        payload?: Record<string, unknown>;
      };

      if (!body.event || !body.gameId || !body.sessionId) {
        return Response.json(
          { ok: false, error: 'Missing required fields' },
          { status: 400, headers: CORS_HEADERS },
        );
      }

      // 最小構成では構造化ログとして出力（Cloudflare Workers Logs で確認可能）
      console.log(JSON.stringify({ type: 'game_telemetry', ...body }));

      return Response.json({ ok: true }, { status: 202, headers: CORS_HEADERS });
    } catch {
      return Response.json(
        { ok: false, error: 'Invalid JSON' },
        { status: 400, headers: CORS_HEADERS },
      );
    }
  },
};
