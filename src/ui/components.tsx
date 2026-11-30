import { type ButtonHTMLAttributes, type CSSProperties, createContext, type InputHTMLAttributes, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { svgDataUrl } from '@/engine/svg-validate';
import type { SessionKind } from '@/engine/schedule';
import { IconBack, IconChevronRight, IconClose } from './icons';
import { KIND_COLOR } from './kind';
import { t } from '@/i18n';

export function cx(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(' ');
}

/**
 * Sticky glass header class (used by Page and the workout flow). The top padding is the
 * safe area; each header sets its own min-height on top of it so content never hugs the
 * bottom edge on notch / Dynamic Island phones.
 */
export const GLASS_HEADER = 'glass-strong sticky top-0 z-20 -mx-4 border-x-0 border-t-0 pt-[env(safe-area-inset-top)]';

/** App-wide banners (resume workout, DB outdated…) that Page renders right under its header. */
export const PageBanners = createContext<ReactNode>(null);

// ───────────────────────── Page layout
export function Page({
  title,
  back,
  right,
  children,
  wide,
}: {
  title: ReactNode;
  back?: string | true;
  right?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const nav = useNavigate();
  const banners = useContext(PageBanners);
  return (
    <div className={cx('mx-auto w-full px-4 pb-32', wide ? 'max-w-3xl' : 'max-w-xl')}>
      <header className={cx(GLASS_HEADER, 'mb-4 flex min-h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 px-4')}>
        {back && (
          <button
            aria-label={t('Quay lại')}
            className="glass-subtle -ml-1 grid size-9 place-items-center rounded-full text-fg"
            onClick={() => (back === true ? nav(-1) : nav(back))}
          >
            <IconBack className="size-5" />
          </button>
        )}
        <h1 className="min-w-0 flex-1 truncate text-[19px] font-bold tracking-tight">{title}</h1>
        {right}
      </header>
      {banners}
      {children}
    </div>
  );
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <section
      onClick={onClick}
      className={cx('glass rounded-card mb-3 p-4', onClick && 'cursor-pointer active:bg-white/[0.04]', className)}
    >
      {children}
    </section>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-6 mb-2 flex items-end justify-between px-1">
      <h2 className="text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">{children}</h2>
      {right}
    </div>
  );
}

// ───────────────────────── Buttons
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'ok';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  block?: boolean;
};

export function Button({ variant = 'secondary', size = 'md', block, className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={cx(
        'rounded-ctl inline-flex items-center justify-center gap-2 font-semibold transition select-none active:scale-[0.985] disabled:opacity-40 disabled:active:scale-100',
        size === 'sm' && 'h-9 px-3 text-sm',
        size === 'md' && 'h-11 px-4',
        size === 'lg' && 'h-13 px-5 text-lg',
        size === 'xl' && 'h-16 px-6 text-xl',
        (variant === 'primary' || variant === 'ok') && 'bg-accent font-bold text-accent-fg active:brightness-95',
        variant === 'secondary' && 'glass-subtle text-fg active:bg-white/[0.08]',
        variant === 'ghost' && 'text-muted active:bg-white/5',
        variant === 'danger' && 'border border-bad/25 bg-bad-soft text-bad',
        block && 'w-full',
        className,
      )}
    />
  );
}

// ───────────────────────── Form
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="mb-3 block min-w-0">
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

/** w-full by default, unless className already sets a width (avoids 2 conflicting width classes). */
const hasWidth = (c?: string) => !!c && /(^|\s)(max-|min-)?w-/.test(c);

const FIELD = 'glass-input rounded-ctl min-w-0 text-base text-fg outline-none placeholder:text-muted/60 focus:border-accent/70';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(FIELD, 'h-11 px-3.5', !hasWidth(props.className) && 'w-full', props.className)} />;
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(FIELD, 'p-3.5', !hasWidth(props.className) && 'w-full', props.className)} />;
}

