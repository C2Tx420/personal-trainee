import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { IconCheck, IconClose, IconInfo } from './icons';
import { t } from '@/i18n';

/** Why a toast went away — "timeout" is when a deferred action (delete after undo window) should run. */
export type ToastEnd = 'timeout' | 'action' | 'dismiss' | 'replaced';
export type ToastOptions = {
  message: ReactNode;
  tone?: 'ok' | 'bad' | 'info';
  /** e.g. an undo button */
  action?: { label: string; onClick: () => void };
  durationMs?: number;
  onEnd?: (reason: ToastEnd) => void;
};
type Shown = ToastOptions & { id: number };

const Ctx = createContext<(o: ToastOptions) => void>(() => undefined);

/** Show a toast: "Đã lưu", a network error, or "Đã xoá · Hoàn tác". One at a time; a new one replaces the last. */
export function useToast(): (o: ToastOptions) => void {
  return useContext(Ctx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [cur, setCur] = useState<Shown | null>(null);
  const seq = useRef(0);
  const curRef = useRef<Shown | null>(null);

  const end = useCallback((id: number, reason: ToastEnd) => {
    const c = curRef.current;
    if (!c || c.id !== id) return;
    curRef.current = null;
    setCur(null);
    c.onEnd?.(reason);
  }, []);

  const show = useCallback(
    (o: ToastOptions) => {
      if (curRef.current) end(curRef.current.id, 'replaced');
      const next = { ...o, id: ++seq.current };
      curRef.current = next;
      setCur(next);
    },
    [end],
  );

  useEffect(() => {
    if (!cur) return;
    const ms = cur.durationMs ?? (cur.action ? 5000 : 2500);
    const id = setTimeout(() => end(cur.id, 'timeout'), ms);
    return () => clearTimeout(id);
  }, [cur, end]);

  return (
    <Ctx.Provider value={show}>
      {children}
      {cur && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),12px)+5.5rem)] z-[60] px-3">
          <div
            key={cur.id}
            role={cur.tone === 'bad' ? 'alert' : 'status'}
            className="glass-strong anim-toast pointer-events-auto mx-auto flex max-w-md items-center gap-2.5 rounded-[18px] py-2 pr-2 pl-3.5 text-sm font-medium shadow-[0_8px_30px_rgba(0,0,0,0.35)]"
          >
            {cur.tone === 'bad' ? (
              <IconInfo className="size-[18px] shrink-0 text-bad" />
            ) : cur.tone === 'info' ? (
              <IconInfo className="size-[18px] shrink-0 text-info" />
            ) : (
              <IconCheck className="size-[18px] shrink-0 text-ok" />
            )}
            <div className="min-w-0 flex-1 py-1">{cur.message}</div>
            {cur.action && (
              <button
                type="button"
                className="h-8 shrink-0 rounded-full px-3 text-sm font-bold text-accent active:bg-accent-soft"
                onClick={() => {
                  const a = cur.action!;
                  end(cur.id, 'action');
                  a.onClick();
                }}
              >
                {cur.action.label}
              </button>
            )}
            <button type="button" aria-label={t('Đóng')} className="grid size-8 shrink-0 place-items-center rounded-full text-muted active:bg-white/5" onClick={() => end(cur.id, 'dismiss')}>
              <IconClose className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
