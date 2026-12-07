import { addDays, diffDays, weekdayOf, type IsoDate } from './dates';
import { type DayPlan, type PlanContent, type PlanItem, type PlanTemplate, TEMPLATE_KEYS, type TemplateKey } from './plan-schema';
import { t } from '../i18n';

/** Scheduled session for a given date. */
export function dayPlanFor(content: PlanContent, date: IsoDate): DayPlan {
  return content.schedule[weekdayOf(date)];
}

export function templateFor(content: PlanContent, key: TemplateKey): PlanTemplate | undefined {
  return content.templates.find((t) => t.key === key);
}

/** Push/Pull on Sunday: one fewer working set per exercise (minimum 1). */
export function lightenTemplate(tpl: PlanTemplate): PlanTemplate {
  return {
    ...tpl,
    name: `${tpl.name} nhẹ`, // i18n-ignore: session name is stored with the session
    items: tpl.items.map(
      (i): PlanItem => ({
        ...i,
        sets: Math.max(1, i.sets - 1),
        target_kg_per_set: i.target_kg_per_set ? i.target_kg_per_set.slice(0, Math.max(1, i.sets - 1)) : null,
      }),
    ),
  };
}

export const SESSION_KINDS = [
  'push', 'pull', 'legs', 'upper', 'full_upper', 'push_light', 'pull_light', 'badminton', 'walk', 'zone2', 'core',
] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];

/** Vietnamese labels — also used for notes written to the DB, so never translated. */
export const SESSION_KIND_LABEL_VI: Record<SessionKind, string> = {
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  upper: 'Thân trên', // i18n-ignore
  full_upper: 'Full upper',
  push_light: 'Push nhẹ', // i18n-ignore
  pull_light: 'Pull nhẹ', // i18n-ignore
  badminton: 'Cầu lông', // i18n-ignore
  walk: 'Đi bộ', // i18n-ignore
  zone2: 'Cardio zone 2',
  core: 'Core',
};

export const SESSION_KIND_LABEL: Record<SessionKind, string> = {
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  upper: t('Thân trên'),
  full_upper: 'Full upper',
  push_light: t('Push nhẹ'),
  pull_light: t('Pull nhẹ'),
  badminton: t('Cầu lông'),
  walk: t('Đi bộ'),
  zone2: 'Cardio zone 2',
  core: 'Core',
};

export function isTemplateKey(kind: string): kind is TemplateKey {
  return (TEMPLATE_KEYS as readonly string[]).includes(kind);
}

/** Template a session kind is built from (push_light → push); null for badminton / walk / zone 2 / core. */
export function templateKeyOf(kind: SessionKind): TemplateKey | null {
  if (isTemplateKey(kind)) return kind;
  if (kind === 'push_light') return 'push';
  if (kind === 'pull_light') return 'pull';
  return null;
}

/** Template for a session kind (light Push → push template with fewer sets). */
export function templateForKind(content: PlanContent, kind: SessionKind): PlanTemplate | undefined {
  const key = templateKeyOf(kind);
  if (!key) return undefined;
  const base = templateFor(content, key);
  return base && key !== kind ? lightenTemplate(base) : base;
}

export type LoggedSession = { date: IsoDate; kind: string };

/**
 * Warn about Legs and badminton on consecutive days in the **actual schedule**: completed sessions + the session
 * planned for today. Returns the offending date pairs.
 */
export function actualLegsBadmintonConflicts(sessions: LoggedSession[]): { legs: IsoDate; badminton: IsoDate }[] {
  const legs = sessions.filter((s) => s.kind === 'legs');
  const bad = sessions.filter((s) => s.kind === 'badminton');
  const out: { legs: IsoDate; badminton: IsoDate }[] = [];
  for (const l of legs) {
    for (const b of bad) {
      if (Math.abs(diffDays(l.date, b.date)) <= 1) out.push({ legs: l.date, badminton: b.date });
    }
  }
  return out;
}

/** Whether today's scheduled session clashes Legs/badminton with yesterday/tomorrow. */
export function todayConflictWarning(
  content: PlanContent,
  today: IsoDate,
  logged: LoggedSession[],
): string | null {
  const plan = dayPlanFor(content, today);
  const todayKind = plan.kind === 'session' ? plan.template : plan.kind === 'badminton' ? 'badminton' : null;
  if (todayKind !== 'legs' && todayKind !== 'badminton') return null;
  const window = logged.filter((s) => Math.abs(diffDays(today, s.date)) <= 1 && s.date !== today);
  const other = todayKind === 'legs' ? 'badminton' : 'legs';
  const hit = window.find((s) => s.kind === other);
  if (!hit) return null;
  return todayKind === 'legs'
    ? hit.date === addDays(today, -1)
      ? t('Hôm qua có cầu lông — Legs và cầu lông nên cách nhau ít nhất 1 ngày')
      : t('Hôm mai có cầu lông — Legs và cầu lông nên cách nhau ít nhất 1 ngày')
    : hit.date === addDays(today, -1)
      ? t('Hôm qua có Legs — cầu lông và Legs nên cách nhau ít nhất 1 ngày')
      : t('Hôm mai có Legs — cầu lông và Legs nên cách nhau ít nhất 1 ngày');
}

