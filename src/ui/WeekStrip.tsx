import type { CSSProperties } from 'react';
import { formatVN } from '@/engine/dates';
import { SESSION_KIND_LABEL, type WeekDay, type WeekDayState } from '@/engine/schedule';
import { t } from '@/i18n';
import { cx } from './components';
import { IconCheck } from './icons';
import { KIND_COLOR } from './kind';

const WD = [t('T2'), t('T3'), t('T4'), t('T5'), t('T6'), t('T7'), t('CN')];
const STATE_LABEL: Record<WeekDayState, string> = {
  done: t('đã tập'),
  in_progress: t('đang tập'),
  skipped: t('đã nghỉ'),
  missed: t('chưa ghi'),
  planned: t('theo lịch'),
  rest: t('ngày nghỉ'),
};

/** Mon–Sun row: one dot per day in the session kind's color (filled ✓ = done, ring = planned). Data: `weekStrip()`. */
export function WeekStrip({ days, onPick }: { days: WeekDay[]; onPick?: (d: WeekDay) => void }) {
  return (
    <div className="mb-3 grid grid-cols-7 gap-1" role="list" aria-label={t('Lịch tuần')}>
      {days.map((d, i) => {
        const k = (d.kind ? { '--k': KIND_COLOR[d.kind] } : undefined) as CSSProperties | undefined;
        const label = `${WD[i]} ${formatVN(d.date)}: ${d.kind ? `${SESSION_KIND_LABEL[d.kind]} · ` : ''}${STATE_LABEL[d.state]}`;
        const Tag = onPick ? 'button' : 'div';
        return (
          <Tag
            key={d.date}
            role="listitem"
            aria-label={label}
            aria-current={d.isToday ? 'date' : undefined}
            onClick={onPick ? () => onPick(d) : undefined}
            style={k}
            className={cx(
              'flex flex-col items-center gap-1.5 rounded-[14px] pt-2 pb-2 text-[11.5px] font-semibold',
              d.isToday ? 'bg-card-2 text-fg ring-1 ring-line ring-inset' : 'text-muted',
              onPick && 'active:bg-white/[0.06]',
            )}
          >
            {WD[i]}
            <Dot state={d.state} />
            <span className={cx('h-2.5 text-[9px] leading-none font-bold text-muted', !d.extra && 'invisible')}>+{d.extra}</span>
          </Tag>
        );
      })}
    </div>
  );
}

function Dot({ state }: { state: WeekDayState }) {
  const base = 'grid size-[22px] place-items-center rounded-full';
  switch (state) {
    case 'done':
      return (
        <span className={cx(base, 'bg-[var(--k)] text-[#0b1020]')}>
          <IconCheck className="size-3.5" strokeWidth={3} />
        </span>
      );
    case 'in_progress':
      return (
        <span className={cx(base, 'shadow-[inset_0_0_0_2px_var(--k)]')}>
          <span className="size-2 animate-pulse rounded-full bg-[var(--k)]" />
        </span>
      );
    case 'planned':
      return <span className={cx(base, 'shadow-[inset_0_0_0_2px_var(--k)]')} />;
    case 'missed':
      return <span className={cx(base, 'opacity-45 shadow-[inset_0_0_0_2px_var(--k)]')} />;
    case 'skipped':
      return <span className={cx(base, 'text-xs text-muted shadow-[inset_0_0_0_2px_var(--border)]')}>–</span>;
    case 'rest':
      return (
        <span className="grid size-[22px] place-items-center">
          <span className="size-1.5 rounded-full bg-line" />
        </span>
      );
  }
}
