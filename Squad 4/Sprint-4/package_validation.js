// Sprint 4 | Validasi ketersediaan komponen paket secara terpadu
// Jalankan: node package_validation.js
const data = require('./sample_data.json');

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function checkItem(item, data, startDate, pax) {
  const date = addDays(startDate, (item.day || 1) - 1);
  const qty = item.quantity || 1;

  if (item.type === 'destination') {
    const d = data.destinations.find(x => x.id === item.ref_id);
    if (!d) return { ok: false, name: '?', date, reason: 'Destinasi tidak ditemukan' };
    const quota = d.daily_quota[date] ?? 0;
    return { ok: quota >= pax, name: d.name, date,
             reason: quota >= pax ? 'OK' : `Kuota tiket ${quota} < ${pax} pax` };
  }
  if (item.type === 'lodging') {
    const l = data.lodgings.find(x => x.id === item.ref_id);
    if (!l) return { ok: false, name: '?', date, reason: 'Penginapan tidak ditemukan' };
    const rooms = l.rooms[date] ?? 0;
    return { ok: rooms >= qty, name: l.name, date,
             reason: rooms >= qty ? 'OK' : `Kamar tersedia ${rooms} < ${qty}` };
  }
  if (item.type === 'fleet') {
    const f = data.fleets.find(x => x.id === item.ref_id);
    if (!f) return { ok: false, name: '?', date, reason: 'Armada tidak ditemukan' };
    const units = f.units[date] ?? 0;
    if (units < qty) return { ok: false, name: f.name, date, reason: `Unit tersedia ${units} < ${qty}` };
    if (f.capacity * qty < pax) return { ok: false, name: f.name, date, reason: `Kapasitas ${f.capacity * qty} < ${pax} pax` };
    return { ok: true, name: f.name, date, reason: 'OK' };
  }
  return { ok: false, name: '?', date, reason: 'Tipe item tidak dikenal' };
}

function validatePackage(pkg, data, startDate, pax) {
  // Open trip: peserta bergabung ke grup yang sudah ada (sisa kursi = max_pax - booked_pax).
  // Private trip: grup eksklusif, seluruh kuota max_pax tersedia untuk satu pemesan.
  const seatsLeft = pkg.trip_type === 'open' ? pkg.max_pax - (pkg.booked_pax || 0) : pkg.max_pax;
  if (pax > seatsLeft) {
    return { valid: false, results: [{ ok: false, name: pkg.name,
      reason: `Pax ${pax} melebihi sisa kursi ${seatsLeft} (${pkg.trip_type} trip)` }] };
  }
  const results = pkg.items.map(i => ({ type: i.type, ...checkItem(i, data, startDate, pax) }));
  return { valid: results.every(r => r.ok), results };
}

module.exports = { validatePackage };

if (require.main === module) {
  const scenarios = [
    { label: 'Skenario 1: semua tersedia (22 Des, 10 pax)', start: '2026-12-22', pax: 10 },
    { label: 'Skenario 2: pax melebihi batas (22 Des, 15 pax)', start: '2026-12-22', pax: 15 },
    { label: 'Skenario 3: kuota, kamar & armada tidak cukup (23 Des, 5 pax)', start: '2026-12-23', pax: 5 },
  ];
  for (const s of scenarios) {
    const r = validatePackage(data.package, data, s.start, s.pax);
    console.log(`\n${s.label} => ${r.valid ? 'VALID' : 'TIDAK VALID'}`);
    r.results.forEach(x => console.log(`  [${x.ok ? 'v' : 'x'}] ${x.type || ''} ${x.name} (${x.date || '-'}): ${x.reason}`));
  }
}
