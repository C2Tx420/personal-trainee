import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { addExtraItem, createProvisionalExercise, finishSession, saveSet, type SetInput, updateItem } from '@/data/api';
import { qk, useActivePlan, useExerciseHistory, useExerciseMaps, useInvalidate, useReviews, useSessionDetail, useWeights } from '@/data/queries';
import { formatNumberVN } from '@/engine/math';
import { formatSet, lastPerformance, prefillKg, progressionHint } from '@/engine/progression';
import { personalRecords } from '@/engine/progress';
import { reflectionLocked, reviewedWeeks } from '@/engine/reflection';
import { type FlowItem, type FlowStep, flowProgress, itemBadge, itemsToMarkDone, markPending, nextStep, orderedItems, type PendingSet, plannedFor, remainingSets, setKey, upsertPending, withoutPlannedKg, withPending, withSetCount } from '@/engine/session-flow';
import { SESSION_KIND_LABEL } from '@/engine/schedule';
import type { TemplateWarmup } from '@/engine/plan-schema';
import { FEEL_LABEL, KG_CHANGE_LABEL, SUBSTITUTION_LABEL, type ExerciseRow, type SessionItemRow, type SetRow } from '@/engine/types';
import { setLabel } from '@/engine/warmup';
import { DEFAULT_BODY_WEIGHT_KG } from '@/engine/weight';
import { estimateSessionKcal, sessionSummary } from '@/engine/workout-summary';
import { formatVN } from '@/engine/dates';
import { t } from '@/i18n';
import { useNow, useWakeLock } from '@/lib/hooks';
import { ActionSheet, Badge, Banner, Button, Card, Chip, cx, ErrorBox, ExerciseImg, GLASS_HEADER, Hero, IconButton, Input, Sheet, Spinner, Stat, StickyFooter, TextArea } from '@/ui/components';
import { IconBack, IconCheck, IconClock, IconClose, IconInfo, IconList, IconMinus, IconMore, IconPlus, IconSwap, IconTrash } from '@/ui/icons';
import { KIND_COLOR } from '@/ui/kind';
import { fmtKg, itemSummary } from '../shared';
import { REFLECTION_PLACEHOLDER } from '../training/ReflectionCard';
import { ExercisePicker, type PickResult } from './ExercisePicker';
import { RecordsCard } from './RecordsCard';
import { TrendCard } from './TrendCard';
import { HowToSheet } from './HowToSheet';
import { RestDock } from './RestDock';
import { SetCard } from './SetCard';
import { SetDots } from './SetDots';
import { SubstituteSheet } from './SubstituteSheet';
import { WarmupStep } from './WarmupStep';

// `value` is saved as skip_reason and stays Vietnamese for the coach
const SKIP_REASONS: { value: string; label: string }[] = [
  { value: 'Hết giờ', label: t('Hết giờ') }, // i18n-ignore: stored value
  { value: 'Máy bận lâu', label: t('Máy bận lâu') }, // i18n-ignore: stored value
  { value: 'Đau / mỏi', label: t('Đau / mỏi') }, // i18n-ignore: stored value
  { value: 'Không muốn tập', label: t('Không muốn tập') }, // i18n-ignore: stored value
];

/**
 * ▶ Step-by-step workout flow (§6.2, plan 1.1.0 §19.3). State is recomputed from the DB, with sets
 * still being saved laid over it (optimistic save, RAM only).
 */