/** Large number input with −/+ buttons (used in the workout flow). */
export function Stepper({
  value,
  onChange,
  step,
  unit,
  label,
  allowEmpty,
  min = 0,
  onStep,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  step: number;
  unit: string;
  label: string;
  allowEmpty?: boolean;
  min?: number;
  /** custom −/+ (e.g. pin to pin on lb stacks) instead of ± step */
  onStep?: (dir: 1 | -1) => void;
}) {
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  const btn = 'glass-subtle rounded-ctl grid size-14 shrink-0 place-items-center text-3xl font-light text-fg active:bg-white/[0.08]';
  return (
    <div className="flex items-center gap-2" aria-label={label}>
      <button type="button" aria-label={t('Giảm {label}', { label })} className={btn} onClick={() => (onStep ? onStep(-1) : onChange(Math.max(min, (value ?? 0) - step)))}>
        −
      </button>
      <div className="glass-input rounded-ctl flex h-14 min-w-0 flex-1 items-baseline justify-center gap-1 px-2 pt-2.5">
        <input
          inputMode="decimal"
          aria-label={label}
          className="num w-full min-w-0 bg-transparent text-center text-[40px] leading-none outline-none"
          value={value === null ? '' : fmt(value)}
          placeholder={allowEmpty ? '—' : '0'}
          onChange={(e) => {
            const raw = e.target.value.replace(',', '.').trim();
            if (raw === '') return onChange(allowEmpty ? null : 0);
            const n = Number(raw);
            if (!Number.isNaN(n)) onChange(n);
          }}
        />
        <span className="shrink-0 text-sm text-muted">{unit}</span>
      </div>
      <button type="button" aria-label={t('Tăng {label}', { label })} className={btn} onClick={() => (onStep ? onStep(1) : onChange((value ?? 0) + step))}>
        +
      </button>
    </div>
  );
}

export function Chip({
  active,
  children,
  onClick,
  tone = 'accent',
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
  tone?: 'accent' | 'ok' | 'warn' | 'bad';
}) {
  const on = {
    accent: 'border-accent/60 bg-accent-soft text-accent',
    ok: 'border-ok/45 bg-ok-soft text-ok',
    warn: 'border-warn/45 bg-warn-soft text-warn',
    bad: 'border-bad/45 bg-bad-soft text-bad',
  }[tone];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'h-10 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition',
        active ? on : 'border-line bg-card-2 text-fg active:bg-white/[0.08]',
      )}
    >
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'ok' | 'warn' | 'bad' | 'accent' | 'info' }) {
  const cls = {
    muted: 'bg-white/[0.07] text-muted',
    ok: 'bg-ok-soft text-ok',
    warn: 'bg-warn-soft text-warn',
    bad: 'bg-bad-soft text-bad',
    accent: 'bg-accent-soft text-accent',
    info: 'bg-info-soft text-info',
  }[tone];
  return (
    <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ring-1 ring-white/[0.06] ring-inset', cls)}>{children}</span>
  );
}

