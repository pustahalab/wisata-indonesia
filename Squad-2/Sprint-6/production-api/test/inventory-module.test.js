const test = require('node:test');
const assert = require('node:assert/strict');
const { HttpException, Module } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');
const {
  InventoryModule, InventoryValidationService, TicketInventoryRepository,
  AccommodationInventoryRepository, TransportInventoryRepository, InventoryError,
  TransportInventoryStockService, INVENTORY_PG_POOL,
} = require('..');
const { car } = require('./fixtures');

const owner = 'dddddddd-1111-4111-8111-111111111111';
const args = [owner, car.transport_id, car.start_date, 2, true];

test('host dapat mengimpor lima provider tanpa membuka pool checkout tambahan', async t => {
  const types = [TicketInventoryRepository, AccommodationInventoryRepository,
    TransportInventoryRepository, TransportInventoryStockService];
  const host = await Test.createTestingModule({
    imports: [InventoryModule],
    providers: [
      { provide: 'INVENTORY_VALIDATION', useExisting: InventoryValidationService },
      { provide: 'EXPORTED', inject: types, useFactory: (...services) => services },
    ],
  }).compile();
  t.after(() => host.close());
  assert.equal(host.get('INVENTORY_VALIDATION'), host.get(InventoryValidationService));
  assert.deepEqual(host.get('EXPORTED'), types.map(type => host.get(type)));
  await assert.rejects(host.get(TransportInventoryStockService).setDailyStock(...args), error => {
    assert.ok(error instanceof HttpException && error instanceof InventoryError);
    assert.equal(error.getStatus(), 503);
    assert.equal(error.code, 'TRANSPORT_STOCK_UNAVAILABLE');
    return true;
  });
});

function managementPool({ owns = true, used = '0', failWrite, failRollback } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      if (['COMMIT', 'ROLLBACK'].includes(sql) || sql.startsWith('BEGIN')) {
        calls.push(sql);
        if (sql === 'ROLLBACK' && failRollback) throw new Error('rollback failed');
        return {};
      }
      if (sql.includes('JOIN partners')) {
        assert.match(sql, /JOIN users u ON u.id = p.user_id/);
        assert.match(sql, /FOR UPDATE OF t FOR SHARE OF p/);
        assert.deepEqual(params, [car.transport_id, owner]);
        calls.push('owner');
        return { rowCount: owns ? 1 : 0 };
      }
      if (sql.includes('FROM transport_inventory_daily')) {
        calls.push('daily');
        return { rows: [] };
      }
      if (sql.includes('JOIN booking_items')) {
        calls.push('usage');
        assert.deepEqual(params, [[car.transport_id], [car.start_date], 'transport']);
        return { rows: [{ id: car.transport_id, day: car.start_date, used }] };
      }
      assert.match(sql, /INSERT INTO transport_inventory_daily/);
      assert.deepEqual(params, [car.transport_id, car.start_date, 2, true, owner]);
      calls.push('write');
      if (failWrite) throw failWrite;
      return { rows: [{ updated_by_user_id: owner }] };
    },
    release(discard) { calls.push(discard ? 'discard' : 'release'); },
  };
  return { calls, connect: async () => client };
}

test('register mengimpor PG_POOL milik host dan transaksi stok mengunci sebelum upsert', async t => {
  const pool = managementPool({ used: '2' });
  class DatabaseModule {}
  Module({ providers: [{ provide: INVENTORY_PG_POOL, useValue: pool }], exports: [INVENTORY_PG_POOL] })(DatabaseModule);
  const host = await Test.createTestingModule({
    imports: [InventoryModule.register({ imports: [DatabaseModule] })],
  }).compile();
  t.after(() => host.close());
  const result = await host.get(TransportInventoryStockService).setDailyStock(...args);
  assert.equal(result.updated_by_user_id, owner);
  assert.deepEqual(pool.calls, ['BEGIN ISOLATION LEVEL READ COMMITTED', 'owner', 'daily', 'usage', 'write', 'COMMIT', 'release']);
});

test('input pengelolaan stok divalidasi sebelum meminjam koneksi', async () => {
  const admin = new TransportInventoryStockService({ connect: assert.fail });
  for (const [index, value] of [[0, 'invalid'], [1, 'bad'], [2, '2099-02-29'], [2, '1999-01-01'],
    [3, null], [3, ''], [3, '1'], [3, -1], [3, 1.5], [3, 2147483648], [4, 'true']]) {
    const input = [...args];
    input[index] = value;
    await assert.rejects(admin.setDailyStock(...input), { code: 'INVALID_INVENTORY_ITEM' });
  }
});

test('bukan pemilik tidak dapat membaca pemakaian atau mengubah stok', async () => {
  const pool = managementPool({ owns: false });
  await assert.rejects(new TransportInventoryStockService(pool).setDailyStock(...args), { code: 'TRANSPORT_STOCK_FORBIDDEN' });
  assert.deepEqual(pool.calls, ['BEGIN ISOLATION LEVEL READ COMMITTED', 'owner', 'ROLLBACK', 'release']);
});

test('tidak dapat mengurangi stok di bawah pemakaian atau menutup hari yang masih dipakai', async () => {
  for (const [total, active] of [[1, true], [2, false]]) {
    const pool = managementPool({ used: '2' });
    await assert.rejects(new TransportInventoryStockService(pool).setDailyStock(owner, car.transport_id, car.start_date, total, active),
      e => e.code === 'TRANSPORT_STOCK_IN_USE' && e.details.used === 2);
    assert.equal(pool.calls.includes('write'), false);
    assert.deepEqual(pool.calls.slice(-2), ['ROLLBACK', 'release']);
  }
});

test('kegagalan rollback membuang koneksi dan mempertahankan error penulisan', async () => {
  const error = Object.assign(new Error('write failed'), { code: '40001' });
  const pool = managementPool({ failWrite: error, failRollback: true });
  await assert.rejects(new TransportInventoryStockService(pool).setDailyStock(...args), e => e === error);
  assert.deepEqual(pool.calls.slice(-3), ['write', 'ROLLBACK', 'discard']);
});
