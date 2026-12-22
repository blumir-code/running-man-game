'use strict';
// Running Man - The Investment Game. Server tunggal tanpa dependensi npm.
// State permainan ada di memori dan ditulis ke data/<KODE>.json setiap ada perubahan.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const catalog = require('./catalog');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ROUNDS = 10;
const COMPANY_COUNTS = [5, 7, 10];
const MAX_PLAYERS = 200, MAX_CAPITAL = 1e10, MAX_PRICE = 1e8;

/* ---------- Penyimpanan ---------- */
fs.mkdirSync(DATA_DIR, { recursive: true });
function writeJson(file, value) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}
const authFile = path.join(DATA_DIR, '_auth.json');
let auth = {};
if (fs.existsSync(authFile)) auth = JSON.parse(fs.readFileSync(authFile, 'utf8'));
if (!auth.secret) {
  auth = { secret: crypto.randomBytes(32).toString('hex'), password: crypto.randomBytes(5).toString('hex') };
  writeJson(authFile, auth);
}
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || auth.password;

const rooms = new Map();
for (const f of fs.readdirSync(DATA_DIR)) {
  if (!/^[A-Z0-9]{5}\.json$/.test(f)) continue;
  try {
    const r = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
    rooms.set(r.code, r);
  } catch (e) { console.error(`Gagal membaca ${f}: ${e.message}`); }
}
function commit(room) {
  // Bila disk bermasalah, permainan tetap jalan dari memori.
  try { writeJson(path.join(DATA_DIR, room.code + '.json'), room); }
  catch (e) { console.error(`PERINGATAN: gagal menyimpan room ${room.code}: ${e.message}`); }
  notify(room.code);
}

/* ---------- Update langsung (SSE) ---------- */
// Hanya mengirim sinyal "ada perubahan"; klien mengambil datanya sendiri dengan token masing-masing.
const listeners = new Map(), pending = new Set();
function notify(code) {
  if (pending.has(code)) return;
  pending.add(code);
  setTimeout(() => {
    pending.delete(code);
    for (const res of listeners.get(code) || []) res.write('data: 1\n\n');
  }, 250);
}
setInterval(() => { for (const set of listeners.values()) for (const res of set) res.write(': ping\n\n'); }, 25000).unref();

/* ---------- Bantuan ---------- */
class Fail extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (cond, msg, status = 400) => { if (!cond) throw new Fail(status, msg); };
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const posInt = (v, max) => Number.isSafeInteger(v) && v > 0 && v <= max;
const rand = (chars, n) => Array.from({ length: n }, () => chars[crypto.randomInt(chars.length)]).join('');
const sign = s => crypto.createHmac('sha256', auth.secret).update(s).digest('base64url');
const same = (a, b) => {
  const h = x => crypto.createHash('sha256').update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};
const priceAt = (c, round) => (round === 0 ? c.base : c.prices[round - 1]);

const adminToken = () => 'a.' + sign('admin|' + ADMIN_PASSWORD);
const playerToken = (r, p) => `p.${r.code}.${p.id}.` + sign(`player|${r.code}|${r.createdAt}|${p.id}|${p.pin}`);
const bearer = req => (req.headers.authorization || '').replace(/^Bearer /, '');
function requireAdmin(req) { need(same(bearer(req), adminToken()), 'Silakan masuk sebagai admin.', 401); }
function requirePlayer(req) {
  const [, code, id] = bearer(req).split('.');
  const room = rooms.get(code);
  const p = room && room.status !== 'draft' && room.players.find(x => x.id === id);
  need(p && same(bearer(req), playerToken(room, p)), 'Sesi tidak berlaku. Silakan masuk lagi.', 401);
  return [room, p];
}

// Batas percobaan PIN/password yang salah, per alamat IP.
const failures = new Map();
setInterval(() => failures.clear(), 60000).unref();
function guarded(req, max, fn) {
  const fwd = TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  const ip = max + '|' + (fwd || req.socket.remoteAddress);
  need((failures.get(ip) || 0) < max, 'Terlalu banyak percobaan salah. Coba lagi dalam 1 menit.', 429);
  try { return fn(); } catch (e) {
    if (e.status === 403 || e.status === 404) failures.set(ip, (failures.get(ip) || 0) + 1);
    throw e;
  }
}

