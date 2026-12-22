import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import type { PointReason, PointTransactionView } from '../common/contracts';
import { toIso } from '../common/format';
import { PG_POOL } from '../infrastructure/infrastructure.module';
import { readPointConfig } from '../reviews/review-policy';
import type { PointConfig } from '../reviews/review-policy';

export interface AwardInput {
  userId: string;
  points: number;
  reason: PointReason;
  description: string;
  refType: string;
  refId: string;
}

@Injectable()
export class PointsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  get config(): PointConfig {
    return readPointConfig(process.env);
  }

  /** Kunci baris pengguna agar pemeriksaan batas harian dan pembaruan saldo tidak saling menimpa. */
  async lockUser(client: PoolClient, userId: string): Promise<void> {
    const result = await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!result.rowCount) throw new NotFoundException('Pengguna tidak ditemukan');
  }

  /** Total poin dari ulasan yang sudah didapat hari ini (hari kalender WIB). */
  async earnedToday(client: PoolClient, userId: string): Promise<number> {
    const result = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(points), 0)::text AS total
         FROM point_transactions
        WHERE user_id = $1 AND reason = 'review_posted'
          AND created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')`,
      [userId],
    );
    return Number(result.rows[0]?.total ?? 0);
  }

  /** Mencatat poin dan menambah saldo. Mengembalikan false bila kejadian yang sama sudah pernah dicatat. */
  async award(client: PoolClient, input: AwardInput): Promise<boolean> {
    const inserted = await client.query(
      `INSERT INTO point_transactions (user_id, points, reason, description, ref_type, ref_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (reason, ref_id) DO NOTHING
       RETURNING id`,
      [input.userId, input.points, input.reason, input.description, input.refType, input.refId],
    );
    if (!inserted.rowCount) return false;
    await client.query('UPDATE users SET point_balance = COALESCE(point_balance, 0) + $2, updated_at = NOW() WHERE id = $1', [
      input.userId,
      input.points,
    ]);
    return true;
  }

  async getSummary(userId: string, limit: number): Promise<{ balance: number; items: PointTransactionView[] }> {
    const user = await this.db.query<{ point_balance: number | null }>('SELECT point_balance FROM users WHERE id = $1', [userId]);
    if (!user.rowCount) throw new NotFoundException('Pengguna tidak ditemukan');
    const rows = await this.db.query<{ id: string; points: number; reason: PointReason; description: string; created_at: unknown }>(
      `SELECT id::text AS id, points, reason, description, created_at
         FROM point_transactions
        WHERE user_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [userId, limit],
    );
    return {
      balance: Math.max(0, Number(user.rows[0].point_balance ?? 0)),
      items: rows.rows.map((row) => ({
        id: row.id,
        points: Number(row.points),
        reason: row.reason,
        description: row.description,
        created_at: toIso(row.created_at),
      })),
    };
  }
}
