import { EmptyNotice, ErrorNotice } from '@/components/state-notice';
import { PageShell } from '@/components/page-shell';
import { VisitList } from '@/components/visit-list';
import { previewEnabled, withPreview } from '@/lib/preview';
import { getReviewableVisits } from '@/lib/review-service';
import type { ReviewableVisit } from '@/lib/review-types';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<{ state?: string; buka?: string }>;

export default async function VisitsPage({ searchParams }: { searchParams: SearchParams }) {
  const { state, buka } = await searchParams;
  const result = await withPreview<ReviewableVisit[]>(state, [], getReviewableVisits);

  let body;
  if (!result.ok) {
    body = <ErrorNotice code={result.code} message={result.message} retryHref="/ulasan" />;
  } else if (result.data.length === 0) {
    body = <EmptyNotice title="Belum ada kunjungan yang bisa diulas" text="Ulasan hanya bisa ditulis setelah tiket Anda dipindai di gerbang destinasi." />;
  } else {
    // ?buka=1 membuka form pertama, hanya untuk melihat tampilan saat development.
    const openId = previewEnabled && buka === '1' ? result.data[0].visit_id : undefined;
    body = <VisitList visits={result.data} initialOpenId={openId} />;
  }

  return (
    <PageShell active="ulasan" path="/ulasan" title="Kunjungan saya" intro="Tulis ulasan untuk destinasi yang tiketnya sudah dipindai. Ulasan Anda diberi label Terverifikasi.">
      {body}
    </PageShell>
  );
}
