import { useEffect, useState } from 'react';
import { applySwUpdate, CURRENT_RELEASE, dismissUpdate, releaseLabel, rememberUnlock, useSwUpdate } from '@/lib/sw-update';
import { Button, cx } from '@/ui/components';
import { IconSparkle } from '@/ui/icons';
import { t } from '@/i18n';

/** "Cập nhật ngay": `keepUnlocked` skips the PIN after the reload when he was already in the app. */
export function startUpdate(keepUnlocked: boolean): void {
  if (keepUnlocked) rememberUnlock();
  applySwUpdate();
}

/**
 * A newer build blocks the app until he taps "Cập nhật ngay" — it never installs on its own.
 * Not mounted in the workout flow (unsaved sets). Only if installing keeps failing can he go on with the old build.
 */
export function UpdatePrompt({ keepUnlocked }: { keepUnlocked: boolean }) {
  const { available, dismissed, applying, stalled, latest } = useSwUpdate();
  if (!available || dismissed || applying) return null;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-[var(--bg)] px-6 text-center" role="alertdialog" aria-label={t('Có phiên bản mới')} data-testid="update-prompt">
      <div className="flex flex-col items-center">
        <IconSparkle className="mb-4 size-12 text-accent" />
        <div className="text-xl font-bold tracking-tight">{t('Có phiên bản mới')}</div>
        <div className="tabular mt-1 text-sm text-muted">
          {releaseLabel(CURRENT_RELEASE)} → <b className="text-fg">{latest ? releaseLabel(latest) : '…'}</b>
        </div>
        <p className={cx('mt-4 text-sm', stalled ? 'text-warn' : 'text-muted')}>
          {stalled ? t('Chưa cài được — đóng hẳn app rồi mở lại') : t('Cần cập nhật để dùng tiếp, mất vài giây')}
        </p>
        <Button variant="primary" size="lg" className="mt-6" onClick={() => startUpdate(keepUnlocked)}>
          {t('Cập nhật ngay')}
        </Button>
        {stalled && (
          <Button variant="ghost" className="mt-2" onClick={dismissUpdate}>
            {t('Dùng tạm bản cũ')}
          </Button>
        )}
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
