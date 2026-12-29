export interface SaveEnvelope<T> {
  version: number;
  savedAt: number;
  data: T;
}

const PREFIX = 'agf_save_v1_';

export function loadGameSave<T>(
  gameId: string,
  version: number,
  fallback: T,
): { data: T; savedAt: number | null; isNew: boolean } {
  try {
    const raw = window.localStorage.getItem(`${PREFIX}${gameId}`);
    if (!raw) {
      return { data: structuredClone(fallback), savedAt: null, isNew: true };
    }
    const parsed = JSON.parse(raw) as SaveEnvelope<T>;
    if (!parsed || parsed.version !== version || !parsed.data) {
      return { data: structuredClone(fallback), savedAt: null, isNew: true };
    }
    return {
      data: { ...structuredClone(fallback), ...parsed.data },
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : null,
      isNew: false,
    };
  } catch {
    return { data: structuredClone(fallback), savedAt: null, isNew: true };
  }
}

export function writeGameSave<T>(
  gameId: string,
  version: number,
  data: T,
): number {
  const savedAt = Date.now();
  try {
    const envelope: SaveEnvelope<T> = { version, savedAt, data };
    window.localStorage.setItem(`${PREFIX}${gameId}`, JSON.stringify(envelope));
  } catch {
    // プライベートモード等で保存不可でもゲームを止めない
  }
  return savedAt;
}

export function clearGameSave(gameId: string): void {
  try {
    window.localStorage.removeItem(`${PREFIX}${gameId}`);
  } catch {
    // noop
  }
}

/**
 * 前回保存からのオフライン経過秒数を計算（上限付き）
 */
export function getOfflineSeconds(
  savedAt: number | null,
  maxSeconds = 8 * 3600,
): number {
  if (!savedAt) return 0;
  const elapsedSec = Math.floor((Date.now() - savedAt) / 1000);
  if (elapsedSec < 3) return 0;
  return Math.min(maxSeconds, elapsedSec);
}
