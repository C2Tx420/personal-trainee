import { useState } from 'react';
import { t } from '@/i18n';
import { type SessionKind, SESSION_KIND_LABEL } from '@/engine/schedule';
import { Button, cx } from '@/ui/components';
import { IconSwap } from '@/ui/icons';

/** Pick any lifting session from the plan; collapsed behind a small toggle (fits a flex-wrap row) unless `defaultOpen`. */
export function LiftSwap({
  title,
  options,
  hint,
  legsBlocked,
  disabled,
  defaultOpen = false,
  divider = true,
  onPick,
}: {
  title: string;
  options: SessionKind[];
  hint?: string | null;
  legsBlocked?: boolean;
  disabled?: boolean;
  defaultOpen?: boolean;
  divider?: boolean;
  onPick: (kind: SessionKind) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (options.length === 0) return null;
  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <IconSwap className="size-4" />
        {title}
      </Button>
    );
  }
  return (
    <div className={cx('mt-3 w-full', divider && 'border-t border-line pt-3')} data-testid="lift-swap">
      <p className="mb-2 text-sm text-muted">
        {hint ? t('{title} — {hint}:', { title, hint }) : `${title}:`}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((k) => (
          <Button key={k} variant="secondary" disabled={disabled} onClick={() => onPick(k)}>
            {SESSION_KIND_LABEL[k]}
          </Button>
        ))}
      </div>
      {legsBlocked && <p className="mt-2 text-xs text-muted">{t('Không có Legs: sát ngày cầu lông hoặc Chủ nhật.')}</p>}
    </div>
  );
}