function log(room, type, data = {}) {
  room.log.push({ n: room.log.length + 1, t: Date.now(), round: room.round, type, ...data });
}

/* ---------- Aturan permainan ---------- */
function makePlayer(room, i, name) {
  let pin;
  do pin = rand('0123456789', 6); while (room.players.some(p => p.pin === pin));
  return { id: 'p' + (i + 1), name: name || `Peserta ${i + 1}`, named: !!name, pin, joined: false, cash: 0, holdings: {}, reqs: [] };
}
function createRoom(src = {}) {
  let code;
  do code = rand('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 5); while (rooms.has(code));
  const room = {
    code, name: text(src.name, 60) || 'Running Man Investment Game', createdAt: Date.now(), status: 'draft',
    round: 0, marketOpen: false, capital: src.capital || 100000,
    companies: structuredClone(src.companies || []), marketNews: [...(src.marketNews || Array(ROUNDS).fill(''))],
    players: [], log: [],
  };
  (src.players || Array(10).fill({})).forEach((p, i) => room.players.push(makePlayer(room, i, p.named ? p.name : '')));
  rooms.set(code, room);
  return room;
}
function uniqueNames(players) {
  const seen = new Set();
  for (const p of players) {
    const k = p.name.toLowerCase();
    need(!seen.has(k), `Nama peserta "${p.name}" dipakai lebih dari sekali.`);
    seen.add(k);
  }
}
function saveDraft(room, b) {
  need(room.status === 'draft', 'Pengaturan sudah terkunci karena room sudah dibuka.', 409);
  need(Number.isInteger(b.playerCount) && b.playerCount >= 1 && b.playerCount <= MAX_PLAYERS, `Jumlah peserta harus 1 sampai ${MAX_PLAYERS}.`);
  need(posInt(b.capital, MAX_CAPITAL), 'Modal awal harus bilangan bulat lebih dari 0.');
  need(Array.isArray(b.companies) && b.companies.length <= 10, 'Maksimal 10 perusahaan.');
  need(Array.isArray(b.names), 'Daftar nama tidak valid.');
  const price = v => (posInt(v, MAX_PRICE) ? v : null);
  const list = (a, fn) => Array.from({ length: ROUNDS }, (_, i) => fn(Array.isArray(a) ? a[i] : undefined));
  const companies = b.companies.map(c => ({
    code: text(c?.code, 8).toUpperCase().replace(/[^A-Z0-9]/g, ''), name: text(c?.name, 40), sector: text(c?.sector, 40), info: text(c?.info, 160),
    base: price(c?.base), prices: list(c?.prices, price), news: list(c?.news, v => text(v, 240)),
  }));
  // PIN tetap sama untuk nomor peserta yang sama.
  const scratch = { players: [] };
  for (let i = 0; i < b.playerCount; i++) {
    const old = room.players[i], name = text(b.names[i], 30);
    const p = old || makePlayer({ players: [...room.players, ...scratch.players] }, i, name);
    scratch.players.push({ ...p, name: name || `Peserta ${i + 1}`, named: !!name });
  }
  uniqueNames(scratch.players);
  Object.assign(room, { name: text(b.name, 60) || room.name, capital: b.capital, companies, marketNews: list(b.marketNews, v => text(v, 240)), players: scratch.players });
}
function setupProblems(room) {
  const out = [], codes = new Set();
  if (!COMPANY_COUNTS.includes(room.companies.length)) out.push(`Pilih tepat 5, 7, atau 10 perusahaan (sekarang ${room.companies.length}).`);
  for (const c of room.companies) {
    const label = c.code || c.name || '(tanpa kode)';
    if (!c.code || !c.name || !c.sector) out.push(`${label}: nama, kode, dan sektor wajib diisi.`);
    if (codes.has(c.code)) out.push(`Kode saham ${c.code} dipakai lebih dari sekali.`);
    codes.add(c.code);
    if (!c.base) out.push(`${label}: harga awal belum diisi.`);
    const miss = c.prices.flatMap((p, i) => (p ? [] : [i + 1]));
    if (miss.length) out.push(`${label}: harga ronde ${miss.join(', ')} belum diisi.`);
  }
  return out;
}

const actions = {
  open(room) {
    need(room.status === 'draft', 'Room sudah dibuka.', 409);
    const bad = setupProblems(room);
    need(!bad.length, 'Belum bisa dibuka:\n' + bad.join('\n'));
    room.status = 'lobby';
    for (const p of room.players) Object.assign(p, { cash: room.capital, holdings: {}, reqs: [] });
    log(room, 'open');
  },
  draft(room) {
    need(room.status === 'lobby', 'Permainan sudah dimulai.', 409);
    need(!room.log.some(l => l.type === 'transfer'), 'Sudah ada transfer antar peserta, pengaturan tidak bisa diubah lagi.', 409);
    room.status = 'draft'; room.log = [];
  },
  start(room) {
    need(room.status === 'lobby', 'Permainan tidak dalam status menunggu.', 409);
    Object.assign(room, { status: 'running', round: 1, marketOpen: true });
    log(room, 'start');
  },
  next(room, b) {
    need(room.status === 'running', 'Permainan tidak sedang berlangsung.', 409);
    need(b.round === room.round, 'Ronde sudah berubah.', 409); // mencegah klik ganda melompati ronde
    need(room.round < ROUNDS, 'Ini sudah ronde terakhir.', 409);
    room.round++; room.marketOpen = true;
    log(room, 'round');
  },
  market(room, b) {
    need(room.status === 'running', 'Permainan tidak sedang berlangsung.', 409);
    need(typeof b.open === 'boolean', 'Permintaan tidak valid.');
    if (room.marketOpen === b.open) return;
    room.marketOpen = b.open;
    log(room, 'market', { open: b.open });
  },
  end(room) {
    need(room.status === 'running', 'Permainan tidak sedang berlangsung.', 409);
    need(room.round === ROUNDS, `Permainan baru bisa diakhiri pada ronde ${ROUNDS}.`, 409);
    room.status = 'ended'; room.marketOpen = false;
    log(room, 'end');
  },
  addplayer(room, b) {
    need(room.status === 'lobby' || room.status === 'running', 'Peserta tidak bisa ditambah sekarang.', 409);
    need(room.players.length < MAX_PLAYERS, `Maksimal ${MAX_PLAYERS} peserta.`);
    const p = makePlayer(room, room.players.length, text(b.name, 30));
    p.cash = room.capital;
    uniqueNames([...room.players, p]);
    room.players.push(p);
    log(room, 'addplayer', { a: p.id });
  },
};

// Menolak permintaan yang sama bila terkirim dua kali (ketuk ganda / jaringan mengulang).
function isRepeat(p, reqId) {
  need(typeof reqId === 'string' && reqId.length >= 8 && reqId.length <= 64, 'Permintaan tidak valid.');
  if (p.reqs.includes(reqId)) return true;
  p.reqs = [...p.reqs.slice(-19), reqId];
  return false;
}
function trade(room, p, b) {
  need(room.status === 'running', room.status === 'ended' ? 'Permainan sudah berakhir.' : 'Permainan belum dimulai.', 409);
  need(room.marketOpen, 'Pasar sedang ditutup.', 409);
  need(b.round === room.round, 'Ronde sudah berganti dan harga berubah. Silakan cek lagi.', 409);
  need(b.side === 'buy' || b.side === 'sell', 'Jenis transaksi tidak valid.');
  const c = room.companies.find(x => x.code === b.code);
  need(c, 'Perusahaan tidak ditemukan.');
  need(posInt(b.qty, Number.MAX_SAFE_INTEGER), 'Jumlah lembar harus bilangan bulat lebih dari 0.');
  const price = priceAt(c, room.round), total = price * b.qty;
  const own = p.holdings[c.code] || { qty: 0, cost: 0 };
  if (p.reqs.includes(b.reqId)) return;
  if (b.side === 'buy') need(total <= p.cash, 'Saldo Running Money tidak cukup.');
  else need(b.qty <= own.qty, `Saham ${c.code} yang dimiliki hanya ${own.qty} lembar.`);
  if (isRepeat(p, b.reqId)) return;
  if (b.side === 'buy') {
    p.cash -= total;
    p.holdings[c.code] = { qty: own.qty + b.qty, cost: own.cost + total };
  } else {
    p.cash += total;
    const left = own.qty - b.qty;
    if (left) p.holdings[c.code] = { qty: left, cost: own.cost * left / own.qty };
    else delete p.holdings[c.code];
  }
  log(room, b.side, { a: p.id, code: c.code, qty: b.qty, price, total });
}
function transfer(room, p, b) {
  need(room.status !== 'ended', 'Permainan sudah berakhir.', 409);
  const to = room.players.find(x => x.id === b.to);
  need(to && to !== p, 'Pilih penerima transfer.');
  need(posInt(b.amount, Number.MAX_SAFE_INTEGER), 'Nominal harus bilangan bulat lebih dari 0.');
  if (p.reqs.includes(b.reqId)) return;
  need(b.amount <= p.cash, 'Saldo Running Money tidak cukup.');
  if (isRepeat(p, b.reqId)) return;
  p.cash -= b.amount; to.cash += b.amount;
  log(room, 'transfer', { a: p.id, b: to.id, total: b.amount });
}

/* ---------- Tampilan data ---------- */
function leaderboard(room) {
  const price = Object.fromEntries(room.companies.map(c => [c.code, priceAt(c, room.round)]));
  const rows = room.players.map(p => {
    const stock = Object.entries(p.holdings).reduce((s, [k, h]) => s + h.qty * price[k], 0);
    return { id: p.id, name: p.name, joined: p.joined, cash: p.cash, stock, total: p.cash + stock };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'id', { numeric: true }));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1; });
  return rows;
}
// Data yang boleh dilihat semua orang. Harga & berita ronde mendatang TIDAK pernah disertakan.
function publicState(room, req) {
  const head = { code: room.code, name: room.name, status: room.status, joinBase: joinBase(req) };
  if (room.status === 'draft') return head;
  const r = room.round;
  return {
    ...head, round: r, rounds: ROUNDS, marketOpen: room.marketOpen, capital: room.capital,
    marketNews: r ? room.marketNews[r - 1] : '',
    companies: room.companies.map(c => ({
      code: c.code, name: c.name, sector: c.sector, info: c.info, price: priceAt(c, r), prev: r ? priceAt(c, r - 1) : null,
      news: r ? c.news[r - 1] : '', history: [c.base, ...c.prices.slice(0, r)], newsHistory: c.news.slice(0, r),
    })),
    leaderboard: leaderboard(room),
  };
}
function withNames(room, entries) {
  const n = Object.fromEntries(room.players.map(p => [p.id, p.name]));
  return entries.map(l => ({ ...l, aName: n[l.a], bName: n[l.b] }));
}
function playerState(room, p, req) {
  return { ...publicState(room, req), me: {
    id: p.id, name: p.name, named: p.named, cash: p.cash, holdings: p.holdings,
    log: withNames(room, room.log.filter(l => l.a === p.id || l.b === p.id)).reverse(),
  } };
}
function adminState(room, req) {
  return {
    ...publicState(room, req), capital: room.capital, rounds: ROUNDS,
    setup: { companies: room.companies, marketNews: room.marketNews },
    players: room.players.map(({ reqs, ...p }) => p), recent: withNames(room, room.log.slice(-200)).reverse(),
  };
}
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list) if (i.family === 'IPv4' && !i.internal) return i.address;
  return null;
}
// Alamat untuk QR. Kosong = klien memakai alamat yang sedang dibukanya.
function joinBase(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(req.headers.host || '')) return '';
  const ip = lanAddress();
  return ip ? `http://${ip}:${PORT}` : '';
}

