import { useState } from 'react';
import { createProvisionalExercise, substituteItem } from '@/data/api';
import { withSetCount } from '@/engine/session-flow';
import { suggestSubstitutes } from '@/engine/substitutions';
import { type ExerciseRow, type SessionItemRow, SUBSTITUTION_LABEL, type SubstitutionReason } from '@/engine/types';
import { t } from '@/i18n';
import { Banner, Button, Chip, Field, Input, Sheet } from '@/ui/components';
import { ExercisePicker, type PickResult } from './ExercisePicker';

/** ⑤ Swap an exercise when the machine is missing / busy — the user types what they will do instead (§6.2). */
export function SubstituteSheet({
  open,
  onClose,
  item,
  original,
  library,
  bySlug,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  item: SessionItemRow;
  original: ExerciseRow;
  library: ExerciseRow[];
  bySlug: Map<string, ExerciseRow>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState<SubstitutionReason>('unavailable');
  const [pick, setPick] = useState<PickResult | null>(null);
  const [note, setNote] = useState('');
  const [markUnavailable, setMarkUnavailable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unit, setUnit] = useState(item.target.unit);
  const [sets, setSets] = useState(item.target.sets);
  const [repMin, setRepMin] = useState(item.target.rep_min);
  const [repMax, setRepMax] = useState(item.target.rep_max);

  function choose(p: PickResult | null) {
    setPick(p);
    const u = p && 'exercise' in p ? (p.exercise.is_time_based ? 'seconds' : 'reps') : item.target.unit;
    if (u === unit) return;
    // reps ↔ seconds: the old range means nothing, start from the usual one
    const [min, max] = u === item.target.unit ? [item.target.rep_min, item.target.rep_max] : u === 'seconds' ? [30, 45] : [10, 12];
    setUnit(u);
    setRepMin(min);
    setRepMax(max);
  }

  const quick = suggestSubstitutes(original, item.target.alternatives, library, 4);

  async function submit() {
    if (!pick) return setError(t('Gõ hoặc chọn bài sẽ tập thay'));
    if (sets < 1 || repMin < 1 || repMax < repMin) return setError(t('Số hiệp và khoảng lần chưa hợp lệ'));
    const t0 = item.target;
    const changed = sets !== t0.sets || repMin !== t0.rep_min || repMax !== t0.rep_max || unit !== t0.unit;
    setBusy(true);
    setError(null);
    try {
      const ex = 'exercise' in pick ? pick.exercise : await createProvisionalExercise(pick.newName, original, item.session_id);
      await substituteItem({
        item,
        newExerciseId: ex.id,
        reason,
        note: note.trim() || null,
        markUnavailable: reason === 'unavailable' && markUnavailable,
        target: changed ? { ...withSetCount(t0, sets), rep_min: repMin, rep_max: repMax, unit, warmup_sets: unit === 'seconds' ? [] : t0.warmup_sets } : undefined,
      });
      onDone();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={t('Đổi “{name}”', { name: original.name })}>
      <div className="mb-3">
        <span className="mb-1 block text-sm font-medium text-muted">{t('Lý do')}</span>
        <div className="flex flex-wrap gap-2">
          {(['unavailable', 'busy', 'pain'] as const).map((r) => (
            <Chip key={r} active={reason === r} onClick={() => setReason(r)}>
              {SUBSTITUTION_LABEL[r]}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mb-3">
        <ExercisePicker library={library} exclude={original} quick={quick} value={pick} onChange={choose} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label={t('Số hiệp')}>
          <Input inputMode="numeric" value={sets || ''} onChange={(e) => setSets(Number(e.target.value) || 0)} />
        </Field>
        <Field label={unit === 'seconds' ? t('Giây từ') : t('Lần từ')}>
          <Input inputMode="numeric" value={repMin || ''} onChange={(e) => setRepMin(Number(e.target.value) || 0)} />
        </Field>
        <Field label={t('đến')}>
          <Input inputMode="numeric" value={repMax || ''} onChange={(e) => setRepMax(Number(e.target.value) || 0)} />
        </Field>
      </div>
      <Field label={t('Ghi chú (tuỳ chọn)')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('vd. máy hỏng, đổi sang tạ đơn')} />
      </Field>
      {reason === 'unavailable' && (
        <label className="mb-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={markUnavailable} onChange={(e) => setMarkUnavailable(e.target.checked)} className="size-5 accent-[var(--accent)]" />
          {t('Phòng tập không có máy này — Claude sẽ không chọn lại')}
        </label>
      )}
      <p className="mb-3 text-xs text-muted">
        {t('Kg lấy theo lần gần nhất tập chính bài thay thế (không quy đổi giữa các máy); chưa tập lần nào thì tự nhập.')}
        {bySlug.size === 0 && ''}
      </p>
      {error && <Banner tone="bad">{error}</Banner>}
      <Button variant="primary" size="lg" block disabled={busy} onClick={() => void submit()}>
        {busy ? t('Đang đổi…') : t('Đổi & tập')}
      </Button>
    </Sheet>
  );
}
