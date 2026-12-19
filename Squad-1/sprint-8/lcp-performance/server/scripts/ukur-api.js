'use strict';

// Ukur waktu respons 3 server Squad 1 (nearby, pencarian, proximity) untuk #36.
// - dingin: request pertama setelah server baru nyala (server dimatikan & dinyalakan ulang tiap kali)
// - hangat: request berikutnya saat server sudah jalan
//
// Jalankan dari root repo:
//   node Squad-1/sprint-8/lcp-performance/server/scripts/ukur-api.js --db <DATABASE_URL> --label demo-sebelum
// Opsi lain: --dingin 5 --hangat 20 --hanya nearby|pencarian|proximity
// Sebelumnya jalankan npm install di folder tiap server.

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../../../..');

const SERVERS = [
  {
    nama: 'nearby',
    dir: 'Squad-1/sprint-2/geospasial',
    port: 3000,
    tes: [
      ['nearby Tugu 5 km', '/api/v1/destinations/nearby?lat=-7.78278&lng=110.36708&radius=5000&limit=20'],
    ],
  },
  {
    nama: 'pencarian',
    dir: 'Squad-1/sprint-4/integrasi',
    port: 3100,
    tes: [
      ['pencarian tanpa kata kunci', '/api/v1/destinations/search?limit=20'],
      ['pencarian q=pantai', '/api/v1/destinations/search?q=pantai&limit=20'],
    ],
  },
  {
    nama: 'proximity',
    dir: 'Squad-1/sprint-5/proximity',
    port: 3200,
    tes: [
      ['proximity Tugu 5 km', '/api/v1/destinations/tugu-yogyakarta/proximity?radius=5000'],
    ],
  },
];

function bacaOpsi() {
  const opsi = { db: process.env.DATABASE_URL, label: 'hasil', dingin: 5, hangat: 20, hanya: null };
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].replace('--', '');
    if (!(key in opsi)) throw new Error('opsi tidak dikenal: ' + args[i]);
    opsi[key] = key === 'dingin' || key === 'hangat' ? Number(args[i + 1]) : args[i + 1];
  }
  if (!opsi.db) throw new Error('isi --db atau DATABASE_URL dulu');
  return opsi;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bulat = (x) => Math.round(x * 10) / 10;

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const t = Math.floor(s.length / 2);
  return s.length % 2 ? s[t] : (s[t - 1] + s[t]) / 2;
}

function p95(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.ceil(0.95 * s.length) - 1];
}

async function nyalakanServer(server, db) {
  const dir = path.join(ROOT, server.dir);
  if (!fs.existsSync(path.join(dir, 'node_modules', 'pg'))) {
    throw new Error(`belum npm install di ${server.dir}`);
  }
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: dir,
    env: { ...process.env, DATABASE_URL: db, PORT: String(server.port) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });

  // tunggu sampai /health jawab
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new Error(`server ${server.nama} mati: ${err}`);
    try {
      const res = await fetch(`http://127.0.0.1:${server.port}/health`);
      await res.text();
      if (res.ok) return child;
    } catch (e) {
      // belum siap
    }
    await sleep(50);
  }
  child.kill();
  throw new Error(`server ${server.nama} ga nyala, cek port ${server.port}`);
}

function matikanServer(child) {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((r) => {
    child.once('exit', r);
    child.kill();
  });
}

async function request(port, url) {
  const start = performance.now();
  const res = await fetch(`http://127.0.0.1:${port}${url}`, { headers: { 'Accept-Encoding': 'gzip' } });
  const body = await res.arrayBuffer();
  const ms = performance.now() - start;
  if (res.status !== 200) {
    throw new Error(`${url} -> ${res.status} ${Buffer.from(body).toString().slice(0, 200)}`);
  }
  return {
    ms,
    bytes: Number(res.headers.get('content-length')) || body.byteLength,
    gzip: res.headers.get('content-encoding') === 'gzip' ? 'ya' : 'tidak',
  };
}

async function ukur(server, nama, url, opsi) {
  // dingin
  const dingin = [];
  for (let i = 0; i < opsi.dingin; i++) {
    const child = await nyalakanServer(server, opsi.db);
    try {
      dingin.push((await request(server.port, url)).ms);
    } finally {
      await matikanServer(child);
    }
  }

  // hangat (3 request pertama buat pemanasan, ga dihitung)
  const hangat = [];
  let terakhir;
  const child = await nyalakanServer(server, opsi.db);
  try {
    for (let i = 0; i < 3; i++) await request(server.port, url);
    for (let i = 0; i < opsi.hangat; i++) {
      terakhir = await request(server.port, url);
      hangat.push(terakhir.ms);
    }
  } finally {
    await matikanServer(child);
  }

  return {
    nama,
    url,
    dingin: dingin.map(Math.round),
    dingin_median: bulat(median(dingin)),
    hangat_median: bulat(median(hangat)),
    hangat_p95: bulat(p95(hangat)),
    bytes: terakhir.bytes,
    gzip: terakhir.gzip,
  };
}

function buatTabel(label, hasil) {
  let md = `### ${label}\n\n`;
  md += '| Endpoint | Dingin tiap ukur (ms) | Dingin median | Hangat median | Hangat p95 | Ukuran (byte) | Gzip |\n';
  md += '|---|---|---|---|---|---|---|\n';
  for (const h of hasil) {
    md += `| ${h.nama} | ${h.dingin.join(', ')} | ${h.dingin_median} | ${h.hangat_median} | ${h.hangat_p95} | ${h.bytes} | ${h.gzip} |\n`;
  }
  return md;
}

async function main() {
  const opsi = bacaOpsi();
  const servers = SERVERS.filter((s) => !opsi.hanya || s.nama === opsi.hanya);
  const hasil = [];

  for (const server of servers) {
    for (const [nama, url] of server.tes) {
      process.stdout.write(`${nama}... `);
      const h = await ukur(server, nama, url, opsi);
      console.log(`dingin ${h.dingin_median} ms, hangat ${h.hangat_median} ms`);
      hasil.push(h);
    }
  }

  const tabel = buatTabel(opsi.label, hasil);
  console.log('\n' + tabel);

  const folder = path.join(__dirname, '..', 'hasil');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, opsi.label + '.md'), tabel);
  fs.writeFileSync(path.join(folder, opsi.label + '.json'),
    JSON.stringify({ label: opsi.label, waktu: new Date().toISOString(), hasil }, null, 2));
  console.log(`disimpan ke hasil/${opsi.label}.md`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('Error:', e.message);
    process.exit(1);
  });
}

module.exports = { ROOT };
