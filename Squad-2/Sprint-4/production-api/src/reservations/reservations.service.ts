import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { ConfirmTicketLine } from '../common/contracts';
import { PG_POOL } from '../infrastructure/infrastructure.module';

@Injectable()
export class ReservationsService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  /** Confirm group tour tickets for a booking, checking and deducting daily quota atomically. */
  async confirmBookingTickets(bookingId: string, rawItems: unknown, paymentRef?: string) {
    if (!this.isUuid(bookingId)) throw new BadRequestException('bookingId harus UUID yang valid');
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new BadRequestException('items wajib berisi minimal satu tiket');
    }
    const lines = this.normalizeLines(rawItems);

    const client = await this.db.connect();
    try {
      await client.query('BEGIN');

      const bookingResult = await client.query<{ id: string; status: string }>(
        `SELECT id::text AS id, status FROM bookings WHERE id = $1 FOR UPDATE`,
        [bookingId],
      );
      if (!bookingResult.rowCount) throw new NotFoundException('Booking tidak ditemukan');

      const status = bookingResult.rows[0].status;
      if (status === 'confirmed') {
        const existingItems = await client.query(
          `SELECT id::text AS id, item_reference_id::text AS ticket_id,
                  TO_CHAR(visit_date, 'YYYY-MM-DD') AS visit_date, quantity
           FROM booking_items
           WHERE booking_id = $1 AND item_type = 'ticket'
           ORDER BY visit_date, item_reference_id`,
          [bookingId],
        );
        await client.query('COMMIT');
        return {
          booking_id: bookingId,
          status: 'confirmed',
          idempotent: true,
          ticket_reservations_created: existingItems.rowCount ?? 0,
          items: existingItems.rows,
        };
      }
      if (status !== 'unpaid' && status !== 'paid') {
        throw new ConflictException(`Booking berstatus ${status}, tidak dapat dikonfirmasi`);
      }

      const destinations = await client.query<{ destination_id: string; visit_date: string }>(
        `SELECT pi.destination_id::text AS destination_id,
                TO_CHAR(bi.visit_date + (pi.day_number - 1), 'YYYY-MM-DD') AS visit_date
         FROM booking_items bi
         JOIN package_items pi ON pi.package_id = bi.item_reference_id
         WHERE bi.booking_id = $1
           AND bi.item_type = 'package'
           AND pi.item_type = 'destination'
           AND pi.destination_id IS NOT NULL`,
        [bookingId],
      );
      if (!destinations.rowCount) {
        throw new ConflictException('Booking tidak memiliki destinasi paket tur untuk dikonfirmasi');
      }

      const allowedVisits = new Set(destinations.rows.map((row) => `${row.destination_id}:${row.visit_date}`));
      const uniqueTicketIds = [...new Set(lines.map((line) => line.ticket_id))].sort();

      // Lock target ticket rows in deterministic order to prevent concurrent overbooking without Redis.
      const ticketRows = await client.query<{ id: string; destination_id: string; daily_quota: number }>(
        `SELECT id::text AS id, destination_id::text AS destination_id, daily_quota
         FROM destination_tickets
         WHERE id = ANY($1::uuid[]) AND is_active = TRUE
         ORDER BY id
         FOR UPDATE`,
        [uniqueTicketIds],
      );
      const ticketsById = new Map(ticketRows.rows.map((row) => [row.id, row]));
      if (ticketsById.size !== uniqueTicketIds.length ||
          lines.some((line) => !allowedVisits.has(`${ticketsById.get(line.ticket_id)?.destination_id}:${line.visit_date}`))) {
        throw new BadRequestException('Tiket aktif harus sesuai destinasi dan tanggal itinerary paket booking');
      }

      const soldResult = await client.query<{ ticket_id: string; visit_date: string; sold: number }>(
        `SELECT bi.item_reference_id::text AS ticket_id,
                TO_CHAR(bi.visit_date, 'YYYY-MM-DD') AS visit_date,
                COALESCE(SUM(bi.quantity), 0)::int AS sold
         FROM booking_items bi
         JOIN bookings b ON b.id = bi.booking_id
         WHERE bi.item_type = 'ticket'
           AND bi.item_reference_id = ANY($1::uuid[])
           AND bi.visit_date = ANY($2::date[])
           AND (b.status IN ('paid', 'confirmed', 'completed')
                OR (b.status = 'unpaid' AND b.expires_at > statement_timestamp()))
         GROUP BY bi.item_reference_id, bi.visit_date`,
        [uniqueTicketIds, [...new Set(lines.map((line) => line.visit_date))]],
      );
      const soldByKey = new Map(soldResult.rows.map((row) => [`${row.ticket_id}:${row.visit_date}`, Number(row.sold)]));

      for (const line of lines) {
        const quota = Number(ticketsById.get(line.ticket_id)!.daily_quota);
        const sold = soldByKey.get(`${line.ticket_id}:${line.visit_date}`) ?? 0;
        const remaining = quota - sold;
        if (remaining < line.quantity) {
          throw new ConflictException(
            `Kuota tiket ${line.ticket_id} pada ${line.visit_date} tidak cukup (sisa ${Math.max(0, remaining)})`,
          );
        }
      }

      const createdItems = [];
      for (const line of lines) {
        // Ticket price is assumed included in the package price; zero avoids charging twice.
        const inserted = await client.query(
          `INSERT INTO booking_items (booking_id, item_type, item_reference_id, visit_date, quantity, price_per_unit, subtotal)
           VALUES ($1, 'ticket', $2, $3::date, $4, 0, 0)
           RETURNING id::text AS id, item_reference_id::text AS ticket_id,
                     TO_CHAR(visit_date, 'YYYY-MM-DD') AS visit_date, quantity`,
          [bookingId, line.ticket_id, line.visit_date, line.quantity],
        );
        createdItems.push(inserted.rows[0]);
      }

      await client.query(
        `UPDATE bookings
         SET status = 'confirmed',
             payment_gateway_ref = COALESCE($2, payment_gateway_ref)
         WHERE id = $1`,
        [bookingId, paymentRef ?? null],
      );

      await client.query('COMMIT');
      return {
        booking_id: bookingId,
        status: 'confirmed',
        ticket_reservations_created: createdItems.length,
        items: createdItems,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Return daily capacity, sold count, and remaining quota for a ticket and date. */
  async getAvailability(ticketId: string, visitDate: string) {
    if (!this.isUuid(ticketId)) throw new BadRequestException('ticketId harus UUID yang valid');
    this.validateDate(visitDate);

    const result = await this.db.query<{
      ticket_id: string;
      ticket_name: string;
      daily_quota: number;
      sold: number;
    }>(
      `SELECT dt.id::text AS ticket_id, dt.ticket_name, dt.daily_quota,
              COALESCE(SUM(bi.quantity) FILTER (
                WHERE b.status IN ('paid', 'confirmed', 'completed')
                   OR (b.status = 'unpaid' AND b.expires_at > statement_timestamp())
              ), 0)::int AS sold
       FROM destination_tickets dt
       LEFT JOIN booking_items bi
         ON bi.item_type = 'ticket' AND bi.item_reference_id = dt.id AND bi.visit_date = $2::date
       LEFT JOIN bookings b ON b.id = bi.booking_id
       WHERE dt.id = $1
       GROUP BY dt.id`,
      [ticketId, visitDate],
    );
    if (!result.rowCount) throw new NotFoundException('Jenis tiket tidak ditemukan');

    const row = result.rows[0];
    const dailyQuota = Number(row.daily_quota);
    const sold = Number(row.sold);
    return {
      ticket_id: row.ticket_id,
      ticket_name: row.ticket_name,
      visit_date: visitDate,
      daily_quota: dailyQuota,
      sold,
      available: Math.max(0, dailyQuota - sold),
    };
  }

  /** List confirmed/paid group ticket reservations for destinations managed by the partner. */
  async listPartnerReservations(partnerId: string, from?: string, to?: string) {
    if (!this.isUuid(partnerId)) throw new BadRequestException('partnerId harus UUID yang valid');
    if (from) this.validateDate(from);
    if (to) this.validateDate(to);

    const result = await this.db.query(
      `SELECT bi.id::text AS reservation_id,
              b.id::text AS booking_id, b.booking_code, b.status, b.created_at,
              pkg.package_id, pkg.package_title, pkg.agent_name,
              d.id::text AS destination_id, d.name AS destination_name,
              dt.id::text AS ticket_id, dt.ticket_name, dt.visitor_type, dt.day_type,
              TO_CHAR(bi.visit_date, 'YYYY-MM-DD') AS visit_date, bi.quantity,
              pkg.visit_time
       FROM booking_items bi
       JOIN bookings b ON b.id = bi.booking_id AND b.status IN ('paid', 'confirmed')
       JOIN destination_tickets dt ON bi.item_reference_id = dt.id
       JOIN destinations d ON dt.destination_id = d.id AND d.managed_by_partner_id = $1
       LEFT JOIN LATERAL (
         SELECT tp.id::text AS package_id,
                tp.title AS package_title,
                agent.business_name AS agent_name,
                (SELECT elem->>'time'
                 FROM jsonb_array_elements(tp.itinerary_details) elem
                 WHERE elem->>'destination_id' = d.id::text
                   AND elem->>'day' = pi.day_number::text
                 LIMIT 1) AS visit_time
         FROM booking_items package_bi
         JOIN tour_packages tp ON tp.id = package_bi.item_reference_id
         JOIN partners agent ON agent.id = tp.partner_id
         JOIN package_items pi ON pi.package_id = tp.id
          AND pi.item_type = 'destination'
          AND pi.destination_id = d.id
          AND bi.visit_date = package_bi.visit_date + (pi.day_number - 1)
         WHERE package_bi.booking_id = b.id AND package_bi.item_type = 'package'
         ORDER BY pi.sort_order
         LIMIT 1
       ) pkg ON TRUE
       WHERE bi.item_type = 'ticket'
         AND ($2::date IS NULL OR bi.visit_date >= $2::date)
         AND ($3::date IS NULL OR bi.visit_date <= $3::date)
       ORDER BY bi.visit_date, pkg.visit_time, b.created_at`,
      [partnerId, from ?? null, to ?? null],
    );
    return { items: result.rows };
  }

  private normalizeLines(raw: unknown[]): ConfirmTicketLine[] {
    if (raw.length > 20) throw new BadRequestException('Maksimal 20 kombinasi tiket dan tanggal dalam satu konfirmasi');
    const grouped = new Map<string, ConfirmTicketLine>();
    for (const candidate of raw) {
      if (!candidate || typeof candidate !== 'object') throw new BadRequestException('Format item tiket tidak valid');
      const value = candidate as Record<string, unknown>;
      if (typeof value.ticket_id !== 'string' || !this.isUuid(value.ticket_id) ||
          !Number.isInteger(value.quantity) || Number(value.quantity) < 1 || Number(value.quantity) > 500) {
        throw new BadRequestException('Setiap item wajib memiliki ticket_id dan quantity 1–500');
      }
      if (typeof value.visit_date !== 'string') throw new BadRequestException('visit_date wajib YYYY-MM-DD');
      this.validateDate(value.visit_date);

      const key = `${value.ticket_id}:${value.visit_date}`;
      const current = grouped.get(key);
      if (current) {
        current.quantity += Number(value.quantity);
        if (current.quantity > 500) throw new BadRequestException('Quantity gabungan maksimal 500 per tiket dan tanggal');
      } else {
        grouped.set(key, { ticket_id: value.ticket_id, visit_date: value.visit_date, quantity: Number(value.quantity) });
      }
    }
    return [...grouped.values()].sort((a, b) => `${a.ticket_id}:${a.visit_date}`.localeCompare(`${b.ticket_id}:${b.visit_date}`));
  }

  private validateDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ||
        new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
      throw new BadRequestException('Tanggal wajib berformat YYYY-MM-DD yang valid');
    }
  }

  private isUuid(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  }
}
