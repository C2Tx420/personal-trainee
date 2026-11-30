import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useActivePlan, useExerciseMaps, useReviews, useTraining, useWeights } from '@/data/queries';
import { addDays, formatVN, todayVN, WEEKDAY_LABEL, weekdayOf, weekStart } from '@/engine/dates';
import { e1rmSeries } from '@/engine/analytics';
import { loadContext } from '@/engine/load';
import { formatNumberVN } from '@/engine/math';
import { missingReflection, reviewedWeeks } from '@/engine/reflection';
import { scheduledKindOn, SESSION_KIND_LABEL, weekStrip } from '@/engine/schedule';
import { DEFAULT_BODY_WEIGHT_KG } from '@/engine/weight';
import { topSetSeries, volumeKg, weeklyVolumeByExercise, weekSummary } from '@/engine/workout-summary';
import { t } from '@/i18n';
import { SimpleBars, SimpleLine } from '@/ui/charts';
import { MuscleSetsCard } from './MuscleSetsCard';
import { ActionSheet, Badge, BigStat, Card, Empty, ErrorBox, IconButton, Input, ListGroup, ListRow, Page, SectionTitle, Segmented, Sheet, Skeleton } from '@/ui/components';
import { IconCalendar, IconChevronDown, IconChevronRight, IconEdit, IconPlus, IconPulse } from '@/ui/icons';
import { WeekStrip } from '@/ui/WeekStrip';

/** Exercise picked for the charts, kept for the rest of this app session. */
let rememberedExId = '';

