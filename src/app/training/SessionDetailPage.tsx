import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { deleteSession, saveSet } from '@/data/api';
import { qk, useExerciseHistory, useExerciseMaps, useInvalidate, useReviews, useSessionDetail, useWeights } from '@/data/queries';
import { formatVN, WEEKDAY_LABEL, weekdayOf } from '@/engine/dates';
import { formatNumberVN } from '@/engine/math';
import { formatSet, lastPerformance } from '@/engine/progression';
import { personalRecords } from '@/engine/progress';
import { reflectionLocked, reviewedWeeks } from '@/engine/reflection';
import { SESSION_KIND_LABEL } from '@/engine/schedule';
import { FEEL_LABEL, KG_CHANGE_LABEL, type SetRow, SUBSTITUTION_LABEL } from '@/engine/types';
import { setLabel } from '@/engine/warmup';
import { sessionSummary } from '@/engine/workout-summary';
import { t } from '@/i18n';
import { Badge, Banner, Button, Card, cx, ErrorBox, ExerciseImg, Page, Sheet, Skeleton, Stat } from '@/ui/components';
import { fmtKg } from '../shared';
import { IconChevronRight } from '@/ui/icons';
import { RecordsCard } from '../workout/RecordsCard';
import { TrendCard } from '../workout/TrendCard';
import { SetCard } from '../workout/SetCard';
import { ReflectionCard } from './ReflectionCard';

