import { useNavigate } from 'react-router';
import { usePlans, useReviews } from '@/data/queries';
import { getLocale, type Locale, saveLocale, t } from '@/i18n';
import { APP_VERSION } from '@/lib/version';
import { Badge, ListGroup, ListRow, Page, SectionTitle, Segmented } from '@/ui/components';
import { useSwUpdate } from '@/lib/sw-update';
import { IconArchive, IconBell, IconChat, IconInfo, IconLayers, IconSparkle } from '@/ui/icons';
import { RELEASES, releaseDate, useWhatsNewUnseen } from '../whats-new';

export function MorePage() {
  const nav = useNavigate();
  const plans = usePlans();
  const reviews = useReviews();
  const drafts = (plans.data ?? []).filter((p) => p.status === 'draft').length;
  const unread = (reviews.data ?? []).filter((r) => !r.is_read).length;
  const whatsNew = useWhatsNewUnseen();
  const update = useSwUpdate();
  type Row = { to: string; icon: React.ReactNode; label: string; sub: string; badge?: React.ReactNode };
  const coach: Row[] = [
    { to: '/more/plans', icon: <IconLayers />, label: t('Lộ trình'), sub: t('Lịch sử phiên bản, so sánh, duyệt'), badge: drafts ? <Badge tone="accent">{t('{n} chờ duyệt', { n: drafts })}</Badge> : null },
    { to: '/more/reviews', icon: <IconChat />, label: t('Nhận xét coach'), sub: t('Review tuần của Claude Code'), badge: unread ? <Badge tone="info">{t('{n} mới', { n: unread })}</Badge> : null },
  ];
  const app: Row[] = [
    { to: '/more/reminders', icon: <IconBell />, label: t('Nhắc nhở'), sub: t('Thông báo đẩy, giờ nhắc') },
    { to: '/more/backup', icon: <IconArchive />, label: t('Sao lưu'), sub: t('Xuất / nhập JSON') },
    { to: '/more/whats-new', icon: <IconSparkle />, label: t('Có gì mới'), sub: `${releaseDate(RELEASES[0])} · ${RELEASES[0].title}`, badge: whatsNew ? <Badge tone="accent">{t('Mới')}</Badge> : null },
    {
      to: '/more/about',
      icon: <IconInfo />,
      label: t('Cài đặt & giới thiệu'),
      sub: t('Phiên bản {v}', { v: APP_VERSION }),
      badge: update.available ? <Badge tone="accent">{t('Có bản mới')}</Badge> : null,
    },
  ];
  const rows = (list: Row[]) =>
    list.map((r) => <ListRow key={r.to} icon={r.icon} title={r.label} sub={<span className="block truncate">{r.sub}</span>} right={r.badge ?? undefined} onClick={() => nav(r.to)} />);

  return (
    <Page title={t('Thêm')}>
      <SectionTitle>{t('Lộ trình & coach')}</SectionTitle>
      <ListGroup>{rows(coach)}</ListGroup>
      <SectionTitle>{t('Ứng dụng')}</SectionTitle>
      <ListGroup>
        {rows(app)}
        <div className="px-3.5 py-3">
          <div className="mb-2 font-semibold">Ngôn ngữ / Language</div>{/* i18n-ignore: bilingual so either reader finds it */}
          <Segmented<Locale>
            value={getLocale()}
            onChange={(l) => {
              if (l === getLocale()) return;
              saveLocale(l);
              location.reload();
            }}
            options={[
              { value: 'vi', label: 'Tiếng Việt' }, // i18n-ignore: each language names itself
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
      </ListGroup>
    </Page>
  );
}
