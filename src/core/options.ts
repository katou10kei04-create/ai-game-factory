export type UiTheme = 'light' | 'dark';

export interface GameOptions {
  theme: UiTheme;
  muted: boolean;
  volume: number; // 0.0 - 1.0
  reducedMotion: boolean;
  haptics: boolean;
  showDebugHud: boolean;
}

const STORAGE_KEY = 'agf_options_v1';

export const DEFAULT_OPTIONS: GameOptions = {
  theme: 'light',
  muted: false,
  volume: 0.8,
  reducedMotion: false,
  haptics: true,
  showDebugHud: false,
};

type OptionListener = (opts: GameOptions) => void;
const listeners = new Set<OptionListener>();

let cached: GameOptions | null = null;

function loadFromStorage(): GameOptions {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<GameOptions>;
    return {
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark'
          ? parsed.theme
          : DEFAULT_OPTIONS.theme,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_OPTIONS.muted,
      volume:
        typeof parsed.volume === 'number'
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_OPTIONS.volume,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean'
          ? parsed.reducedMotion
          : DEFAULT_OPTIONS.reducedMotion,
      haptics:
        typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULT_OPTIONS.haptics,
      showDebugHud:
        typeof parsed.showDebugHud === 'boolean'
          ? parsed.showDebugHud
          : DEFAULT_OPTIONS.showDebugHud,
    };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function applyDocumentTheme(theme: UiTheme = getOptions().theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

export function getOptions(): GameOptions {
  if (!cached) {
    cached = loadFromStorage();
    applyDocumentTheme(cached.theme);
  }
  return { ...cached };
}

export function updateOptions(patch: Partial<GameOptions>): GameOptions {
  const next: GameOptions = {
    ...getOptions(),
    ...patch,
  };
  next.volume = Math.min(1, Math.max(0, Number(next.volume)));
  cached = next;
  applyDocumentTheme(next.theme);

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ストレージ不可環境でも動作継続
  }

  for (const fn of listeners) {
    fn({ ...next });
  }
  return { ...next };
}

export function resetOptions(): GameOptions {
  return updateOptions({ ...DEFAULT_OPTIONS });
}

export function subscribeOptions(listener: OptionListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * スマホ振動（ハプティクス）をオプション設定に従って安全に実行する。
 */
export function triggerHaptic(pattern: number | number[] = 14): void {
  if (!getOptions().haptics) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // noop
  }
}
