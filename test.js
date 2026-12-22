// Jalankan: npm test. Memakai server sungguhan dengan folder data sementara.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 3987, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-'));
let proc, admin, code, pins, A, B;
const start = () => new Promise(ok => {
  proc = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, PORT, DATA_DIR: dir, ADMIN_PASSWORD: 'rahasia' } });
  proc.stdout.once('data', ok); proc.stderr.pipe(process.stderr);
});
const stop = () => new Promise(ok => { proc.once('exit', ok); proc.kill('SIGKILL'); });
async function call(method, p, body, token) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method, headers: { Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, r.body.error); return r.body; };
const no = async (status, ...a) => assert.equal((await call(...a)).status, status);
let n = 0; const id = () => 'request-' + ++n;
const act = (a, b = {}) => ok('POST', `admin/rooms/${code}/${a}`, b, admin);
const buy = (t, qty, round, x = {}) => ['POST', 'trade', { side: 'buy', code: 'AAA0', qty, round, reqId: id(), ...x }, t];
const draft = k => ({ name: 'Uji', capital: 10000, playerCount: 3, names: ['Ani', 'Budi'], marketNews: [],
  companies: Array.from({ length: k }, (_, i) => ({ code: 'AAA' + i, name: 'N' + i, sector: 'S', info: '', base: 100, prices: Array.from({ length: 10 }, (_, r) => 110 + r * 10), news: Array.from({ length: 10 }, (_, r) => `berita-${r + 1}`) })) });
before(start);
after(async () => { await stop(); fs.rmSync(dir, { recursive: true }); });

test('pengaturan dan akses admin', async () => {
  await no(403, 'POST', 'admin/login', { password: 'salah' });
  admin = (await ok('POST', 'admin/login', { password: 'rahasia' })).token;
  await no(401, 'POST', 'admin/rooms', {}, 'x');
  code = (await ok('POST', 'admin/rooms', {}, admin)).code;
  await ok('PUT', `admin/rooms/${code}`, draft(6), admin);
  await no(400, 'POST', `admin/rooms/${code}/open`, {}, admin); // 6 perusahaan ditolak
  const gap = draft(5); gap.companies[0].prices[4] = null;
  await ok('PUT', `admin/rooms/${code}`, gap, admin);
  await no(400, 'POST', `admin/rooms/${code}/open`, {}, admin); // harga kosong ditolak
  await ok('PUT', `admin/rooms/${code}`, draft(5), admin);
  pins = (await ok('GET', `admin/rooms/${code}`, null, admin)).players.map(p => p.pin);
  await no(409, 'POST', 'join', { room: code, pin: pins[0] });
  await act('open');
  await no(409, 'PUT', `admin/rooms/${code}`, draft(5), admin);
});
test('bergabung, dan ronde mendatang tidak bocor', async () => {
  await no(403, 'POST', 'join', { room: code, pin: '000' });
  A = (await ok('POST', 'join', { room: code.toLowerCase(), pin: pins[0] })).token;
  B = (await ok('POST', 'join', { room: code, pin: pins[1] })).token;
  await no(401, 'GET', 'me', null, A.replace('.p1.', '.p2.'));
  await no(401, 'GET', `admin/rooms/${code}`, null, A);
  await no(409, ...buy(A, 1, 0));
  await act('start');
  for (const s of [await ok('GET', 'me', null, A), await ok('GET', 'room/' + code)]) {
    const raw = JSON.stringify(s);
    assert.match(raw, /berita-1"/); assert.doesNotMatch(raw, /berita-2/); assert.doesNotMatch(raw, new RegExp(pins[1]));
    assert.equal(s.companies[0].price, 110); assert.equal(s.companies[0].prev, 100); assert.deepEqual(s.companies[0].history, [100, 110]);
  }
});
test('beli, jual, dan validasi', async () => {
  let s = await ok(...buy(A, 50, 1));
  assert.equal(s.me.cash, 4500); assert.deepEqual(s.me.holdings.AAA0, { qty: 50, cost: 5500 });
  await no(400, ...buy(A, 41, 1)); await no(400, ...buy(A, 1.5, 1)); await no(400, ...buy(A, -1, 1));
  await no(400, ...buy(A, 51, 1, { side: 'sell' }));
  const same = buy(A, 10, 1);
  await ok(...same); s = await ok(...same); // terkirim dua kali, diproses sekali
  assert.equal(s.me.holdings.AAA0.qty, 60);
  s = await ok(...buy(A, 30, 1, { side: 'sell' }));
  assert.deepEqual(s.me.holdings.AAA0, { qty: 30, cost: 3300 }); assert.equal(s.me.cash, 6700);
  const r = await Promise.all(Array.from({ length: 10 }, () => call(...buy(B, 30, 1)))); // serentak
  assert.equal(r.filter(x => x.status === 200).length, 3);
});
test('transfer jalan saat pasar tutup', async () => {
  await act('market', { open: false });
  await no(409, ...buy(A, 1, 1));
  const s = await ok('POST', 'transfer', { to: 'p2', amount: 700, reqId: id() }, A);
  assert.equal(s.me.cash, 6000);
  await no(400, 'POST', 'transfer', { to: 'p2', amount: 6001, reqId: id() }, A);
  await no(400, 'POST', 'transfer', { to: 'p1', amount: 1, reqId: id() }, A);
});
test('ronde, simpan-pulih setelah server mati, dan akhir permainan', async () => {
  await no(409, 'POST', `admin/rooms/${code}/end`, {}, admin);
  await act('next', { round: 1 });
  await no(409, 'POST', `admin/rooms/${code}/next`, { round: 1 }, admin); // klik ganda
  await no(409, ...buy(A, 1, 1)); // harga lama
  let s = await ok('GET', 'me', null, A);
  assert.equal(s.marketOpen, true); assert.equal(s.leaderboard.find(r => r.id === 'p1').total, 6000 + 30 * 120);
  await stop(); await start();
  assert.deepEqual((await ok('GET', 'me', null, A)).me, s.me);
  for (let r = 2; r < 10; r++) await act('next', { round: r });
  await no(409, 'POST', `admin/rooms/${code}/next`, { round: 10 }, admin);
  await act('end');
  await no(409, ...buy(A, 1, 10)); await no(409, 'POST', 'transfer', { to: 'p2', amount: 1, reqId: id() }, A);
  s = await ok('GET', 'room/' + code);
  assert.deepEqual(s.leaderboard.map(r => [r.rank, r.name, r.total]), [[1, 'Budi', 100 + 700 + 90 * 200], [2, 'Ani', 6000 + 30 * 200], [3, 'Peserta 3', 10000]]);
});
