import { openLeaderboardModal } from './leaderboard';

export interface ShareOverlayOptions {
  gameId: string;
  gameTitle: string;
  score: number;
  cleared: boolean;
  extraText?: string;
  /** 指定時はデフォルト文面の代わりにこのテキストをSNSシェア・コピーに使用 */
  customShareText?: string;
  onShareClick?: (channel: 'native' | 'copy' | 'x') => void;
}

const OVERLAY_ID = 'agf-share-overlay';

function buildShareUrl(gameId: string): string {
  const url = new URL(window.location.href);
  url.search = `?game=${encodeURIComponent(gameId)}`;
  return url.toString();
}

function buildShareText(opts: ShareOverlayOptions): string {
  if (opts.customShareText) {
    return opts.customShareText;
  }
  const status = opts.cleared ? '60秒クリア達成！' : 'プレイしました！';
  const extra = opts.extraText ? ` (${opts.extraText})` : '';
  return `【${opts.gameTitle}】${status} SCORE: ${opts.score}${extra} #AIGameFactory`;
}

/**
 * 全ゲーム共通のスコア共有オーバーレイ。
 * ゲームオーバー/クリア時に表示し、リトライ時に hideShareOverlay() で消す。
 */
export function showShareOverlay(opts: ShareOverlayOptions): void {
  hideShareOverlay();

  const shareUrl = buildShareUrl(opts.gameId);
  const shareText = buildShareText(opts);

  const bar = document.createElement('div');
  bar.id = OVERLAY_ID;
  bar.className = 'share-overlay';
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'share-btn share-btn-primary';
  copyBtn.textContent = typeof navigator.share === 'function' ? '📤 スコアをシェア' : '📋 スコアとURLをコピー';

  const statusSpan = document.createElement('span');
  statusSpan.className = 'share-toast';

  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: opts.gameTitle,
          text: shareText,
          url: shareUrl,
        });
        opts.onShareClick?.('native');
        statusSpan.textContent = 'シェアしました！';
        return;
      } catch {
        // キャンセル時はフォールバックしない
        return;
      }
    }

    try {
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      opts.onShareClick?.('copy');
      statusSpan.textContent = 'コピーしました！';
    } catch {
      statusSpan.textContent = 'コピーに失敗しました';
    }
  });

  const xLink = document.createElement('a');
  xLink.className = 'share-btn share-btn-x';
  xLink.target = '_blank';
  xLink.rel = 'noopener noreferrer';
  xLink.textContent = '𝕏 で投稿';
  xLink.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
  xLink.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onShareClick?.('x');
  });

  const rankBtn = document.createElement('button');
  rankBtn.type = 'button';
  rankBtn.className = 'share-btn share-btn-rank';
  rankBtn.textContent = '🏆 ランキング';
  rankBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openLeaderboardModal({
      gameId: opts.gameId,
      gameTitle: opts.gameTitle,
      currentScore: opts.score,
      cleared: opts.cleared,
      metaText: opts.extraText,
    });
  });

  const row = document.createElement('div');
  row.className = 'share-btn-row';
  row.appendChild(copyBtn);
  row.appendChild(rankBtn);
  row.appendChild(xLink);

  bar.appendChild(row);
  bar.appendChild(statusSpan);
  document.body.appendChild(bar);
}

export function hideShareOverlay(): void {
  document.getElementById(OVERLAY_ID)?.remove();
}
