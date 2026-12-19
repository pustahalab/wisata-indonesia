'use strict';

// Bikin sql/02_explain.sql dari query yang dipakai server (diambil langsung dari kodenya),
// parameternya diisi nilai contoh. Jalankan lagi kalau query-nya diubah.
//   node Squad-1/sprint-8/lcp-performance/server/scripts/buat-explain.js

const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./ukur-api');

const load = (file) => require(path.join(ROOT, file));
const { NEARBY_SQL } = load('Squad-1/sprint-2/geospasial/src/nearby/query.js');
const { SEARCH_SQL } = load('Squad-1/sprint-4/integrasi/src/cari/query.js');
const { AMBANG_PRIORITAS } = load('Squad-1/sprint-4/integrasi/src/cari/rules.js');
const { FIND_BY_SLUG_SQL } = load('Squad-1/sprint-5/proximity/src/proximity/destination.js');
const { ACCOMMODATIONS_SQL } = load('Squad-1/sprint-5/proximity/src/proximity/accommodations.js');
const { TRANSPORTS_SQL } = load('Squad-1/sprint-5/proximity/src/proximity/transports.js');

const tugu = "(SELECT id FROM destinations WHERE slug = 'tugu-yogyakarta')";
const ambang = String(AMBANG_PRIORITAS);

// ganti $1, $2, ... dengan nilai
function isiParam(sql, params) {
  return sql.replace(/\$(\d+)/g, (_, n) => params[n - 1]).trim();
}

const daftar = [
  ['nearby: Tugu 5 km', isiParam(NEARBY_SQL, ['110.36708', '-7.78278', '5000', '20', 'NULL'])],
  ['pencarian: tanpa kata kunci', isiParam(SEARCH_SQL, ['NULL', ambang, '20', '0', 'false'])],
  ['pencarian: q=pantai', isiParam(SEARCH_SQL, ["'pantai'", ambang, '20', '0', 'false'])],
  ['proximity: cari destinasi', isiParam(FIND_BY_SLUG_SQL, ["'tugu-yogyakarta'"])],
  ['proximity: penginapan 5 km', isiParam(ACCOMMODATIONS_SQL, [tugu, '5000', '10', 'NULL'])],
  ['proximity: transportasi 5 km', isiParam(TRANSPORTS_SQL, [tugu, '5000', '10', 'NULL'])],
];

let out = '-- dibuat dari scripts/buat-explain.js, jangan diedit manual\n';
out += '-- psql <DATABASE_URL> -f sql/02_explain.sql\n\n';
for (const [judul, sql] of daftar) {
  out += `\\echo '== ${judul}'\n`;
  out += `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)\n${sql};\n\n`;
}

fs.writeFileSync(path.join(__dirname, '..', 'sql', '02_explain.sql'), out);
console.log('sql/02_explain.sql dibuat');
