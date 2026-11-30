import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';
import { deleteSession, skipScheduledDay, startSession } from '@/data/api';
import { qk, useActivePlan, useExerciseMaps, useGoals, useInbody, useInProgress, useInvalidate, useMeasurements, usePhotos, usePlans, useReviews, useTraining, useWeights } from '@/data/queries';
import { addDays, diffDays, formatVN, todayVN, WEEKDAY_LABEL, weekdayOf, weekStart } from '@/engine/dates';
import { activeGoal, GOAL_STATUS_LABEL, goalProgress } from '@/engine/goals';
import { inbodyDue, latestFfm } from '@/engine/inbody';
import { formatNumberVN } from '@/engine/math';
import { t } from '@/i18n';
import type { SundayOption } from '@/engine/plan-schema';
import { BADMINTON_SUBSTITUTES, dayPlanFor, liftOptionsFor, replacedNote, restDayOptions, type SessionKind, SESSION_KIND_LABEL, templateFor, templateForKind, templateKeyOf, todayConflictWarning, weekStrip } from '@/engine/schedule';
import { DEFAULT_BODY_WEIGHT_KG, lossTrendKgPerWeek } from '@/engine/weight';
import { weekSummary } from '@/engine/workout-summary';
import { Badge, Banner, BigStat, Button, Chip, cx, ErrorBox, Hero, ListGroup, ListRow, Page, Ring, Skeleton } from '@/ui/components';
import { IconChevronDown, IconPlay } from '@/ui/icons';
import { WeekStrip } from '@/ui/WeekStrip';
import { ExerciseLine, fmtKg } from '../shared';
import { LiftSwap } from './LiftSwap';
import { ProgressCard } from './ProgressCard';
import { SkipDaySheet } from './SkipDaySheet';

const SUNDAY_LABEL: Record<SundayOption, string> = {
  walk: t('Đi bộ 30–40 phút'),
  zone2: 'Cardio zone 2',
  core: t('Core 10–15 phút'),
  push_light: t('Push nhẹ'),
  pull_light: t('Pull nhẹ'),
};

