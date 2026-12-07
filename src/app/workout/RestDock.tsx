import { useEffect, useRef, useState } from 'react';
import { t } from '@/i18n';
import { beep, notifyLocal, useNow } from '@/lib/hooks';
import { Button, Ring } from '@/ui/components';
import { IconEdit } from '@/ui/icons';

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Rest timer docked at the bottom (§19.3, Q5): the next set stays visible and editable above it.
 * Tap the ring for the full-screen view. Counts to a timestamp, so it stays right after the screen
 * locks; at zero: sound + vibration + notification, then it closes itself.
 */
export function RestDock({
  endsAt,
  totalMs,
  next,
  onAdjust,
  onSkip,
  justDone,
  onEdit,
}: {
  endsAt: number;
  totalMs: number;
  next: string;
  /** the set just logged, e.g. "32×10" — a typo is usually noticed right here */
  justDone: string;
  onEdit: () => void;
  /** ±15 s */
  onAdjust: (deltaMs: number) => void;
  onSkip: () => void;
}) {
  const now = useNow(250);
  const left = Math.max(0, endsAt - now);
  const fired = useRef(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (left === 0 && !fired.current) {
      fired.current = true;
      beep();
      void notifyLocal(t('Hết giờ nghỉ'), next);
      onSkip();
    }
  }, [left, next, onSkip]);

  const controls = (size: 'md' | 'lg') => (
    <div className="grid grid-cols-3 gap-2">
      <Button size={size} onClick={() => onAdjust(-15_000)}>−15s</Button>
      <Button size={size} onClick={() => onAdjust(15_000)}>+15s</Button>
      <Button size={size} variant="primary" onClick={onSkip}>{t('Bỏ qua')}</Button>
    </div>
  );

  if (full) {
    return (
      <div className="anim-fade fixed inset-0 z-40 flex flex-col items-center justify-center bg-[rgba(13,19,34,0.9)] p-6 backdrop-blur-2xl" role="timer" aria-label={t('Đồng hồ nghỉ')}>
        <button type="button" aria-label={t('Thu nhỏ đồng hồ')} onClick={() => setFull(false)} className="mb-6">
          <Ring value={left} max={totalMs} size={260} stroke={10}>
            <span className="text-center">
              <span className="block text-xs font-semibold tracking-[0.3em] text-muted uppercase">{t('Nghỉ')}</span>
              <span className="num block text-[88px] leading-none">{fmt(left)}</span>
            </span>
          </Ring>
        </button>
        <div className="glass-subtle mb-8 max-w-xs rounded-full px-4 py-2 text-center text-sm text-muted">{t('Tiếp theo: {next}', { next })}</div>
        <div className="w-full max-w-xs">{controls('lg')}</div>
      </div>
    );
  }

  return (
    <div className="anim-sheet fixed inset-x-0 bottom-0 z-40 px-2" role="timer" aria-label={t('Đồng hồ nghỉ')}>
      <div className="glass-strong mx-auto max-w-xl rounded-t-[28px] border-b-0 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] shadow-[0_-8px_30px_rgba(0,0,0,0.35)]">
        <div className="mb-3 flex items-center gap-4">
          <button type="button" aria-label={t('Phóng to đồng hồ')} onClick={() => setFull(true)}>
            <Ring value={left} max={totalMs} size={88} stroke={7}>
              <span className="num text-[28px] leading-none">{fmt(left)}</span>
            </Ring>
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold tracking-[0.12em] text-muted uppercase">{t('Nghỉ')}</div>
            <div className="mt-0.5 line-clamp-2 text-sm font-medium">{t('Tiếp theo: {next}', { next })}</div>
            <button type="button" onClick={onEdit} className="tabular mt-1 flex items-center gap-1.5 text-sm font-semibold text-accent">
              <IconEdit className="size-4" />
              {t('Sửa hiệp vừa rồi · {set}', { set: justDone })}
            </button>
          </div>
        </div>
        {controls('md')}
      </div>
    </div>
  );
}
