// Antarmuka ke modul lain:
//  1) Inventory Locking: itemType 'accommodation' | 'transport', itemId, date, quantity
//  2) Validasi paket Sprint 4 (package_validation.js): format sample_data.json (rooms[date], units[date])
const { bad } = require('./errors');
const { addDays } = require('./dates');

// Sisa kuota satu item pada satu tanggal (format yang dibaca Inventory Locking).
function inventoryAvailability(acc, trn, { itemType, itemId, date }) {
  if (itemType === 'accommodation') {
    const room = acc.rooms.get(itemId);
    if (!room) return null;
    const v = acc._view(room, date);
    return { itemType, itemId, date, totalQuota: v.total_rooms, soldQuota: v.booked, availableQuota: v.available };
  }
  if (itemType === 'transport') {
    const t = trn.vehicles.get(itemId);
    if (!t) return null;
    const v = trn._view(t, date);
    return { itemType, itemId, date, totalQuota: v.units_total, soldQuota: v.booked, availableQuota: v.available };
  }
  throw bad('VALIDATION_ERROR', "itemType harus 'accommodation' atau 'transport'");
}

// confirm (potong stok permanen setelah pembayaran) / restore (refund atau lock kedaluwarsa)
// Satu malam / satu hari per panggilan; booking_ref harus unik per item+tanggal.
function consumeInventory(acc, trn, { itemType, itemId, date, quantity = 1, bookingRef }) {
  if (itemType === 'accommodation')
    return acc.reserve({ room_id: itemId, checkin: date, checkout: addDays(date, 1), quantity, booking_ref: bookingRef });
  if (itemType === 'transport')
    return trn.reserve({ transport_id: itemId, start_date: date, end_date: date, units: quantity, booking_ref: bookingRef });
  throw bad('VALIDATION_ERROR', "itemType harus 'accommodation' atau 'transport'");
}
function restoreInventory(acc, trn, { itemType, bookingRef }) {
  if (itemType === 'accommodation') return acc.cancel(bookingRef);
  if (itemType === 'transport') return trn.cancel(bookingRef);
  throw bad('VALIDATION_ERROR', "itemType harus 'accommodation' atau 'transport'");
}

// Bentuk data untuk validatePackage() Sprint 4: lodgings[].rooms[date], fleets[].units[date]
function toPackageValidationData(acc, trn, { lodgings = [], fleets = [], dates = [] }) {
  return {
    destinations: [],
    lodgings: lodgings.map(({ id, room_id }) => {
      const room = acc.rooms.get(room_id);
      const rooms = {};
      for (const d of dates) rooms[d] = acc._view(room, d).available;
      return { id, name: `${acc.accommodations.get(room.accommodation_id).name} - ${room.room_type}`, rooms };
    }),
    fleets: fleets.map(({ id, transport_id }) => {
      const t = trn.vehicles.get(transport_id);
      const units = {};
      for (const d of dates) units[d] = trn._view(t, d).available;
      return { id, name: t.service_name, capacity: t.capacity, units };
    }),
  };
}
module.exports = { inventoryAvailability, consumeInventory, restoreInventory, toPackageValidationData };
