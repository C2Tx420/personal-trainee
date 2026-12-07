import type { PlanItem } from './plan-schema';
import type { SessionItemRow, SessionRow, SetRow } from './types';
import { plannedSets, type PlannedSet } from './warmup';

/**
 * State machine for the "▶ Bắt đầu buổi tập" workout flow.
 *
 * No separate state is stored: the current step is always **recomputed from DB data**
 * (session, its exercises, logged sets). So closing the app / running out of battery and
 * reopening always returns to the right exercise and set.
 */

export type FlowItem = {
  item: SessionItemRow;
  loadStepKg: number;
  /** previous working-set kg — used for warm-up loads when there is no target_kg. */
  fallbackWorkingKg: number | null;
  /** assisted machine (kg = assistance) */
  assisted?: boolean;
};

export type FlowStep =
  | { type: 'warmup' }
  | {
      type: 'set';
      item: SessionItemRow;
      planned: PlannedSet;
      order: number;
      total: number;
      workingTotal: number;
    }
  | { type: 'summary' };

/** Workout order: non-deferred exercises by position, then deferred ones by position. */
export function orderedItems<T extends { item: SessionItemRow }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => Number(a.item.deferred) - Number(b.item.deferred) || a.item.position - b.item.position,
  );
}

/**
 * A swapped-in exercise is another machine: drop the planned kg so its load comes from its own history.
 * Fixed-kg warm-ups become a % of the old working kg (none known → kg left empty to type in).
 */
export function withoutPlannedKg(item: SessionItemRow): SessionItemRow {
  if (!item.planned_exercise_id || item.exercise_id === item.planned_exercise_id) return item;
  const top = item.target.target_kg;
  const warmup_sets = item.target.warmup_sets.map(({ kg, ...w }) =>
    kg === undefined || w.pct !== undefined ? w : top ? { ...w, pct: Math.min(100, Math.max(10, Math.round((kg / top) * 100))) } : w,
  );
  return { ...item, target: { ...item.target, target_kg: null, target_kg_per_set: null, warmup_sets } };
}

/** Change an exercise's working-set count for this session; a per-set kg list is cut or extended with its last kg. */
export function withSetCount(target: PlanItem, sets: number): PlanItem {
  const n = Math.min(10, Math.max(1, sets));
  const perSet = target.target_kg_per_set;
  return { ...target, sets: n, target_kg_per_set: perSet ? Array.from({ length: n }, (_, i) => perSet[Math.min(i, perSet.length - 1)]) : null };
}

export function plannedFor(fi: FlowItem): PlannedSet[] {
  return plannedSets(fi.item.target, fi.loadStepKg, fi.fallbackWorkingKg, fi.assisted ?? false);
}

function isDone(p: PlannedSet, sets: SetRow[], itemId: string): boolean {
  return sets.some(
    (s) => s.session_item_id === itemId && s.set_type === p.setType && s.set_index === p.index && s.completed,
  );
}

/** Planned sets of an exercise that are not done yet. */
export function remainingSets(fi: FlowItem, sets: SetRow[]): PlannedSet[] {
  return plannedFor(fi).filter((p) => !isDone(p, sets, fi.item.id));
}

export function nextStep(session: Pick<SessionRow, 'warmup' | 'is_backfill'>, items: FlowItem[], sets: SetRow[]): FlowStep {
  if (!session.is_backfill && session.warmup === null) return { type: 'warmup' };
  const ordered = orderedItems(items).filter((fi) => fi.item.status !== 'skipped');
  const total = ordered.length;
  for (const [i, fi] of ordered.entries()) {
    if (fi.item.status === 'done' || fi.item.status === 'partial') continue;
    const remaining = remainingSets(fi, sets);
    if (remaining.length === 0) continue;
    // a pending exercise opens straight on its first set; it turns in_progress when that set is saved
    return {
      type: 'set',
      item: fi.item,
      planned: remaining[0],
      order: i + 1,
      total,
      workingTotal: fi.item.target.sets,
    };
  }
  return { type: 'summary' };
}

/** Exercises with every set done but status not yet updated → need to be marked done. */
export function itemsToMarkDone(items: FlowItem[], sets: SetRow[]): string[] {
  return items
    .filter((fi) => fi.item.status === 'in_progress' && remainingSets(fi, sets).length === 0)
    .map((fi) => fi.item.id);
}

export type ItemBadge = 'done' | 'current' | 'pending' | 'skipped' | 'substituted' | 'deferred';

export function itemBadge(item: SessionItemRow, current: SessionItemRow | null): ItemBadge {
  if (item.status === 'skipped') return 'skipped';
  if (item.status === 'done' || item.status === 'partial') return item.substitution_reason ? 'substituted' : 'done';
  if (current?.id === item.id) return 'current';
  if (item.deferred) return 'deferred';
  if (item.substitution_reason) return 'substituted';
  return 'pending';
}

export function flowProgress(items: FlowItem[], sets: SetRow[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const fi of items) {
    if (fi.item.status === 'skipped') continue;
    const planned = plannedFor(fi).filter((p) => p.setType === 'working');
    total += planned.length;
    done += planned.filter((p) => isDone(p, sets, fi.item.id)).length;
  }
  return { done, total };
}

// ── Optimistic save (plan 1.1.0 §19 U5): a set shows as done the moment "Xong hiệp" is tapped,
// while the request runs in the background. Kept in memory only, never written to the device.

export type PendingSet = { set: SetRow; state: 'saving' | 'failed' };

export const setKey = (s: Pick<SetRow, 'session_item_id' | 'set_type' | 'set_index'>): string => `${s.session_item_id}|${s.set_type}|${s.set_index}`;

/** DB sets with the pending ones laid over them (a pending set replaces the DB row for the same slot). */
export function withPending(sets: SetRow[], pending: PendingSet[]): SetRow[] {
  if (pending.length === 0) return sets;
  const keys = new Set(pending.map((p) => setKey(p.set)));
  return [...sets.filter((s) => !keys.has(setKey(s))), ...pending.map((p) => p.set)];
}

/** Add or replace the pending set for a slot (a retry replaces the failed one). */
export function upsertPending(pending: PendingSet[], next: PendingSet): PendingSet[] {
  const k = setKey(next.set);
  return [...pending.filter((p) => setKey(p.set) !== k), next];
}

export function markPending(pending: PendingSet[], key: string, state: PendingSet['state'] | 'saved'): PendingSet[] {
  return state === 'saved' ? pending.filter((p) => setKey(p.set) !== key) : pending.map((p) => (setKey(p.set) === key ? { ...p, state } : p));
}