export function WorkoutFlowPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const detail = useSessionDetail(id);
  const ex = useExerciseMaps();
  const plan = useActivePlan();
  const weights = useWeights();
  const reviews = useReviews();
  const items = useMemo(() => (detail.data?.items ?? []).map(withoutPlannedKg), [detail.data]);
  const dbSets = useMemo(() => detail.data?.sets ?? [], [detail.data]);
  const [pending, setPending] = useState<PendingSet[]>([]);
  const sets = useMemo(() => withPending(dbSets, pending), [dbSets, pending]);
  const exIds = useMemo(() => [...new Set(items.map((i) => i.exercise_id))].sort(), [items]);
  const history = useExerciseHistory(exIds);
  const now = useNow(1000);

  const [focusId, setFocusId] = useState<string | null>(null);
  const [restDismissed, setRestDismissed] = useState<string | null>(null);
  const [restExtra, setRestExtra] = useState(0);
  const [subItem, setSubItem] = useState<SessionItemRow | null>(null);
  const [skipItem, setSkipItem] = useState<SessionItemRow | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [editSet, setEditSet] = useState<SetRow | null>(null);
  const [overview, setOverview] = useState(false);
  const [menu, setMenu] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addPick, setAddPick] = useState<PickResult | null>(null);
  const [forceSummary, setForceSummary] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [reflection, setReflection] = useState('');
  const [error, setError] = useState<unknown>(null);

  const session = detail.data?.session;
  useWakeLock(session?.status === 'in_progress');

  const refresh = useCallback(() => invalidate(qk.session(id), qk.training, qk.inProgress, qk.exercises, qk.history(exIds)), [invalidate, id, exIds]);

  /** earlier sets of an exercise in other sessions (typo guard) */
  const pastSets = useCallback(
    (exerciseId: string) => (history.data ?? []).filter((h) => h.sessionId !== id).flatMap((h) => h.sets.filter((s) => s.exercise_id === exerciseId)),
    [history.data, id],
  );
  const lastFor = useCallback(
    (exerciseId: string) =>
      lastPerformance(
        (history.data ?? [])
          .filter((h) => h.sessionId !== id)
          .map((h) => ({ date: h.date, sets: h.sets.filter((s) => s.exercise_id === exerciseId) })),
      ),
    [history.data, id],
  );

  // 🏆 against every earlier session of these exercises
  const records = useMemo(() => {
    const previous = (history.data ?? []).filter((h) => h.sessionId !== id).flatMap((h) => h.sets);
    return personalRecords(sets, previous, (exId) => ex.byId.get(exId)?.canonical_exercise_id ?? exId, (exId) => !!ex.byId.get(exId)?.is_assisted);
  }, [history.data, id, sets, ex.byId]);
  const recordSetIds = new Set(records.map((r) => r.setId));

  const flowItems: FlowItem[] = useMemo(
    () =>
      items.map((item) => ({
        item,
        loadStepKg: ex.byId.get(item.exercise_id)?.load_step_kg ?? 2.5,
        assisted: !!ex.byId.get(item.exercise_id)?.is_assisted,
        fallbackWorkingKg: lastFor(item.exercise_id)?.sets.at(-1)?.weight_kg ?? null,
      })),
    [items, ex.byId, lastFor],
  );

  // Every set of the exercise is done → mark it done
  useEffect(() => {
    // saved sets only: a set that fails to save must not close its exercise
    const ids = itemsToMarkDone(flowItems, dbSets);
    if (ids.length === 0) return;
    void Promise.all(ids.map((i) => updateItem(i, { status: 'done', finished_at: new Date().toISOString() }))).then(refresh);
    if (focusId && ids.includes(focusId)) setFocusId(null);
  }, [flowItems, dbSets, refresh, focusId]);

  // Finished / not in progress → its detail page (in an effect: navigating during render loops while the route chunk loads)
  const ended = !!session && session.status !== 'in_progress';
  useEffect(() => {
    if (ended) nav(`/training/session/${id}`, { replace: true });
  }, [ended, id, nav]);

  if (detail.isLoading || ex.loading) return <Spinner label={t('Đang mở buổi tập…')} />;
  if (detail.error || !session) return <div className="p-4"><ErrorBox error={detail.error ?? t('Không tìm thấy buổi tập')} /></div>;
  if (ended) return <Spinner label={t('Đang mở buổi đã lưu…')} />;

  // ── current step (may be overridden by "jump to exercise")
  let step: FlowStep = forceSummary ? { type: 'summary' } : nextStep(session, flowItems, sets);
  const ordered = orderedItems(flowItems).filter((f) => f.item.status !== 'skipped');
  if (!forceSummary && focusId && step.type !== 'warmup') {
    const fi = ordered.find((f) => f.item.id === focusId);
    const rem = fi ? remainingSets(fi, sets) : [];
    if (fi && fi.item.status !== 'done' && rem.length) {
      step = { type: 'set', item: fi.item, planned: rem[0], order: ordered.indexOf(fi) + 1, total: ordered.length, workingTotal: fi.item.target.sets };
    }
  }

  const progress = flowProgress(flowItems, sets);
  const snapshot = session.template_snapshot as { name?: string; warmup?: TemplateWarmup } | null;

  // ── rest timer: counted from the most recently completed set
  const lastDone = [...sets].filter((s) => s.completed && s.completed_at).sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : -1))[0];
  const lastItem = lastDone ? items.find((i) => i.id === lastDone.session_item_id) : undefined;
  const restSec = lastItem ? (lastDone.set_type === 'warmup' ? Math.min(60, lastItem.target.rest_sec_min) : lastItem.target.rest_sec_min) : 0;
  const restEndsAt = lastDone ? new Date(lastDone.completed_at!).getTime() + restSec * 1000 + restExtra : 0;
  const showRest = !!lastDone && restDismissed !== lastDone.id && now < restEndsAt && step.type === 'set';
  const pendingOf = (row: SetRow) => pending.find((p) => setKey(p.set) === setKey(row))?.state ?? null;
  const failed = pending.filter((p) => p.state === 'failed');
  const kindColor = KIND_COLOR[session.kind];

  /** Save in the background; the set counts as done right away and the rest timer starts now. */
  async function persist(row: SetRow, startItem: boolean) {
    const key = setKey(row);
    try {
      await Promise.all([
        saveSet(row),
        startItem ? updateItem(row.session_item_id, { status: 'in_progress', started_at: new Date().toISOString() }) : null,
      ]);
      await refresh();
      setPending((p) => markPending(p, key, 'saved'));
    } catch {
      setPending((p) => markPending(p, key, 'failed'));
    }
  }

  function onSaveSet(s: SetInput, item: SessionItemRow) {
    const row: SetRow = { ...s, id: s.id ?? crypto.randomUUID(), completed_at: new Date().toISOString() };
    setPending((p) => upsertPending(p, { set: row, state: 'saving' }));
    setRestExtra(0);
    void persist(row, item.status === 'pending');
  }

  function retryFailed() {
    for (const f of failed) {
      setPending((p) => upsertPending(p, { set: f.set, state: 'saving' }));
      void persist(f.set, items.find((i) => i.id === f.set.session_item_id)?.status === 'pending');
    }
  }

  async function defer(item: SessionItemRow) {
    await updateItem(item.id, { deferred: true, status: sets.some((s) => s.session_item_id === item.id) ? 'in_progress' : 'pending' });
    if (focusId === item.id) setFocusId(null);
    await refresh();
  }

  /** Writes go to the stored target: `items` has the planned kg of a swapped exercise dropped. */
  const stored = (itemId: string) => detail.data!.items.find((i) => i.id === itemId)!;
  const workingDone = (itemId: string) => sets.filter((s) => s.session_item_id === itemId && s.completed && s.set_type === 'working').length;
  const canDropSet = (item: SessionItemRow) => item.target.sets - 1 >= Math.max(1, workingDone(item.id));

  async function changeSets(item: SessionItemRow, delta: 1 | -1) {
    if (delta < 0 && !canDropSet(item)) return;
    const reopen = delta > 0 && item.status === 'done';
    await updateItem(item.id, {
      target: withSetCount(stored(item.id).target, item.target.sets + delta),
      ...(reopen ? { status: 'in_progress' as const, finished_at: null } : {}),
    });
    if (reopen) {
      setFocusId(item.id);
      setForceSummary(false);
    }
    await refresh();
  }

  async function skip() {
    if (!skipItem) return;
    const hasSets = sets.some((s) => s.session_item_id === skipItem.id && s.completed);
    await updateItem(skipItem.id, { status: hasSets ? 'partial' : 'skipped', skip_reason: skipReason.trim() || null, finished_at: new Date().toISOString() });
    setSkipItem(null);
    setSkipReason('');
    if (focusId === skipItem.id) setFocusId(null);
    await refresh();
  }

  async function addItem() {
    if (!addPick) return;
    const exercise: ExerciseRow = 'exercise' in addPick ? addPick.exercise : await createProvisionalExercise(addPick.newName, null, session!.id);
    await addExtraItem(session!.id, exercise, Math.max(-1, ...items.map((i) => i.position)) + 1);
    setAddOpen(false);
    setAddPick(null);
    await refresh();
  }

  async function finish() {
    if (pending.length) return;
    setFinishing(true);
    try {
      const minutes = session!.started_at ? Math.round((Date.now() - new Date(session!.started_at).getTime()) / 60_000) : 60;
      const kcal = plan.data ? estimateSessionKcal({ ...session!, duration_min: minutes }, plan.data.content, weights.data?.at(-1)?.weight_kg ?? DEFAULT_BODY_WEIGHT_KG) : null;
      await finishSession(session!, kcal, reflection.trim() || null);
      await refresh();
      nav(`/training/session/${session!.id}`, { replace: true });
    } catch (e) {
      setError(e);
      setFinishing(false);
    }
  }

  // ── content per step
  let body: React.ReactNode;
  if (step.type === 'warmup') {
    body = (
      <WarmupStep
        sessionId={session.id}
        warmup={snapshot?.warmup ?? null}
        cardioExercise={snapshot?.warmup?.cardio ? ex.bySlug.get(snapshot.warmup.cardio.exercise) : undefined}
        onDone={() => void refresh()}
      />
    );
  } else if (step.type === 'summary') {
    const sum = sessionSummary(session, items, sets, ex.byId, weights.data?.at(-1)?.weight_kg ?? null);
    body = (
      <div>
        <Hero kind={session.kind} eyebrow={snapshot?.name ?? SESSION_KIND_LABEL[session.kind]} title={t('Tổng kết buổi')} meta={sum.durationMin ? t('{n} phút', { n: sum.durationMin }) : undefined}>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="num text-[28px] leading-none">{formatNumberVN(sum.volumeKg, 0)}</div>
              <div className="text-xs text-muted">{t('kg khối lượng')}</div>
            </div>
            <div>
              <div className="num text-[28px] leading-none">{sum.workingSetsDone}/{sum.workingSetsPlanned}</div>
              <div className="text-xs text-muted">{t('hiệp chính')}</div>
            </div>
            {/* a 0 here reads like a bad session — show the time instead */}
            <div>
              <div className="num text-[28px] leading-none">{records.length || (sum.durationMin ?? '—')}</div>
              <div className="text-xs text-muted">{records.length ? t('kỷ lục') : t('phút tập')}</div>
            </div>
          </div>
        </Hero>
        <RecordsCard records={records} byId={ex.byId} />
        <TrendCard items={items} sets={sets} byId={ex.byId} lastFor={(exId) => lastFor(exId)?.sets ?? null} />
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Stat label={t('Bài hoàn thành')} value={`${sum.itemsDone}/${sum.itemsTotal}`} sub={sum.itemsSkipped ? t('{n} bài bỏ', { n: sum.itemsSkipped }) : undefined} />
          <Stat
            label={t('Khởi động')}
            value={sum.warmupDone === null ? '—' : sum.warmupDone ? <IconCheck className="size-7 text-ok" strokeWidth={2.5} /> : <IconClose className="size-7 text-warn" strokeWidth={2.5} />}
            sub={sum.missingKgExercises.length ? t('{n} bài không có số kg', { n: sum.missingKgExercises.length }) : undefined}
          />
        </div>
        {(sum.itemsSubstituted.length > 0 || sum.kgChanges.length > 0) && (
          <details className="glass rounded-card mb-3 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">
              {t('Khác kế hoạch: {n} đổi bài · {m} hiệp đổi kg', { n: sum.itemsSubstituted.length, m: sum.kgChanges.reduce((a, k) => a + k.setIndexes.length, 0) })}
            </summary>
            {sum.itemsSubstituted.map((x, i) => (
              <div key={`s${i}`} className="mt-1">
                {x.planned} → <b>{x.done}</b> · {SUBSTITUTION_LABEL[x.reason]}
                {x.note && <span className="text-muted"> — {x.note}</span>}
              </div>
            ))}
            {sum.kgChanges.map((k, i) => (
              <div key={`k${i}`} className="tabular mt-1">
                {k.exercise} · {t('hiệp {n}: kế hoạch {kg}kg → thực tế', { n: k.setIndexes.join(', '), kg: fmtKg(k.targetKg) })} <b>{fmtKg(k.actualKg)}kg</b> ({KG_CHANGE_LABEL[k.reason]}
                {k.note ? `: ${k.note}` : ''})
              </div>
            ))}
          </details>
        )}
        {reviews.data && !reflectionLocked(session.session_date, reviewedWeeks(reviews.data)) && (
          <Card>
            <div className="mb-2 font-semibold">{t('Cảm nhận sau buổi')}</div>
            <TextArea aria-label={t('Cảm nhận sau buổi')} rows={3} maxLength={2000} placeholder={REFLECTION_PLACEHOLDER} value={reflection} onChange={(e) => setReflection(e.target.value)} />
            <p className="mt-1 text-xs text-muted">{t('Tuỳ chọn — ghi bù sau ở chi tiết buổi cũng được, đến khi tuần đó được review.')}</p>
          </Card>
        )}
        {error ? <ErrorBox error={error} /> : null}
        {forceSummary && (
          <Button variant="ghost" block onClick={() => setForceSummary(false)}>
            <IconBack className="size-4" />
            {t('Quay lại tập tiếp')}
          </Button>
        )}
        <StickyFooter>
          <Button variant="primary" size="xl" block disabled={finishing || pending.length > 0} onClick={() => void finish()}>
            {finishing ? t('Đang lưu…') : pending.length ? t('Còn {n} hiệp chưa lưu', { n: pending.length }) : t('Lưu & kết thúc')}
          </Button>
        </StickyFooter>
      </div>
    );
  } else {
    const item = step.item;
    const exercise = ex.byId.get(item.exercise_id);
    const planned = ex.byId.get(item.planned_exercise_id ?? '');
    const last = lastFor(item.exercise_id);
    const hint = progressionHint(item.target, last, exercise?.load_step_kg ?? 2.5, !!exercise?.is_assisted);
    const doneHere = sets.filter((s) => s.session_item_id === item.id && s.completed);
    // sets logged before a swap belong to the old machine: never carry their kg over
    const doneSameEx = doneHere.filter((s) => s.exercise_id === item.exercise_id);
    const fi = flowItems.find((f) => f.item.id === item.id)!;
    const allPlanned = plannedFor(fi);
    const lastSet =
      step.type === 'set' && step.planned.setType === 'working' && last
        ? (last.sets.find((s) => s.set_index === step.planned.index) ?? [...last.sets].sort((a, b) => a.set_index - b.set_index).at(-1) ?? null)
        : null;
    const nextPlanned = step.planned;
    const timeBasedItem = item.target.unit === 'seconds';
    body = (
      <div>
        <div className="mb-2 flex items-start gap-3">
          <button type="button" aria-label={t('Cách tập')} onClick={() => setHowTo(true)} className="w-20 shrink-0">
            <ExerciseImg svg={exercise?.illustration_svg} name={exercise?.name ?? ''} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1">
              <h2 className="min-w-0 flex-1 text-[22px] leading-tight font-bold tracking-tight">{exercise?.name}</h2>
              <IconButton label={t('Cách tập')} variant="ghost" onClick={() => setHowTo(true)} className="-mt-1 -mr-2">
                <IconInfo className="size-5" />
              </IconButton>
            </div>
            <p className="tabular text-[13px] text-muted">{itemSummary(item.target)} · {t('nghỉ {n}′', { n: Math.round(item.target.rest_sec_min / 60 * 10) / 10 })}</p>
            {exercise?.is_provisional && <Badge tone="info">{t('bài tạm')}</Badge>}
          </div>
        </div>
        {item.substitution_reason && (
          <p className="mb-1 text-sm text-info">
            {t('Thay cho {name}', { name: planned?.name ?? '' })} · {SUBSTITUTION_LABEL[item.substitution_reason]}
            {item.substitution_note ? ` — ${item.substitution_note}` : ''}
          </p>
        )}
        {last && (
          <p className="tabular mb-1 text-[13px] text-muted">
            {t('Lần trước {date}: {sets}', {
              date: formatVN(last.date),
              sets: last.sets.map((x) => `${formatSet(x)}${x.feel ? ` (${FEEL_LABEL[x.feel].toLowerCase()})` : ''}`).join(' · '),
            })}
          </p>
        )}
        {item.target.coach_note && (
          <button type="button" onClick={() => setHowTo(true)} className="mb-1 block w-full truncate text-left text-[13px] text-info">
            Coach: “{item.target.coach_note}”
          </button>
        )}
        {hint && <p className="mb-1 text-[13px] font-medium text-accent">{hint}</p>}
        {!last && !timeBasedItem && nextPlanned.targetKg === null && doneSameEx.length === 0 && (
          <p className="mb-1 text-[13px] text-info">{t('Lần đầu tập bài này: chọn mức nhẹ, làm thử hiệp đầu rồi chỉnh. Kg hôm nay thành mốc cho lần sau.')}</p>
        )}
        {exercise && !exercise.available_at_gym && !item.substitution_reason && (
          <Banner tone="warn">{t('Bài này đang đánh dấu “không có máy” — bấm ⇄ Đổi bài')}</Banner>
        )}

        <div className="mt-3">
          <SetDots
            planned={allPlanned}
            done={doneHere}
            current={nextPlanned}
            pendingState={pendingOf}
            recordIds={recordSetIds}
            color={kindColor}
            onTap={(x) => (pendingOf(x) === 'failed' ? retryFailed() : setEditSet(x))}
          />
          {exercise && (
            <SetCard
              key={`${item.id}-${nextPlanned.setType}-${nextPlanned.index}-${item.exercise_id}`}
              item={item}
              exercise={exercise}
              planned={nextPlanned}
              workingTotal={step.workingTotal}
              initialKg={prefillKg(nextPlanned, doneSameEx, last)}
              lastSet={lastSet}
              history={pastSets(item.exercise_id)}
              initialReason={
                nextPlanned.setType === 'working'
                  ? (doneSameEx.filter((x) => x.set_type === 'working').sort((a, b) => a.set_index - b.set_index).at(-1)?.kg_change_reason ?? null)
                  : null
              }
              sticky
              saveHidden={showRest}
              onSave={(x) => onSaveSet(x, item)}
            />
          )}
        </div>

        <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2">
          <Button size="sm" variant="ghost" onClick={() => setSubItem(item)}>
            <IconSwap className="size-4" />
            {t('Đổi bài')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void defer(item)}>
            <IconClock className="size-4" />
            {t('Để sau')}
          </Button>
          <IconButton label={t('Thêm thao tác')} onClick={() => setMenu(true)}>
            <IconMore className="size-5" />
          </IconButton>
        </div>
        {/* room for the pinned "Xong hiệp" button or the rest dock */}
        <div className={showRest ? 'h-48' : 'h-20'} aria-hidden />
      </div>
    );
  }

  const currentItem = step.type === 'set' ? step.item : null;
  const currentExercise = currentItem ? ex.byId.get(currentItem.exercise_id) : undefined;
  const editItem = editSet ? items.find((i) => i.id === editSet.session_item_id) : null;
  const editPlanned = editSet && editItem ? plannedFor(flowItems.find((f) => f.item.id === editItem.id)!).find((p) => p.setType === editSet.set_type && p.index === editSet.set_index) : null;
  const editExercise = editSet ? ex.byId.get(editSet.exercise_id) : undefined;
  const subOriginal = subItem ? ex.byId.get(subItem.exercise_id) : undefined;

  return (
    <div className="mx-auto min-h-dvh max-w-xl px-4 pb-6">
      <header className={cx(GLASS_HEADER, 'mb-3 px-4 pb-2.5')}>
        <div className="flex min-h-12 items-center gap-2">
          <IconButton label={t('Thoát (buổi vẫn được giữ)')} onClick={() => nav('/')} className="-ml-1">
            <IconClose className="size-4" />
          </IconButton>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-bold tracking-tight">{snapshot?.name ?? SESSION_KIND_LABEL[session.kind]}</div>
            <div className="text-xs text-muted">
              {step.type === 'set'
                ? t('Bài {n}/{total}', { n: step.order, total: step.total })
                : step.type === 'warmup'
                  ? t('Khởi động')
                  : t('Tổng kết')}{' '}
              · {t('{done}/{total} hiệp chính', { done: progress.done, total: progress.total })}
            </div>
          </div>
          <IconButton label={t('Danh sách bài')} onClick={() => setOverview(true)}>
            <IconList className="size-[18px]" />
          </IconButton>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`, background: kindColor }} />
        </div>
      </header>

      {failed.length > 0 && (
        <Banner tone="bad" onClick={retryFailed} action={<b>{t('Thử lại')}</b>}>
          {t('{n} hiệp chưa lưu được — số vẫn giữ', { n: failed.length })}
        </Banner>
      )}

      {body}

      {showRest && lastDone && step.type === 'set' && (
        <RestDock
          endsAt={restEndsAt}
          totalMs={restSec * 1000 + restExtra}
          next={`${ex.byId.get(step.item.exercise_id)?.name} · ${setLabel(step.planned, step.workingTotal)}`}
          onAdjust={(d) => setRestExtra((x) => x + d)}
          onSkip={() => setRestDismissed(lastDone.id)}
          justDone={formatSet(lastDone)}
          onEdit={() => setEditSet(lastDone)}
        />
      )}

      {currentItem && currentExercise && (
        <HowToSheet open={howTo} onClose={() => setHowTo(false)} exercise={currentExercise} item={currentItem} plannedName={ex.byId.get(currentItem.planned_exercise_id ?? '')?.name} />
      )}

      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        title={currentExercise?.name ?? t('Thêm thao tác')}
        actions={[
          { label: t('Danh sách bài'), icon: <IconList />, onClick: () => setOverview(true) },
          { label: t('Thêm bài ngoài kế hoạch'), icon: <IconPlus />, onClick: () => setAddOpen(true) },
          { label: t('Kết thúc buổi'), icon: <IconClock />, onClick: () => setForceSummary(true) },
          ...(currentItem
            ? [
                { label: t('Thêm 1 hiệp'), icon: <IconPlus />, disabled: currentItem.target.sets >= 10, onClick: () => void changeSets(currentItem, 1) },
                { label: t('Bớt 1 hiệp'), icon: <IconMinus />, disabled: !canDropSet(currentItem), onClick: () => void changeSets(currentItem, -1) },
                { label: t('Bỏ bài'), icon: <IconTrash />, tone: 'bad' as const, onClick: () => setSkipItem(currentItem) },
              ]
            : []),
        ]}
      />

      {subItem && subOriginal && (
        <SubstituteSheet open onClose={() => setSubItem(null)} item={stored(subItem.id)} original={subOriginal} library={ex.list} bySlug={ex.bySlug} onDone={() => void refresh()} />
      )}

      <Sheet
        open={!!skipItem}
        onClose={() => setSkipItem(null)}
        title={t('Bỏ bài này?')}
        footer={
          <Button variant="danger" size="lg" block onClick={() => void skip()}>
            {t('Bỏ bài')}
          </Button>
        }
      >
        <div className="mb-3 flex flex-wrap gap-2">
          {SKIP_REASONS.map((r) => (
            <Chip key={r.value} active={skipReason === r.value} onClick={() => setSkipReason(r.value)}>{r.label}</Chip>
          ))}
        </div>
        <Input
          placeholder={t('Lý do khác…')}
          value={SKIP_REASONS.find((r) => r.value === skipReason)?.label ?? skipReason}
          onChange={(e) => setSkipReason(e.target.value)}
        />
        <div className="h-3" />
      </Sheet>

      <Sheet open={!!editSet} onClose={() => setEditSet(null)} title={t('Sửa hiệp đã ghi')}>
        {editSet && editItem && editPlanned && editExercise && (
          <SetCard
            item={editItem}
            exercise={editExercise}
            history={pastSets(editSet.exercise_id)}
            planned={editPlanned}
            workingTotal={editItem.target.sets}
            initialKg={editSet.weight_kg}
            existing={editSet}
            saveLabel={t('Lưu')}
            onSave={async (s) => {
              await saveSet(s);
              setEditSet(null);
              await refresh();
            }}
          />
        )}
      </Sheet>

      <Sheet open={overview} onClose={() => setOverview(false)} title={t('Danh sách bài')}>
        <div className="glass mb-3 divide-y divide-white/[0.06] overflow-hidden rounded-card">
          {orderedItems(flowItems).map(({ item }) => {
            const badge = itemBadge(item, currentItem);
            const e = ex.byId.get(item.exercise_id);
            const label = { done: t('xong'), current: t('đang tập'), pending: t('chờ'), skipped: t('bỏ'), substituted: t('đã đổi'), deferred: t('để sau') }[badge];
            const logged = sets
              .filter((s) => s.session_item_id === item.id && s.completed)
              .sort((a, b) => a.set_type.localeCompare(b.set_type) || a.set_index - b.set_index);
            return (
              <div key={item.id}>
              <button
                disabled={item.status === 'done' || item.status === 'skipped'}
                onClick={() => {
                  setFocusId(item.id);
                  setForceSummary(false);
                  setOverview(false);
                }}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left disabled:opacity-60"
              >
                <ExerciseImg svg={e?.illustration_svg} name={e?.name ?? ''} className="w-14 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e?.name}</span>
                  <span className="tabular text-xs text-muted">{itemSummary(item.target)}</span>
                </span>
                <Badge tone={badge === 'done' ? 'ok' : badge === 'current' ? 'accent' : badge === 'skipped' ? 'bad' : badge === 'substituted' ? 'info' : 'muted'}>{label}</Badge>
              </button>
              {logged.length > 0 && (
                <div className="-mt-1 flex flex-wrap gap-1.5 pr-3 pb-2.5 pl-[5.25rem]">
                  {logged.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`${setLabel({ setType: s.set_type, index: s.set_index })}: ${formatSet(s)}`}
                      onClick={() => {
                        setOverview(false);
                        if (pendingOf(s) === 'failed') retryFailed();
                        else setEditSet(s);
                      }}
                      className={cx(
                        'tabular rounded-full border px-2.5 py-1 text-xs',
                        pendingOf(s) === 'failed' ? 'border-bad/40 text-bad' : 'border-white/10 bg-white/[0.04]',
                        s.set_type === 'warmup' && 'text-muted',
                      )}
                    >
                      {formatSet(s)}
                    </button>
                  ))}
                  {item.status === 'done' && item.target.sets < 10 && (
                    <button
                      type="button"
                      onClick={() => {
                        setOverview(false);
                        void changeSets(item, 1);
                      }}
                      className="flex items-center gap-1 rounded-full border border-accent/40 px-2.5 py-1 text-xs font-semibold text-accent"
                    >
                      <IconPlus className="size-3.5" />
                      {t('1 hiệp')}
                    </button>
                  )}
                </div>
              )}
              </div>
            );
          })}
        </div>
        {sets.some((s) => s.completed) && <p className="-mt-1 mb-3 text-xs text-muted">{t('Bấm số đã ghi để sửa hiệp')}</p>}
        <div className="grid gap-2">
          <Button onClick={() => { setOverview(false); setAddOpen(true); }}><IconPlus className="size-4" />{t('Thêm bài ngoài kế hoạch')}</Button>
          <Button variant="primary" onClick={() => { setOverview(false); setForceSummary(true); }}>{t('Kết thúc buổi')}</Button>
        </div>
      </Sheet>

      <Sheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('Thêm bài')}
        footer={
          <Button variant="primary" size="lg" block disabled={!addPick} onClick={() => void addItem()}>
            {t('Thêm vào buổi')}
          </Button>
        }
      >
        <ExercisePicker label={t('Bài muốn thêm')} library={ex.list} quick={[]} value={addPick} onChange={setAddPick} />
        <div className="h-3" />
      </Sheet>
    </div>
  );
}
