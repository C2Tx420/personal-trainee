import { useState } from 'react';
import { type SetInput } from '@/data/api';
import { suspiciousSet } from '@/engine/analytics';
import { harder, sameLoad } from '@/engine/load';
import { formatSet, kgDeviates } from '@/engine/progression';
import { isLbStack, kgToLb, pinsAround, stackStep } from '@/engine/stack';
import { type ExerciseRow, type Feel, FEEL_LABEL, KG_CHANGE_LABEL, type KgChangeReason, type SessionItemRow, type SetRow } from '@/engine/types';
import { type PlannedSet, setLabel } from '@/engine/warmup';
import { t } from '@/i18n';
import { Button, Chip, cx, Input, Stepper, StickyFooter } from '@/ui/components';
import { IconEdit, IconNote } from '@/ui/icons';
import { fmtKg } from '../shared';

/**
 * The set being performed: kg/reps (−/+ buttons), effort, note, and — when kg differs from
 * the target — a row of reason chips (④ §6.2). Also used to edit a logged set.
 * lb-stack machines step pin to pin and get one-tap pin chips; `lastSet` is the same set last session.
 */
export function SetCard({
  item,
  exercise,
  planned,
  workingTotal,
  initialKg,
  initialReason = null,
  existing,
  lastSet,
  history = [],
  onSave,
  saveLabel,
  sticky,
  saveHidden,
}: {
  item: SessionItemRow;
  exercise: ExerciseRow;
  planned: PlannedSet;
  workingTotal: number;
  initialKg: number | null;
  /** kg change reason carried over from the previous set (when the kg is carried over too) */
  initialReason?: KgChangeReason | null;
  existing?: SetRow;
  lastSet?: SetRow | null;
  /** earlier working sets of this exercise (other sessions) — for the typo guard */
  history?: SetRow[];
  onSave: (s: SetInput) => Promise<void> | void;
  /** fixed label (editing a logged set); default "Xong hiệp · 40×12" */
  saveLabel?: string;
  /** the save button sticks to the bottom of the screen (workout flow) */
  sticky?: boolean;
  /** hide the save button (rest dock is showing) */
  saveHidden?: boolean;
}) {
  const timeBased = item.target.unit === 'seconds';
  const [kg, setKg] = useState<number | null>(existing?.weight_kg ?? initialKg);
  const [reps, setReps] = useState<number | null>(existing ? (timeBased ? existing.seconds : existing.reps) : planned.repMax);
  const [feel, setFeel] = useState<Feel | null>(existing?.feel ?? null);
  const [note, setNote] = useState(existing?.note ?? '');
  const [showNote, setShowNote] = useState(!!existing?.note);
  const [reason, setReason] = useState<KgChangeReason | null>(existing?.kg_change_reason ?? initialReason);
  const [reasonNote, setReasonNote] = useState(existing?.kg_change_note ?? '');
  // a reason carried over (or already logged) shows as one line; tap to change it
  const [reasonOpen, setReasonOpen] = useState(!(existing?.kg_change_reason ?? initialReason));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // typo guard: ask once per value ("Đúng rồi — lưu"), never block
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const deviates = !timeBased && planned.setType === 'working' && kgDeviates(planned.targetKg, kg);
  const belowReps = !timeBased && reps !== null && reps < planned.repMin;
  const lb = !timeBased && isLbStack(exercise.load_step_kg);
  const beatsLast =
    !!lastSet && !timeBased && kg !== null && reps !== null && lastSet.weight_kg !== null && lastSet.reps !== null &&
    (harder(kg, lastSet.weight_kg, !!exercise.is_assisted) || (sameLoad(kg, lastSet.weight_kg) && reps > lastSet.reps));

  const suspicious =
    planned.setType === 'working' && !timeBased
      ? suspiciousSet({ kg, reps }, history, { repMax: planned.repMax, loadStepKg: exercise.load_step_kg })
      : null;
  const valueKey = `${kg}|${reps}`;
  const askFirst = !!suspicious && confirmed !== valueKey;

  async function save(force = false) {
    if (askFirst && !force) {
      setConfirmed(null);
      setError(null);
      setAsking(true);
      return;
    }
    setAsking(false);
    setBusy(true);
    setError(null);
    try {
      await onSave({
        id: existing?.id,
        session_id: item.session_id,
        session_item_id: item.id,
        exercise_id: existing?.exercise_id ?? item.exercise_id,
        set_type: planned.setType,
        set_index: planned.index,
        target_kg: planned.targetKg,
        target_rep_min: planned.repMin,
        target_rep_max: planned.repMax,
        reps: timeBased ? null : reps,
        seconds: timeBased ? reps : null,
        weight_kg: timeBased ? null : kg,
        kg_change_reason: deviates ? (reason ?? 'other') : null,
        kg_change_note: deviates ? reasonNote.trim() || null : null,
        feel,
        note: note.trim() || null,
        completed: true,
        completed_at: existing?.completed_at,
      });
    } catch (e) {
      setError(t('Chưa lưu được — {error}. Số đã nhập vẫn giữ, bấm lại để thử.', { error: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  const preview = timeBased ? `${reps ?? '?'}s` : formatSet({ weight_kg: kg, reps, seconds: null });
  const label = saveLabel ?? `${planned.setType === 'warmup' ? t('Xong làm nóng') : t('Xong hiệp')} · ${preview}`;
  const saveButton = (
    <Button variant="primary" size="xl" block className={cx(!sticky && 'mt-4')} disabled={busy} onClick={() => void save()}>
      {busy ? t('Đang lưu…') : label}
    </Button>
  );

  return (
    <div className={cx('glass rounded-card p-4', planned.setType === 'working' && 'border-accent/45')}>
      <div className="mb-3 flex items-baseline justify-between">
        <div className={cx('text-lg font-bold tracking-tight', planned.setType === 'warmup' ? 'text-muted' : 'text-accent')}>
          {setLabel(planned, workingTotal)}
        </div>
        <div className="tabular text-sm text-muted">
          {t('mục tiêu')} {planned.targetKg !== null && !timeBased ? `${fmtKg(planned.targetKg)}kg × ` : ''}
          {planned.repMin === planned.repMax ? planned.repMin : `${planned.repMin}–${planned.repMax}`}
          {timeBased ? ` ${t('giây')}` : ''}
        </div>
      </div>

      {lastSet && !existing && (
        <div className="tabular -mt-1 mb-3 flex items-center gap-2 text-sm" data-testid="last-set">
          <span className="min-w-0 flex-1 text-muted">
            {t('Lần trước:')} <b className="text-fg">{formatSet(lastSet)}</b>
            {lastSet.feel && ` · ${FEEL_LABEL[lastSet.feel].toLowerCase()}`}
            {beatsLast && <span className="ml-1 text-ok">{t('↑ hơn lần trước')}</span>}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (!timeBased) setKg(lastSet.weight_kg);
              setReps(timeBased ? lastSet.seconds : lastSet.reps);
            }}
          >
            {t('Lặp lại')}
          </Button>
        </div>
      )}

      <div className="grid gap-3">
        {!timeBased && (
          <Stepper
            label="kg"
            unit="kg"
            value={kg}
            onChange={setKg}
            step={exercise.load_step_kg || 2.5}
            onStep={lb ? (d) => setKg(stackStep(kg, d)) : undefined}
            allowEmpty
          />
        )}
        {exercise.is_assisted && !timeBased && (
          <div className="-mt-1 text-xs text-muted" data-testid="assisted-hint">{t('Máy trợ lực: kg là trợ lực — kg thấp hơn là nặng hơn')}</div>
        )}
        {lb && (
          <div data-testid="lb-pins">
            <div className="-mt-1 mb-1.5 text-xs text-muted">
              {t('Máy chia nấc lb')}{kg !== null && ` · ${fmtKg(kg)} kg ≈ ${kgToLb(kg)} lb`}
            </div>
            <div className="flex gap-1.5">
              {pinsAround(kg).map((p) => (
                <button
                  key={p.lb}
                  type="button"
                  onClick={() => setKg(p.kg)}
                  className={cx(
                    'tabular flex-1 rounded-ctl border py-1.5 text-center leading-tight',
                    kg === p.kg ? 'border-accent/60 bg-accent-soft text-accent' : 'border-white/10 bg-white/[0.04]',
                  )}
                >
                  <span className="block text-sm font-semibold">{p.lb} lb</span>
                  <span className="block text-[11px] text-muted">{p.kg} kg</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <Stepper label={timeBased ? t('giây') : t('lần')} unit={timeBased ? t('giây') : t('lần')} value={reps} onChange={setReps} step={timeBased ? 5 : 1} />
      </div>

      {deviates && reason && !reasonOpen && (
        <button
          type="button"
          aria-label={t('Đổi lý do')}
          onClick={() => setReasonOpen(true)}
          className="tabular mt-3 flex w-full items-center gap-2 rounded-ctl border border-warn/25 bg-warn-soft px-3 py-2 text-left text-sm text-warn"
          data-testid="kg-change"
        >
          <span className="min-w-0 flex-1 truncate">
            {fmtKg(planned.targetKg)} → {fmtKg(kg)}kg · <b>{KG_CHANGE_LABEL[reason]}</b>
            {reasonNote ? ` — ${reasonNote}` : ''}
          </span>
          <IconEdit className="size-4 shrink-0" />
        </button>
      )}
      {deviates && (!reason || reasonOpen) && (
        <div className="mt-3 rounded-ctl border border-warn/25 bg-warn-soft p-3" data-testid="kg-change">
          <div className="mb-2 text-sm font-semibold text-warn">
            {t('Mục tiêu {target}kg → thực tế {actual}kg · vì sao?', { target: fmtKg(planned.targetKg), actual: fmtKg(kg) })}
          </div>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(KG_CHANGE_LABEL) as KgChangeReason[]).map((r) => (
              <Chip key={r} tone="warn" active={reason === r} onClick={() => setReason(r)}>
                {KG_CHANGE_LABEL[r]}
              </Chip>
            ))}
          </div>
          {(reason === 'other' || reasonNote) && (
            <Input className="mt-2" placeholder={t('Ghi thêm…')} value={reasonNote} onChange={(e) => setReasonNote(e.target.value)} />
          )}
        </div>
      )}
      {belowReps && <p className="mt-2 text-sm text-warn">{t('Ít hơn {n} lần mục tiêu', { n: planned.repMin })}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(Object.keys(FEEL_LABEL) as Feel[]).map((f) => (
          <Chip key={f} active={feel === f} tone={f === 'hard' ? 'bad' : f === 'easy' ? 'ok' : 'accent'} onClick={() => setFeel(feel === f ? null : f)}>
            {FEEL_LABEL[f]}
          </Chip>
        ))}
        <button type="button" aria-label={t('Ghi chú hiệp')} onClick={() => setShowNote((v) => !v)} className="glass-subtle ml-auto grid size-10 place-items-center rounded-full">
          <IconNote className="size-[18px]" />
        </button>
      </div>
      {showNote && <Input className="mt-2" placeholder={t('Ghi chú hiệp (vd. đau vai trái)')} value={note} onChange={(e) => setNote(e.target.value)} />}
      {suspicious && asking && (
        <div className="mt-3 rounded-ctl border border-warn/25 bg-warn-soft p-3" data-testid="typo-guard">
          <div className="mb-2 text-sm font-semibold text-warn">{t('Kiểm tra lại: {msg}', { msg: suspicious })}</div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>{t('Sửa')}</Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setConfirmed(valueKey);
                void save(true);
              }}
            >
              {t('Đúng rồi — lưu')}
            </Button>
          </div>
        </div>
      )}
      {error && <p className="mt-2 rounded-ctl border border-bad/25 bg-bad-soft p-2.5 text-sm text-bad">{error}</p>}
      {!sticky && saveButton}
      {sticky && !saveHidden && <StickyFooter spacer={false}>{saveButton}</StickyFooter>}
    </div>
  );
}
