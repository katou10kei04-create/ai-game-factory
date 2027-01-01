import { isTestMode } from './config';
import {
  recordDebugEvent,
  type TelemetryEventName,
  type TelemetryEventRecord,
} from './gameState';

const DEFAULT_TELEMETRY_BASE =
  'https://ai-game-factory-telemetry.katou-game-factory.workers.dev';
const ENDPOINT = import.meta.env.VITE_TELEMETRY_URL as string | undefined;

export function getTelemetryApiBase(): string {
  if (ENDPOINT) {
    return ENDPOINT.replace(/\/events\/?$/, '');
  }
  return DEFAULT_TELEMETRY_BASE;
}

function getEventsEndpoint(): string | null {
  if (ENDPOINT) return ENDPOINT;
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return `${DEFAULT_TELEMETRY_BASE}/events`;
  }
  return null;
}

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getTimeBucket(elapsedMs: number, cleared = false): string {
  if (cleared) return '60s_clear';
  const sec = Math.floor(elapsedMs / 1000);
  if (sec < 10) return '0-10s';
  if (sec < 20) return '10-20s';
  if (sec < 30) return '20-30s';
  if (sec < 40) return '30-40s';
  if (sec < 50) return '40-50s';
  return '50-60s';
}

export class TelemetryClient {
  private readonly gameId: string;
  private readonly sessionId: string;
  private abandonTracked = false;

  constructor(gameId: string) {
    this.gameId = gameId;
    this.sessionId = createSessionId();
  }

  /**
   * ページ離脱・バックグラウンド移行時に「どのフェーズ・何秒目で離れたか」を自動記録する。
   */
  bindAbandonTracking(getContext: () => Record<string, unknown>): () => void {
    const sendAbandon = (trigger: 'pagehide' | 'hidden') => {
      if (this.abandonTracked) return;
      this.abandonTracked = true;
      this.track('session_abandon', {
        trigger,
        ...getContext(),
      });
    };

    const onPageHide = () => sendAbandon('pagehide');
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        sendAbandon('hidden');
      } else {
        // タブに戻ってきたら次回の離脱も再計測できるようにリセット
        this.abandonTracked = false;
      }
    };

    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }

  track(
    event: TelemetryEventName,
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

    // 自動テスト（?testMode=1）では本番D1にテストデータを混ぜない
    const targetUrl = getEventsEndpoint();
    if (!targetUrl || isTestMode()) {
      return;
    }

    const body = JSON.stringify(record);
    try {
      // 別オリジン（GitHub Pages → Cloudflare Worker）で sendBeacon + application/json は
      // credentials: 'include' と CORS プリフライトを発生させ、Access-Control-Allow-Origin: *
      // に対してブラウザ側でサイレントブロックされる。
      // fetch + mode: 'cors' + credentials: 'omit' + keepalive: true + text/plain（CORSセーフリスト）
      // を使うことで、プリフライト不要かつページ遷移・離脱時も確実に送信する。
      if (typeof fetch === 'function') {
        void fetch(targetUrl, {
          method: 'POST',
          mode: 'cors',
          credentials: 'omit',
          keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body,
        }).catch(() => {
          // テレメトリ送信失敗でゲームプレイを止めない
        });
        return;
      }
      if (navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        navigator.sendBeacon(targetUrl, blob);
      }
    } catch {
      // テレメトリ送信失敗でゲームプレイを止めない
    }
  }
}
