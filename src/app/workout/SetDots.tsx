import type { CSSProperties } from 'react';
import type { PendingSet } from '@/engine/session-flow';
import { formatSet } from '@/engine/progression';
import type { SetRow } from '@/engine/types';
import { type PlannedSet, setLabel } from '@/engine/warmup';
import { t } from '@/i18n';
import { cx } from '@/ui/components';
import { IconCheck } from '@/ui/icons';

/**
 * One dot per planned set (warm-ups smaller): filled = done (tap to edit), ring = current,
 * red = not saved (tap to retry), 🏆 = personal record.
 */
export function SetDots({
  planned,
  done,
  current,
  pendingState,
  recordIds,
  color,
  onTap,
}: {
  planned: PlannedSet[];
  /** done sets of this exercise, pending ones included */
  done: SetRow[];
  current: PlannedSet | null;
  pendingState: (s: SetRow) => PendingSet['state'] | null;
  recordIds: Set<string>;
  color: string;
  onTap: (s: SetRow) => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" aria-label={t('Các hiệp của bài')} style={{ '--k': color } as CSSProperties}>
      {planned.map((p) => {
        const s = done.find((x) => x.set_type === p.setType && x.set_index === p.index);
        const state = s ? pendingState(s) : null;
        const isCurrent = !s && current?.setType === p.setType && current.index === p.index;
        const size = p.setType === 'warmup' ? 'size-6' : 'size-8';
        const label = `${setLabel(p)}${s ? `: ${formatSet(s)}` : ''}${state === 'failed' ? ` · ${t('chưa lưu')}` : ''}`;
        if (!s) {
          return (
            <span
              key={`${p.setType}${p.index}`}
              aria-label={label}
              aria-current={isCurrent ? 'step' : undefined}
              className={cx('rounded-full', size, isCurrent ? 'shadow-[inset_0_0_0_2.5px_var(--accent)]' : 'shadow-[inset_0_0_0_2px_var(--border)]')}
            />
          );
        }
        return (
          <button
            key={`${p.setType}${p.index}`}
            type="button"
            aria-label={label}
            onClick={() => onTap(s)}
            className={cx(
              'relative grid place-items-center rounded-full text-[#0b1020]',
              size,
              state === 'failed' ? 'bg-bad' : 'bg-[var(--k)]',
              state === 'saving' && 'animate-pulse',
              p.setType === 'warmup' && state !== 'failed' && 'opacity-70',
            )}
          >
            {state === 'failed' ? <span className="text-sm font-black">!</span> : <IconCheck className={p.setType === 'warmup' ? 'size-3.5' : 'size-4'} strokeWidth={3} />}
            {recordIds.has(s.id) && <span className="absolute -top-2 -right-1.5 text-xs" aria-label={t('kỷ lục')}>🏆</span>}
          </button>
        );
      })}
    </div>
  );
}
