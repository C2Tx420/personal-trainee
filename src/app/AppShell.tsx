import { useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAppMeta, useInProgress } from '@/data/queries';
import { useOnline } from '@/lib/hooks';
import { t } from '@/i18n';
import { MIN_SCHEMA_VERSION } from '@/lib/version';
import { Banner, cx, PageBanners } from '@/ui/components';
import { IconBook, IconChevronRight, IconDumbbell, IconMore, IconPulse, IconToday } from '@/ui/icons';
import { UpdatePrompt } from '@/auth/UpdatePrompt';
import { NotificationPrompt } from './NotificationPrompt';
import { WhatsNewSheet } from './WhatsNew';
import { useWhatsNewUnseen } from './whats-new';

const TABS = [
  { to: '/', label: t('Hôm nay'), Icon: IconToday, end: true },
  { to: '/training', label: t('Tập'), Icon: IconDumbbell },
  { to: '/exercises', label: t('Bài tập'), Icon: IconBook },
  { to: '/body', label: t('Cơ thể'), Icon: IconPulse },
  { to: '/more', label: t('Thêm'), Icon: IconMore },
];

export function AppShell() {
  const online = useOnline();
  const meta = useAppMeta();
  const inProgress = useInProgress();
  const loc = useLocation();
  const nav = useNavigate();
  const whatsNew = useWhatsNewUnseen();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  const dbOutdated = meta.data?.schema_version && meta.data.schema_version < MIN_SCHEMA_VERSION;

  const banners = (
    <>
      {dbOutdated && <Banner tone="bad">{t('Database cần chạy migration mới ({have} < {min})', { have: meta.data?.schema_version ?? '', min: MIN_SCHEMA_VERSION })}</Banner>}
      {/* Today's hero already offers "Tiếp tục" */}
      {inProgress.data && !loc.pathname.startsWith('/workout') && loc.pathname !== '/' && (
        <Banner tone="accent" onClick={() => nav(`/workout/${inProgress.data!.id}`)} action={<span className="flex items-center font-bold">{t('Tiếp tục')}<IconChevronRight className="size-4" /></span>}>
          {t('Đang có buổi tập dở')}
        </Banner>
      )}
    </>
  );

  return (
    <div className="min-h-dvh">
      {!online && (
        <div className="sticky top-0 z-40 bg-warn/90 px-4 pt-[calc(env(safe-area-inset-top)+0.375rem)] pb-1.5 text-center text-sm font-semibold text-black backdrop-blur" role="alert">
          {t('Mất kết nối — không lưu được cho tới khi có mạng')}
        </div>
      )}
      <PageBanners value={banners}>
        <Outlet />
      </PageBanners>
      <WhatsNewSheet blocked={!!inProgress.data || loc.pathname.startsWith('/workout') || loc.pathname === '/more/whats-new'} />
      {/* after "Có gì mới" is closed, one sheet at a time */}
      <NotificationPrompt blocked={whatsNew || !!inProgress.data || loc.pathname.startsWith('/workout') || loc.pathname === '/more/reminders'} />
      <UpdatePrompt keepUnlocked aboveTabBar />
      <nav className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(env(safe-area-inset-bottom),12px)]">
        <div className="glass-strong mx-auto flex max-w-xl gap-1 rounded-[26px] p-1.5">
          {TABS.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'flex flex-1 flex-col items-center gap-0.5 rounded-[20px] pt-2 pb-1.5 text-[11px] font-semibold transition',
                  isActive ? 'bg-white/[0.1] text-fg shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1)]' : 'text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className="relative">
                    <Icon className={cx('size-[22px]', isActive && 'text-accent')} />
                    {to === '/more' && whatsNew && <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-accent" aria-label={t('Có tính năng mới')} />}
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
