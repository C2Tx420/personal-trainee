import { useEffect, useState } from 'react';
import { applySwUpdate, CURRENT_RELEASE, dismissUpdate, releaseLabel, releaseShort, rememberUnlock, useSwUpdate } from '@/lib/sw-update';
import { Button, cx } from '@/ui/components';
import { IconClose, IconSparkle } from '@/ui/icons';
import { t } from '@/i18n';

/** "Cập nhật ngay": `keepUnlocked` skips the PIN after the reload when he was already in the app. */
export function startUpdate(keepUnlocked: boolean): void {
  if (keepUnlocked) rememberUnlock();
  applySwUpdate();
}

/**
 * Floating card announcing a newer build. Never installs on its own; hidden after "Để sau"
 * until the app is opened again. `aboveTabBar` lifts it over the app's bottom tab bar.
 */
export function UpdatePrompt({ keepUnlocked, aboveTabBar }: { keepUnlocked: boolean; aboveTabBar?: boolean }) {
  const { available, dismissed, applying, stalled, latest } = useSwUpdate();
  if (!available || dismissed || applying) return null;
  return (
    <div
      className={cx(
        'fixed inset-x-0 z-40 px-3',
        aboveTabBar ? 'bottom-[calc(max(env(safe-area-inset-bottom),12px)+5rem)]' : 'bottom-[max(env(safe-area-inset-bottom),12px)]',
      )}
    >
      <div role="status" className="glass-strong mx-auto flex max-w-xl items-center gap-3 rounded-[20px] py-2.5 pr-2 pl-3.5" data-testid="update-prompt">
        <IconSparkle className="size-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t('Có phiên bản mới')}</div>
          <div className="truncate text-xs text-muted">
            {stalled ? t('Chưa cài được — đóng hẳn app rồi mở lại') : latest ? t('Bản {v}', { v: releaseShort(latest) }) : t('Bấm để cài, mất vài giây')}
          </div>
        </div>
        {!stalled && (
          <Button variant="primary" size="sm" onClick={() => startUpdate(keepUnlocked)}>
            {t('Cập nhật ngay')}
          </Button>
        )}
        <button aria-label={t('Để sau')} onClick={dismissUpdate} className="grid size-9 shrink-0 place-items-center rounded-full text-muted active:bg-white/5">
          <IconClose className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** Full screen while the new build installs (after he tapped "Cập nhật ngay"), then the app reloads. */
export function UpdatingScreen() {
  const { latest } = useSwUpdate();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="fixed inset-0 grid place-items-center px-6 text-center" role="status" aria-label={t('Đang cập nhật')}>
      <div className="flex flex-col items-center">
        <img src="/icons/favicon.svg" alt="" className="mb-4 size-16 rounded-[18px]" />
        <div className="text-xl font-bold tracking-tight">{t('Có phiên bản mới')}</div>
        <div className="tabular mt-1 text-sm text-muted">
          {releaseLabel(CURRENT_RELEASE)} → <b className="text-fg">{latest ? releaseLabel(latest) : '…'}</b>
        </div>
        <div className="mt-6 flex h-5 items-center gap-2 text-sm text-muted">
          <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" />
          {t('Đang cập nhật…')}
        </div>
        {slow && (
          <Button variant="primary" className="mt-6" onClick={() => location.reload()}>
            {t('Tải lại')}
          </Button>
        )}
      </div>
    </div>
  );
}
