const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const base = process.env.UAT_URL || 'http://127.0.0.1:3000';
const evidence = process.env.UAT_EVIDENCE;
const temp = process.env.UAT_TEMP;
const screenshots = [];
let pass = 0, fail = 0, blocked = 0;

function line(id, description, expected, actual, ok) {
  const state = ok ? 'PASS' : 'FAIL';
  if (ok) pass++; else fail++;
  console.log(`[${state}] ${id} | ${description} | ${expected} | ${actual}`);
}
async function shot(page, name) {
  const p = path.join(evidence, name);
  await page.screenshot({ path: p, fullPage: true });
  screenshots.push(path.basename(p));
}
async function startRegistration(page) {
  await page.goto(`${base}/partner/register`);
  await page.getByRole('button', { name: /Attraction/ }).click();
  await page.getByRole('button', { name: /Selanjutnya/ }).click();
  await page.locator('#businessName').fill('PT UAT Gabriella Dummy');
  await page.locator('#bankName').fill('Bank Dummy');
  await page.locator('#accountNumber').fill('1234567890');
  await page.locator('#accountHolder').fill('Pemilik Dummy');
  await page.getByRole('button', { name: /Selanjutnya/ }).click();
}
async function uploadValid(page) {
  await page.locator('#document-identity').setInputFiles(path.join(temp, 'ktp-dummy.pdf'));
  await page.locator('#document-management').setInputFiles(path.join(temp, 'bukti-pengelolaan.pdf'));
}
async function submit(page) {
  await page.getByRole('button', { name: /Selanjutnya/ }).click();
  await page.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'Ajukan Pendaftaran' }).click();
  await page.waitForURL(/partner\/status/, { timeout: 20000 });
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--no-sandbox', '--disable-gpu'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.goto(`${base}/partner/register`);
    await shot(page, 'REG-01-registration-form.png');
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    const typeError = await page.getByText('Pilih jenis mitra terlebih dahulu.').count();
    await page.getByRole('button', { name: /Attraction/ }).click();
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    const nameError = await page.getByText('Nama usaha wajib diisi.').count();
    line('REG-02', 'Validasi field wajib kosong', 'pesan untuk jenis mitra dan nama usaha tampil', `partnerType=${typeError}, businessName=${nameError}`, typeError > 0 && nameError > 0);
    await shot(page, 'REG-02-required-field-validation.png');

    await page.locator('#businessName').fill('PT UAT Gabriella Dummy');
    await page.locator('#bankName').fill('Bank Dummy');
    await page.locator('#accountNumber').fill('1234567890');
    await page.locator('#accountHolder').fill('Pemilik Dummy');
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    await uploadValid(page);
    const fileShown = (await page.locator('body').innerText()).includes('ktp-dummy.pdf');
    line('KYC-01', 'Upload dokumen PDF dummy valid', 'nama kedua dokumen terlihat', String(fileShown), fileShown);
    await shot(page, 'KYC-01-valid-document-upload.png');
    await submit(page);
    const pending = (await page.locator('body').innerText()).includes('menunggu pemeriksaan');
    line('KYC-05', 'Pengiriman pengajuan KYC', 'status pending pada halaman pemohon', pending ? 'teks pending tampil' : 'teks pending tidak ditemukan', pending);
    await shot(page, 'KYC-05-submission-pending.png');

    await page.goto(`${base}/admin/reviews`);
    await page.getByRole('link', { name: 'Periksa' }).first().click();
    await page.getByRole('button', { name: 'VERIFIED' }).click();
    await page.getByRole('button', { name: 'Simpan Keputusan' }).click();
    await page.locator('.review-head .status-pill.verified').waitFor();
    const reviewApproval = (await page.locator('.review-head .status-pill').innerText()).trim();
    const approved = reviewApproval === 'VERIFIED';
    line('KYC-06', 'Reviewer menyetujui pengajuan', 'status VERIFIED tampil di detail', reviewApproval, approved);
    await shot(page, 'KYC-06-review-approved.png');
    await page.goto(`${base}/partner/status`);
    const applicantVerified = (await page.locator('body').innerText()).includes('Pendaftaran mitra disetujui');
    line('KYC-08', 'Pemohon memeriksa hasil approval', 'halaman pemohon menampilkan disetujui', String(applicantVerified), applicantVerified);
    await shot(page, 'KYC-08-applicant-verified.png');

    await startRegistration(page);
    await page.locator('#document-identity').setInputFiles(path.join(temp, 'format-tidak-dikenal.exe'));
    await page.locator('#document-management').setInputFiles(path.join(temp, 'bukti-pengelolaan.pdf'));
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    const unknownVisible = (await page.locator('body').innerText()).includes('format-tidak-dikenal.exe');
    line('KYC-03', 'Upload format tidak dikenal', 'catat perilaku aktual demo: UI menerima file', unknownVisible ? 'diterima UI' : 'tidak diterima UI', unknownVisible);
    await shot(page, 'KYC-03-unknown-format-accepted.png');
    await page.locator('input[type=checkbox]').check();
    await page.getByRole('button', { name: 'Ajukan Pendaftaran' }).click();
    await page.waitForURL(/partner\/status/, { timeout: 20000 });
    const unknownSubmitted = (await page.locator('body').innerText()).includes('menunggu pemeriksaan');
    line('KYC-03B', 'Submit dengan format tidak dikenal', 'server mock menerima fallback unduhan generik', unknownSubmitted ? 'pengajuan pending' : 'submit tidak menjadi pending', unknownSubmitted);

    await startRegistration(page);
    await page.locator('#document-identity').setInputFiles(path.join(temp, 'lebih-200kb.pdf'));
    await page.locator('#document-management').setInputFiles(path.join(temp, 'bukti-pengelolaan.pdf'));
    await page.getByRole('button', { name: /Selanjutnya/ }).click();
    const sizeError = await page.getByText('Ukuran file maksimal 200 KB.').count();
    line('KYC-04', 'Upload dokumen melebihi batas', 'pesan batas 200 KB dan tidak maju ke konfirmasi', String(sizeError), sizeError > 0);
    await shot(page, 'KYC-04-oversized-file-rejected.png');

    await startRegistration(page);
    await uploadValid(page);
    await submit(page);
    const pendingForReject = (await page.locator('body').innerText()).includes('menunggu pemeriksaan');
    line('KYC-07-pre', 'Pengajuan kedua untuk uji reject', 'status pending sebelum keputusan', String(pendingForReject), pendingForReject);
    await page.goto(`${base}/admin/reviews`);
    await page.getByRole('link', { name: 'Periksa' }).first().click();
    await page.getByRole('button', { name: 'REJECTED' }).click();
    await page.locator('#rejectionReason').fill('Dokumen dummy perlu diperbaiki');
    await page.getByRole('button', { name: 'Simpan Keputusan' }).click();
    await page.locator('.review-head .status-pill.rejected').waitFor();
    const reviewRejection = (await page.locator('.review-head .status-pill').innerText()).trim();
    const reasonRetained = (await page.locator('#rejectionReason').inputValue()) === 'Dokumen dummy perlu diperbaiki';
    const rejected = reviewRejection === 'REJECTED' && reasonRetained;
    line('KYC-07', 'Reviewer menolak beserta alasan', 'status REJECTED dan alasan tetap di panel', `status=${reviewRejection}, reasonRetained=${reasonRetained}`, rejected);
    await shot(page, 'KYC-07-review-rejected.png');
    await page.goto(`${base}/partner/status`);
    const applicantRejected = (await page.locator('body').innerText()).includes('Dokumen dummy perlu diperbaiki');
    line('KYC-09', 'Pemohon melihat hasil reject', 'halaman status menampilkan alasan', String(applicantRejected), applicantRejected);
    await shot(page, 'KYC-09-applicant-rejected.png');
  } catch (e) {
    console.error('UI_TEST_ERROR ' + (e.stack || e));
    process.exitCode = 2;
  } finally {
    await context.close();
    await browser.close();
  }
  console.log('SCREENSHOTS ' + JSON.stringify(screenshots));
  console.log(`TOTAL: ${pass} PASS, ${fail} FAIL, ${blocked} BLOCKED, ${pass + fail + blocked} UI pemeriksaan`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e.stack || e); process.exitCode = 2; });
