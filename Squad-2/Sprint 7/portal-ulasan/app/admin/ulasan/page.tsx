import { ApprovalPointsForm } from '@/components/approval-points-form';
import { EmptyNotice, ErrorNotice } from '@/components/state-notice';
import { ModerationList } from '@/components/moderation-list';
import { PageShell } from '@/components/page-shell';
import { withPreview } from '@/lib/preview';
import { getModerationQueue } from '@/lib/review-service';
import type { Review } from '@/lib/review-types';

export const dynamic = 'force-dynamic';

// PENDING-DECISION auth: halaman ini harus dibatasi untuk role admin setelah login disepakati.
export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const result = await withPreview<Review[]>(state, [], getModerationQueue);

  let body;
  if (!result.ok) body = <ErrorNotice code={result.code} message={result.message} retryHref="/admin/ulasan" />;
  else if (result.data.length === 0) body = <EmptyNotice title="Belum ada ulasan" text="Ulasan yang masuk akan tampil di sini untuk dimoderasi." />;
  else body = <ModerationList reviews={result.data} />;

  return (
    <PageShell active="admin" path="/admin/ulasan" title="Moderasi ulasan" intro="Sembunyikan ulasan yang melanggar aturan. Ulasan yang disembunyikan tidak tampil di halaman destinasi dan dapat dipulihkan.">
      <ApprovalPointsForm />
      {body}
    </PageShell>
  );
}
