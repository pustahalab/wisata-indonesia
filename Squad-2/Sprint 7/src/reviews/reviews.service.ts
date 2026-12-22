import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import type { ReviewStatus, ReviewView, ReviewableVisitView } from '../common/contracts';
import { toIso } from '../common/format';
import { PG_POOL } from '../infrastructure/infrastructure.module';
import { PointsService } from '../points/points.service';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, clampInt, displayName, isUuid, parseReviewInput, parseStatus, reviewPointsToAward } from './review-policy';

type ReviewRow = {
  review_id: string;
  destination_id: string;
  destination_name: string;
  rating: number;
  comment: string;
  status: string;
  verified: boolean;
  author_full_name: string | null;
  visit_date: string | null;
  created_at: unknown;
};

// Tampilan ulasan. "verified" dihitung dari scan tiket, bukan diasumsikan.
const REVIEW_SELECT = `
  SELECT r.id::text AS review_id, r.destination_id::text AS destination_id, d.name AS destination_name,
         r.rating::int AS rating, r.comment, r.status,
         EXISTS (SELECT 1 FROM ticket_scan_events se
                  WHERE se.booking_item_id = r.booking_item_id AND se.scan_status = 'SUCCESS') AS verified,
         u.name AS author_full_name, TO_CHAR(bi.visit_date, 'YYYY-MM-DD') AS visit_date, r.created_at
    FROM destination_reviews r
    JOIN destinations d ON d.id = r.destination_id
    JOIN users u ON u.id = r.user_id
    JOIN booking_items bi ON bi.id = r.booking_item_id`;

const RECOMPUTE_DESTINATION_SQL = `
  UPDATE destinations SET
         rating_avg = COALESCE((SELECT ROUND(AVG(rating)::numeric, 2) FROM destination_reviews
                                 WHERE destination_id = $1 AND status = 'published'), 0),
         review_count = (SELECT COUNT(*)::int FROM destination_reviews
                          WHERE destination_id = $1 AND status = 'published')
   WHERE id = $1`;

