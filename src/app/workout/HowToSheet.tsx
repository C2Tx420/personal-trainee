import type { ExerciseRow, SessionItemRow } from '@/engine/types';
import { SUBSTITUTION_LABEL } from '@/engine/types';
import { t } from '@/i18n';
import { ExerciseImg, Sheet } from '@/ui/components';
import { itemSummary } from '../shared';

/** "Cách tập": big picture, technique cues, common mistakes and the full coach note. */
export function HowToSheet({
  open,
  onClose,
  exercise,
  item,
  plannedName,
}: {
  open: boolean;
  onClose: () => void;
  exercise: ExerciseRow;
  item: SessionItemRow;
  plannedName?: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={exercise.name}>
      <ExerciseImg svg={exercise.illustration_svg} name={exercise.name} className="mb-3" />
      <p className="tabular mb-3 text-sm text-muted">{itemSummary(item.target)}</p>
      {item.substitution_reason && (
        <p className="mb-3 text-sm text-info">
          {t('Thay cho {name}', { name: plannedName ?? '' })} · {SUBSTITUTION_LABEL[item.substitution_reason]}
          {item.substitution_note ? ` — ${item.substitution_note}` : ''}
        </p>
      )}
      {item.target.coach_note && <p className="rounded-ctl mb-3 bg-info-soft px-3 py-2 text-sm text-info">Coach: “{item.target.coach_note}”</p>}
      {exercise.cues.length > 0 && (
        <>
          <h3 className="mb-1 font-semibold">{t('Điểm kỹ thuật')}</h3>
          <ul className="mb-3 list-disc pl-5 text-sm">{exercise.cues.map((c) => <li key={c}>{c}</li>)}</ul>
        </>
      )}
      {exercise.common_mistakes.length > 0 && (
        <>
          <h3 className="mb-1 font-semibold">{t('Lỗi hay gặp')}</h3>
          <ul className="mb-3 list-disc pl-5 text-sm text-muted">{exercise.common_mistakes.map((c) => <li key={c}>{c}</li>)}</ul>
        </>
      )}
    </Sheet>
  );
}