export function Banner({
  tone = 'info',
  children,
  action,
  onClick,
  icon,
}: {
  tone?: 'info' | 'warn' | 'bad' | 'ok' | 'accent';
  children: ReactNode;
  action?: ReactNode;
  onClick?: () => void;
  icon?: ReactNode;
}) {
  const cls = {
    info: 'bg-info-soft text-info ring-info/15',
    warn: 'bg-warn-soft text-warn ring-warn/20',
    bad: 'bg-bad-soft text-bad ring-bad/20',
    ok: 'bg-ok-soft text-ok ring-ok/20',
    accent: 'bg-accent-soft text-accent ring-accent/25',
  }[tone];
  return (
    <div
      role={onClick ? 'button' : 'status'}
      onClick={onClick}
      className={cx(
        'rounded-ctl mb-2 flex items-center gap-3 px-3.5 py-3 text-sm font-medium ring-1 ring-inset',
        cls,
        onClick && 'cursor-pointer active:brightness-110',
      )}
    >
      {icon && <span className="shrink-0 [&>svg]:size-[18px]">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function ProgressBar({ value, max, tone = 'accent' }: { value: number; max: number; tone?: 'accent' | 'ok' | 'warn' }) {
  const pct = max <= 0 ? 0 : Math.min(100, (value / max) * 100);
  const c = { accent: 'bg-accent', ok: 'bg-ok', warn: 'bg-warn' }[tone];
  return (
    <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div className={cx('h-full rounded-full transition-all duration-500', c)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-ctl border border-line bg-card-2 px-3 py-2.5">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="num mt-0.5 text-[26px] leading-tight">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-card border border-dashed border-line p-6 text-center text-sm text-muted">{children}</div>;
}

export function Spinner({ label = t('Đang tải…') }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      {label}
    </div>
  );
}

/** Full-screen launch screen — mirrors the static splash in index.html so the hand-off is seamless. */
export function Splash({ label }: { label?: string }) {
  return (
    <div className="fixed inset-0 grid place-items-center px-6" role="status">
      <div className="flex flex-col items-center">
        <img src="/icons/favicon.svg" alt="" className="mb-4 size-16 rounded-[18px]" />
        <div className="text-xl font-bold tracking-tight">Personal <span className="text-accent">Trainee</span></div>
        <div className="mt-6 flex h-5 items-center gap-2 text-sm text-muted">
          <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent" />
          {label}
        </div>
      </div>
    </div>
  );
}

/** Placeholder cards while a page's first query loads — keeps the layout from jumping. */
export function Skeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div role="status" aria-label={t('Đang tải…')} className="animate-pulse">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="glass rounded-card mb-3 p-4">
          <div className="mb-3 h-4 w-2/5 rounded-full bg-white/[0.08]" />
          <div className="mb-2 h-3 w-full rounded-full bg-white/[0.05]" />
          <div className="h-3 w-3/4 rounded-full bg-white/[0.05]" />
        </div>
      ))}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return <Banner tone="bad">{error instanceof Error ? error.message : String(error)}</Banner>;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHEET_CLOSE_MS = 200;
/** Dragged further than this (px) or flicked down → close. */
const SHEET_DRAG_CLOSE = 90;

/**
 * Bottom sheet: slides up, swipe the handle / title down (or tap outside, ✕, Esc) to close.
 * `footer` stays pinned under the scrolling content, for the sheet's main button.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const [drag, setDrag] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const startY = useRef<{ y: number; t: number } | null>(null);

  const requestClose = useCallback(() => {
    if (leaving) return;
    if (reducedMotion()) return onClose();
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      setDrag(0);
      onClose();
    }, SHEET_CLOSE_MS);
  }, [leaving, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && requestClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, requestClose]);

  if (!open) return null;
  const dragging = startY.current !== null;
  return (
    <div
      className={cx('anim-fade fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm transition-opacity duration-200', leaving && 'opacity-0')}
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-label={title}
        className={cx(
          'glass-strong anim-sheet flex max-h-[88vh] w-full max-w-xl flex-col rounded-t-[calc(var(--radius-card)+6px)] border-b-0',
          !dragging && 'transition-transform duration-200 ease-out',
        )}
        style={{ transform: leaving ? 'translateY(100%)' : drag ? `translateY(${drag}px)` : undefined }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="shrink-0 touch-none px-4 pt-2.5 select-none"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            startY.current = { y: e.clientY, t: Date.now() };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => startY.current && setDrag(Math.max(0, e.clientY - startY.current.y))}
          onPointerUp={(e) => {
            const s = startY.current;
            startY.current = null;
            if (!s) return;
            const dy = e.clientY - s.y;
            const flick = dy > 30 && dy / Math.max(1, Date.now() - s.t) > 0.6;
            if (dy > SHEET_DRAG_CLOSE || flick) requestClose();
            else setDrag(0);
          }}
          onPointerCancel={() => {
            startY.current = null;
            setDrag(0);
          }}
        >
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/20" />
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="min-w-0 text-lg font-bold tracking-tight">{title}</h2>
            <IconButton label={t('Đóng')} onClick={requestClose}>
              <IconClose className="size-4" />
            </IconButton>
          </div>
        </div>
        <div className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4', !footer && 'safe-bottom')}>{children}</div>
        {footer && <div className="safe-bottom shrink-0 border-t border-line px-4 pt-3">{footer}</div>}
      </div>
    </div>
  );
}

export type SheetAction = { label: string; icon?: ReactNode; sub?: string; tone?: 'bad'; disabled?: boolean; onClick: () => void };

/** List of actions in a sheet (⋯ menus, the + button). Picking one closes the sheet first. */
export function ActionSheet({ open, onClose, title, actions }: { open: boolean; onClose: () => void; title: string; actions: SheetAction[] }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <ListGroup>
        {actions.map((a) => (
          <ListRow
            key={a.label}
            icon={a.icon}
            title={<span className={cx(a.tone === 'bad' && 'text-bad')}>{a.label}</span>}
            sub={a.sub}
            disabled={a.disabled}
            chevron={false}
            onClick={() => {
              onClose();
              a.onClick();
            }}
          />
        ))}
      </ListGroup>
    </Sheet>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-7 w-12 shrink-0 rounded-full transition',
        checked ? 'bg-accent' : 'bg-white/[0.12]',
      )}
    >
      <span className={cx('absolute top-0.5 size-6 rounded-full bg-white shadow-md transition-all', checked ? 'left-5.5' : 'left-0.5')} />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="glass-subtle rounded-ctl mb-3 flex p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 flex-1 rounded-[calc(var(--radius-ctl)-4px)] text-sm font-semibold transition',
            value === o.value ? 'bg-white/[0.1] text-fg' : 'text-muted',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The app is dark-only → drop the `@media (prefers-color-scheme:dark)` condition
 * in the SVG so it always uses dark colors, whatever the device setting.
 */
function forceDarkSvg(svg: string): string {
  return svg.replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*)\}\s*<\/style>/, '$1</style>');
}