export function mapReviewRow(row: ReviewRow): ReviewView {
  return {
    review_id: row.review_id,
    destination_id: row.destination_id,
    destination_name: row.destination_name,
    rating: Number(row.rating),
    comment: row.comment,
    verified: row.verified === true,
    author_name: displayName(row.author_full_name),
    visit_date: row.visit_date ?? null,
    created_at: toIso(row.created_at),
    status: row.status === 'hidden' ? 'hidden' : 'published',
  };
}

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(PG_POOL) private readonly db: Pool,
    private readonly points: PointsService,
  ) {}

  private async tx<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async recomputeDestination(client: PoolClient, destinationId: string): Promise<void> {
    await client.query(RECOMPUTE_DESTINATION_SQL, [destinationId]);
  }

  /** Header role saja tidak cukup: pengguna juga harus admin di database. */
  async assertAdmin(userId: string): Promise<string> {
    const found = await this.db.query('SELECT 1 FROM users WHERE id = $1 AND role = $2', [userId, 'admin']);
    if (!found.rowCount) throw new ForbiddenException('Hanya admin yang boleh melakukan ini');
    return userId;
  }

  /** Kunjungan (tiket) milik pengguna yang sudah dipindai dan belum diulas. */
  async listReviewableVisits(userId: string): Promise<{ items: ReviewableVisitView[] }> {
    const result = await this.db.query<{
      visit_id: string;
      booking_code: string;
      destination_id: string;
      destination_name: string;
      visit_date: string | null;
      scanned_at: unknown;
    }>(
      `SELECT bi.id::text AS visit_id, b.booking_code, d.id::text AS destination_id, d.name AS destination_name,
              TO_CHAR(bi.visit_date, 'YYYY-MM-DD') AS visit_date, MIN(se.scanned_at) AS scanned_at
         FROM ticket_scan_events se
         JOIN booking_items bi ON bi.id = se.booking_item_id
         JOIN bookings b ON b.id = se.booking_id
         JOIN destinations d ON d.id = se.destination_id
        WHERE b.user_id = $1 AND se.scan_status = 'SUCCESS'
          AND NOT EXISTS (SELECT 1 FROM destination_reviews r WHERE r.user_id = b.user_id AND r.booking_item_id = bi.id)
        GROUP BY bi.id, b.booking_code, d.id, d.name, bi.visit_date
        ORDER BY MIN(se.scanned_at) DESC
        LIMIT ${MAX_PAGE_SIZE}`,
      [userId],
    );
    return {
      items: result.rows.map((row) => ({
        visit_id: row.visit_id,
        booking_code: row.booking_code,
        destination_id: row.destination_id,
        destination_name: row.destination_name,
        visit_date: row.visit_date ?? null,
        scanned_at: toIso(row.scanned_at),
      })),
    };
  }

  async createReview(userId: string, destinationId: string, body: unknown): Promise<{ review_id: string; points_awarded: number }> {
    if (!isUuid(destinationId)) throw new BadRequestException('destinationId harus berupa UUID yang valid');
    const parsed = parseReviewInput(body);
    if (!parsed.ok) throw new BadRequestException(parsed.message);
    const { visitId, rating, comment } = parsed.value;

    return this.tx(async (client) => {
      // Urutan kunci selalu destinasi lalu pengguna, sama dengan pemberian poin persetujuan, agar tidak deadlock.
      const destination = await client.query<{ name: string }>('SELECT name FROM destinations WHERE id = $1 FOR UPDATE', [destinationId]);
      if (!destination.rowCount) throw new NotFoundException('Destinasi tidak ditemukan');

      const visit = await client.query<{ booking_id: string; booking_item_id: string }>(
        `SELECT b.id::text AS booking_id, bi.id::text AS booking_item_id
           FROM ticket_scan_events se
           JOIN booking_items bi ON bi.id = se.booking_item_id
           JOIN bookings b ON b.id = se.booking_id
          WHERE b.user_id = $1 AND bi.id = $2 AND se.destination_id = $3 AND se.scan_status = 'SUCCESS'
          LIMIT 1`,
        [userId, visitId, destinationId],
      );
      if (!visit.rowCount) throw new ForbiddenException('Ulasan hanya untuk kunjungan yang tiketnya sudah dipindai di destinasi ini');

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO destination_reviews (user_id, destination_id, booking_id, booking_item_id, rating, comment)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, booking_item_id) DO NOTHING
         RETURNING id::text AS id`,
        [userId, destinationId, visit.rows[0].booking_id, visit.rows[0].booking_item_id, rating, comment],
      );
      if (!inserted.rowCount) throw new ConflictException('Kunjungan ini sudah pernah diulas');
      const reviewId = inserted.rows[0].id;

      await this.points.lockUser(client, userId);
      const earned = await this.points.earnedToday(client, userId);
      const toAward = reviewPointsToAward(earned, this.points.config);
      let pointsAwarded = 0;
      if (toAward > 0) {
        const created = await this.points.award(client, {
          userId,
          points: toAward,
          reason: 'review_posted',
          description: `Ulasan terverifikasi: ${destination.rows[0].name}`,
          refType: 'destination_review',
          refId: reviewId,
        });
        if (created) pointsAwarded = toAward;
      }

      await this.recomputeDestination(client, destinationId);
      return { review_id: reviewId, points_awarded: pointsAwarded };
    });
  }

  async listDestinationReviews(destinationId: string, limitRaw?: string, offsetRaw?: string) {
    if (!isUuid(destinationId)) throw new BadRequestException('destinationId harus berupa UUID yang valid');
    const limit = clampInt(limitRaw, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = clampInt(offsetRaw, 0, 0, 100000);
    const head = await this.db.query<{ name: string; rating_avg: string | number | null; review_count: number | null }>(
      'SELECT name, rating_avg, review_count FROM destinations WHERE id = $1',
      [destinationId],
    );
    if (!head.rowCount) throw new NotFoundException('Destinasi tidak ditemukan');
    const rows = await this.db.query<ReviewRow>(
      `${REVIEW_SELECT}
        WHERE r.destination_id = $1 AND r.status = 'published'
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT $2 OFFSET $3`,
      [destinationId, limit, offset],
    );
    return {
      destination_name: head.rows[0].name,
      rating_avg: Number(head.rows[0].rating_avg ?? 0),
      review_count: Number(head.rows[0].review_count ?? 0),
      items: rows.rows.map(mapReviewRow),
    };
  }

  async listAdminReviews(statusRaw?: string, limitRaw?: string, offsetRaw?: string): Promise<{ items: ReviewView[] }> {
    let status: ReviewStatus | null = null;
    if (statusRaw !== undefined && statusRaw !== '') {
      status = parseStatus(statusRaw);
      if (!status) throw new BadRequestException('status harus published atau hidden');
    }
    const limit = clampInt(limitRaw, DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
    const offset = clampInt(offsetRaw, 0, 0, 100000);
    const rows = await this.db.query<ReviewRow>(
      `${REVIEW_SELECT}
        WHERE ($1::text IS NULL OR r.status = $1)
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT $2 OFFSET $3`,
      [status, limit, offset],
    );
    return { items: rows.rows.map(mapReviewRow) };
  }

  async setReviewStatus(reviewId: string, body: unknown, adminId: string) {
    if (!isUuid(reviewId)) throw new BadRequestException('reviewId harus berupa UUID yang valid');
    const raw: Record<string, unknown> = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const status = parseStatus(raw.status);
    if (!status) throw new BadRequestException('status harus published atau hidden');

    return this.tx(async (client) => {
      const found = await client.query<{ destination_id: string }>('SELECT destination_id::text AS destination_id FROM destination_reviews WHERE id = $1', [reviewId]);
      if (!found.rowCount) throw new NotFoundException('Ulasan tidak ditemukan');
      const destinationId = found.rows[0].destination_id;

      await client.query('SELECT id FROM destinations WHERE id = $1 FOR UPDATE', [destinationId]);
      await client.query(
        `UPDATE destination_reviews
            SET status = $2, moderated_by = $3, moderated_at = NOW(), updated_at = NOW()
          WHERE id = $1`,
        [reviewId, status, adminId],
      );
      await this.recomputeDestination(client, destinationId);
      const totals = await client.query<{ rating_avg: string | number | null; review_count: number | null }>(
        'SELECT rating_avg, review_count FROM destinations WHERE id = $1',
        [destinationId],
      );
      return {
        review_id: reviewId,
        status,
        rating_avg: Number(totals.rows[0]?.rating_avg ?? 0),
        review_count: Number(totals.rows[0]?.review_count ?? 0),
      };
    });
  }

  /** Poin untuk pengaju destinasi yang disetujui kurator. Aman dipanggil berulang (tidak ganda). */
  async awardApprovalPoints(destinationId: string): Promise<{ points_awarded: number; already_awarded: boolean }> {
    if (!isUuid(destinationId)) throw new BadRequestException('destinationId harus berupa UUID yang valid');
    return this.tx(async (client) => {
      const destination = await client.query<{ name: string; status: string; submitted_by_user_id: string | null }>(
        'SELECT name, status, submitted_by_user_id::text AS submitted_by_user_id FROM destinations WHERE id = $1 FOR UPDATE',
        [destinationId],
      );
      if (!destination.rowCount) throw new NotFoundException('Destinasi tidak ditemukan');
      const { name, status, submitted_by_user_id: submitter } = destination.rows[0];
      if (status !== 'approved') throw new ConflictException('Poin hanya diberikan untuk destinasi yang sudah disetujui');
      if (!submitter) throw new ConflictException('Destinasi ini tidak memiliki pengaju');

      await this.points.lockUser(client, submitter);
      const points = this.points.config.approval;
      const created = await this.points.award(client, {
        userId: submitter,
        points,
        reason: 'destination_approved',
        description: `Pengajuan destinasi disetujui kurator: ${name}`,
        refType: 'destination',
        refId: destinationId,
      });
      return created ? { points_awarded: points, already_awarded: false } : { points_awarded: 0, already_awarded: true };
    });
  }
}
