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
  const jip = trn.createVehicle('owner-demo', { service_name: 'Jip Wisata Merapi', vehicle_type: 'jip', rental_scheme: 'with_driver', capacity: 4, units_total: 3, base_price: 600000, price_unit: 'per_trip', address: 'Kaliurang, Sleman', latitude: -7.6, longitude: 110.42 });
  const boat = trn.createVehicle('owner-demo', { service_name: 'Speedboat Parapat', vehicle_type: 'kapal', rental_scheme: 'per_route', route: 'Parapat - Tomok (Samosir)', capacity: 12, units_total: 2, base_price: 800000, price_unit: 'per_trip', address: 'Dermaga Parapat', latitude: 2.66, longitude: 98.93 });
  const car = trn.createVehicle('owner-demo', { service_name: 'Rental Avanza Magelang', vehicle_type: 'mobil', rental_scheme: 'with_driver', capacity: 6, units_total: 2, base_price: 500000, price_unit: 'per_day', address: 'Mungkid, Magelang' });
  trn.reserve({ transport_id: car.transport_id, start_date: addDays(today, 3), end_date: addDays(today, 4), pax: 6, booking_ref: 'DEMO-T1' });
  seedRoutes(app, { car, boat, jip });
}

// Jaringan rute contoh: Jakarta -> Samosir (Danau Toba) dan Jakarta -> Candirejo (Borobudur).
// Ruas yang punya transport_id memakai harga & ketersediaan armada marketplace di atas.
function seedRoutes({ rt }, { car, boat, jip }) {
  const o = 'owner-demo';
  const N = (name, kind, latitude, longitude) => rt.addNode(o, { name, kind, latitude, longitude }).node_id;
  const cgk = N('Bandara Soekarno-Hatta (CGK)', 'airport', -6.1256, 106.6559);
  const dtb = N('Bandara Silangit (DTB)', 'airport', 2.2596, 98.9919);
  const kno = N('Bandara Kualanamu (KNO)', 'airport', 3.6422, 98.8853);
  const prp = N('Pelabuhan Ajibata, Parapat', 'port', 2.6697, 98.9386);
  const tmk = N('Tomok, Samosir', 'village', 2.6600, 98.8650);
  const yia = N('Bandara YIA (Kulon Progo)', 'airport', -7.9006, 110.0572);
  const gmr = N('Stasiun Gambir, Jakarta', 'station', -6.1767, 106.8306);
  const tgu = N('Stasiun Tugu, Yogyakarta', 'station', -7.7892, 110.3633);
  const cdj = N('Desa Wisata Candirejo', 'destination', -7.6200, 110.2300);
  const S = (b) => rt.addSegment(o, b);
  S({ from_node: cgk, to_node: dtb, mode: 'pesawat', fare_per_pax: 1450000, duration_min: 150, name: 'Penerbangan CGK - Silangit' });
  S({ from_node: cgk, to_node: kno, mode: 'pesawat', fare_per_pax: 1100000, duration_min: 140, name: 'Penerbangan CGK - Kualanamu' });
  S({ from_node: dtb, to_node: prp, mode: 'mobil', fare_per_vehicle: 450000, capacity: 6, distance_km: 55, duration_min: 90, name: 'Silangit - Parapat (mobil carter)' });
  S({ from_node: kno, to_node: prp, mode: 'bus', fare_per_pax: 110000, duration_min: 270, name: 'Kualanamu - Parapat (travel)' });
  S({ from_node: prp, to_node: tmk, mode: 'kapal', transport_id: boat.transport_id, duration_min: 30, name: 'Parapat - Tomok (speedboat)' });
  S({ from_node: cgk, to_node: yia, mode: 'pesawat', fare_per_pax: 950000, duration_min: 95, name: 'Penerbangan CGK - YIA' });
  S({ from_node: gmr, to_node: tgu, mode: 'kereta', fare_per_pax: 450000, duration_min: 450, name: 'Kereta Gambir - Tugu' });
  S({ from_node: cgk, to_node: gmr, mode: 'bus', fare_per_pax: 40000, duration_min: 60, name: 'Damri CGK - Gambir' });
  S({ from_node: yia, to_node: cdj, mode: 'mobil', transport_id: car.transport_id, duration_min: 105, name: 'YIA - Candirejo (rental Avanza)' });
  S({ from_node: tgu, to_node: cdj, mode: 'mobil', transport_id: car.transport_id, duration_min: 80, name: 'Tugu - Candirejo (rental Avanza)' });
  S({ from_node: tgu, to_node: cdj, mode: 'jip', transport_id: jip.transport_id, duration_min: 110, name: 'Tugu - Candirejo (jip wisata)' });
}
module.exports = { seedDemo, seedRoutes };
