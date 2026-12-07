import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { createDraft, deleteWeight, saveWeight } from '@/data/api';
import { qk, useActivePlan, useGoals, useInbody, useInvalidate, useMeasurements, usePhotos, usePlans, useWeights } from '@/data/queries';
import { MAIN_MEASUREMENT_FIELDS, MAIN_MEASUREMENTS, MEASUREMENT_FIELDS, type MeasurementKey, whr, WHR_MALE_THRESHOLD } from '@/engine/body';
import { addDays, diffDays, formatVN, type IsoDate, todayVN, weekStart } from '@/engine/dates';
import { formatNumberVN, round } from '@/engine/math';
import { inbodyDue, INBODY_INTERVAL_DAYS } from '@/engine/inbody';
import { lossRateVerdict, lossTrendKgPerWeek, stallSuggestion, weeklyWeights, weeksWithoutLoss } from '@/engine/weight';
import { t } from '@/i18n';
import { SimpleLine } from '@/ui/charts';
import { Badge, Banner, BigStat, Button, Card, Empty, Field, IconButton, Input, ListGroup, ListRow, Page, SectionTitle, Segmented, Sheet, Skeleton } from '@/ui/components';
import { IconCamera, IconChevronDown, IconPlus, IconPulse, IconTrash } from '@/ui/icons';
import { useToast } from '@/ui/toast';

