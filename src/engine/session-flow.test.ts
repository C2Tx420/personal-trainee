import { describe, expect, it } from 'vitest';
import { PLAN_V1 } from '../../scripts/seed/plan-v1';
import { parsePlanContent } from './plan-schema';
import { flowProgress, type FlowItem, itemsToMarkDone, markPending, nextStep, type PendingSet, plannedFor, setKey, upsertPending, withoutPlannedKg, withPending } from './session-flow';
import type { SessionItemRow, SetRow } from './types';

const pull = parsePlanContent(PLAN_V1).templates.find((t) => t.key === 'pull')!;
const mkItem = (pos: number, o: Partial<SessionItemRow> = {}): SessionItemRow => ({
  id: `i${pos}`, session_id: 's', position: pos, template_item_position: pos, planned_exercise_id: `e${pos}`,
  exercise_id: `e${pos}`, status: 'pending', substitution_reason: null, substitution_note: null, skip_reason: null,
  deferred: false, target: pull.items[pos], note: null, started_at: null, finished_at: null, ...o,
});
const fi = (item: SessionItemRow): FlowItem => ({ item, loadStepKg: 5, fallbackWorkingKg: null });
const done = (itemId: string, setType: 'warmup' | 'working', idx: number, o: Partial<SetRow> = {}): SetRow => ({
  id: `${itemId}${setType}${idx}`, session_id: 's', session_item_id: itemId, exercise_id: 'x', set_index: idx, set_type: setType,
  target_kg: null, target_rep_min: null, target_rep_max: null, reps: 10, weight_kg: 30, seconds: null, kg_change_reason: null,
  kg_change_note: null, feel: null, note: null, completed: true, completed_at: null, ...o,
});
const session = { warmup: { cardio: null, mobility_done: true }, is_backfill: false };

