import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { API_URL, E2E_PIN, psql, supabaseEnv } from './env';
import { completeSet, enterPin, login, nav, reloadAndUnlock, SHOT_DIR, shot, shots, skipRest, unlock } from './helpers';

/**
 * Full-flow E2E on an iPhone viewport, run serially on a single page.
 * Each step saves a screenshot to e2e/screenshots/ + an index.html page for review.
 */
test.describe.configure({ mode: 'serial' });

let page: Page;
const errors: string[] = [];
const ROOT = path.resolve(import.meta.dirname, '..');
const COACH_ENV = { ...process.env, COACH_DATABASE_URL: 'postgresql://coach_readonly:coach-local-only@127.0.0.1:54322/postgres' };

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // The flow assumes Tue 27/10/2026 (Pull day, 59 days to Noel); every timestamp the app writes comes from this clock
  await page.clock.install({ time: new Date('2026-10-27T08:00:00+07:00') });
  // a phone that has never been asked about notifications (headless Chromium reports "denied")
  await page.addInitScript(() => Object.defineProperty(Notification, 'permission', { get: () => 'default' }));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_INTERNET_DISCONNECTED|getUserMedia/.test(m.text())) errors.push(m.text());
  });
});

test.afterAll(async () => {
  const cards = shots
    .map((s) => `<figure><a href="${s.file}"><img src="${s.file}" loading="lazy"></a><figcaption>${s.file.replace('.png', '')} — ${s.title}</figcaption></figure>`)
    .join('\n');
  fs.writeFileSync(
    path.join(SHOT_DIR, 'index.html'),
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>E2E screenshots</title>
<style>body{font:14px system-ui;margin:16px;background:#f4f5f7}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;align-items:start}
figure{margin:0;background:#fff;border-radius:12px;padding:8px}img{width:100%;border-radius:8px;border:1px solid #e1e5ea}figcaption{margin-top:6px;font-weight:600}</style>
<h1>Personal Trainee — E2E (${new Date().toLocaleString('vi-VN')})</h1><main>${cards}</main>\n`,
  );
  await page.close();
});

test('01 đăng nhập + PIN', async () => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeVisible();
  await shot(page, '01-login', 'Đăng nhập (1 lần mỗi thiết bị)');
  await login(page);
  await shot(page, '02-pin', 'Khoá PIN 4 số');
  await enterPin(page, '0000');
  await expect(page.getByText('Sai PIN — còn 4 lần thử')).toBeVisible();
  await shot(page, '03-pin-wrong', 'PIN sai — đếm ở server, còn 4 lần');
  await unlock(page);
});

test('02 Hôm nay (luôn giao diện tối, kể cả khi máy để chế độ sáng)', async () => {
  // first open after an update: "Có gì mới" once per device
  const news = page.getByRole('dialog', { name: 'Có gì mới' });
  await expect(news).toBeVisible();
  await expect(news.getByText('Vào thẳng hiệp đầu', { exact: true })).toBeVisible(); // first item of the newest release
  await shot(page, '03b-whats-new', 'Có gì mới — hiện 1 lần sau mỗi bản cập nhật');
  await news.getByRole('button', { name: 'Đã hiểu' }).click();
  await expect(news).toBeHidden();
  // then, first run on this device: ask for reminders right away
  const push = page.getByRole('dialog', { name: 'Bật nhắc nhở' });
  await expect(push).toBeVisible();
  await shot(page, '03c-push-prompt', 'Lần đầu mở: hỏi bật nhắc nhở ngay (không phải tự vào Cài đặt)');
  await push.getByRole('button', { name: 'Để sau' }).click();
  await expect(push).toBeHidden();
  await expect(page.getByText('Cable Lat Pulldown').first()).toBeVisible();
  await expect(page.getByText(/Noel · 25\/12/)).toBeVisible();
  await expect(page.getByText(/Còn 59 ngày/)).toBeVisible();
  // nothing to compare yet (one weigh-in, no lift done twice) → no progress card
  await expect(page.getByTestId('progress-card')).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(13, 19, 34)');
  await shot(page, '04-today', 'Hôm nay — buổi Pull, khởi động, đếm ngược mốc Noel (bảng màu Tide)');

  // skip the day with a reason, then undo
  await page.getByRole('button', { name: 'Nghỉ buổi này' }).click();
  await page.getByRole('button', { name: 'Bận việc' }).click();
  await shot(page, '04b-skip-day', 'Nghỉ buổi này: chọn lý do / ghi chú cho coach');
  await page.getByRole('button', { name: /Lưu — nghỉ buổi này/ }).click();
  await expect(page.getByText('Đã nghỉ')).toBeVisible();
  expect(psql("select status || ':' || note from workout_sessions where kind = 'pull' and status = 'skipped'")).toBe('skipped:Bận việc');
  await page.getByRole('button', { name: 'Huỷ', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bắt đầu buổi tập' })).toBeVisible();
});

test('03 thư viện bài tập + lịch sử', async () => {
  await page.getByRole('link', { name: 'Bài tập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bài tập' })).toBeVisible();
  await shot(page, '06-exercises', 'Thư viện bài tập (đang dùng) — hình SVG');
  await page.getByRole('button', { name: /Machine Chest Press/ }).first().click();
  await expect(page.getByText('Lịch sử tạ')).toBeVisible();
  await expect(page.getByText('27×12').first()).toBeVisible();
  await shot(page, '07-exercise-detail', 'Chi tiết bài: hình, kỹ thuật, lịch sử buổi 26/10 (2 làm nóng 20kg + 3×27kg)');

  // the curl machine is a Matrix stack marked in lb
  await nav(page, '/exercises/machine_biceps_curl');
  const lb = page.getByRole('switch', { name: 'Máy chia nấc lb' });
  await expect(lb).toHaveAttribute('aria-checked', 'true'); // seed: lb stack
  await expect(page.getByText(/Máy cuốn tay trước/)).toBeVisible(); // old Vietnamese name kept as alias
  await lb.click();
  await expect(lb).toHaveAttribute('aria-checked', 'false');
  await lb.click();
  await expect(lb).toHaveAttribute('aria-checked', 'true');
  expect(psql("select load_step_kg from exercises where slug = 'machine_biceps_curl'")).toBe('4.50');

  // assisted machine: kg = assistance, flagged in the seed
  await nav(page, '/exercises/assisted_pull_up');
  await expect(page.getByRole('switch', { name: 'Máy trợ lực' })).toHaveAttribute('aria-checked', 'true');
});

test('04 luồng tập Pull: khởi động → làm nóng → đổi kg → tiếp tục sau khi tải lại', async () => {
  await page.getByRole('link', { name: 'Hôm nay', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu buổi tập' }).click();
  await expect(page.getByRole('heading', { name: 'Khởi động', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Bắt đầu đếm giờ' }).click();
  await page.getByRole('checkbox').check();
  await shot(page, '08-warmup', 'Bước khởi động: đồng hồ đi bộ 10′ + khớp');
  await page.getByRole('button', { name: 'Tiếp →' }).click();

  // no "Bắt đầu bài" step: straight to the first set
  await expect(page.getByRole('heading', { name: 'Cable Lat Pulldown' })).toBeVisible();
  await expect(page.getByText('Làm nóng 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'kg', exact: true })).toHaveValue('25');
  await shot(page, '10-set-warmup', 'Hiệp làm nóng 1 — thẻ hiệp ngay dưới tên bài, "Xong làm nóng · 25×10" dính đáy');
  await page.getByRole('button', { name: 'Cách tập' }).first().click();
  await expect(page.getByRole('dialog', { name: 'Cable Lat Pulldown' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Xong làm nóng · 25×10' }).click();
  // the rest dock shows at once (saved in the background); the next set is editable above it
  await expect(page.getByRole('timer', { name: 'Đồng hồ nghỉ' })).toBeVisible();
  await expect(page.getByText('Làm nóng 2', { exact: true })).toBeVisible();
  await page.getByRole('timer').getByRole('button', { name: '+15s' }).click();
  await shot(page, '11-rest', 'Đồng hồ nghỉ dạng dock: −15s / +15s / Bỏ qua, hiệp tiếp chỉnh được ở trên');
  await skipRest(page);
  await completeSet(page); // warm-up 2

  // Reload mid-session (once the saves landed) → PIN lock → resumes at working set 1
  await expect(page.getByRole('button', { name: /Làm nóng 2: / })).not.toHaveClass(/animate-pulse/);
  await page.waitForLoadState('networkidle');
  await page.reload();
  await enterPin(page, E2E_PIN);
  await expect(page.getByText('Hiệp chính 1/3', { exact: true })).toBeVisible({ timeout: 20_000 });
  await skipRest(page);

  await expect(page.getByRole('textbox', { name: 'kg', exact: true })).toHaveValue('35');
  await page.getByRole('button', { name: 'Giảm kg' }).click();
  await expect(page.getByTestId('kg-change')).toBeVisible();
  await page.getByRole('button', { name: 'Nặng quá' }).click();
  await page.getByRole('button', { name: 'Nặng', exact: true }).click();
  await shot(page, '12-kg-change', 'Không tập được 35kg → hạ 1 nấc (32kg) + lý do "Nặng quá"');
  await completeSet(page);
  await expect(page.getByText('Hiệp chính 2/3', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'kg', exact: true })).toHaveValue('32');
  // reason carried over → one line, tap to change
  await expect(page.getByRole('button', { name: 'Đổi lý do' })).toContainText('Nặng quá');
  await completeSet(page);
  await completeSet(page);
});

test('05 đổi bài (gõ máy thay thế) · để sau · bỏ bài · danh sách', async () => {
  await expect(page.getByRole('heading', { name: 'Chest-Supported Machine Row' })).toBeVisible();
  await page.getByRole('button', { name: 'Đổi bài', exact: true }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Bài thay thế').fill('may cheo tua nguc');
  await expect(dlg.getByText(/chính là bài đang đổi/)).toBeVisible();
  await expect(dlg.getByText(/Dùng tên mới/)).toHaveCount(0);
  await dlg.getByLabel('Bài thay thế').fill('Máy chèo ngồi Impulse');
  await dlg.getByPlaceholder('vd. máy hỏng, đổi sang tạ đơn').fill('phòng không có máy tựa ngực');
  await shot(page, '13-substitute', 'Đổi bài: chọn lý do + gõ tên máy thay thế (chưa có → bài tạm)');
  await dlg.getByRole('button', { name: 'Đổi & tập' }).click();
  await expect(page.getByRole('heading', { name: 'Máy chèo ngồi Impulse' })).toBeVisible();
  await expect(page.getByText(/Thay cho Chest-Supported Machine Row/)).toBeVisible();
  await shot(page, '14-provisional', 'Bài tạm đã thay — kg không lấy theo bài cũ; lần đầu thì tự nhập');
  await page.getByRole('button', { name: 'Để sau', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Seated Cable Row' })).toBeVisible();
  await page.getByRole('button', { name: 'Danh sách bài' }).click();
  await shot(page, '15-overview', 'Danh sách bài: xong / đang / để sau / đã đổi');
  await page.getByRole('button', { name: 'Đóng' }).click();

  await page.getByRole('button', { name: 'Thêm thao tác' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bỏ bài', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Máy bận lâu' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bỏ bài', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Cable Face Pull' })).toBeVisible();
  await page.getByRole('button', { name: 'Vừa', exact: true }).click();
  await page.getByRole('button', { name: 'Ghi chú hiệp' }).click();
  await page.getByPlaceholder('Ghi chú hiệp (vd. đau vai trái)').fill('hơi mỏi vai sau');

  // M3: on a slow network (1.5 s per save) the rest timer still shows in < 100 ms
  const sets = '**/rest/v1/workout_sets*';
  await page.route(sets, async (r) => {
    if (r.request().method() === 'POST') await new Promise((res) => setTimeout(res, 1500));
    await r.continue();
  });
  const ms = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const btn = [...document.querySelectorAll('button')].find((b) => /^Xong (hiệp|làm nóng) · /.test(b.textContent ?? ''))!;
        const t0 = performance.now();
        const obs = new MutationObserver(() => {
          if (document.querySelector('[role=timer]')) {
            obs.disconnect();
            resolve(performance.now() - t0);
          }
        });
        obs.observe(document.body, { childList: true, subtree: true });
        btn.click();
      }),
  );
  expect(ms).toBeLessThan(100);
  await page.unrouteAll({ behavior: 'wait' }); // let the delayed save finish
  await skipRest(page);

  // a save that fails: red dot + "Thử lại" banner, numbers kept; retry once the network is back
  await page.route(sets, (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
  await completeSet(page);
  const unsaved = page.getByText(/^1 hiệp chưa lưu được/);
  await expect(unsaved).toBeVisible();
  await expect(page.getByRole('button', { name: / · chưa lưu$/ })).toBeVisible(); // the set's red dot
  await shot(page, '15b-unsaved', 'Mất mạng lúc lưu: chấm đỏ + "Thử lại", số vẫn giữ');
  await page.unrouteAll({ behavior: 'wait' });
  await unsaved.click();
  await expect(unsaved).toBeHidden();
  await completeSet(page);

  await expect(page.getByRole('heading', { name: 'Machine Biceps Curl' })).toBeVisible();
  // lb stack: one tap on a pin, −/+ go pin to pin
  const kg = page.getByRole('textbox', { name: 'kg', exact: true });
  await page.getByTestId('lb-pins').getByRole('button', { name: /^40 lb/ }).click();
  await expect(kg).toHaveValue('18');
  await page.getByRole('button', { name: 'Tăng kg' }).click();
  await expect(kg).toHaveValue('23');
  await page.getByRole('button', { name: 'Giảm kg' }).click();
  await expect(kg).toHaveValue('18');
  await page.getByRole('button', { name: 'Nhẹ quá' }).click();
  await shot(page, '14b-lb-pins', 'Máy Matrix chia nấc lb: bấm 40 lb → ghi 18 kg, −/+ nhảy từng nấc');
  for (let i = 0; i < 3; i++) await completeSet(page);

  // the deferred exercise comes back at the end of the session
  await expect(page.getByRole('heading', { name: 'Máy chèo ngồi Impulse' })).toBeVisible();
  // never done before: no kg carried over from the replaced machine
  await expect(page.getByText(/^Lần đầu tập bài này/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'kg', exact: true })).toHaveValue('');
  for (let i = 0; i < 2; i++) await completeSet(page);
  await page.getByRole('textbox', { name: 'kg', exact: true }).fill('30');
  for (let i = 0; i < 3; i++) await completeSet(page);
});

test('06 tổng kết + chi tiết buổi', async () => {
  await expect(page.getByRole('heading', { name: 'Tổng kết buổi' })).toBeVisible();
  // plan deviations are folded under one line
  await page.getByText(/^Khác kế hoạch: 1 đổi bài · 6 hiệp đổi kg/).click();
  await expect(page.getByText(/Chest-Supported Machine Row → /)).toBeVisible();
  // one line per exercise, not per set
  await expect(page.getByText(/hiệp 1, 2, 3: kế hoạch 35kg → thực tế/)).toHaveCount(1);
  await page.getByLabel('Cảm nhận sau buổi').fill('Hơi mệt, ngủ 6 tiếng');
  await shot(page, '16-summary', 'Tổng kết: bài đổi, kg khác kế hoạch, khối lượng, cảm nhận');
  await page.getByRole('button', { name: 'Lưu & kết thúc' }).click();
  await expect(page.getByRole('heading', { name: /Pull · 27\/10/ })).toBeVisible();
  // backfill / edit the reflection while the week is not reviewed yet
  const reflection = page.getByLabel('Cảm nhận sau buổi');
  await expect(reflection).toHaveValue('Hơi mệt, ngủ 6 tiếng');
  await reflection.fill('Hơi mệt, ngủ 6 tiếng; kéo xô nặng');
  await page.getByRole('button', { name: 'Lưu cảm nhận' }).click();
  await expect(page.getByRole('button', { name: 'Lưu cảm nhận' })).toBeHidden();
  expect(psql("select reflection from workout_sessions where session_date = '2026-10-27' and kind = 'pull'")).toBe('Hơi mệt, ngủ 6 tiếng; kéo xô nặng');
  await shot(page, '17-session-detail', 'Chi tiết buổi đã lưu — sửa từng hiệp, xoá buổi');

  const n = psql("select count(*) from workout_sets s join workout_sessions w on w.id = s.session_id where w.session_date = '2026-10-27' and s.completed");
  expect(Number(n)).toBe(16); // lat pulldown 5 + face pull 3 + curl 3 + Impulse row 5
  expect(psql("select count(*) from workout_sets where kg_change_reason = 'too_heavy'")).toBe('3');
  expect(psql("select substitution_reason || '|' || substitution_note from workout_session_items where substitution_reason is not null")).toBe(
    'unavailable|phòng không có máy tựa ngực',
  );
  expect(psql("select available_at_gym from exercises where slug = 'chest_supported_machine_row'")).toBe('f');
  expect(psql("select string_agg(distinct s.weight_kg::text, ',') from workout_sets s join exercises e on e.id = s.exercise_id where e.slug = 'machine_biceps_curl'")).toBe('18.00');
});

test('07 tab Tập: tuần, biểu đồ, ghi nhanh bằng chữ, ghi bù, cầu lông', async () => {
  await page.getByRole('link', { name: 'Tập', exact: true }).click();
  await expect(page.getByTestId('week-sessions')).toContainText('2/3'); // gym days only — badminton is not a main session (v2.8)
  // pick the exercise for the charts from a searchable sheet
  await page.getByRole('button', { name: 'Chọn bài' }).click();
  await page.getByRole('dialog').getByPlaceholder('Tìm bài…').fill('lat');
  await page.getByRole('dialog').getByRole('button', { name: /Cable Lat Pulldown/ }).click();
  await expect(page.getByRole('button', { name: 'Chọn bài' })).toContainText('Cable Lat Pulldown');
  await page.getByRole('tab', { name: 'e1RM' }).click();
  await expect(page.getByText('Sức mạnh ước tính (e1RM)')).toBeVisible();
  await page.getByRole('tab', { name: 'Tạ', exact: true }).click();
  // 5 groups furthest outside the 10–20 band first, the rest under "Xem tất cả"
  await page.getByRole('button', { name: /^Xem tất cả \d+ nhóm/ }).click();
  await expect(page.getByTestId('muscle-sets')).toContainText('Ngực');
  await shot(page, '18-training', 'Tập: tổng kết tuần, khối lượng theo bài, tạ vs mục tiêu, lịch sử');

  await page.getByRole('button', { name: 'Ghi thêm buổi' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Ghi nhanh bằng chữ/ }).click();
  await page.getByLabel('Ghi chú buổi tập').fill(
    '24/10 legs\nwarm up 10p đi bộ 3.5-5\nđạp đùi\n2 set x 12 30kg\n3 set x 12 40kg\nmáy cuốn đùi\n3x12x20\nnhón gót máy cũ\n3 set x 15 40kg',
  );
  await shot(page, '19-quicklog-text', 'Ghi nhanh: dán ghi chú như tin nhắn');
  await page.getByRole('button', { name: 'Tách thành bài + hiệp →' }).click();
  await expect(page.getByText(/là làm nóng/)).toBeVisible();
  // unknown name "nhón gót máy cũ" has no match → pick an exercise
  await page.getByLabel('Chọn bài').fill('nhón');
  await page.getByRole('button', { name: /Machine Calf Raise/ }).click();
  await shot(page, '20-quicklog-preview', 'Ghi nhanh: xem trước — tự đánh dấu làm nóng, chọn bài cho tên lạ');
  await page.getByRole('button', { name: 'Lưu buổi tập' }).click();
  await expect(page.getByRole('heading', { name: /Legs · 24\/10/ })).toBeVisible();
  expect(psql("select 'nhón gót máy cũ' = any(aliases) from exercises where slug = 'calf_raise'")).toBe('t');

  await nav(page, '/training/backfill');
  await page.getByRole('button', { name: /Điền theo lộ trình/ }).click();
  await shot(page, '21-backfill', 'Ghi bù: điền theo lộ trình rồi sửa số');
  // a second Push → each working set vs the same set on 26/10 (27×12 ×3); then delete it again
  const kgBoxes = page.getByRole('textbox', { name: 'kg', exact: true });
  await kgBoxes.nth(2).fill('27');
  await kgBoxes.nth(3).fill('27');
  await kgBoxes.nth(4).fill('230'); // typo → asked to check, not blocked
  await expect(page.getByTestId('typo-guard')).toContainText('230 kg? Nặng nhất từng tập 27 kg');
  await kgBoxes.nth(4).fill('23');
  await expect(page.getByTestId('typo-guard')).toHaveCount(0);
  await page.getByRole('button', { name: 'Lưu buổi ghi bù' }).click();
  await expect(page.getByRole('heading', { name: /Push · 27\/10/ })).toBeVisible();
  await expect(page.getByTestId('set-trends')).toContainText('Machine Chest Press');
  await expect(page.getByLabel('hiệp 1: same, hiệp 2: same, hiệp 3: down')).toBeVisible();
  await shot(page, '21b-set-trends', 'So với lần trước: ↑ = ↓ từng hiệp chính');
  await page.getByRole('button', { name: 'Xoá buổi này' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xoá', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tập' })).toBeVisible();

  await nav(page, '/training/simple/badminton');
  await expect(page.getByText(/≈ 463 kcal/)).toBeVisible();
  await shot(page, '22-badminton', 'Ghi cầu lông: 75′ nhẹ ≈ 463 kcal (tham khảo, không ăn bù)');
});

test('08 cơ thể: cân + số đo, InBody', async () => {
  await page.getByRole('link', { name: 'Cơ thể', exact: true }).click();
  // weigh-in form lives in a sheet
  await page.getByRole('button', { name: 'Ghi cân' }).click();
  const form = page.getByRole('dialog', { name: 'Ghi cân' });
  await form.getByLabel('Cân nặng (kg)').fill('81,2');
  await form.getByRole('button', { name: /Số đo chính/ }).click();
  await form.getByLabel('Vòng eo (ngang rốn)').fill('96');
  await form.getByLabel('Vòng hông').fill('102');
  await form.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByText('Đã lưu')).toBeVisible();
  await expect(form).toBeHidden();

  // delete → undo within 5 s → the weigh-in is still there
  const count = () => psql('select count(*) from weight_logs');
  const before = count();
  await page.getByRole('button', { name: /^Xoá lần cân / }).first().click();
  await expect(page.getByText(/^Đã xoá lần cân/)).toBeVisible();
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await page.waitForTimeout(5500);
  expect(count()).toBe(before);
  await shot(page, '23-body', 'Cân tuần + biểu đồ có đường mục tiêu');
  await page.getByRole('tab', { name: 'Số đo' }).click();
  await page.getByLabel('Chọn số đo').selectOption({ label: 'Vòng eo (ngang rốn)' });
  await expect(page.getByText('WHR (eo/hông) gần nhất')).toBeVisible();
  await shot(page, '24-measurements', 'Số đo + WHR');
  await page.getByRole('button', { name: 'InBody' }).click();
  await expect(page.getByText(/Ước tính % mỡ tại các mốc/)).toBeVisible();
  await shot(page, '25-inbody', 'InBody: lần 26/10, ước tính mỡ tại từng mốc');
});

test('09 ảnh tiến độ: camera, xoá EXIF, nén 1080px, so sánh', async () => {
  // 2000×1500 JPEG with an APP1/Exif segment to test the metadata-stripping pipeline
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 2000;
    c.height = 1500;
    const g = c.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 2000, 1500);
    grd.addColorStop(0, '#f4a261');
    grd.addColorStop(1, '#264653');
    g.fillStyle = grd;
    g.fillRect(0, 0, 2000, 1500);
    g.fillStyle = '#fff';
    g.font = 'bold 160px sans-serif';
    g.fillText('ẢNH THỬ', 600, 800);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  });
  const raw = Buffer.from(b64, 'base64');
  const tiff = Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0, 0, 0, 0]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255]), payload]);
  const withExif = Buffer.concat([raw.subarray(0, 2), app1, raw.subarray(2)]);
  expect(withExif.includes(Buffer.from('Exif'))).toBe(true);
  const fixture = path.join(ROOT, 'test-results', 'photo-with-exif.jpg');
  fs.mkdirSync(path.dirname(fixture), { recursive: true });
  fs.writeFileSync(fixture, withExif);

  await page.getByRole('link', { name: 'Cơ thể', exact: true }).click();
  await page.getByRole('button', { name: 'Ảnh tiến độ' }).click();
  await page.getByRole('button', { name: 'Chụp bộ mới' }).click();
  await expect(page.locator('video')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800);
  await shot(page, '26-photo-capture', 'Chụp ảnh: camera + khung người hướng dẫn (camera giả lập)');
  for (const label of ['Nghiêng', 'Lưng', null]) {
    await page.getByTestId('photo-file').setInputFiles(fixture);
    if (label) await expect(page.getByRole('heading', { name: new RegExp(label) })).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'Ảnh tiến độ' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Ảnh back/ })).toBeVisible();
  await shot(page, '27-photos', 'Ảnh tiến độ: 3 góc, chỉ xem qua signed URL');

  // Check the real file in Storage: no EXIF left, long edge ≤ 1080
  const { SERVICE_ROLE_KEY } = supabaseEnv();
  const pathInBucket = psql("select storage_path from progress_photos where angle = 'front'");
  const res = await fetch(`${API_URL}/storage/v1/object/progress-photos/${pathInBucket}`, {
    headers: { Authorization: `Bearer ${SERVICE_ROLE_KEY}`, apikey: SERVICE_ROLE_KEY },
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  expect(bytes.subarray(0, 2).toString('hex')).toBe('ffd8');
  expect(bytes.includes(Buffer.from('Exif'))).toBe(false);
  let w = 0;
  let h = 0;
  for (let i = 2; i < bytes.length; ) {
    const marker = bytes[i + 1];
    const len = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      h = bytes.readUInt16BE(i + 5);
      w = bytes.readUInt16BE(i + 7);
      break;
    }
    i += 2 + len;
  }
  expect(Math.max(w, h)).toBe(1080);
  expect(psql("select public from storage.buckets where id = 'progress-photos'")).toBe('f');

  await page.getByRole('button', { name: 'So sánh' }).click();
  await shot(page, '28-photo-compare', 'So sánh ảnh — cạnh nhau');
  await page.getByRole('tab', { name: 'Trượt' }).click();
  await shot(page, '29-photo-slider', 'So sánh ảnh — thanh trượt chồng ảnh');
});

test('10 Claude Code: báo cáo tuần → draft + nhận xét → duyệt trong app', async () => {
  const report = JSON.parse(execSync('pnpm exec tsx scripts/weekly-report.ts --week 2026-10-26', { cwd: path.join(ROOT, 'coach'), env: COACH_ENV, encoding: 'utf8' }));
  expect(report.schema).toBe('coach-weekly/1');
  expect(report.training.done_sessions).toBeGreaterThanOrEqual(2);
  expect(report.training.kg_changes.filter((k: { reason: string }) => k.reason === 'too_heavy')).toHaveLength(3);
  expect(report.training.substitutions[0]).toMatchObject({ planned: 'chest_supported_machine_row', reason: 'unavailable' });
  expect(report.provisional_exercises).toHaveLength(1);
  expect(report.training.sessions.find((s: { kind: string }) => s.kind === 'pull')).toMatchObject({ reflection: 'Hơi mệt, ngủ 6 tiếng; kéo xô nặng' });
  expect(JSON.stringify(report)).not.toContain('storage_path');
  fs.mkdirSync(path.join(ROOT, 'test-results'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'test-results', 'coach-report.json'), JSON.stringify(report, null, 2));

  // Claude's changes: lat pulldown 35→32kg; add cable chest press; complete the provisional exercise; calories 1,900→1,850
  const content = report.active_plan.content;
  const pull = content.templates.find((t: { key: string }) => t.key === 'pull');
  pull.items[0].target_kg = 32;
  pull.items[0].coach_note = '3/3 hiệp "nặng quá" ở 35kg → 32kg; đủ 3×10 thì lên lại 35kg';
  pull.items[1].exercise = report.provisional_exercises[0].slug;
  pull.items[1].alternatives = ['one_arm_db_row', 'seated_cable_row'];
  const push = content.templates.find((t: { key: string }) => t.key === 'push');
  push.items[2] = { ...push.items[2], exercise: 'cable_fly', alternatives: ['pec_deck_fly'] };
  content.nutrition.calories_kcal = 1850;
  const svg = (slug: string, name: string) => fs.readFileSync(path.join(ROOT, 'supabase/seed/exercises', `${slug}.svg`), 'utf8').trim().replace(/aria-label="[^"]*"/, `aria-label="${name}"`);
  content.exercise_upserts = [
    {
      // `name_vi` on purpose: drafts written before the rename must still be accepted (plan v2.7 B13)
      slug: 'cable_fly', name_vi: 'Ép ngực cáp', aliases: ['cable fly', 'ép ngực cáp'], primary_muscle: 'chest', secondary_muscles: ['front_delt'],
      movement_pattern: 'isolation_push', kind: 'isolation', equipment: 'cable', load_step_kg: 2.5, is_time_based: false,
      cues: ['Khuỷu hơi cong cố định', 'Ép tay về giữa ngực, siết 1 giây'], common_mistakes: ['Biến thành động tác đẩy'], illustration_svg: svg('pec_deck_fly', 'Ép ngực cáp'),
    },
    {
      slug: report.provisional_exercises[0].slug, name_vi: 'Máy chèo ngồi Impulse', aliases: ['Máy chèo ngồi Impulse', 'chèo impulse'], primary_muscle: 'upper_back',
      secondary_muscles: ['lats', 'biceps'], movement_pattern: 'horizontal_pull', kind: 'compound', equipment: 'machine', load_step_kg: 5, is_time_based: false,
      cues: ['Ngực sát đệm', 'Kéo khuỷu ra sau, siết bả vai'], common_mistakes: ['Giật người'], illustration_svg: svg('chest_supported_machine_row', 'Máy chèo ngồi Impulse'),
    },
  ];
  const draftFile = path.join(ROOT, 'test-results', 'coach-draft.json');
  fs.writeFileSync(draftFile, JSON.stringify(content));
  const out = JSON.parse(
    execSync(`pnpm exec tsx scripts/submit-draft.ts --file "${draftFile}" --note "Kéo xô 35→32kg (3 hiệp nặng quá); hoàn thiện bài tạm máy chèo Impulse; ép ngực cáp thay pec deck; calo tham khảo 1.900→1.850; curl giữ 15kg — sẽ chỉnh theo nấc lb" --accept-warnings`, {
      cwd: path.join(ROOT, 'coach'), env: COACH_ENV, encoding: 'utf8',
    }),
  );
  const noteFile = path.join(ROOT, 'test-results', 'coach-note.md');
  fs.writeFileSync(
    noteFile,
    '**Tiến độ cân**: 81,2 kg (−0,8 so với 26/10) · Noel còn 8,3 tuần, cần −0,51 kg/tuần → đúng hướng.\n**Tập luyện**: 2/4 buổi tới T3, khởi động đủ. Kéo xô hụt ở 35kg (3 hiệp "nặng quá").\n**Đề xuất**: draft — kéo xô 32kg, ép ngực cáp thay pec deck, hoàn thiện bài máy chèo Impulse.',
  );
  execSync(`pnpm exec tsx scripts/add-review-note.ts --week 2026-10-26 --file "${noteFile}" --plan ${out.draft_id}`, { cwd: path.join(ROOT, 'coach'), env: COACH_ENV });

  // a second draft while one is pending: refused, unless --allow-pending (the app then offers to reject the older one)
  const submit2 = (flag: string) =>
    execSync(`pnpm exec tsx scripts/submit-draft.ts --file "${draftFile}" --note "Bản sửa lại: kéo xô 32kg; ép ngực cáp thay pec deck" --accept-warnings ${flag}`, {
      cwd: path.join(ROOT, 'coach'), env: COACH_ENV, encoding: 'utf8', stdio: 'pipe',
    });
  expect(() => submit2('')).toThrow(/bản nháp chờ duyệt/);
  submit2('--allow-pending');

  // The coach role cannot activate a plan
  expect(() => execSync(`psql "postgresql://coach_readonly:coach-local-only@127.0.0.1:54322/postgres" -c "update plan_versions set status='active'"`, { stdio: 'pipe' })).toThrow();

  // approve_plan_version checks "from today" against the server's date → back to the real clock
  await page.clock.setSystemTime(new Date());
  await reloadAndUnlock(page, '/');
  await expect(page.getByText('Có 2 lộ trình mới chờ duyệt')).toBeVisible();
  // real clock ≥ a week after the fake 27/10 → the "Để sau" snooze from test 02 has run out
  const pushPrompt = page.getByRole('dialog', { name: 'Bật nhắc nhở' });
  if (await pushPrompt.isVisible()) await pushPrompt.getByRole('button', { name: 'Để sau' }).click();

  // Week reviewed → the reflection is locked
  await nav(page, `/training/session/${psql("select id from workout_sessions where session_date = '2026-10-27' and kind = 'pull'")}`);
  await expect(page.getByLabel('Cảm nhận sau buổi')).toBeDisabled();
  await expect(page.getByText(/coach đã review — không ghi \/ sửa cảm nhận/)).toBeVisible();
  expect(() => psql("update workout_sessions set reflection = 'sửa' where session_date = '2026-10-27' and kind = 'pull'")).toThrow();

  await nav(page, '/');
  await expect(page.getByText('Nhận xét tuần mới từ coach')).toBeVisible();
  await shot(page, '30-today-draft', 'Hôm nay: banner lộ trình chờ duyệt + nhận xét coach');
  await page.getByText('Có 2 lộ trình mới chờ duyệt').click();
  await expect(page.getByText(/→ 32 kg/)).toBeVisible();
  await expect(page.getByText(/Còn 1 bản nháp cũ hơn đang chờ/)).toBeVisible();
  // stricter draft checks are shown (not blocking): the curl machine is an lb stack, 15 kg is off the ladder
  await expect(page.getByText(/Machine Biceps Curl" là máy nấc lb/)).toBeVisible();
  await page.getByRole('button', { name: 'Từ chối bản cũ' }).click();
  await expect(page.getByText(/bản nháp cũ hơn/)).toHaveCount(0);
  await shot(page, '31-plan-diff', 'Duyệt lộ trình: thay đổi theo buổi, tăng/giảm tạ, thư viện gọn, calo');
  await page.getByRole('button', { name: 'Duyệt', exact: true }).click();
  await shot(page, '32-approve', 'Duyệt: áp dụng hôm nay hoặc chọn ngày');
  await page.getByRole('dialog').getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(page.getByText('Đã duyệt — áp dụng từ hôm nay')).toBeVisible();
  await shot(page, '33-approved', 'Đã duyệt → bản mới đang dùng, bản cũ lưu trữ');
  expect(psql("select version_no || ':' || status from plan_versions order by version_no")).toBe('1:archived\n2:rejected\n3:active');
  expect(psql("select is_provisional::text || ':' || name from exercises where slug like 'user_%'")).toBe('false:Máy chèo ngồi Impulse');
});

test('11 Thêm: lộ trình, nhận xét, nhắc nhở, sao lưu, giới thiệu', async () => {
  await page.getByRole('link', { name: 'Thêm', exact: true }).click();
  await shot(page, '34-more', 'Tab Thêm');
  await page.getByText('Lộ trình', { exact: true }).click();
  await expect(page.getByText(/^Tuần \d+/).first()).toBeVisible();
  await expect(page.getByText(/^Giai đoạn /).first()).toBeVisible();
  await shot(page, '35-plans', 'Lộ trình theo tuần, gom theo giai đoạn mục tiêu');
  await nav(page, '/more/reviews');
  await expect(page.getByText(/Kéo xô hụt ở 35kg/)).toBeVisible();
  await shot(page, '36-reviews', 'Nhận xét coach');
  await nav(page, '/more/reminders');
  await expect(page.getByText('Review tuần với Claude Code')).toBeVisible();
  await shot(page, '37-reminders', 'Nhắc nhở: cân T2 06:30, review 10:00…');
  await nav(page, '/more/backup');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải file sao lưu' }).click()]);
  const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  expect(backup.schema).toBe('pt-backup/1');
  expect(backup.tables.workout_sets.length).toBeGreaterThan(20);
  expect(backup.tables).not.toHaveProperty('app_lock');
  expect(backup).not.toHaveProperty('photos');
  await shot(page, '38-backup', 'Sao lưu JSON (không kèm ảnh mặc định)');
  await nav(page, '/more/about');
  await expect(page.getByTestId('version-line')).toContainText('Plan 1.1.0');
  await expect(page.getByTestId('version-line')).toContainText('DB 20261108000100');
  await shot(page, '39-about', 'Giới thiệu: phiên bản app, plan, DB');
  await page.getByText('Có gì mới', { exact: true }).click();
  await expect(page.getByText('Bản đầu tiên')).toBeVisible();
  await expect(page.getByText(/Nhật ký kỹ thuật/)).toBeVisible();
  await shot(page, '39b-whats-new', 'Có gì mới: từng bản cập nhật bằng tiếng Việt, nhật ký kỹ thuật thu gọn');
  await nav(page, '/exercises');
  await page.getByRole('button', { name: 'Không có máy', exact: true }).click();
  await expect(page.getByText('Chest-Supported Machine Row', { exact: true })).toBeVisible();
  await shot(page, '40-unavailable', 'Bài đánh dấu "không có máy" — Claude không chọn lại');
});

test('12 mất mạng + khoá sau 5 lần sai PIN', async () => {
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cần kết nối mạng' })).toBeVisible();
  await shot(page, '41-offline', 'Mất mạng: màn "Cần kết nối mạng" (online-only)');
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nhập PIN' })).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await enterPin(page, '9999');
    await expect(page.getByText(`Sai PIN — còn ${4 - i} lần thử`)).toBeVisible();
  }
  await enterPin(page, '9999');
  await expect(page.getByText(/Sai 5 lần/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Đăng nhập' })).toBeVisible({ timeout: 10_000 });
  await shot(page, '42-locked-out', 'Sai PIN 5 lần → thu hồi phiên, phải đăng nhập lại');
  await login(page);
  await unlock(page);
  expect(errors).toEqual([]);
});

test('13 README screenshots (English UI)', async () => {
  const dir = path.join(ROOT, '.github/screenshots');
  // viewport only (tab bar included), like a phone screen
  const snap = async (file: string) => {
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(dir, `${file}.png`) });
  };
  const dismissPrompts = async () => {
    for (const [name, button] of [["What's new", 'Got it'], ['Turn on reminders', 'Later']]) {
      const d = page.getByRole('dialog', { name });
      if (await d.isVisible().catch(() => false)) await d.getByRole('button', { name: button }).click();
    }
  };

  await page.evaluate(() => localStorage.setItem('pt-locale', 'en'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Enter PIN' })).toBeVisible();
  await enterPin(page, E2E_PIN);
  await expect(page.getByRole('heading', { name: /Today/ })).toBeVisible({ timeout: 20_000 });
  await dismissPrompts();
  await snap('today');

  await nav(page, '/training');
  await snap('training');
  await nav(page, '/body');
  await snap('body');
  await nav(page, '/exercises/machine_chest_press');
  await expect(page.getByRole('heading', { name: 'Machine Chest Press' })).toBeVisible();
  await snap('exercise');
  await nav(page, `/more/plans/${psql("select id from plan_versions where status = 'active'")}`);
  await snap('plan-review');
  await nav(page, '/more/reviews');
  await snap('coach-review');
  await nav(page, `/training/session/${psql("select id from workout_sessions where session_date = '2026-10-27' and kind = 'pull'")}`);
  await snap('summary');

  await nav(page, '/');
  await page.getByRole('button', { name: 'Start workout' }).click();
  await page.getByRole('button', { name: 'Start timer' }).click();
  await page.getByRole('button', { name: 'Next →' }).click();
  const done = page.getByRole('button', { name: /^(Set|Warm-up) done · / });
  await expect(done).toBeVisible();
  await snap('set');
  await done.click();
  await expect(page.getByRole('timer', { name: 'Rest timer' })).toBeVisible();
  await snap('rest');
  await page.getByRole('timer', { name: 'Rest timer' }).getByRole('button', { name: 'Skip' }).click();

  await page.evaluate(() => localStorage.removeItem('pt-locale'));
  expect(errors).toEqual([]);
});
