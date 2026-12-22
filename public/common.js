'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Template HTML dengan escape otomatis.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const part = v => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
const h = (s, ...v) => new Html(s.reduce((o, x, i) => o + x + (i < v.length ? part(v[i]) : ''), ''));
const put = (el, html) => { el.innerHTML = part(html); };

const num = n => Math.round(n).toLocaleString('id-ID');
const rm = n => 'RM ' + num(n);
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
const time = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const dir = d => (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
const arrow = d => (d > 0 ? '▲' : d < 0 ? '▼' : '■');
const pct = (now, prev) => (prev ? signedPct((now - prev) / prev * 100) : '0%');
const signedPct = p => (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
const STATUS = { draft: 'Pengaturan', lobby: 'Menunggu mulai', running: 'Berlangsung', ended: 'Selesai' };

const store = {
  get: k => sessionStorage.getItem(k) || localStorage.getItem(k),
  set: (k, v) => { sessionStorage.setItem(k, v); localStorage.setItem(k, v); },
  del: k => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};
async function api(method, path, body, token) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('Tidak bisa terhubung ke server. Periksa koneksi.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Terjadi kesalahan.'), { status: res.status });
  return data;
}
// getRandomValues juga tersedia di http biasa (randomUUID tidak).
const reqId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');

// Memanggil refresh() setiap ada sinyal dari server, plus cadangan tiap 15 detik.
function live(code, refresh) {
  let busy = false, again = false;
  const run = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try { await refresh(); offline(false); } catch (e) { if (!e.status) offline(true); }
    busy = false;
    if (again) { again = false; run(); }
  };
  let es;
  const connect = () => {
    es?.close();
    es = new EventSource('/api/events?room=' + encodeURIComponent(code));
    es.onmessage = run;
  };
  connect();
  const timer = setInterval(() => { if (es.readyState === 2) connect(); run(); }, 15000);
  const vis = () => { if (!document.hidden) run(); };
  document.addEventListener('visibilitychange', vis);
  run();
  return { refresh: run, stop() { es.close(); clearInterval(timer); document.removeEventListener('visibilitychange', vis); } };
}
function offline(on) {
  let el = $('#offline');
  if (!el) { el = document.createElement('div'); el.id = 'offline'; el.setAttribute('role', 'status'); el.textContent = 'Koneksi terputus. Mencoba lagi…'; document.body.append(el); }
  el.hidden = !on;
}
function toast(msg, bad) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); }
  ($('dialog[open]') || document.body).append(box);
  const el = document.createElement('div');
  el.className = bad ? 'bad' : ''; el.textContent = msg; box.append(el);
  while (box.children.length > 2) box.firstChild.remove();
  setTimeout(() => el.remove(), bad ? 6000 : 3500);
}
// Dialog konfirmasi. Mengembalikan true bila disetujui.
function ask(title, body, ok, danger) {
  return new Promise(done => {
    const d = document.createElement('dialog');
    put(d, h`<form method="dialog"><h2>${title}</h2><p>${body}</p><div class="row end">
      <button value="no" class="quiet">Batal</button><button value="yes" class="${danger ? 'danger' : 'primary'}">${ok}</button></div></form>`);
    document.body.append(d);
    d.addEventListener('close', () => { done(d.returnValue === 'yes'); d.remove(); });
    d.showModal();
  });
}
function tabs(nav, onChange) {
  const pick = id => {
    $$('[data-tab]', nav).forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === id));
    $$('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== id; });
    onChange?.(id);
  };
  nav.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) pick(b.dataset.tab); });
  pick($('[data-tab]', nav).dataset.tab);
  return pick;
}

const joinUrl = s => (s.joinBase || location.origin) + '/?room=' + s.code;
function qr(textValue) {
  const q = qrcode(0, 'M'); q.addData(textValue); q.make();
  return new Html(`<img class="qr" alt="QR Code untuk bergabung" src="${q.createDataURL(8, 16)}">`);
}
const change = c => (c.prev == null ? h`<span class="flat">Harga awal</span>`
  : h`<span class="${dir(c.price - c.prev)}">${arrow(c.price - c.prev)} ${signed(c.price - c.prev)} (${pct(c.price, c.prev)})</span>`);