describe('session-flow', () => {
  it('chưa khởi động → bước khởi động', () => {
    expect(nextStep({ warmup: null, is_backfill: false }, [fi(mkItem(0))], []).type).toBe('warmup');
  });
  it('bài chưa bắt đầu → vào thẳng hiệp làm nóng 1 (không có bước "Bắt đầu bài")', () => {
    expect(nextStep(session, [fi(mkItem(0))], [])).toMatchObject({ type: 'set', order: 1, total: 1, planned: { setType: 'warmup', index: 1 } });
    const s = nextStep(session, [fi(mkItem(0, { status: 'in_progress' }))], []);
    expect(s).toMatchObject({ type: 'set', planned: { setType: 'warmup', index: 1, targetKg: 25 } });
  });
  it('sau 2 làm nóng + 1 hiệp chính → hiệp chính 2', () => {
    const it0 = mkItem(0, { status: 'in_progress' });
    const s = nextStep(session, [fi(it0)], [done('i0', 'warmup', 1), done('i0', 'warmup', 2), done('i0', 'working', 1)]);
    expect(s).toMatchObject({ type: 'set', planned: { setType: 'working', index: 2 } });
  });
  it('xong hết hiệp → cần đánh dấu done, chuyển bài tiếp', () => {
    const it0 = mkItem(0, { status: 'in_progress' });
    const sets = [done('i0', 'warmup', 1), done('i0', 'warmup', 2), done('i0', 'working', 1), done('i0', 'working', 2), done('i0', 'working', 3)];
    expect(itemsToMarkDone([fi(it0)], sets)).toEqual(['i0']);
    const s = nextStep(session, [fi({ ...it0, status: 'done' }), fi(mkItem(1))], sets);
    expect(s).toMatchObject({ type: 'set', order: 2, item: { id: 'i1' }, planned: { setType: 'warmup', index: 1 } });
  });
  it('"Để sau" đưa bài xuống cuối; "Bỏ bài" bị loại khỏi luồng', () => {
    const items = [fi(mkItem(0, { deferred: true })), fi(mkItem(1)), fi(mkItem(2, { status: 'skipped' }))];
    const s = nextStep(session, items, []);
    expect(s).toMatchObject({ type: 'set', item: { id: 'i1' }, order: 1, total: 2 });
  });
  it('tiếp tục từ dữ liệu DB: đúng bài, đúng hiệp; hết bài → tổng kết', () => {
    const items = [fi(mkItem(0, { status: 'done' })), fi(mkItem(1, { status: 'in_progress' }))];
    const sets = [done('i1', 'warmup', 1), done('i1', 'warmup', 2)];
    expect(nextStep(session, items, sets)).toMatchObject({ type: 'set', item: { id: 'i1' }, planned: { setType: 'working', index: 1 } });
    expect(nextStep(session, [fi(mkItem(0, { status: 'done' }))], [])).toEqual({ type: 'summary' });
  });
  it('đổi bài → bỏ kg kế hoạch của bài cũ, làm nóng tính theo kg lần trước của bài mới; đổi lại bài gốc → giữ kg', () => {
    const swapped = withoutPlannedKg(mkItem(0, { exercise_id: 'other', substitution_reason: 'busy' }));
    expect(swapped.target).toMatchObject({ target_kg: null, target_kg_per_set: null, sets: pull.items[0].sets });
    const planned = plannedFor({ item: swapped, loadStepKg: 5, fallbackWorkingKg: 60 });
    expect(planned.filter((p) => p.setType === 'working').every((p) => p.targetKg === null)).toBe(true);
    // lat pulldown warm-up 25kg of 35kg ≈ 71% → of 60kg ≈ 42.6 → 45 on a 5kg step
    expect(swapped.target.warmup_sets[0]).toEqual({ pct: 71, reps: 10 });
    expect(planned.find((p) => p.setType === 'warmup')?.targetKg).toBe(45);
    expect(plannedFor({ item: swapped, loadStepKg: 5, fallbackWorkingKg: null }).find((p) => p.setType === 'warmup')?.targetKg).toBeNull();
    const back = mkItem(0, { substitution_reason: 'busy' });
    expect(withoutPlannedKg(back)).toBe(back);
  });
  it('tiến độ chỉ đếm hiệp chính, bỏ bài bị bỏ qua', () => {
    const items = [fi(mkItem(0, { status: 'in_progress' })), fi(mkItem(1, { status: 'skipped' }))];
    expect(flowProgress(items, [done('i0', 'warmup', 1), done('i0', 'working', 1)])).toEqual({ done: 1, total: 3 });
  });
});

describe('lưu lạc quan', () => {
  const it0 = mkItem(0, { status: 'in_progress' });
  const p = (set: SetRow, state: PendingSet['state'] = 'saving'): PendingSet => ({ set, state });

  it('hiệp đang lưu tính là xong ngay → luồng sang hiệp kế', () => {
    const db = [done('i0', 'warmup', 1)];
    const merged = withPending(db, [p(done('i0', 'warmup', 2))]);
    expect(nextStep(session, [fi(it0)], merged)).toMatchObject({ planned: { setType: 'working', index: 1 } });
  });
  it('hiệp đang lưu thay hàng DB cùng ô (sửa / thử lại), không nhân đôi', () => {
    const db = [done('i0', 'warmup', 1, { reps: 8 })];
    const merged = withPending(db, [p(done('i0', 'warmup', 1, { id: 'tmp', reps: 12 }))]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'tmp', reps: 12 });
  });
  it('lỗi → giữ số, đánh dấu failed; thử lại thay bản cũ; lưu xong → bỏ khỏi danh sách chờ', () => {
    const s1 = done('i0', 'working', 1);
    let pending = upsertPending([], p(s1));
    pending = markPending(pending, setKey(s1), 'failed');
    expect(pending).toEqual([{ set: s1, state: 'failed' }]);
    pending = upsertPending(pending, p({ ...s1, reps: 9 }));
    expect(pending).toEqual([{ set: { ...s1, reps: 9 }, state: 'saving' }]);
    expect(markPending(pending, setKey(s1), 'saved')).toEqual([]);
  });
});