export function TrainingPage() {
  const nav = useNavigate();
  const training = useTraining();
  const plan = useActivePlan();
  const weights = useWeights();
  const reviews = useReviews();
  const ex = useExerciseMaps();
  const today = todayVN();
  const [weeks, setWeeks] = useState<'4' | '8'>('4');
  const [exId, setExIdState] = useState<string>(rememberedExId);
  const setExId = (id: string) => {
    rememberedExId = id;
    setExIdState(id);
  };
  const [addOpen, setAddOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [metric, setMetric] = useState<'kg' | 'e1rm'>('kg');

  const data = training.data;
  const trainedExercises = useMemo(() => {
    const ids = new Set((data?.sets ?? []).filter((s) => s.set_type === 'working' && s.weight_kg !== null).map((s) => s.exercise_id));
    return [...ids].map((i) => ex.byId.get(i)).filter(Boolean).sort((a, b) => a!.name.localeCompare(b!.name));
  }, [data, ex.byId]);

  if (training.isLoading || plan.isLoading) return <Page title={t('Tập')}><Skeleton /></Page>;
  if (training.error) return <Page title={t('Tập')}><ErrorBox error={training.error} /></Page>;
  const sessions = data?.sessions ?? [];
  const reviewed = reviews.data ? reviewedWeeks(reviews.data) : null;
  const content = plan.data?.content;
  const ws = weekStart(today);
  const week = content && data ? weekSummary(ws, sessions, data.items, data.sets, content, weights.data?.at(-1)?.weight_kg ?? DEFAULT_BODY_WEIGHT_KG) : null;

  const selected = exId || trainedExercises[0]?.id || '';
  const group = new Set([selected, ...ex.list.filter((e) => e.canonical_exercise_id === selected).map((e) => e.id)]);
  const weekStarts = Array.from({ length: Number(weeks) }, (_, i) => addDays(ws, -7 * (Number(weeks) - 1 - i)));
  const loads = loadContext(ex.byId, weights.data?.at(-1)?.weight_kg ?? null);
  const selectedAssisted = !!ex.byId.get(selected)?.is_assisted;
  const vol = data ? weeklyVolumeByExercise(group, sessions, data.sets, weekStarts, loads).map((v) => ({ label: formatVN(v.week), volume: v.volume })) : [];
  const top = data
    ? topSetSeries(group, sessions.filter((s) => s.session_date >= weekStarts[0]), data.sets, selectedAssisted).map((p) => ({ label: formatVN(p.date), top: p.topKg, target: p.targetKg }))
    : [];
  const e1 = data
    ? e1rmSeries(group, sessions.filter((s) => s.session_date >= weekStarts[0]), data.sets, selectedAssisted, loads.bodyKg).map((p) => ({ label: formatVN(p.date), e1rm: p.e1rm }))
    : [];

  const strip = content ? weekStrip(content, ws, today, sessions) : null;
  const todayKind = content ? scheduledKindOn(content, today) : null;
  const selectedName = ex.byId.get(selected)?.name ?? '';
  const q = query.trim().toLowerCase();
  const pickList = trainedExercises.filter((e) => !q || e!.name.toLowerCase().includes(q));

  // history grouped by week, newest first
  const byWeek = new Map<string, typeof sessions>();
  for (const x of sessions) {
    const w = weekStart(x.session_date);
    byWeek.set(w, [...(byWeek.get(w) ?? []), x]);
  }

  return (
    <Page
      title={t('Tập')}
      right={
        <IconButton label={t('Ghi thêm buổi')} variant="accent" onClick={() => setAddOpen(true)}>
          <IconPlus className="size-5" />
        </IconButton>
      }
    >
      {strip && <WeekStrip days={strip} onPick={(d) => {
        const onDay = sessions.filter((x) => x.session_date === d.date && x.status !== 'skipped');
        const hit = onDay.find((x) => x.status === 'in_progress') ?? onDay.find((x) => x.status === 'completed');
        if (hit) nav(hit.status === 'in_progress' ? `/workout/${hit.id}` : `/training/session/${hit.id}`);
        else if (d.date < today) nav('/training/backfill');
      }} />}

      {week && week.doneSessions === 0 && week.badmintonSessions === 0 ? (
        <Card onClick={() => nav('/')}>
          <div className="font-semibold">{t('Chưa tập buổi nào tuần này')}</div>
          <div className="flex items-center gap-1 text-sm text-muted">
            {todayKind ? t('Hôm nay: {kind}', { kind: SESSION_KIND_LABEL[todayKind] }) : t('Hôm nay nghỉ — xem Hôm nay')}
            <IconChevronRight className="size-4" />
          </div>
        </Card>
      ) : week ? (
        <Card>
          <div className="grid grid-cols-2 gap-3">
            <div data-testid="week-sessions">
              <BigStat label={t('Buổi tạ tuần này')} value={`${week.doneSessions}/${week.plannedSessions}`} />
            </div>
            <BigStat label={t('Hoàn thành hiệp')} value={week.setCompletionPct === null ? '—' : `${week.setCompletionPct}%`} />
          </div>
          <p className="mt-3 text-[13px] text-muted">
            {t('Cầu lông {n} buổi · khởi động {done}/{total} · ≈ {kcal} kcal tập (tham khảo, không ăn bù)', {
              n: week.badmintonSessions,
              done: week.sessionsWithWarmup,
              total: week.strengthSessions,
              kcal: formatNumberVN(week.estKcal),
            })}
          </p>
        </Card>
      ) : null}

      {data && <MuscleSetsCard weekStart={ws} sessions={sessions} sets={data.sets} byId={ex.byId} />}

      <SectionTitle
        right={
          <div className="flex gap-1.5">
            {(['4', '8'] as const).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={weeks === w}
                onClick={() => setWeeks(w)}
                className={weeks === w ? 'rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent' : 'rounded-full px-2.5 py-0.5 text-xs font-semibold text-muted'}
              >
                {w === '4' ? t('4 tuần') : t('8 tuần')}
              </button>
            ))}
          </div>
        }
      >
        {t('Biểu đồ theo bài')}
      </SectionTitle>
      <Card>
        {trainedExercises.length === 0 ? (
          <Empty>{t('Chưa có dữ liệu tạ')}</Empty>
        ) : (
          <>
            <button
              type="button"
              aria-label={t('Chọn bài')}
              onClick={() => setPickOpen(true)}
              className="glass-input rounded-ctl mb-3 flex h-11 w-full items-center gap-2 px-3.5 text-left"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{selectedName}</span>
              <IconChevronDown className="size-4 shrink-0 text-muted" />
            </button>
            <div className="mb-1 text-sm font-medium">{t('Khối lượng mỗi tuần (kg)')}</div>
            <SimpleBars data={vol} dataKey="volume" name={t('Khối lượng')} />
            <div className="mt-4">
              <Segmented value={metric} onChange={setMetric} options={[{ value: 'kg', label: t('Tạ') }, { value: 'e1rm', label: 'e1RM' }]} />
            </div>
            <div className="mb-1 text-sm font-medium">
              {metric === 'e1rm'
                ? t('Sức mạnh ước tính (e1RM)')
                : selectedAssisted
                  ? t('Kg trợ lực ít nhất vs mục tiêu (thấp hơn = khoẻ hơn)')
                  : t('Tạ hiệp chính nặng nhất vs mục tiêu')}
            </div>
            {metric === 'e1rm' ? (
              e1.length ? (
                <>
                  <SimpleLine data={e1} lines={[{ key: 'e1rm', name: 'e1RM' }]} unit="kg" />
                  <p className="mt-1 text-xs text-muted">{t('Ước tính từ kg × lần (hiệp ≤ 15 lần) — để xem xu hướng, không phải mức tạ 1 lần thật.')}</p>
                </>
              ) : (
                <Empty>{selectedAssisted ? t('Chưa đủ số liệu (cần hiệp có kg, ≤ 15 lần, và cân nặng)') : t('Chưa đủ số liệu (cần hiệp có kg, ≤ 15 lần)')}</Empty>
              )
            ) : top.length ? (
              <SimpleLine data={top} lines={[{ key: 'top', name: t('Thực tế') }, { key: 'target', name: t('Mục tiêu'), color: 'var(--ok)', dashed: true }]} unit="kg" />
            ) : (
              <Empty>{t('Chưa có buổi trong khoảng này')}</Empty>
            )}
          </>
        )}
      </Card>

      <SectionTitle>{t('Lịch sử')}</SectionTitle>
      {sessions.length === 0 && <Empty>{t('Chưa có buổi tập nào')}</Empty>}
      {[...byWeek.entries()].map(([w, list]) => (
        <div key={w}>
          <div className="mt-4 mb-1.5 px-1 text-[13px] font-semibold text-muted">
            {w === ws ? t('Tuần này') : t('Tuần {from} – {to}', { from: formatVN(w), to: formatVN(addDays(w, 6)) })}
          </div>
          <ListGroup>
            {list.map((x) => {
              const xs = data!.sets.filter((y) => y.session_id === x.id);
              const items = data!.items.filter((y) => y.session_id === x.id);
              const v = volumeKg(xs, loads);
              const right = [
                items.length > 0 ? t('{done}/{total} bài', { done: items.filter((i) => i.status === 'done' || i.status === 'partial').length, total: items.length }) : null,
                v > 0 ? `${formatNumberVN(v)} kg` : null,
                x.kind === 'badminton' && x.est_kcal ? `≈ ${x.est_kcal} kcal` : null,
              ].filter(Boolean);
              return (
                <ListRow
                  key={x.id}
                  kind={x.status === 'skipped' ? null : x.kind}
                  onClick={() => nav(x.status === 'in_progress' ? `/workout/${x.id}` : `/training/session/${x.id}`)}
                  title={
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className={x.status === 'skipped' ? 'text-muted' : undefined}>{SESSION_KIND_LABEL[x.kind]}</span>
                      {x.is_backfill && <Badge>{t('ghi bù')}</Badge>}
                      {x.status === 'in_progress' && <Badge tone="accent">{t('đang tập')}</Badge>}
                      {x.status === 'skipped' && <Badge tone="warn">{t('nghỉ')}</Badge>}
                    </span>
                  }
                  sub={
                    <>
                      {WEEKDAY_LABEL[weekdayOf(x.session_date)]}, {formatVN(x.session_date)}
                      {x.duration_min ? ` · ${t('{n} phút', { n: x.duration_min })}` : ''}
                      {x.status === 'skipped' && x.note ? ` · ${x.note}` : ''}
                      {reviewed && missingReflection(x, reviewed) && <span className="flex items-center gap-1 text-xs text-accent"><IconEdit className="size-3.5" />{t('Chưa ghi cảm nhận')}</span>}
                    </>
                  }
                  right={right.length ? <span className="tabular shrink-0 text-right text-[13px] text-muted">{right.map((r) => <span key={r} className="block">{r}</span>)}</span> : undefined}
                />
              );
            })}
          </ListGroup>
        </div>
      ))}

      <ActionSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('Ghi thêm buổi')}
        actions={[
          { label: t('Ghi bù buổi tạ'), sub: t('Theo lộ trình, sửa số từng hiệp'), icon: <IconCalendar />, onClick: () => nav('/training/backfill') },
          { label: t('Ghi nhanh bằng chữ'), sub: t('Dán ghi chú kiểu tin nhắn'), icon: <IconEdit />, onClick: () => nav('/training/quick') },
          { label: t('Cầu lông'), icon: <IconPulse />, onClick: () => nav('/training/simple/badminton') },
          { label: SESSION_KIND_LABEL.zone2, icon: <IconPulse />, onClick: () => nav('/training/simple/zone2') },
          { label: SESSION_KIND_LABEL.walk, icon: <IconPulse />, onClick: () => nav('/training/simple/walk') },
        ]}
      />

      <Sheet open={pickOpen} onClose={() => setPickOpen(false)} title={t('Chọn bài')}>
        <Input autoFocus placeholder={t('Tìm bài…')} value={query} onChange={(e) => setQuery(e.target.value)} className="mb-3" />
        <ListGroup>
          {pickList.map((e) => (
            <ListRow
              key={e!.id}
              title={e!.name}
              chevron={false}
              right={e!.id === selected ? <Badge tone="accent">{t('đang xem')}</Badge> : undefined}
              onClick={() => {
                setExId(e!.id);
                setPickOpen(false);
                setQuery('');
              }}
            />
          ))}
        </ListGroup>
        {pickList.length === 0 && <Empty>{t('Không có bài nào khớp')}</Empty>}
      </Sheet>
    </Page>
  );
}
