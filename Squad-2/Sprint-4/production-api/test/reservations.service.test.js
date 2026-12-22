const test = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException, ConflictException } = require('@nestjs/common');
const { ReservationsService } = require('../dist/reservations/reservations.service');

const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const TICKET_ID = '22222222-2222-4222-8222-222222222222';
const DEST_ID = '33333333-3333-4333-8333-333333333333';
const PARTNER_ID = '44444444-4444-4444-8444-444444444444';

function createMockDb(handlers) {
  const queries = [];
  const client = {
    query: async (sql, params) => {
      queries.push({ sql: sql.trim(), params });
      return handlers.clientQuery(sql, params);
    },
    release: () => {}
  };
  return {
    queries,
    pool: {
      connect: async () => client,
      query: async (sql, params) => {
        queries.push({ sql: sql.trim(), params });
        return handlers.poolQuery(sql, params);
      }
    }
  };
}

test('confirmBookingTickets checks quota, inserts zero-priced ticket item, and confirms booking', async () => {
  const { pool, queries } = createMockDb({
    clientQuery: async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('FROM bookings WHERE id = $1 FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: BOOKING_ID, status: 'unpaid' }] };
      }
      if (sql.includes('FROM booking_items bi') && sql.includes('JOIN package_items pi')) {
        return { rowCount: 1, rows: [{ destination_id: DEST_ID, visit_date: '2026-12-20' }] };
      }
      if (sql.includes('FROM destination_tickets')) {
        return { rowCount: 1, rows: [{ id: TICKET_ID, destination_id: DEST_ID, daily_quota: 100 }] };
      }
      if (sql.includes('COALESCE(SUM(bi.quantity), 0)::int AS sold')) {
        return { rowCount: 1, rows: [{ ticket_id: TICKET_ID, visit_date: '2026-12-20', sold: 20 }] };
      }
      if (sql.includes('INSERT INTO booking_items')) {
        return { rowCount: 1, rows: [{ id: 'bi-1', ticket_id: TICKET_ID, visit_date: '2026-12-20', quantity: 12 }] };
      }
      if (sql.includes('UPDATE bookings')) {
        return { rowCount: 1, rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  });

  const service = new ReservationsService(pool);
  const result = await service.confirmBookingTickets(
    BOOKING_ID,
    [{ ticket_id: TICKET_ID, visit_date: '2026-12-20', quantity: 12 }],
    'PAY-001',
  );

  assert.equal(result.status, 'confirmed');
  assert.equal(result.ticket_reservations_created, 1);
  assert.equal(queries.some(q => q.sql.includes('COMMIT')), true);
  const soldQuery = queries.find(q => q.sql.includes('COALESCE(SUM(bi.quantity), 0)::int AS sold'));
  assert.match(soldQuery.sql, /'paid', 'confirmed', 'completed'/);
  assert.match(soldQuery.sql, /b\.expires_at > statement_timestamp\(\)/);
});

test('confirmBookingTickets rolls back and throws ConflictException when quota is insufficient', async () => {
  const { pool, queries } = createMockDb({
    clientQuery: async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('FROM bookings WHERE id = $1 FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: BOOKING_ID, status: 'unpaid' }] };
      }
      if (sql.includes('FROM booking_items bi') && sql.includes('JOIN package_items pi')) {
        return { rowCount: 1, rows: [{ destination_id: DEST_ID, visit_date: '2026-12-20' }] };
      }
      if (sql.includes('FROM destination_tickets')) {
        return { rowCount: 1, rows: [{ id: TICKET_ID, destination_id: DEST_ID, daily_quota: 25 }] };
      }
      if (sql.includes('COALESCE(SUM(bi.quantity), 0)::int AS sold')) {
        return { rowCount: 1, rows: [{ ticket_id: TICKET_ID, visit_date: '2026-12-20', sold: 20 }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  });

  const service = new ReservationsService(pool);
  await assert.rejects(
    () => service.confirmBookingTickets(BOOKING_ID, [{ ticket_id: TICKET_ID, visit_date: '2026-12-20', quantity: 12 }]),
    ConflictException,
  );
  assert.equal(queries.some(q => q.sql.includes('ROLLBACK')), true);
  assert.equal(queries.some(q => q.sql.includes('INSERT INTO booking_items')), false);
});

test('confirmBookingTickets returns idempotent response if booking is already confirmed', async () => {
  const { pool, queries } = createMockDb({
    clientQuery: async (sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
      if (sql.includes('FROM bookings WHERE id = $1 FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: BOOKING_ID, status: 'confirmed' }] };
      }
      if (sql.includes('FROM booking_items')) {
        return { rowCount: 1, rows: [{ id: 'bi-1', ticket_id: TICKET_ID, visit_date: '2026-12-20', quantity: 12 }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  });

  const service = new ReservationsService(pool);
  const result = await service.confirmBookingTickets(BOOKING_ID, [{ ticket_id: TICKET_ID, visit_date: '2026-12-20', quantity: 12 }]);
  assert.equal(result.idempotent, true);
  assert.equal(result.ticket_reservations_created, 1);
});

test('getAvailability and listPartnerReservations validate inputs and return formatted data', async () => {
  const { pool, queries } = createMockDb({
    poolQuery: async (sql) => {
      if (sql.includes('FROM destination_tickets dt')) {
        return { rowCount: 1, rows: [{ ticket_id: TICKET_ID, ticket_name: 'Tiket Domestik', daily_quota: 100, sold: 12 }] };
      }
      if (sql.includes('AS reservation_id')) {
        return { rowCount: 1, rows: [{ reservation_id: 'bi-1', booking_code: 'NG-01', quantity: 12 }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  });

  const service = new ReservationsService(pool);
  const avail = await service.getAvailability(TICKET_ID, '2026-12-20');
  assert.deepEqual(avail, {
    ticket_id: TICKET_ID,
    ticket_name: 'Tiket Domestik',
    visit_date: '2026-12-20',
    daily_quota: 100,
    sold: 12,
    available: 88
  });
  const availabilityQuery = queries.find(q => q.sql.includes('FROM destination_tickets dt'));
  assert.match(availabilityQuery.sql, /'paid', 'confirmed', 'completed'/);
  assert.match(availabilityQuery.sql, /b\.expires_at > statement_timestamp\(\)/);

  const list = await service.listPartnerReservations(PARTNER_ID);
  assert.equal(list.items.length, 1);

  await assert.rejects(() => service.listPartnerReservations('not-a-uuid'), BadRequestException);
});
