import { recordDebugEvent, type TelemetryEventRecord } from './gameState';

const ENDPOINT = import.meta.env.VITE_TELEMETRY_URL as string | undefined;

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export class TelemetryClient {
  private readonly gameId: string;
  private readonly sessionId: string;

  constructor(gameId: string) {
    this.gameId = gameId;
    this.sessionId = createSessionId();
  }

  track(
    event: TelemetryEventRecord['event'],
    payload: Record<string, unknown> = {},
  ): void {
    const record: TelemetryEventRecord = {
      event,
      gameId: this.gameId,
      sessionId: this.sessionId,
      timestamp: new Date().toISOString(),
      payload,
    };

    recordDebugEvent(record);

    if (!ENDPOINT) {
      return;
    }

    const body = JSON.stringify(record);
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(ENDPOINT, blob);
        return;
      }
      void fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      });
    } catch {
      // テレメトリ送信失敗でゲームプレイを止めない
    }
  }
}
