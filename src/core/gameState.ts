export type GamePhase = 'title' | 'playing' | 'gameover';

export interface GameStateSnapshot {
  gameId: string;
  phase: GamePhase;
  score: number;
  bestScore: number;
  elapsedMs: number;
  remainingMs: number;
  retryCount: number;
  isTestMode: boolean;
  custom?: Record<string, unknown>;
}

export type TelemetryEventName =
  | 'page_open'
  | 'game_start'
  | 'game_over'
  | 'retry'
  | 'share_click'
  | 'session_abandon';

export interface TelemetryEventRecord {
  event: TelemetryEventName;
  gameId: string;
  sessionId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

declare global {
  interface Window {
    __GAME_STATE__?: GameStateSnapshot;
    __GAME_EVENTS__?: TelemetryEventRecord[];
  }
}

export function publishGameState(state: GameStateSnapshot): void {
  window.__GAME_STATE__ = { ...state };
}

export function recordDebugEvent(record: TelemetryEventRecord): void {
  if (!window.__GAME_EVENTS__) {
    window.__GAME_EVENTS__ = [];
  }
  window.__GAME_EVENTS__.push(record);
}
