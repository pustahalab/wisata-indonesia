const test = require('node:test');
const assert = require('node:assert/strict');
const { Module } = require('@nestjs/common');
const { Test } = require('@nestjs/testing');
const {
  InventoryModule, InventoryValidationService, TicketInventoryRepository,
  AccommodationInventoryRepository, TransportInventoryRepository,
} = require('..');

test('host dapat mengimpor provider inventory dan memakai validator yang sama', async t => {
  const types = [TicketInventoryRepository, AccommodationInventoryRepository,
    TransportInventoryRepository];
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
});
