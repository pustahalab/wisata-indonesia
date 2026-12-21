const test = require('node:test');
const assert = require('node:assert/strict');
const { HttpException } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');
const {
  InventoryModule, InventoryValidationService, TicketInventoryRepository,
  AccommodationInventoryRepository, TransportInventoryRepository, InventoryError,
  VERIFIED_DAILY_TRANSPORT_STOCK,
} = require('..');
const { car } = require('./fixtures');

test('host dapat mengimpor empat provider dan mengikat service ke INVENTORY_VALIDATION', async t => {
  const host = await Test.createTestingModule({
    imports: [InventoryModule],
    providers: [
      { provide: 'INVENTORY_VALIDATION', useExisting: InventoryValidationService },
      {
        provide: 'REPOSITORIES',
        inject: [TicketInventoryRepository, AccommodationInventoryRepository, TransportInventoryRepository],
        useFactory: (...repositories) => repositories,
      },
    ],
  }).compile();
  t.after(() => host.close());
  const service = host.get('INVENTORY_VALIDATION');
  assert.equal(service, host.get(InventoryValidationService));
  assert.deepEqual(host.get('REPOSITORIES'), [
    host.get(TicketInventoryRepository), host.get(AccommodationInventoryRepository), host.get(TransportInventoryRepository),
  ]);
  const tx = {
    getTransactionStatus: () => 'T',
    async query(sql) {
      assert.match(sql, /current_setting/);
      return { rows: [{ isolation: 'read committed' }] };
    },
  };
  await assert.rejects(service.validateAndReserve(tx, [car]), error => {
    assert.ok(error instanceof HttpException && error instanceof InventoryError);
    assert.equal(error.getStatus(), 503);
    assert.equal(error.code, 'TRANSPORT_STOCK_UNAVAILABLE');
    return true;
  });
});

test('konfigurasi NestJS tidak menggantikan bukti stok fisik', async t => {
  const host = await Test.createTestingModule({
    imports: [InventoryModule.register({ verified_daily_transport_stock: true })],
  }).compile();
  t.after(() => host.close());
  assert.equal(host.get(VERIFIED_DAILY_TRANSPORT_STOCK), true);
  const tx = {
    getTransactionStatus: () => 'T',
    async query(sql) {
      if (sql.includes('current_setting')) return { rows: [{ isolation: 'serializable' }] };
      assert.match(sql, /FROM transport_services/);
      return { rows: [{ id: car.transport_id, rental_scheme: car.rental_scheme, daily_price: 500000, units: null, active: null }] };
    },
  };
  await assert.rejects(host.get(InventoryValidationService).validateAndReserve(tx, [car]),
    { code: 'TRANSPORT_STOCK_UNAVAILABLE' });
});