/** Exercise illustration — rendered via <img>, so scripts inside the SVG never run. */
export function ExerciseImg({ svg, name, className }: { svg: string | null | undefined; name: string; className?: string }) {
  const frame = 'rounded-ctl aspect-[8/5] ring-1 ring-line';
  if (!svg) {
    return (
      <div className={cx('grid place-items-center bg-white/[0.04] text-xs text-muted', frame, hasWidth(className) ? '' : 'w-full', className)}>
        {t('Chưa có hình')}
      </div>
    );
  }
  return <img src={svgDataUrl(forceDarkSvg(svg))} alt={t('Hình minh hoạ: {name}', { name })} className={cx(frame, hasWidth(className) ? '' : 'w-full', className)} />;
}

// ───────────────────────── Surfaces (plan 1.1.0 §19.2–19.3)

/** Round icon-only button; `label` is the accessible name. */
export function IconButton({
  label,
  children,
  onClick,
  variant = 'subtle',
  className,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  variant?: 'subtle' | 'ghost' | 'accent';
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cx(
        'grid size-9 shrink-0 place-items-center rounded-full transition active:scale-95',
        variant === 'subtle' && 'glass-subtle text-muted active:text-fg',
        variant === 'ghost' && 'text-muted active:bg-white/5',
        variant === 'accent' && 'bg-accent text-accent-fg',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** iOS-style group of rows sharing one card (settings, menus, short lists). */
export function ListGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('glass rounded-card mb-3 divide-y divide-line overflow-hidden', className)}>{children}</div>;
}

export function ListRow({
  icon,
  title,
  sub,
  right,
  kind,
  onClick,
  chevron = !!onClick,
  disabled,
}: {
  icon?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  /** colored bar on the left for a session kind */
  kind?: SessionKind | null;
  onClick?: () => void;
  chevron?: boolean;
  disabled?: boolean;
}) {
  const body = (
    <>
      {kind && <span className="w-1 self-stretch rounded-full" style={{ background: KIND_COLOR[kind] }} aria-hidden />}
      {icon && <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-card-2 text-muted [&>svg]:size-[18px]">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        {sub && <span className="block text-[13px] text-muted">{sub}</span>}
      </span>
      {right}
      {chevron && <IconChevronRight className="size-4 shrink-0 text-muted" />}
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-3.5 py-3 text-left';
  return onClick ? (
    <button type="button" disabled={disabled} onClick={onClick} className={cx(cls, 'active:bg-white/[0.04] disabled:opacity-40')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Main button pinned to the bottom of the screen (over the safe area). Leaves a spacer in the
 * page so the last content is never hidden (`spacer={false}` when the page pads itself);
 * `aboveTabBar` on tab pages.
 */
export function StickyFooter({ children, aboveTabBar, spacer = true }: { children: ReactNode; aboveTabBar?: boolean; spacer?: boolean }) {
  return (
    <>
      {spacer && <div className="h-20" aria-hidden />}
      <div
        className={cx(
          'fixed inset-x-0 z-30 px-3',
          aboveTabBar ? 'bottom-[calc(max(env(safe-area-inset-bottom),12px)+4.75rem)]' : 'bottom-0 pb-[max(env(safe-area-inset-bottom),12px)]',
        )}
      >
        <div className="mx-auto max-w-xl">{children}</div>
      </div>
    </>
  );
}

/** A number that matters (weight, sessions this week): small label, big number, optional unit and note. */
export function BigStat({ label, value, unit, sub, tone }: { label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-muted">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="num text-[34px] leading-none">{value}</span>
        {unit && <span className="text-sm font-medium text-muted">{unit}</span>}
      </div>
      {sub && <div className={cx('mt-1 text-[13px]', tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-bad' : 'text-muted')}>{sub}</div>}
    </div>
  );
}

/** Circular progress; children sit in the middle. */
export function Ring({ value, max, size = 64, stroke = 6, color = 'var(--accent)', children, label }: { value: number; max: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemax={max}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-inset)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

/** The one emphasized block of a page, tinted by the session kind. */
export function Hero({
  kind,
  eyebrow,
  title,
  meta,
  children,
  className,
}: {
  kind?: SessionKind | null;
  eyebrow?: ReactNode;
  title: ReactNode;
  /** small text on the right of the title (e.g. "5 bài · ~55′") */
  meta?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const style = (kind ? { '--k': KIND_COLOR[kind] } : undefined) as CSSProperties | undefined;
  return (
    <section className={cx('hero mb-3 p-[18px] pb-3.5', className)} style={style}>
      {eyebrow && <div className="text-xs font-bold tracking-[0.08em] text-[var(--k,var(--muted))] uppercase">{eyebrow}</div>}
      <div className="mt-1 mb-1 flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 text-[30px] leading-[1.08] font-bold tracking-tight">{title}</h2>
        {meta && <span className="shrink-0 text-sm font-medium whitespace-nowrap text-muted">{meta}</span>}
      </div>
      {children}
    </section>
  );
}