export function TodayPage() {
  const today = todayVN();
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const plan = useActivePlan();
  const plans = usePlans();
  const ex = useExerciseMaps();
  const goals = useGoals();
  const weights = useWeights();
  const measurements = useMeasurements();
  const inbody = useInbody();
  const photos = usePhotos();
  const reviews = useReviews();
  const training = useTraining();
  const inProgress = useInProgress();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [skipKind, setSkipKind] = useState<SessionKind | null>(null);
  const [showList, setShowList] = useState(false);
  const [allTodos, setAllTodos] = useState(false);

  if (plan.isLoading || ex.loading || training.isLoading) return <Page title={t('Hôm nay')}><Skeleton /></Page>;
  if (plan.error) return <Page title={t('Hôm nay')}><ErrorBox error={plan.error} /></Page>;
  if (!plan.data) return <Page title={t('Hôm nay')}><Banner tone="warn">{t('Chưa có lộ trình active')}</Banner></Page>;

  const content = plan.data.content;
  const day = dayPlanFor(content, today);
  const sessions = training.data?.sessions ?? [];
  const doneToday = sessions.filter((s) => s.session_date === today && s.status === 'completed');
  const skippedToday = sessions.filter((s) => s.session_date === today && s.status === 'skipped');
  const lastWeight = weights.data?.at(-1);
  const startKg = weights.data?.[0]?.weight_kg ?? 0;
  const trend = weights.data ? lossTrendKgPerWeek(weights.data, today) : null;
  const ffm = inbody.data ? latestFfm(inbody.data) : null;
  const progress = lastWeight && goals.data ? goals.data.map((g) => goalProgress(g, lastWeight.weight_kg, today, trend, ffm)) : [];
  const goal = activeGoal(progress);
  // newest first: the banner opens the newest draft (it offers to reject older ones)
  const drafts = (plans.data ?? []).filter((p) => p.status === 'draft').sort((a, b) => b.version_no - a.version_no);
  const unread = (reviews.data ?? []).filter((r) => !r.is_read);
  const conflict = todayConflictWarning(
    content,
    today,
    sessions.filter((s) => s.status !== 'skipped').map((s) => ({ date: s.session_date, kind: s.kind })),
  );
  const inb = inbodyDue(inbody.data?.at(-1)?.measured_on ?? null, today);
  const lastPhoto = photos.data?.[0]?.taken_on ?? null;
  const photoDue = !lastPhoto || diffDays(lastPhoto, today) >= 14;
  const isMonday = weekdayOf(today) === 'mon';
  const reviewedThisWeek = (plans.data ?? []).some((p) => p.approved_at && p.approved_at.slice(0, 10) >= weekStart(today));
  const week = training.data
    ? weekSummary(weekStart(today), sessions, training.data.items, training.data.sets, content, lastWeight?.weight_kg ?? DEFAULT_BODY_WEIGHT_KG)
    : null;

  async function start(kind: SessionKind) {
    const tmpl = templateForKind(content, kind);
    const key = templateKeyOf(kind);
    if (!tmpl || !key || !plan.data) return;
    setStarting(true);
    setError(null);
    try {
      const id = await startSession({ kind, date: today, plan: plan.data, items: tmpl.items, templateKey: key, exercises: ex.list });
      await invalidate(qk.inProgress, qk.training);
      nav(`/workout/${id}`);
    } catch (e) {
      setError(e);
    } finally {
      setStarting(false);
    }
  }


  /** Start the lifting session he picked; the scheduled one (if any) is logged skipped with the swap as the reason. */
  async function pickLift(k: SessionKind, scheduled: SessionKind | null) {
    setError(null);
    setStarting(true);
    try {
      if (scheduled && !skippedToday.some((s) => s.kind === scheduled)) {
        await skipScheduledDay({ date: today, kind: scheduled, note: replacedNote(scheduled, k) });
      }
    } catch (e) {
      setStarting(false);
      return setError(e);
    }
    await start(k);
  }

  const liftDone = doneToday.filter((s) => templateKeyOf(s.kind) !== null);
  const liftOptions = liftOptionsFor(
    content,
    today,
    today,
    sessions.filter((s) => s.status === 'completed').map((s) => ({ date: s.session_date, kind: s.kind })),
  );
  const tomorrow = dayPlanFor(content, addDays(today, 1));
  const tomorrowName = tomorrow.kind === 'session' ? templateFor(content, tomorrow.template)?.name : null;

  /** Any lifting session instead of / on top of the schedule — only while nothing is lifted or in progress today. */
  const liftSwap = (scheduled: SessionKind | null, title: string, opts: { exclude?: SessionKind[]; defaultOpen?: boolean; divider?: boolean } = {}) =>
    !inProgress.data && liftDone.length === 0 && (
      <LiftSwap
        title={title}
        options={liftOptions.filter((k) => k !== scheduled && !opts.exclude?.includes(k))}
        hint={tomorrowName ? t('mai là {name}, tránh trùng nhóm cơ hoặc chọn bản nhẹ', { name: tomorrowName }) : null}
        legsBlocked={!liftOptions.includes('legs') && content.templates.some((tmpl) => tmpl.key === 'legs')}
        disabled={starting}
        defaultOpen={opts.defaultOpen}
        divider={opts.divider}
        onPick={(k) => void pickLift(k, scheduled)}
      />
    );

  /** Lifting sessions done today other than the scheduled one, and the one in progress. */
  const extraLifts = (scheduled: SessionKind | null, withContinue: boolean) => (
    <>
      {liftDone
        .filter((s) => s.kind !== scheduled)
        .map((s) => (
          <Button key={s.id} block className="mt-2" onClick={() => nav(`/training/session/${s.id}`)}>
            {t('Xem buổi {kind} đã tập', { kind: SESSION_KIND_LABEL[s.kind] })}
          </Button>
        ))}
      {withContinue && inProgress.data && (
        <Button variant="primary" size="lg" block className="mt-2" onClick={() => nav(`/workout/${inProgress.data!.id}`)}>
          {t('Tiếp tục buổi {kind}', { kind: SESSION_KIND_LABEL[inProgress.data.kind] })}
        </Button>
      )}
    </>
  );

  /** Light sessions already logged today (rest / badminton day). */
  const lightDone = doneToday.filter((s) => s.kind === 'walk' || s.kind === 'zone2' || s.kind === 'core');
  const lightDoneRow = lightDone.length > 0 && (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {lightDone.map((s) => (
        <Badge key={s.id} tone="ok">{t('Đã ghi {kind}', { kind: SESSION_KIND_LABEL[s.kind].toLowerCase() })}{s.duration_min ? ` ${s.duration_min}′` : ''}</Badge>
      ))}
    </div>
  );

  async function unskip(id: string) {
    await deleteSession(id);
    await invalidate(qk.training);
  }

  /** Skipped-day note + undo, or the "Nghỉ buổi này" button. */
  const skipRow = (kind: SessionKind) => {
    const skipped = skippedToday.find((s) => s.kind === kind);
    if (skipped) {
      return (
        <div className="glass-subtle rounded-ctl flex items-center gap-3 px-3.5 py-3 text-sm">
          <div className="min-w-0 flex-1">
            <Badge tone="warn">{t('Đã nghỉ')}</Badge> {skipped.note && <span className="text-muted">{skipped.note}</span>}
          </div>
          <Button size="sm" variant="ghost" onClick={() => void unskip(skipped.id)}>{t('Huỷ')}</Button>
        </div>
      );
    }
    return inProgress.data ? null : (
      <Button variant="ghost" size="sm" onClick={() => setSkipKind(kind)}>{t('Nghỉ buổi này')}</Button>
    );
  };

  const startButton = (kind: SessionKind) =>
    inProgress.data ? (
      <Button variant="primary" size="lg" block onClick={() => nav(`/workout/${inProgress.data!.id}`)}>
        <IconPlay className="size-5" />
        {t('Tiếp tục buổi tập')}
      </Button>
    ) : (
      <Button variant="primary" size="lg" block disabled={starting} onClick={() => void start(kind)}>
        <IconPlay className="size-5" />
        {starting ? t('Đang tạo buổi…') : t('Bắt đầu buổi tập')}
      </Button>
    );

  // ── "Cần làm": every nudge in one list, most urgent first (the schedule-rule warning stays separate)
  type Todo = { key: string; tone: 'accent' | 'info' | 'warn'; text: string; to?: string };
  const todos: Todo[] = [
    ...(drafts.length ? [{ key: 'draft', tone: 'accent' as const, text: t('Có {n} lộ trình mới chờ duyệt', { n: drafts.length }), to: `/more/plans/${drafts[0].id}` }] : []),
    ...(unread.length ? [{ key: 'review', tone: 'info' as const, text: t('Nhận xét tuần mới từ coach'), to: '/more/reviews' }] : []),
    ...(isMonday && !reviewedThisWeek && drafts.length === 0 && new Date().getHours() >= 10
      ? [{ key: 'weekly', tone: 'warn' as const, text: t('Chưa review tuần này — chạy review với Claude Code trên máy tính') }]
      : []),
    ...(isMonday && !(weights.data ?? []).some((w) => w.log_date >= weekStart(today))
      ? [{ key: 'weigh', tone: 'info' as const, text: t('Chưa cân tuần này — cân sáng nay'), to: '/body?ghi=1' }]
      : []),
    ...(inb.due ? [{ key: 'inbody', tone: 'info' as const, text: t('Đến hạn đo InBody (đã {n} ngày)', { n: inb.daysSince ?? '—' }), to: '/body/inbody' }] : []),
    ...(photoDue ? [{ key: 'photo', tone: 'info' as const, text: t('Đến lượt chụp ảnh tiến độ (2 tuần/lần)'), to: '/body/photos/capture' }] : []),
  ];
  const TODO_DOT = { accent: 'bg-accent', info: 'bg-info', warn: 'bg-warn' };
  const shownTodos = allTodos ? todos : todos.slice(0, 2);

  const strip = weekStrip(content, weekStart(today), today, sessions);
  const openDay = (date: string) => {
    const onDay = sessions.filter((x) => x.session_date === date && x.status !== 'skipped');
    const s = onDay.find((x) => x.status === 'in_progress') ?? onDay.find((x) => x.status === 'completed');
    if (s) nav(s.status === 'in_progress' ? `/workout/${s.id}` : `/training/session/${s.id}`);
    else if (date < today) nav('/training/backfill');
  };

  /** "Leg Press · Hack Squat · Leg Curl +2", tap ⌄ for the full list with small pictures. */
  const exerciseList = (items: { exercise: string }[], full: ReactNode) => (
    <>
      <button type="button" onClick={() => setShowList((v) => !v)} aria-expanded={showList} className="mb-3 flex w-full items-center gap-1.5 text-left text-sm text-muted">
        <span className="min-w-0 flex-1 truncate">
          {items.slice(0, 3).map((it) => ex.bySlug.get(it.exercise)?.name ?? it.exercise).join(' · ')}
          {items.length > 3 && ` +${items.length - 3}`}
        </span>
        <IconChevronDown className={cx('size-4 shrink-0 transition-transform', showList && 'rotate-180')} />
      </button>
      {showList && <div className="mb-3 divide-y divide-line">{full}</div>}
    </>
  );

  let hero: ReactNode = null;
  if (day.kind === 'session') {
    const tmpl = templateFor(content, day.template)!;
    const done = doneToday.find((s) => s.kind === day.template);
    const skipped = skippedToday.some((s) => s.kind === day.template);
    const running = inProgress.data;
    hero = (
      <Hero
        kind={running?.kind ?? day.template}
        eyebrow={running ? t('Đang tập') : done ? t('Đã tập ✓') : t('Hôm nay')}
        title={running ? SESSION_KIND_LABEL[running.kind] : tmpl.name}
        meta={t('{n} bài', { n: tmpl.items.length })}
      >
        {!done && exerciseList(tmpl.items, tmpl.items.map((it) => <ExerciseLine key={it.exercise} ex={ex.bySlug.get(it.exercise)} item={it} compact />))}
        {!done && !skipped && tmpl.warmup.cardio && (
          <p className="-mt-1 mb-3 text-xs text-muted">
            {t("Khởi động: {name} {min}' · {from}–{to} km/h", {
              name: ex.bySlug.get(tmpl.warmup.cardio.exercise)?.name ?? '',
              min: tmpl.warmup.cardio.minutes,
              from: fmtKg(tmpl.warmup.cardio.speed_kmh_min),
              to: fmtKg(tmpl.warmup.cardio.speed_kmh_max),
            })}
          </p>
        )}
        {done ? (
          <Button block onClick={() => nav(`/training/session/${done.id}`)}>{t('Xem buổi đã tập')}</Button>
        ) : skipped ? (
          skipRow(day.template)
        ) : (
          startButton(day.template)
        )}
        {extraLifts(day.template, skipped)}
        {!done && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between">
            {!skipped && skipRow(day.template)}
            {liftSwap(day.template, t('Đổi buổi'))}
          </div>
        )}
      </Hero>
    );
  } else if (day.kind === 'badminton') {
    const done = doneToday.some((s) => s.kind === 'badminton');
    const skipped = skippedToday.some((s) => s.kind === 'badminton');
    hero = (
      <Hero kind="badminton" eyebrow={done ? t('Đã ghi ✓') : t('Hôm nay')} title={t('Cầu lông')} meta={t('{min}–{max} phút', { min: day.minutes_min ?? '', max: day.minutes_max ?? '' })}>
        {day.warmup && <p className="mb-3 text-sm text-muted">{t('Khởi động {n}′: {list}', { n: day.warmup.minutes ?? '', list: day.warmup.mobility.join(' · ') })}</p>}
        {lightDoneRow}
        {!done && !skipped && (
          <Button variant="primary" size="lg" block onClick={() => nav('/training/simple/badminton')}>{t('Ghi buổi cầu lông')}</Button>
        )}
        {skipped && skipRow('badminton')}
        {extraLifts('badminton', true)}
        {!done && !skipped && <div className="mt-1.5">{skipRow('badminton')}</div>}
        {!done && lightDone.length === 0 && liftDone.length === 0 && !inProgress.data && (
          <div className="mt-2 border-t border-line pt-3" data-testid="badminton-replace">
            <p className="mb-2 text-sm text-muted">{t('Không đánh được? Thay bằng cardio nhẹ cùng thời lượng:')}</p>
            <div className="flex flex-wrap gap-2">
              {BADMINTON_SUBSTITUTES.map((k) => (
                <Chip key={k} onClick={() => nav(`/training/simple/${k}?thay=badminton`)}>{SESSION_KIND_LABEL[k]}</Chip>
              ))}
            </div>
            {liftSwap('badminton', t('Hoặc tập một buổi tạ'), { defaultOpen: true, divider: false })}
          </div>
        )}
      </Hero>
    );
  } else if (day.kind === 'rest') {
    const opts = restDayOptions(content, today);
    hero = (
      <Hero kind={inProgress.data?.kind} eyebrow={t('Hôm nay')} title={t('Nghỉ')}>
        <p className="mb-3 text-sm text-muted">
          {opts.includes('zone2')
            ? t('Nghỉ là chính. Muốn vận động thì chọn 1 buổi nhẹ (không tạ).')
            : t('Nghỉ là chính. Muốn vận động thì chọn 1 buổi nhẹ (không tạ) — mai Legs nên chỉ đi bộ nhẹ hoặc core, giữ chân khoẻ.')}
        </p>
        {lightDoneRow}
        <div className="flex flex-wrap gap-2">
          {opts.map((o) => (
            <Chip key={o} onClick={() => nav(`/training/simple/${o}`)}>{SUNDAY_LABEL[o]}</Chip>
          ))}
        </div>
        {extraLifts(null, true)}
        <div className="mt-1.5 flex flex-wrap">{liftSwap(null, t('Vẫn muốn tập tạ'))}</div>
      </Hero>
    );
  } else if (day.kind === 'optional') {
    hero = (
      <Hero kind={inProgress.data?.kind} eyebrow={t('Hôm nay')} title={t('Chủ nhật · tuỳ chọn')}>
        <p className="mb-3 text-sm text-muted">{t('Chọn một: Push/Pull nhẹ = mỗi bài bớt 1 hiệp. Không gán Legs.')}</p>
        <div className="flex flex-wrap gap-2">
          {day.options.map((o) =>
            o === 'push_light' || o === 'pull_light' ? (
              <Chip key={o} onClick={starting || inProgress.data ? undefined : () => void start(o)}>{SUNDAY_LABEL[o]}</Chip>
            ) : (
              <Chip key={o} onClick={() => nav(`/training/simple/${o}`)}>{SUNDAY_LABEL[o]}</Chip>
            ),
          )}
        </div>
        {extraLifts(null, true)}
        <div className="mt-1.5 flex flex-wrap">
          {liftSwap(null, t('Buổi tạ khác'), { exclude: day.options.filter((o): o is 'push_light' | 'pull_light' => o === 'push_light' || o === 'pull_light') })}
        </div>
      </Hero>
    );
  }

  const lost = startKg - (lastWeight?.weight_kg ?? startKg);

  return (
    <Page title={t('Hôm nay · {weekday}, {date}', { weekday: WEEKDAY_LABEL[weekdayOf(today)], date: formatVN(today) })}>
      <WeekStrip days={strip} onPick={(d) => openDay(d.date)} />
      {conflict && <Banner tone="warn">{conflict}</Banner>}
      {error ? <ErrorBox error={error} /> : null}

      {hero}

      {todos.length > 0 && (
        <ListGroup>
          <div className="px-3.5 pt-2.5 pb-1 text-[13px] font-semibold text-muted">{t('Cần làm ({n})', { n: todos.length })}</div>
          {shownTodos.map((td) => (
            <ListRow
              key={td.key}
              title={
                <span className="flex items-center gap-2.5 text-[15px]">
                  <span className={cx('size-2 shrink-0 rounded-full', TODO_DOT[td.tone])} aria-hidden />
                  {td.text}
                </span>
              }
              onClick={td.to ? () => nav(td.to!) : undefined}
            />
          ))}
          {todos.length > shownTodos.length && (
            <ListRow title={<span className="text-sm text-accent">{t('Xem thêm {n}', { n: todos.length - shownTodos.length })}</span>} chevron={false} onClick={() => setAllTodos(true)} />
          )}
        </ListGroup>
      )}

      {(goal || week) && (
        <div className="mb-3 grid grid-cols-2 gap-2.5">
          {goal && (
            <div className="glass rounded-card min-w-0 p-3.5" data-testid="goal-card">
              <div className="truncate text-[13px] font-semibold text-muted">
                {goal.goal.name} · {formatVN(goal.goal.target_date)}
              </div>
              <div className="mt-2 flex items-center gap-3">
                <Ring value={lost} max={startKg - goal.goal.target_weight_max} size={52} stroke={5} color={goal.status === 'behind' ? 'var(--warn)' : 'var(--ok)'} label={t('Tiến độ mục tiêu')}>
                  <span className="num text-[17px]">{goal.daysLeft}</span>
                </Ring>
                <div className="min-w-0">
                  <Badge tone={goal.status === 'behind' ? 'warn' : 'ok'}>{GOAL_STATUS_LABEL[goal.status]}</Badge>
                  <div className="tabular mt-1 text-xs whitespace-nowrap text-muted">{t('−{rate} kg/tuần', { rate: formatNumberVN(goal.requiredKgPerWeek, 2) })}</div>
                </div>
              </div>
              <div className="tabular mt-2 text-xs text-muted">
                {t('Còn {n} ngày', { n: goal.daysLeft })} · {formatNumberVN(lastWeight?.weight_kg ?? 0, 1)} → {formatNumberVN(goal.goal.target_weight_min, 0)}
                {goal.goal.target_weight_min !== goal.goal.target_weight_max ? `–${formatNumberVN(goal.goal.target_weight_max, 0)}` : ''} kg
              </div>
            </div>
          )}
          {week && (
            <button type="button" onClick={() => nav('/training')} className={cx('glass rounded-card min-w-0 p-3.5 text-left active:bg-white/[0.04]', !goal && 'col-span-2')}>
              <BigStat
                label={t('Tuần này')}
                value={`${week.doneSessions}/${week.plannedSessions}`}
                unit={t('buổi')}
                sub={t('Khởi động {done}/{total} buổi tạ', { done: week.sessionsWithWarmup, total: week.strengthSessions })}
              />
            </button>
          )}
        </div>
      )}
      {goal?.unsafe && <Banner tone="bad">{t('Mốc này cần giảm nhanh hơn 0,7 kg/tuần — cân nhắc dời mốc, không giảm calo dưới 1.700')}</Banner>}

      {training.data && weights.data && (
        <ProgressCard weights={weights.data} measurements={measurements.data ?? []} training={training.data} byId={ex.byId} />
      )}

      <SkipDaySheet kind={skipKind} date={today} onClose={() => setSkipKind(null)} />

      <p className="mt-4 px-1 text-xs text-muted">
        {t('Tham khảo (không ghi): ăn ~{kcal} kcal · đạm ~{protein}g · nước {water}L · {steps}k bước · ngủ {sleep}h', {
          kcal: formatNumberVN(content.nutrition.calories_kcal),
          protein: content.nutrition.protein_g,
          water: `${content.hydration.water_ml_min / 1000}–${content.hydration.water_ml_max / 1000}`,
          steps: `${content.activity.steps_min / 1000}–${content.activity.steps_max / 1000}`,
          sleep: `${content.sleep.hours_min}–${content.sleep.hours_max}`,
        })}
      </p>
    </Page>
  );
}
