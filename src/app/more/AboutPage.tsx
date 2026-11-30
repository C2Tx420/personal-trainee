import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthGate';
import { useAppMeta } from '@/data/queries';
import { intlLocale, t } from '@/i18n';
import { startUpdate } from '@/auth/UpdatePrompt';
import { releaseLabel, useSwUpdate } from '@/lib/sw-update';
import { APP_VERSION, BUILD_TIME, GIT_SHA, PLAN_DOC_VERSION } from '@/lib/version';
import { Button, Card, Page } from '@/ui/components';
import { IconChevronRight } from '@/ui/icons';
import { RELEASES, releaseDate } from '../whats-new';

export function AboutPage() {
  const nav = useNavigate();
  const { signOut } = useAuth();
  const meta = useAppMeta();
  const update = useSwUpdate();
  const built = new Date(BUILD_TIME).toLocaleDateString(intlLocale());
  return (
    <Page title={t('Cài đặt & giới thiệu')} back="/more">
      <Card>
        <div className="mb-1 text-lg font-bold">Personal Trainee</div>
        <div className="tabular text-sm" data-testid="version-line">
          {t('Phiên bản {v}', { v: APP_VERSION })} ({GIT_SHA}) · build {built} · Plan {PLAN_DOC_VERSION} · DB {meta.data?.schema_version ?? '…'}
        </div>
        {update.available && (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
            <div className="min-w-0 text-sm">
              <div className="font-semibold text-accent">{t('Có phiên bản mới')}</div>
              <div className="truncate text-xs text-muted">
                {update.stalled ? t('Chưa cài được — đóng hẳn app rồi mở lại') : update.latest ? releaseLabel(update.latest) : ''}
              </div>
            </div>
            {!update.stalled && (
              <Button variant="primary" size="sm" onClick={() => startUpdate(true)}>
                {t('Cập nhật ngay')}
              </Button>
            )}
          </div>
        )}
      </Card>
      <Card onClick={() => nav('/more/whats-new')}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold">{t('Có gì mới')}</div>
            <div className="truncate text-sm text-muted">{releaseDate(RELEASES[0])} · {RELEASES[0].title}</div>
          </div>
          <IconChevronRight className="size-4 text-muted" />
        </div>
      </Card>
      <Button variant="danger" block onClick={() => void signOut()}>
        {t('Đăng xuất')}
      </Button>
    </Page>
  );
}
