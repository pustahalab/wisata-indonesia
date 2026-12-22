import { ErrorNotice } from '@/components/state-notice';
import { PageShell } from '@/components/page-shell';
import { PointsPanel } from '@/components/points-panel';
import { withPreview } from '@/lib/preview';
import { getPoints } from '@/lib/review-service';
import type { PointSummary } from '@/lib/review-types';

export const dynamic = 'force-dynamic';

export default async function PointsPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const result = await withPreview<PointSummary>(state, { balance: 0, transactions: [] }, getPoints);

  return (
    <PageShell active="poin" path="/poin" title="Poin saya" intro="Poin didapat dari ulasan terverifikasi dan pengajuan destinasi yang disetujui kurator.">
      {result.ok ? <PointsPanel summary={result.data} /> : <ErrorNotice code={result.code} message={result.message} retryHref="/poin" />}
    </PageShell>
  );
}
