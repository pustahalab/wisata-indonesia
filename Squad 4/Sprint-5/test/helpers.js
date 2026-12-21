const { AccommodationService } = require('../src/accommodation');
const { TransportService } = require('../src/transport');
const TODAY = '2026-12-21';
function setup() {
  const acc = new AccommodationService({ today: () => TODAY });
  const trn = new TransportService({ today: () => TODAY });
  const a = acc.createAccommodation('owner-1', { name: 'Homestay Candirejo', accommodation_type: 'homestay', address: 'Candirejo, Magelang', latitude: -7.62, longitude: 110.23 });
  const room = acc.addRoom('owner-1', a.accommodation_id, { room_type: 'Standard', capacity: 2, total_rooms: 3, base_price: 350000 });
  const jeep = trn.createVehicle('owner-2', { service_name: 'Jip Merapi', vehicle_type: 'jip', rental_scheme: 'with_driver', capacity: 4, units_total: 2, base_price: 600000, price_unit: 'per_trip', address: 'Kaliurang' });
  const car = trn.createVehicle('owner-2', { service_name: 'Rental Avanza', vehicle_type: 'mobil', rental_scheme: 'with_driver', capacity: 6, units_total: 2, base_price: 500000, price_unit: 'per_day', address: 'Magelang' });
  return { acc, trn, a, room, jeep, car };
}
module.exports = { setup, TODAY };