export function BodyPage() {
  const nav = useNavigate();
  const invalidate = useInvalidate();
  const weights = useWeights();
  const measurements = useMeasurements();
  const goals = useGoals();
  const plan = useActivePlan();
  const plans = usePlans();
  const [tab, setTab] = useState<'weight' | 'measure'>('weight');
  const [range, setRange] = useState<'4' | '8'>('8');
  const [date, setDate] = useState(todayVN());
  const [kg, setKg] = useState('');
  const [note, setNote] = useState('');
  const [showMeasure, setShowMeasure] = useState(false);
  const [m, setM] = useState<Partial<Record<MeasurementKey, string>>>({});
  const [field, setField] = useState<MeasurementKey>('waist_navel_cm');
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  const formOpen = params.get('ghi') === '1';
  const setFormOpen = (open: boolean) => setParams(open ? { ghi: '1' } : {}, { replace: true });
  // weigh-ins deleted but still inside the undo window: hidden, not yet sent
  const [hidden, setHidden] = useState<string[]>([]);
  const toast = useToast();
  const inbody = useInbody();
  const photos = usePhotos();

  if (weights.isLoading || measurements.isLoading) return <Page title={t('Cơ thể')}><Skeleton /></Page>;
  const logs = (weights.data ?? []).filter((l) => !hidden.includes(l.id));
  const meas = measurements.data ?? [];
  const lastMeas = meas.at(-1);
  const weeks = weeklyWeights(logs);
  const stall = weeksWithoutLoss(weeks);
  const thisWeek = weeks.at(-1);
  const prevWeek = weeks.at(-2);
  const delta = thisWeek && prevWeek ? round(thisWeek.last - prevWeek.last, 1) : null;
  const pendingDraft = (plans.data ?? []).some((p) => p.status === 'draft');

  // goal line: linear interpolation from the first weigh-in → each goal
  const start = logs[0];
  const anchors: { date: IsoDate; kg: number }[] = start
    ? [{ date: start.log_date, kg: start.weight_kg }, ...(goals.data ?? []).map((g) => ({ date: g.target_date, kg: g.target_weight_max }))]
    : [];
  const targetAt = (d: IsoDate): number | null => {
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      if (d >= a.date && d <= b.date) return round(a.kg + ((b.kg - a.kg) * diffDays(a.date, d)) / diffDays(a.date, b.date), 1);
    }
    return null;
  };
  const from = addDays(weekStart(todayVN()), -7 * (Number(range) - 1));
  const chart = logs
    .filter((l) => l.log_date >= from)
    .map((l) => ({ label: formatVN(l.log_date), kg: l.weight_kg, target: targetAt(l.log_date) }));
  // at least a 2 kg axis, so a 0,8 kg drop doesn't look like a cliff
  const ys = chart.flatMap((p) => [p.kg, p.target]).filter((v): v is number => typeof v === 'number');
  const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
  const weightDomain: [number, number] | undefined = ys.length && Math.max(...ys) - Math.min(...ys) < 2 ? [Math.floor(mid - 1), Math.ceil(mid + 1)] : undefined;

  async function save() {
    const w = Number(kg.replace(',', '.'));
    if (!w) return;
    setBusy(true);
    const measurementsNum = Object.fromEntries(
      MAIN_MEASUREMENT_FIELDS.map(([k]) => [k, m[k] ? Number(m[k]!.replace(',', '.')) || null : null]),
    );
    await saveWeight({ date, weightKg: w, note: note.trim() || null, measurements: measurementsNum });
    await invalidate(qk.weights, qk.measurements);
    setKg('');
    setNote('');
    setM({});
    setShowMeasure(false);
    setBusy(false);
    setFormOpen(false);
    toast({ message: t('Đã lưu') });
  }

  /** Delete after the 5 s undo window; "Hoàn tác" keeps it. */
  function remove(id: string, label: string) {
    setHidden((h) => [...h, id]);
    toast({
      message: t('Đã xoá lần cân {date}', { date: label }),
      action: { label: t('Hoàn tác'), onClick: () => undefined },
      onEnd: (reason) => {
        if (reason === 'action') return setHidden((h) => h.filter((x) => x !== id));
        void deleteWeight(id)
          .then(() => invalidate(qk.weights, qk.measurements))
          .catch(() => toast({ message: t('Không xoá được — kiểm tra mạng'), tone: 'bad' }))
          .finally(() => setHidden((h) => h.filter((x) => x !== id)));
      },
    });
  }

  async function proposeDraft() {
    if (!plan.data) return;
    const s = stallSuggestion(plan.data.content.nutrition.calories_kcal);
    const content = structuredClone(plan.data.content);
    content.nutrition.calories_kcal = s.newCalories;
    content.nutrition.carb_g = Math.max(100, content.nutrition.carb_g - Math.round(s.reduction / 4));
    const id = await createDraft({
      content,
      basedOn: plan.data.id,
      createdBy: 'system',
      changeNote: `Cân không giảm ${stall} tuần liên tiếp → hạ calo tham khảo ${s.reduction} kcal (giảm carb, giữ đạm). Gợi ý thực tế: ${s.tipsVi.join('; ')}.`, // i18n-ignore: saved to the database
    });
    await invalidate(qk.plans);
    nav(`/more/plans/${id}`);
  }

  const measChart = meas
    .filter((x) => x.log_date >= from && x[field] !== null)
    .map((x) => ({ label: formatVN(x.log_date), v: x[field] as number }));
  const lastWhr = lastMeas ? whr(lastMeas as never) : null;
  // chart: the main measurements + any older one that still has data
  const chartFields = MEASUREMENT_FIELDS.filter(([k]) => MAIN_MEASUREMENTS.includes(k) || meas.some((x) => x[k] !== null));

  const latest = logs.at(-1);
  // positive = losing; only shown once the 21-day window spans a week, else one day's noise reads as kg/week
  const windowLogs = logs.filter((l) => l.log_date >= addDays(todayVN(), -21));
  const spanDays = windowLogs.length > 1 ? diffDays(windowLogs[0].log_date, windowLogs.at(-1)!.log_date) : 0;
  const loss = spanDays >= 7 ? lossTrendKgPerWeek(logs, todayVN()) : null;
  const verdict = delta !== null ? lossRateVerdict(delta) : null;
  const inb = inbodyDue(inbody.data?.at(-1)?.measured_on ?? null, todayVN());
  const lastPhoto = photos.data?.[0]?.taken_on ?? null;
  const photoDays = lastPhoto ? diffDays(lastPhoto, todayVN()) : null;
  const dueText = (daysSince: number | null, every: number) =>
    daysSince === null ? t('chưa có lần nào') : daysSince >= every ? t('đến hạn') : t('đến hạn sau {n} ngày', { n: every - daysSince });

  return (
    <Page
      title={t('Cơ thể')}
      right={
        <Button size="sm" variant="primary" onClick={() => setFormOpen(true)}>
          <IconPlus className="size-4" />
          {t('Ghi cân')}
        </Button>
      }
    >
      <Card>
        <div className="flex items-end justify-between gap-3">
          <BigStat
            label={latest ? t('Cân gần nhất · {date}', { date: formatVN(latest.log_date) }) : t('Cân gần nhất')}
            value={latest ? formatNumberVN(latest.weight_kg, 1) : '—'}
            unit="kg"
            sub={
              delta !== null
                ? `${t('so tuần trước')} ${delta > 0 ? '+' : ''}${formatNumberVN(delta, 1)} kg · ${
                    verdict === 'ok' ? t('đúng nhịp 0,5–0,7') : verdict === 'slow' ? t('chậm') : t('nhanh quá — cân nhắc ăn thêm')
                  }`
                : undefined
            }
            tone={verdict === 'ok' ? 'ok' : verdict ? 'warn' : undefined}
          />
          {loss !== null && (
            <div className="shrink-0 text-right">
              <div className="text-[13px] font-semibold text-muted">{t('Xu hướng')}</div>
              <div className="num text-[22px] leading-tight">{loss > 0 ? '−' : loss < 0 ? '+' : ''}{formatNumberVN(Math.abs(loss), 2)}</div>
              <div className="text-xs text-muted">{t('kg/tuần')}</div>
            </div>
          )}
        </div>
        <div className="mt-4 mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <Segmented value={tab} onChange={setTab} options={[{ value: 'weight', label: t('Cân nặng') }, { value: 'measure', label: t('Số đo') }]} />
          </div>
        </div>
        <div className="mb-2 flex justify-end gap-1.5">
          {(['4', '8'] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={range === w}
              onClick={() => setRange(w)}
              className={range === w ? 'rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent' : 'rounded-full px-2.5 py-0.5 text-xs font-semibold text-muted'}
            >
              {w === '4' ? t('4 tuần') : t('8 tuần')}
            </button>
          ))}
        </div>
        {tab === 'weight' ? (
          chart.length ? (
            <SimpleLine data={chart} lines={[{ key: 'kg', name: t('Cân nặng') }, { key: 'target', name: t('Mục tiêu'), color: 'var(--ok)', dashed: true }]} unit="" domain={weightDomain} />
          ) : (
            <Empty>{t('Chưa có số cân trong khoảng này')}</Empty>
          )
        ) : (
          <>
            <select aria-label={t('Chọn số đo')} className="mb-3 h-11 w-full px-3" value={field} onChange={(e) => setField(e.target.value as MeasurementKey)}>
              {chartFields.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {measChart.length ? <SimpleLine data={measChart} lines={[{ key: 'v', name: 'cm' }]} /> : <Empty>{t('Chưa có số đo này')}</Empty>}
            {lastWhr !== null && (
              <p className="mt-2 text-sm">
                {t('WHR (eo/hông) gần nhất:')} <b>{formatNumberVN(lastWhr, 2)}</b>{' '}
                <Badge tone={lastWhr < WHR_MALE_THRESHOLD ? 'ok' : 'warn'}>{t('tham khảo nam < 0,90')}</Badge>
              </p>
            )}
          </>
        )}
      </Card>

      {stall >= 2 && plan.data && (
        <Banner tone="warn">
          {t('Cân không giảm {n} tuần liên tiếp.', { n: stall })} {stallSuggestion(plan.data.content.nutrition.calories_kcal).tips.join(' · ')}
          <div className="mt-2">
            <Button size="sm" variant="primary" disabled={pendingDraft} onClick={() => void proposeDraft()}>
              {pendingDraft ? t('Đã có draft chờ duyệt') : t('Tạo đề xuất (draft)')}
            </Button>
          </div>
        </Banner>
      )}

      <ListGroup>
        <ListRow
          icon={<IconPulse />}
          title="InBody"
          sub={<span className={inb.due ? 'text-warn' : undefined}>{dueText(inb.daysSince, INBODY_INTERVAL_DAYS)}</span>}
          onClick={() => nav('/body/inbody')}
        />
        <ListRow
          icon={<IconCamera />}
          title={t('Ảnh tiến độ')}
          sub={<span className={photoDays === null || photoDays >= 14 ? 'text-warn' : undefined}>{dueText(photoDays, 14)}</span>}
          onClick={() => nav('/body/photos')}
        />
      </ListGroup>

      <SectionTitle>{t('Lịch sử cân')}</SectionTitle>
      {logs.length === 0 && <Empty>{t('Chưa có lần cân nào')}</Empty>}
      {logs.length > 0 && (
        <ListGroup>
          {[...logs].reverse().map((l) => (
            <ListRow
              key={l.id}
              title={<span className="tabular">{formatNumberVN(l.weight_kg, 1)} kg</span>}
              sub={
                <>
                  {formatVN(l.log_date, true)}
                  {l.note ? ` · ${l.note}` : ''}
                </>
              }
              right={
                <IconButton label={t('Xoá lần cân {date}', { date: formatVN(l.log_date) })} variant="ghost" onClick={() => remove(l.id, formatVN(l.log_date))}>
                  <IconTrash className="size-4" />
                </IconButton>
              }
            />
          ))}
        </ListGroup>
      )}

      <Sheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={t('Ghi cân')}
        footer={
          <Button variant="primary" size="lg" block disabled={busy || !kg} onClick={() => void save()}>
            {busy ? t('Đang lưu…') : t('Lưu')}
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted">{t('Khuyến nghị: sáng thứ Hai, sau khi đi vệ sinh, trước khi ăn uống.')}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Ngày')}>
            <Input type="date" value={date} max={todayVN()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t('Cân nặng (kg)')}>
            <Input inputMode="decimal" autoFocus placeholder={latest ? formatNumberVN(latest.weight_kg, 2) : t('70,0')} value={kg} onChange={(e) => setKg(e.target.value)} />
          </Field>
        </div>
        <button type="button" className="mb-2 flex items-center gap-1 text-sm font-medium text-accent" onClick={() => setShowMeasure((v) => !v)}>
          <IconChevronDown className={showMeasure ? 'size-4 rotate-180' : 'size-4'} />
          {t('Số đo chính (tuỳ chọn, cm)')}
        </button>
        {showMeasure && (
          <div className="grid grid-cols-2 gap-x-3">
            {MAIN_MEASUREMENT_FIELDS.map(([k, label]) => (
              <Field key={k} label={label}>
                <Input
                  inputMode="decimal"
                  placeholder={lastMeas?.[k] != null ? formatNumberVN(lastMeas[k] as number, 2) : '—'}
                  value={m[k] ?? ''}
                  onChange={(e) => setM({ ...m, [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        )}
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Sheet>
    </Page>
  );
}