const marketTable = s => h`<div class="scroll"><table class="market"><thead><tr><th>Saham</th><th class="n">Sebelum</th><th class="n">Sekarang</th><th class="n">Perubahan</th><th>Berita</th></tr></thead>
  <tbody>${s.companies.map(c => h`<tr><td><b>${c.code}</b><small>${c.name} · ${c.sector}</small></td><td class="n">${c.prev == null ? '–' : num(c.prev)}</td>
  <td class="n"><b>${num(c.price)}</b></td><td class="n">${change(c)}</td><td class="news">${c.news || (s.round ? 'Tidak ada berita khusus.' : c.info)}</td></tr>`)}</tbody></table></div>`;
const boardTable = (rows, meId) => h`<div class="scroll"><table class="board"><thead><tr><th>#</th><th>Nama</th><th class="n">Saldo RM</th><th class="n">Nilai saham</th><th class="n">Total</th></tr></thead>
  <tbody>${rows.map(r => h`<tr class="${r.id === meId ? 'me' : ''}"><td>${r.rank}</td><td>${r.name}</td><td class="n">${num(r.cash)}</td><td class="n">${num(r.stock)}</td><td class="n"><b>${num(r.total)}</b></td></tr>`)}</tbody></table></div>`;
const roundLabel = s => (s.status === 'lobby' ? 'Menunggu mulai' : s.status === 'ended' ? 'Permainan selesai' : `Ronde ${s.round} / ${s.rounds}`);
const marketBadge = s => (s.status === 'running' ? h`<span class="badge ${s.marketOpen ? 'open' : 'closed'}">Pasar ${s.marketOpen ? 'dibuka' : 'ditutup'}</span>` : '');
const winners = s => s.leaderboard.filter(r => r.rank === 1);

// Kalimat riwayat. meId diisi bila dilihat dari sisi peserta.
function describe(l, meId) {
  const who = meId ? '' : (l.aName || '') + ' ';
  switch (l.type) {
    case 'buy': return h`${who}<b>${meId ? 'Beli' : 'beli'}</b> ${num(l.qty)} ${l.code} @ ${num(l.price)}`;
    case 'sell': return h`${who}<b>${meId ? 'Jual' : 'jual'}</b> ${num(l.qty)} ${l.code} @ ${num(l.price)}`;
    case 'transfer': return !meId ? h`${l.aName} <b>transfer</b> ke ${l.bName}` : l.a === meId ? h`<b>Transfer</b> ke ${l.bName}` : h`<b>Terima transfer</b> dari ${l.aName}`;
    case 'open': return 'Room dibuka';
    case 'start': return 'Permainan dimulai, ronde 1';
    case 'round': return `Masuk ronde ${l.round}`;
    case 'market': return l.open ? 'Pasar dibuka' : 'Pasar ditutup';
    case 'end': return 'Permainan diakhiri';
    case 'addplayer': return meId ? 'Bergabung ke permainan' : `${l.aName} ditambahkan sebagai peserta`;
  }
  return l.type;
}
function logTable(entries, meId) {
  if (!entries.length) return h`<p class="muted">Belum ada transaksi.</p>`;
  const amount = l => {
    if (l.total == null) return '';
    if (!meId) return num(l.total);
    const inn = l.type === 'sell' || (l.type === 'transfer' && l.b === meId);
    return h`<span class="${inn ? 'up' : 'down'}">${signed(inn ? l.total : -l.total)}</span>`;
  };
  return h`<div class="scroll"><table><thead><tr><th>Waktu</th><th>Ronde</th><th>Aktivitas</th><th class="n">Nominal RM</th></tr></thead>
    <tbody>${entries.map(l => h`<tr><td>${time(l.t)}</td><td>${l.round || '–'}</td><td>${describe(l, meId)}</td><td class="n">${amount(l)}</td></tr>`)}</tbody></table></div>`;
}