/* ---------- HTTP ---------- */
function findRoom(code) {
  const room = rooms.get(String(code || '').trim().toUpperCase());
  need(room, 'Room tidak ditemukan. Periksa kode room.', 404);
  return room;
}
function api(req, method, parts, body, query) {
  const [a, b, c, d] = parts, route = `${method} ${a}`;
  if (route === 'POST join') return guarded(req, 40, () => {
    const room = findRoom(body.room);
    need(room.status !== 'draft', 'Room belum dibuka oleh admin.', 409);
    const p = room.players.find(x => x.pin === String(body.pin || '').trim());
    need(p, 'PIN salah.', 403);
    if (!p.joined) { p.joined = true; commit(room); }
    return { token: playerToken(room, p) };
  });
  if (route === 'GET room') return publicState(findRoom(b), req);
  if (route === 'GET me') { const [room, p] = requirePlayer(req); return playerState(room, p, req); }
  if (method === 'POST' && ['name', 'trade', 'transfer'].includes(a)) {
    const [room, p] = requirePlayer(req);
    if (a === 'name') {
      const name = text(body.name, 30);
      need(!p.named, 'Nama sudah ditetapkan.', 409);
      need(name, 'Nama wajib diisi.');
      uniqueNames([...room.players.filter(x => x !== p), { name }]);
      p.name = name; p.named = true;
    } else if (a === 'trade') trade(room, p, body);
    else transfer(room, p, body);
    commit(room);
    return playerState(room, p, req);
  }
  if (a === 'admin') {
    if (method === 'POST' && b === 'login') return guarded(req, 10, () => {
      need(same(body.password || '', ADMIN_PASSWORD), 'Password salah.', 403);
      return { token: adminToken() };
    });
    requireAdmin(req);
    if (method === 'GET' && b === 'catalog') return catalog;
    if (b === 'rooms' && !c) {
      if (method === 'POST') { const room = createRoom({ name: body.name }); commit(room); return { code: room.code }; }
      if (method === 'GET') return [...rooms.values()].sort((x, y) => y.createdAt - x.createdAt)
        .map(r => ({ code: r.code, name: r.name, status: r.status, round: r.round, players: r.players.length, createdAt: r.createdAt }));
    }
    if (b === 'rooms' && c) {
      const room = findRoom(c);
      if (method === 'GET' && !d) return adminState(room, req);
      if (method === 'GET' && d === 'log') {
        const id = query.get('player');
        return withNames(room, room.log.filter(l => !id || l.a === id || l.b === id)).reverse();
      }
      if (method === 'PUT' && !d) { saveDraft(room, body); commit(room); return { ok: true }; }
      if (method === 'POST' && d === 'duplicate') {
        const copy = createRoom({ ...room, name: room.name.slice(0, 50) + ' (salinan)' }); commit(copy); return { code: copy.code };
      }
      if (method === 'POST' && d === 'delete') {
        rooms.delete(room.code); fs.rmSync(path.join(DATA_DIR, room.code + '.json'), { force: true }); notify(room.code);
        return { ok: true };
      }
      if (method === 'POST' && Object.hasOwn(actions, d)) { actions[d](room, body); commit(room); return adminState(room, req); }
    }
  }
  throw new Fail(404, 'Tidak ditemukan.');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 1e6) { reject(new Fail(413, 'Data terlalu besar.')); req.destroy(); } else chunks.push(c); });
    req.on('error', reject);
    req.on('end', () => {
      if (!size) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString()); resolve(v && typeof v === 'object' ? v : {}); }
      catch { reject(new Fail(400, 'Format data tidak valid.')); }
    });
  });
}
const PAGES = { '/': 'index.html', '/play': 'play.html', '/admin': 'admin.html', '/display': 'display.html' };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const files = new Map(fs.readdirSync(path.join(__dirname, 'public')).map(f => ['/' + f, f]));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (url.pathname === '/api/events') {
      const { code } = findRoom(url.searchParams.get('room'));
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      res.write('data: 1\n\n');
      if (!listeners.has(code)) listeners.set(code, new Set());
      listeners.get(code).add(res);
      res.on('close', () => listeners.get(code).delete(res));
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      const body = req.method === 'GET' ? {} : await readBody(req);
      const out = api(req, req.method, url.pathname.slice(5).split('/'), body, url.searchParams);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(out));
    }
    const file = PAGES[url.pathname] || files.get(url.pathname);
    need(file, 'Halaman tidak ditemukan.', 404);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] + '; charset=utf-8', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    });
    res.end(fs.readFileSync(path.join(__dirname, 'public', file)));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: e instanceof Fail ? e.message : 'Terjadi kesalahan di server.' }));
  }
});
server.listen(PORT, () => {
  const ip = lanAddress();
  console.log(`\nRunning Man - The Investment Game\n  Admin        : http://localhost:${PORT}/admin`);
  console.log(`  Peserta      : ${PUBLIC_URL || (ip ? `http://${ip}:${PORT}` : `http://localhost:${PORT}`)}`);
  console.log(process.env.ADMIN_PASSWORD ? '  Password     : sesuai ADMIN_PASSWORD\n' : `  Password     : ${ADMIN_PASSWORD}\n`);
});
