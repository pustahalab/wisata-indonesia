import { EmptyNotice, ErrorNotice } from '@/components/state-notice';
import { PageShell } from '@/components/page-shell';
import { RatingSummary } from '@/components/rating-summary';
import { ReviewCard } from '@/components/review-card';
import { withPreview } from '@/lib/preview';
import { getDestinationReviews } from '@/lib/review-service';
import type { DestinationReviews } from '@/lib/review-types';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ state?: string }> };

export default async function DestinationReviewsPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { state } = await searchParams;
  const result = await withPreview<DestinationReviews>(state, { destination_name: 'Destinasi', rating_avg: 0, review_count: 0, reviews: [] }, () => getDestinationReviews(id));

  const path = `/destinasi/${id}`;
  let body;
  let title = 'Ulasan destinasi';
  if (!result.ok) {
    body = <ErrorNotice code={result.code} message={result.message} retryHref={path} />;
  } else {
    title = `Ulasan ${result.data.destination_name}`;
    body =
      result.data.reviews.length === 0 ? (
        <EmptyNotice title="Belum ada ulasan terverifikasi" text="Ulasan muncul di sini setelah pengunjung yang tiketnya dipindai menulisnya." />
      ) : (
        <>
          <RatingSummary average={result.data.rating_avg} count={result.data.review_count} />
          <div className="rv-list">
            {result.data.reviews.map((review) => (
              <ReviewCard key={review.review_id} review={review} />
            ))}
          </div>
        </>
      );
  }

  return (
    <PageShell active="destinasi" path={path} title={title} intro="Hanya pengunjung yang tiketnya sudah dipindai di gerbang yang dapat menulis ulasan.">
      {body}
    </PageShell>
  );
}