/** Logged session detail: view, edit each set, delete the session. */
export function SessionDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const detail = useSessionDetail(id);
  const ex = useExerciseMaps();
  const [edit, setEdit] = useState<SetRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const exIds = useMemo(() => [...new Set((detail.data?.items ?? []).map((i) => i.exercise_id))].sort(), [detail.data]);
  const history = useExerciseHistory(exIds);
  const reviews = useReviews();
  const weights = useWeights();

  if (detail.isLoading || ex.loading) return <Page title={t('Buổi tập')} back="/training"><Skeleton /></Page>;
  if (detail.error || !detail.data) return <Page title={t('Buổi tập')} back="/training"><ErrorBox error={detail.error} /></Page>;
  const { session, items, sets } = detail.data;
  const sum = sessionSummary(session, items, sets, ex.byId, weights.data?.at(-1)?.weight_kg ?? null);
  const w = session.warmup;
  const editItem = edit ? items.find((i) => i.id === edit.session_item_id) : null;
  const records = personalRecords(
    sets,
    (history.data ?? []).filter((h) => h.sessionId !== id && h.date <= session.session_date).flatMap((h) => h.sets),
    (exId) => ex.byId.get(exId)?.canonical_exercise_id ?? exId,
    (exId) => !!ex.byId.get(exId)?.is_assisted,
  );
  const recordSetIds = new Set(records.map((r) => r.setId));

  return (
    <Page title={`${SESSION_KIND_LABEL[session.kind]} · ${formatVN(session.session_date)}`} back="/training">
      <p className="mb-3 text-sm text-muted">
        {WEEKDAY_LABEL[weekdayOf(session.session_date)]}, {formatVN(session.session_date, true)}
        {session.is_backfill && ` · ${t('ghi bù')}`}
        {session.note && session.status !== 'skipped' && !session.note.startsWith('Ghi nhanh') && ` · ${session.note}`}{/* i18n-ignore: stored note prefix */}
      </p>
      {session.status === 'skipped' && <Banner tone="warn">{session.note ? t('Đã nghỉ buổi này — {note}', { note: session.note }) : t('Đã nghỉ buổi này')}</Banner>}
      {session.status === 'in_progress' && (
        <Banner tone="accent" onClick={() => nav(`/workout/${session.id}`)} action={<b className="flex items-center">{t('Tiếp tục')}<IconChevronRight className="size-4" /></b>}>{t('Buổi đang tập dở')}</Banner>
      )}

      {items.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Stat label={t('Bài')} value={`${sum.itemsDone}/${sum.itemsTotal}`} />
          <Stat label={t('Hiệp chính')} value={`${sum.workingSetsDone}/${sum.workingSetsPlanned}`} />
          <Stat
            label={t('Khối lượng')}
            value={`${formatNumberVN(sum.volumeKg, 2)} kg`}
            sub={sum.missingKgExercises.length ? t('{n} bài không có số kg', { n: sum.missingKgExercises.length }) : undefined}
          />
          <Stat label={t('Thời gian')} value={sum.durationMin ? t('{n} phút', { n: sum.durationMin }) : '—'} />
        </div>
      )}
      <RecordsCard records={records} byId={ex.byId} />
      <TrendCard
        items={items}
        sets={sets}
        byId={ex.byId}
        lastFor={(exId) =>
          lastPerformance(
            (history.data ?? [])
              .filter((h) => h.sessionId !== id && h.date <= session.session_date)
              .map((h) => ({ date: h.date, sets: h.sets.filter((s) => s.exercise_id === exId) })),
          )?.sets ?? null
        }
      />
      {session.status === 'completed' && reviews.data && (
        <ReflectionCard session={session} locked={reflectionLocked(session.session_date, reviewedWeeks(reviews.data))} />
      )}
      {session.kind === 'badminton' && session.status !== 'skipped' && (
        <Card>
          {t('Cầu lông')} · {t('{n} phút', { n: session.duration_min ?? '' })} ·{' '}
          {t('cường độ {level}', { level: session.badminton_intensity === 'light' ? t('nhẹ') : session.badminton_intensity === 'moderate' ? t('vừa') : t('nặng') })} · ≈ {session.est_kcal} kcal
        </Card>
      )}
      {w && (
        <Card>
          {t('Khởi động:')}{' '}
          {w.skipped ? (
            <span className="text-warn">{t('bỏ qua')}</span>
          ) : (
            <>
              {w.cardio ? `${ex.bySlug.get(w.cardio.exercise)?.name ?? w.cardio.exercise} ${w.cardio.minutes}′` : ''}
              {w.cardio?.speed_kmh_min ? ` · ${formatNumberVN(w.cardio.speed_kmh_min, 2)}–${w.cardio.speed_kmh_max} km/h` : ''}
              {w.mobility_done ? ` · ${t('khớp ✓')}` : ''}
            </>
          )}
        </Card>
      )}

      {items.map((it) => {
        const e = ex.byId.get(it.exercise_id);
        const planned = it.planned_exercise_id ? ex.byId.get(it.planned_exercise_id) : null;
        const s = sets.filter((x) => x.session_item_id === it.id).sort((a, b) => (a.set_type === b.set_type ? a.set_index - b.set_index : a.set_type === 'warmup' ? -1 : 1));
        return (
          <Card key={it.id}>
            <div className="mb-2 flex items-center gap-3">
              <ExerciseImg svg={e?.illustration_svg} name={e?.name ?? ''} className="w-20 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{e?.name}</div>
                {it.substitution_reason && (
                  <div className="text-xs text-info">{t('thay {name}', { name: planned?.name ?? '' })} · {SUBSTITUTION_LABEL[it.substitution_reason]}{it.substitution_note ? ` — ${it.substitution_note}` : ''}</div>
                )}
                {it.template_item_position === null && <Badge>{t('ngoài kế hoạch')}</Badge>}
                {it.status === 'skipped' && <Badge tone="bad">{t('bỏ')}{it.skip_reason ? `: ${it.skip_reason}` : ''}</Badge>}
                {it.note && <div className="text-xs text-muted">{it.note}</div>}
              </div>
            </div>
            <div className="divide-y divide-line">
              {s.map((x) => (
                <button key={x.id} onClick={() => setEdit(x)} className="tabular flex w-full items-center justify-between py-1.5 text-left text-sm">
                  <span className={cx(x.set_type === 'warmup' && 'text-muted')}>{setLabel({ setType: x.set_type, index: x.set_index })}</span>
                  <span className="flex items-center gap-2">
                    {x.kg_change_reason && (
                      <span className="text-xs text-warn">{fmtKg(x.target_kg)}→{fmtKg(x.weight_kg)} ({KG_CHANGE_LABEL[x.kg_change_reason]})</span>
                    )}
                    {x.feel && <Badge>{FEEL_LABEL[x.feel]}</Badge>}
                    <b>{formatSet(x)}{recordSetIds.has(x.id) && ' 🏆'}</b>
                  </span>
                </button>
              ))}
            </div>
          </Card>
        );
      })}

      <Button variant="danger" block className="mt-4" onClick={() => setConfirmDelete(true)}>{t('Xoá buổi này')}</Button>

      <Sheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('Xoá buổi tập?')}
        footer={
          <Button
            variant="danger"
            size="lg"
            block
            onClick={async () => {
              await deleteSession(session.id);
              await invalidate(qk.training, qk.inProgress);
              nav('/training', { replace: true });
            }}
          >
            {t('Xoá')}
          </Button>
        }
      >
        <p className="mb-3 text-sm text-muted">{t('Xoá cả các bài và hiệp đã ghi của buổi này. Không hoàn tác được.')}</p>
      </Sheet>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={t('Sửa hiệp')}>
        {edit && editItem && ex.byId.get(editItem.exercise_id) && (
          <SetCard
            item={editItem}
            exercise={ex.byId.get(editItem.exercise_id)!}
            history={(history.data ?? []).filter((h) => h.sessionId !== id).flatMap((h) => h.sets.filter((s) => s.exercise_id === editItem.exercise_id))}
            planned={{ setType: edit.set_type, index: edit.set_index, targetKg: edit.target_kg, repMin: edit.target_rep_min ?? editItem.target.rep_min, repMax: edit.target_rep_max ?? editItem.target.rep_max }}
            workingTotal={editItem.target.sets}
            initialKg={edit.weight_kg}
            existing={edit}
            saveLabel={t('Lưu')}
            onSave={async (s) => {
              await saveSet(s);
              setEdit(null);
              await invalidate(qk.session(id), qk.training);
            }}
          />
        )}
      </Sheet>
    </Page>
  );
}
