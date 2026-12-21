const { InventoryValidationService } = require('../dist/inventory/inventory-validation.service');
const { TicketInventoryRepository } = require('../dist/inventory/ticket-inventory.repository');
const { AccommodationInventoryRepository } = require('../dist/inventory/accommodation-inventory.repository');
const { TransportInventoryRepository } = require('../dist/inventory/transport-inventory.repository');

const ticket = {
  item_type: 'ticket', ticket_id: 'aaaaaaaa-1111-4111-8111-111111111111', visit_date: '2099-06-01', quantity: 3,
};
const room = {
  item_type: 'accommodation', room_id: 'bbbbbbbb-2222-4222-8222-222222222222',
  check_in: '2099-06-01', check_out: '2099-06-03', quantity: 2,
};
const car = {
  item_type: 'transport', transport_id: 'cccccccc-3333-4333-8333-333333333333',
  rental_scheme: 'with_driver', price_unit: 'per_day', start_date: '2099-06-01', end_date: '2099-06-03', quantity: 1,
};

function service(verified = true) {
  return new InventoryValidationService(
    new TicketInventoryRepository(),
    new AccommodationInventoryRepository(),
    new TransportInventoryRepository(verified),
  );
}

module.exports = { ticket, room, car, service };
