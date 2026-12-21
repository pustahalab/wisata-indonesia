// Data demo untuk UI (owner: "owner-demo"). Nonaktifkan dengan SEED=0.
const { addDays } = require('./dates');
function seedDemo(app, today = new Date().toISOString().slice(0, 10)) {
  const { acc, trn } = app;
  const a = acc.createAccommodation('owner-demo', { name: 'Homestay Desa Wisata Candirejo', accommodation_type: 'homestay', address: 'Candirejo, Borobudur, Magelang', latitude: -7.62, longitude: 110.23, description: 'Homestay milik warga' });
  const std = acc.addRoom('owner-demo', a.accommodation_id, { room_type: 'Kamar Standard', capacity: 2, total_rooms: 4, base_price: 300000 });
  acc.addRoom('owner-demo', a.accommodation_id, { room_type: 'Kamar Keluarga', capacity: 4, total_rooms: 2, base_price: 550000 });
  acc.setCalendar('owner-demo', std.room_id, { from: addDays(today, 5), to: addDays(today, 6), price: 400000 });
  acc.reserve({ room_id: std.room_id, checkin: addDays(today, 2), checkout: addDays(today, 4), quantity: 3, booking_ref: 'DEMO-1' });
  acc.setCalendar('owner-demo', std.room_id, { from: addDays(today, 9), to: addDays(today, 10), closed: true });
  trn.createVehicle('owner-demo', { service_name: 'Jip Wisata Merapi', vehicle_type: 'jip', rental_scheme: 'with_driver', capacity: 4, units_total: 3, base_price: 600000, price_unit: 'per_trip', address: 'Kaliurang, Sleman', latitude: -7.6, longitude: 110.42 });
  trn.createVehicle('owner-demo', { service_name: 'Speedboat Parapat', vehicle_type: 'kapal', rental_scheme: 'per_route', route: 'Parapat - Tomok (Samosir)', capacity: 12, units_total: 2, base_price: 800000, price_unit: 'per_trip', address: 'Dermaga Parapat', latitude: 2.66, longitude: 98.93 });
  const car = trn.createVehicle('owner-demo', { service_name: 'Rental Avanza Magelang', vehicle_type: 'mobil', rental_scheme: 'with_driver', capacity: 6, units_total: 2, base_price: 500000, price_unit: 'per_day', address: 'Mungkid, Magelang' });
  trn.reserve({ transport_id: car.transport_id, start_date: addDays(today, 3), end_date: addDays(today, 4), pax: 6, booking_ref: 'DEMO-T1' });
}
module.exports = { seedDemo };
