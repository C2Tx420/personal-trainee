import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { APP_VERSION, BUILD_TIME, GIT_SHA } from './version';

/**
 * Service worker updates (§15.4, plan 1.1.0 §19 U15): a newer build is only announced
 * (UpdatePrompt); it installs when he taps "Cập nhật", never on its own.
 * - detected on open / resume (/version.json) and every 30 min (service worker update check);
 * - "Để sau" hides the prompt until the app is opened again; About keeps the button;
 * - not shown inside the workout flow.
 *
 * A release is identified by its build (git SHA + build time), not by package.json's version,
 * which stays the same across deploys.
 */
const CHECK_EVERY_MS = 30 * 60_000;
/** skipWaiting normally hands over in < 1 s; past this, reload anyway. */
const APPLY_TIMEOUT_MS = 6000;
/** Tapped "Cập nhật" this many times for the same build and still not on it → ask for a full restart. */
const MAX_ATTEMPTS = 2;

export type Release = { version: string; sha: string; builtAt: string };

/** The build that is running now. */
export const CURRENT_RELEASE: Release = { version: APP_VERSION, sha: GIT_SHA, builtAt: BUILD_TIME };

let available = false;
let stalled = false;
let dismissed = false;
let applying = false;
let latest: Release | null = null;
let registration: ServiceWorkerRegistration | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

let reloading = false;
function reloadOnce() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

async function fetchLatest(): Promise<Release | null> {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' });
    return r.ok ? ((await r.json()) as Release) : null;
  } catch {
    return null;
  }
}

const isNewer = (r: Release | null) => !!r && (r.sha !== GIT_SHA || r.builtAt !== BUILD_TIME);

// ── reload-loop guard (sessionStorage: survives the reload, not the app being closed)
const ATTEMPT_KEY = 'pt:update-attempt';
function attempts(target: Release): number {
  try {
    const a = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) ?? 'null') as { builtAt: string; n: number } | null;
    return a?.builtAt === target.builtAt ? a.n : 0;
  } catch {
    return 0;
  }
}
function countAttempt(target: Release) {
  try {
    sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify({ builtAt: target.builtAt, n: attempts(target) + 1 }));
  } catch {
    /* private mode */
  }
}

function announce(next: Release | null) {
  if (next) {
    // a different build than the one he dismissed → show the prompt again
    if (latest && latest.builtAt !== next.builtAt) dismissed = false;
    latest = next;
    stalled = attempts(next) >= MAX_ATTEMPTS;
  }
  available = true;
  emit();
}

async function check() {
  if (!navigator.onLine || applying) return;
  const next = await fetchLatest();
  if (!isNewer(next)) return;
  announce(next);
  void registration?.update().catch(() => undefined); // start downloading so "Cập nhật" is quick
}

export function startSwUpdates(): void {
  if (!('serviceWorker' in navigator)) return;

  // A new worker took over (this tab's update, another tab's, or an old tab left open):
  // reload so the page never keeps running old JS whose chunks were just purged from the cache.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) reloadOnce();
  });

  registerSW({
    immediate: true,
    onNeedRefresh() {
      if (latest) return announce(null);
      void fetchLatest().then((next) => announce(isNewer(next) ? next : null));
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      registration = reg;
      setInterval(() => {
        if (navigator.onLine && !reg.installing) void reg.update().catch(() => undefined);
      }, CHECK_EVERY_MS);
    },
  });

  void check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
}

/** "Để sau": hide the prompt until the app is opened again (or an even newer build lands). */
export function dismissUpdate(): void {
  dismissed = true;
  emit();
}

const UNLOCK_KEY = 'pt:update-unlocked';
const UNLOCK_TTL_MS = 60_000;
let unlockedByUpdate: boolean | null = null;

/** The app is about to reload itself for an update while it is unlocked → no PIN after it. */
export function rememberUnlock(): void {
  try {
    sessionStorage.setItem(UNLOCK_KEY, String(Date.now()));
  } catch {
    /* private mode — PIN again after the update */
  }
}

/**
 * The app reloaded itself for an update while it was unlocked → skip the PIN this once
 * (same tab, within 60 s). Read once per page load.
 */
export function takeUpdateUnlock(): boolean {
  if (unlockedByUpdate !== null) return unlockedByUpdate;
  try {
    const t = Number(sessionStorage.getItem(UNLOCK_KEY) ?? 0);
    sessionStorage.removeItem(UNLOCK_KEY);
    unlockedByUpdate = Date.now() - t < UNLOCK_TTL_MS;
  } catch {
    unlockedByUpdate = false;
  }
  return unlockedByUpdate;
}

/**
 * Install the new release and reload into it. Works whether the new worker is already waiting,
 * still installing, or not fetched yet; reloads anyway after a timeout.
 */
export function applySwUpdate(): void {
  if (applying) return;
  applying = true;
  emit();
  if (latest) countAttempt(latest);
  setTimeout(reloadOnce, APPLY_TIMEOUT_MS);
  const reg = registration;
  if (!reg) return reloadOnce();
  const go = (): void => {
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' }); // → controllerchange → reload
      return;
    }
    const installing = reg.installing;
    if (installing) {
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' || installing.state === 'activated') go();
        else if (installing.state === 'redundant') reloadOnce();
      });
      return;
    }
    // nothing pending: fetch the new worker now; if there is none it was already activated elsewhere
    void reg.update().then(() => (reg.waiting || reg.installing ? go() : reloadOnce()), reloadOnce);
  };
  go();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useSwUpdate(): {
  available: boolean;
  dismissed: boolean;
  stalled: boolean;
  applying: boolean;
  latest: Release | null;
} {
  return {
    available: useSyncExternalStore(subscribe, () => available),
    dismissed: useSyncExternalStore(subscribe, () => dismissed),
    stalled: useSyncExternalStore(subscribe, () => stalled),
    applying: useSyncExternalStore(subscribe, () => applying),
    latest: useSyncExternalStore(subscribe, () => latest),
  };
}

function builtLabel(builtAt: string): string | null {
  const t = new Date(builtAt);
  if (Number.isNaN(t.getTime())) return null;
  const fmt = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(fmt.formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/** "0.1.0 · a1b2c3d · 02/11 09:51" — version and commit alone repeat across deploys. */
export function releaseLabel(r: Release): string {
  const v = r.version.includes(r.sha) ? r.version : `${r.version} · ${r.sha}`;
  const when = builtLabel(r.builtAt);
  return when ? `${v} · ${when}` : v;
}

/** "02/11 09:51" — fits one line in the update prompt. */
export function releaseShort(r: Release): string {
  return builtLabel(r.builtAt) ?? r.version.split('+')[0];
}