/** Light activity that fits a rest day or replaces badminton. */
export type LightKind = 'walk' | 'zone2' | 'core';

/** Optional light sessions on a rest day — the day before Legs keeps the legs fresh (no zone 2). */
export function restDayOptions(content: PlanContent, date: IsoDate): LightKind[] {
  const next = dayPlanFor(content, addDays(date, 1));
  return next.kind === 'session' && next.template === 'legs' ? ['walk', 'core'] : ['walk', 'zone2', 'core'];
}

/** Badminton day without badminton: easy cardio of a similar length, never a leg session. */
export const BADMINTON_SUBSTITUTES: LightKind[] = ['zone2', 'walk'];

/** What the schedule asks for on `date`: a lifting template, badminton, or nothing (rest / optional day). */
export function scheduledKindOn(content: PlanContent, date: IsoDate): SessionKind | null {
  const day = dayPlanFor(content, date);
  return day.kind === 'session' ? day.template : day.kind === 'badminton' ? 'badminton' : null;
}

/** The scheduled session on `date` if nothing is logged for it yet (neither done nor skipped) — it can still be swapped. */
export function scheduledOpenOn(content: PlanContent, date: IsoDate, logged: LoggedSession[]): SessionKind | null {
  const k = scheduledKindOn(content, date);
  return k && !logged.some((s) => s.date === date && s.kind === k) ? k : null;
}

/** Skip note stored on the scheduled session when another one replaces it. */
export function replacedNote(scheduled: SessionKind, by: SessionKind): string {
  const label = SESSION_KIND_LABEL_VI[by].toLowerCase();
  return scheduled === 'badminton' ? `Không đánh — thay bằng ${label}` : `Đổi sang ${label}`; // i18n-ignore: stored note
}

/**
 * Lifting sessions he may pick on `date` instead of (or on top of) the schedule — any in the plan, except Legs where a
 * hard rule forbids it (Sunday, or badminton the day before / after: logged for past days, scheduled for days after `today`).
 */
export function liftOptionsFor(content: PlanContent, date: IsoDate, today: IsoDate, logged: LoggedSession[]): SessionKind[] {
  const kinds = SESSION_KINDS.filter((k) => {
    const key = templateKeyOf(k);
    return !!key && !!templateFor(content, key);
  });
  const badmintonOn = (d: IsoDate) =>
    logged.some((s) => s.date === d && s.kind === 'badminton') || (d > today && dayPlanFor(content, d).kind === 'badminton');
  const legsBlocked = weekdayOf(date) === 'sun' || badmintonOn(addDays(date, -1)) || badmintonOn(addDays(date, 1));
  return legsBlocked ? kinds.filter((k) => k !== 'legs') : kinds;
}

export type WeekDayState = 'done' | 'in_progress' | 'skipped' | 'missed' | 'planned' | 'rest';
export type WeekDay = {
  date: IsoDate;
  isToday: boolean;
  /** What the schedule asked for (lifting template or badminton), null on rest / optional days. */
  scheduled: SessionKind | null;
  /** The kind to color the day with: what was done (or is in progress), else the scheduled kind. */
  kind: SessionKind | null;
  state: WeekDayState;
  /** Completed sessions that day beyond the first (e.g. a walk on top of Push). */
  extra: number;
};
export type WeekSession = { session_date: IsoDate; kind: SessionKind; status: 'in_progress' | 'completed' | 'abandoned' | 'skipped' };

/** Seven days Mon–Sun from `monday` for the week strip on Today / Training. */
export function weekStrip(content: PlanContent, monday: IsoDate, today: IsoDate, sessions: WeekSession[]): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const scheduled = scheduledKindOn(content, date);
    const onDay = sessions.filter((s) => s.session_date === date);
    const done = onDay.filter((s) => s.status === 'completed');
    // the scheduled kind first, so a swap-free day colors by its own plan
    done.sort((a, b) => Number(b.kind === scheduled) - Number(a.kind === scheduled));
    const running = onDay.find((s) => s.status === 'in_progress');
    const base = { date, isToday: date === today, scheduled };
    if (running) return { ...base, kind: running.kind, state: 'in_progress', extra: done.length };
    if (done.length) return { ...base, kind: done[0].kind, state: 'done', extra: done.length - 1 };
    if (scheduled && onDay.some((s) => s.kind === scheduled)) return { ...base, kind: scheduled, state: 'skipped', extra: 0 };
    if (scheduled) return { ...base, kind: scheduled, state: date < today ? 'missed' : 'planned', extra: 0 };
    return { ...base, kind: null, state: 'rest', extra: 0 };
  });
}
