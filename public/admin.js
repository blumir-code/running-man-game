const app = $('#app'), R = Array.from({ length: 10 }, (_, i) => i);
const call = async (method, path, body) => {
  try { return await api(method, 'admin/' + path, body, store.get('admin')); }
  catch (e) { if (e.status === 401) { conn?.stop(); conn = null; store.del('admin'); login(); } throw e; }
};
const fail = e => { if (e.status !== 401) toast(e.message, true); };
let conn = null, catalog = null;
const code = () => location.hash.slice(1);

function route() {
  conn?.stop(); conn = null; put($('#pins'), '');
  if (!store.get('admin')) return login();
  (code() ? openRoom() : listRooms()).catch(e => { if (e.status === 404) { location.hash = ''; } fail(e); });
}
addEventListener('hashchange', route);

function login() {
  put(app, h`<div class="narrow"><h1>Admin</h1><form id="login"><label>Password admin<input type="password" name="password" required autocomplete="current-password"></label><p class="error" role="alert"></p><button class="primary">Masuk</button></form></div>`);
  $('#login').onsubmit = async e => {
    e.preventDefault();
    try { store.set('admin', (await api('POST', 'admin/login', { password: e.target.password.value })).token); route(); }
    catch (err) { $('#login .error').textContent = err.message; }
  };
}

async function listRooms() {
  const rooms = await call('GET', 'rooms');
  put(app, h`<h1>Room permainan</h1><form id="new" class="row"><label>Nama permainan<input name="name" maxlength="60" placeholder="Running Man Investment Game"></label><button class="primary">Buat room</button></form>
    ${rooms.length ? h`<div class="scroll"><table><thead><tr><th>Kode</th><th>Nama</th><th>Status</th><th class="n">Ronde</th><th class="n">Peserta</th><th></th></tr></thead><tbody>${rooms.map(r => h`<tr><td><a href="#${r.code}"><b>${r.code}</b></a></td><td>${r.name}</td><td>${STATUS[r.status]}</td><td class="n">${r.round || '–'}</td><td class="n">${r.players}</td>
      <td class="right"><button data-dup="${r.code}">Duplikat</button> <button class="danger" data-del="${r.code}">Hapus</button></td></tr>`)}</tbody></table></div>` : h`<p class="muted">Belum ada room. Buat satu untuk mulai mengatur permainan.</p>`}`);
  $('#new').onsubmit = async e => { e.preventDefault(); try { location.hash = (await call('POST', 'rooms', { name: e.target.name.value })).code; } catch (err) { fail(err); } };
  app.onclick = async e => {
    const { dup, del } = e.target.dataset;
    try {
      if (dup) location.hash = (await call('POST', `rooms/${dup}/duplicate`)).code;
      if (del && await ask('Hapus room?', `Room ${del} beserta seluruh transaksinya akan dihapus permanen.`, 'Hapus', true)) { await call('POST', `rooms/${del}/delete`); listRooms(); }
    } catch (err) { fail(err); }
  };
}

async function openRoom() {
  const s = await call('GET', 'rooms/' + code());
  s.status === 'draft' ? setup(s) : control(s);
}

/* ---------- Pengaturan sebelum permainan ---------- */
async function setup(s) {
  catalog ||= await call('GET', 'catalog');
  const base = 'rooms/' + s.code;
  const D = { name: s.name, capital: s.capital, playerCount: s.players.length, names: s.players.map(p => (p.named ? p.name : '')), companies: s.setup.companies, marketNews: s.setup.marketNews };
  put(app, h`<p><a href="#">← Semua room</a></p><div class="row between"><h1>Pengaturan room ${s.code}</h1><span id="saved" class="muted" role="status">Tersimpan</span></div>
    <h2>1. Permainan dan peserta</h2><div class="grid"><label>Nama permainan<input data-f="name" maxlength="60" value="${D.name}"></label>
    <label>Modal awal per peserta (RM)<input data-f="capital" type="number" min="1" value="${D.capital}"></label><label>Jumlah peserta<input data-f="playerCount" type="number" min="1" max="200" value="${D.playerCount}"></label></div>
    <label>Nama peserta, satu per baris (opsional). Baris kosong berarti peserta mengisi namanya sendiri saat masuk.<textarea data-f="names" rows="5">${'\n' + D.names.join('\n').trimEnd()}</textarea></label>
    <h2>2. Perusahaan</h2><p>Pilih 5, 7, atau 10 perusahaan. <b id="count"></b></p><div id="pick" class="pick"></div>
    <h2>3. Skenario 10 ronde</h2><p>Isi harga awal, lalu harga dan berita tiap ronde. Harga ronde 1 berlaku begitu permainan dimulai.</p>
    <div class="row"><button id="sample">Isi contoh otomatis</button><button id="paste">Tempel dari Excel</button></div>
    <div id="prices"></div><h3>Berita per ronde</h3><p class="muted">Berita boleh dikosongkan. Klik ronde untuk membukanya.</p><div id="news"></div>
    <h2>4. Buka room</h2><p>Setelah dibuka, peserta bisa bergabung dan pengaturan terkunci.</p><button id="open" class="primary big">Buka room</button>`);

  let timer, saving = Promise.resolve(), dirty = false;
  const mark = t => { const el = $('#saved'); if (el) el.textContent = t; };
  const save = () => { clearTimeout(timer); if (!dirty) return saving; dirty = false; mark('Menyimpan…');
    return saving = saving.catch(() => {}).then(() => call('PUT', base, D)).then(() => mark('Tersimpan'), e => { dirty = true; mark('Belum tersimpan: ' + e.message); throw e; }); };
  const touch = () => { dirty = true; mark('Belum tersimpan…'); clearTimeout(timer); timer = setTimeout(() => save().catch(() => {}), 700); };
  addEventListener('hashchange', () => { if (dirty) save().catch(() => {}); }, { once: true });
  window.onbeforeunload = () => (dirty ? true : undefined);

  const drawPick = () => {
    // Perusahaan terpilih yang tidak ada di katalog (kode diubah admin) tetap ditampilkan.
    const list = [...catalog, ...D.companies.filter(c => !catalog.some(k => k.code === c.code))];
    put($('#pick'), list.map(k => h`<label class="check"><input type="checkbox" data-pick="${k.code}" ${D.companies.some(c => c.code === k.code) ? 'checked' : ''}><span><b>${k.code}</b><small>${k.name} · ${k.sector}</small></span></label>`));
    drawCount();
  };
  const drawCount = () => { const n = D.companies.length; $('#count').textContent = `Terpilih: ${n}${[5, 7, 10].includes(n) ? '' : ' (belum sesuai)'}`; };
  const cell = (c, r) => (r < 0 ? c.base : c.prices[r]);
  const hint = (c, r) => (r < 0 || !cell(c, r) || !cell(c, r - 1) ? '' : pct(cell(c, r), cell(c, r - 1)));
  const drawScenario = () => {
    if (!D.companies.length) { put($('#prices'), h`<p class="muted">Pilih perusahaan terlebih dahulu.</p>`); put($('#news'), ''); return; }
    put($('#prices'), h`<div class="scroll"><table class="edit"><thead><tr><th>Kode</th><th>Nama</th><th>Sektor</th><th>Awal</th>${R.map(r => h`<th>R${r + 1}</th>`)}</tr></thead><tbody>${D.companies.map((c, i) => h`<tr>
      ${['code', 'name', 'sector'].map(k => h`<td><input data-c="${i}" data-k="${k}" value="${c[k]}" maxlength="${k === 'code' ? 8 : 40}" class="${k}" aria-label="${k} ${c.code}"></td>`)}
      ${[-1, ...R].map(r => h`<td><input type="number" min="1" step="1" class="p" data-c="${i}" data-r="${r}" value="${cell(c, r)}" aria-label="${c.code} ${r < 0 ? 'harga awal' : 'ronde ' + (r + 1)}"><small data-h="${i}.${r}">${hint(c, r)}</small></td>`)}</tr>`)}</tbody></table></div>`);
    const open = $$('#news details[open]').map(d => d.dataset.r);
    put($('#news'), R.map(r => h`<details data-r="${r}" ${open.includes(String(r)) ? 'open' : ''}><summary>Ronde ${r + 1}</summary><label>Kabar pasar umum<input data-m="${r}" maxlength="240" value="${D.marketNews[r]}"></label>
      ${D.companies.map((c, i) => h`<label>${c.code} <span data-h="${i}.${r}">${hint(c, r)}</span><input data-c="${i}" data-n="${r}" maxlength="240" value="${c.news[r]}"></label>`)}</details>`));
  };
  app.oninput = e => {
    const d = e.target.dataset, v = e.target.value, c = D.companies[d.c];
    if (d.f === 'names') { D.names = v.split('\n'); const n = v.trimEnd().split('\n').length; if (n > D.playerCount) $('[data-f=playerCount]').value = D.playerCount = n; }
    else if (d.f) D[d.f] = d.f === 'name' ? v : Number(v);
    else if (d.pick) {
      if (e.target.checked && D.companies.length >= 10) { e.target.checked = false; return toast('Maksimal 10 perusahaan.', true); }
      if (e.target.checked) { const k = catalog.find(x => x.code === d.pick); D.companies.push({ code: k.code, name: k.name, sector: k.sector, info: k.info, base: k.base, prices: Array(10).fill(null), news: Array(10).fill('') }); }
      else {
        const old = D.companies.find(x => x.code === d.pick);
        if ((old.prices.some(Boolean) || old.news.some(Boolean)) && !confirm(`Skenario ${old.code} yang sudah diisi akan hilang. Lanjutkan?`)) { e.target.checked = true; return; }
        D.companies.splice(D.companies.indexOf(old), 1);
      }
      drawCount(); drawScenario();
    } else if (d.k) c[d.k] = d.k === 'code' ? v.toUpperCase() : v;
    else if (d.r) {
      const n = Number(v) || null, r = Number(d.r);
      if (r < 0) c.base = n; else c.prices[r] = n;
      for (const x of [r, r + 1]) if (x < 10) $$(`[data-h="${d.c}.${x}"]`).forEach(el => { el.textContent = hint(c, x); });
    } else if (d.n) c.news[d.n] = v;
    else if (d.m) D.marketNews[d.m] = v;
    else return;
    touch();
  };
  app.onchange = e => { if (e.target.dataset.k === 'code') { drawPick(); drawScenario(); } };
  app.onclick = async e => {
    const id = e.target.id;
    if (id === 'sample') {
      if (!D.companies.length) return toast('Pilih perusahaan terlebih dahulu.', true);
      if (D.companies.some(c => c.prices.some(Boolean)) && !await ask('Ganti skenario?', 'Semua harga ronde dan berita perusahaan yang sudah diisi akan diganti.', 'Ganti', true)) return;
      D.companies.forEach(sample); drawScenario(); touch(); toast('Skenario contoh terisi. Silakan sesuaikan.');
    }
    if (id === 'paste') pasteDialog(D, () => { drawScenario(); touch(); });
    if (id === 'open') {
      e.target.disabled = true;
      try {
        await save();
        if (await ask('Buka room?', `${D.playerCount} peserta, ${D.companies.length} perusahaan, modal ${rm(D.capital)}.`, 'Buka room')) { control(await call('POST', base + '/open')); return; }
      } catch (err) { fail(err); }
      e.target.disabled = false;
    }
  };
  drawPick(); drawScenario();
}
function sample(c) {
  c.base ||= 1000;
  const k = catalog.find(x => x.code === c.code) || { up: [], down: [] }, mix = a => a.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const up = [...mix(k.up), ...mix([`Laporan keuangan ${c.code} lebih baik dari perkiraan.`, `Investor besar memborong saham ${c.code}.`, `Analis menaikkan target harga ${c.code}.`, `${c.code} mengumumkan rencana ekspansi.`])];
  const down = [...mix(k.down), ...mix([`Laporan keuangan ${c.code} di bawah perkiraan.`, `Investor besar melepas saham ${c.code}.`, `Analis menurunkan target harga ${c.code}.`, `Direktur utama ${c.code} mengundurkan diri.`])];
  let price = c.base;
  R.forEach(r => {
    const x = Math.random(), step = 5 + Math.random() * 25, move = x < 0.12 ? 0 : x < 0.58 ? step : -step * 0.8;
    const next = Math.max(10, Math.round(price * (1 + move / 100) / 10) * 10), list = next > price ? up : down;
    c.news[r] = next === price ? `Perdagangan ${c.code} stabil.` : list[0];
    if (next !== price) list.push(list.shift());
    c.prices[r] = price = next;
  });
}
function pasteDialog(D, done) {
  const d = document.createElement('dialog');
  put(d, h`<form><h2>Tempel dari Excel</h2><p>Salin 4 kolom dari Excel atau Google Sheets: <b>kode, ronde, harga, berita</b>. Ronde 0 berarti harga awal. Hanya perusahaan yang sudah dipilih yang diisi.</p>
    <textarea name="t" rows="10" placeholder="NUSA	1	1100	Produk baru NUSA laris" required></textarea><p class="error" role="alert"></p><div class="row end"><button type="button" class="quiet">Batal</button><button class="primary">Isi skenario</button></div></form>`);
  app.append(d); d.showModal();
  $('.quiet', d).onclick = () => d.close();
  d.onclose = () => d.remove();
  $('form', d).onsubmit = e => {
    e.preventDefault();
    const rows = [], bad = [];
    e.target.t.value.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const [k = '', r = '', p = '', ...n] = line.split('\t').map(x => x.trim()), c = D.companies.find(x => x.code === k.toUpperCase());
      if (i === 0 && /^kode/i.test(k)) return;
      const round = Number(r), price = Number(p.replace(/^RM\s*/i, '').replace(/[.,](?=\d{3}(\D|$))/g, ''));
      if (!c || r === '' || !Number.isInteger(round) || round < 0 || round > 10 || !Number.isInteger(price) || price < 1) bad.push(i + 1);
      else rows.push([c, round, price, n.join(' ').replace(/^"|"$/g, '')]);
    });
    if (bad.length || !rows.length) { $('.error', d).textContent = bad.length ? `Baris tidak valid: ${bad.slice(0, 12).join(', ')}. Tidak ada yang diisi.` : 'Tidak ada data.'; return; }
    for (const [c, round, price, news] of rows) if (round) { c.prices[round - 1] = price; c.news[round - 1] = news; } else c.base = price;
    d.close(); done(); toast(`${rows.length} baris terisi.`);
  };
}

/* ---------- Kendali saat permainan ---------- */
function control(first) {
  const base = 'rooms/' + first.code;
  let s = first, openPlayer = null;
  window.onbeforeunload = null; app.oninput = app.onchange = null;
  put(app, h`<p><a href="#">← Semua room</a></p><header id="ctl"></header>
    <nav class="tabs" id="nav"><button data-tab="main">Pasar</button><button data-tab="board">Peringkat</button><button data-tab="players">Peserta</button><button data-tab="log">Aktivitas</button><button data-tab="plan">Skenario</button><button data-tab="share">QR dan PIN</button></nav>
    ${['main', 'board', 'players', 'log', 'plan', 'share'].map(x => h`<section data-panel="${x}"></section>`)}`);
  const P = k => $(`[data-panel=${k}]`);
  const draw = n => {
    if (n.status === 'draft') return route();
    s = n;
    const joined = s.players.filter(p => p.joined).length, last = s.round === s.rounds;
    put($('#ctl'), h`<div class="row between"><div><h1>${s.name}</h1><p>Room <b>${s.code}</b> · ${joined} dari ${s.players.length} peserta bergabung</p></div><a class="button" target="_blank" href="/display?room=${s.code}">Buka layar publik</a></div>
      <div class="control row between"><div class="row"><b class="round">${roundLabel(s)}</b>${marketBadge(s)}</div><div class="row">
      ${s.status === 'lobby' ? h`<button data-act="draft">Ubah pengaturan</button><button class="primary big" data-act="start">Mulai permainan</button>` : ''}
      ${s.status === 'running' ? h`<button data-act="market">${s.marketOpen ? 'Tutup pasar' : 'Buka pasar'}</button>${last ? h`<button class="danger big" data-act="end">Akhiri permainan</button>` : h`<button class="primary big" data-act="next">Next Round</button>`}` : ''}</div></div>
      ${s.status === 'ended' ? h`<p class="notice"><b>Pemenang: ${winners(s).map(w => w.name).join(', ')}</b> dengan ${rm(winners(s)[0].total)}</p>` : ''}`);
    put(P('main'), h`${s.marketNews ? h`<p class="notice"><b>Kabar pasar:</b> ${s.marketNews}</p>` : ''}${marketTable(s)}`);
    put(P('board'), boardTable(s.leaderboard));
    put(P('players'), h`<div class="scroll"><table><thead><tr><th>Nama</th><th>PIN</th><th>Status</th><th class="n">Saldo RM</th><th class="n">Nilai saham</th><th class="n">Total</th><th></th></tr></thead><tbody>${s.players.map(p => { const r = s.leaderboard.find(x => x.id === p.id);
      return h`<tr><td>${p.name}</td><td>${p.pin}</td><td>${p.joined ? 'Bergabung' : 'Belum masuk'}</td><td class="n">${num(r.cash)}</td><td class="n">${num(r.stock)}</td><td class="n"><b>${num(r.total)}</b></td><td class="right"><button data-player="${p.id}">Detail</button></td></tr>`; })}</tbody></table></div>
      ${s.status !== 'ended' ? h`<p><button data-act="addplayer">Tambah peserta</button></p>` : ''}`);
    put(P('log'), h`<p class="muted">200 aktivitas terakhir. Riwayat lengkap tiap peserta ada di tab Peserta.</p>${logTable(s.recent)}`);
    put(P('plan'), h`<p class="muted">Hanya admin yang melihat halaman ini. Jangan ditampilkan di proyektor.</p><div class="scroll"><table><thead><tr><th>Saham</th><th class="n">Awal</th>${R.map(r => h`<th class="n ${r + 1 === s.round ? 'now' : ''}">R${r + 1}</th>`)}</tr></thead><tbody>${s.setup.companies.map(c => h`<tr><td><b>${c.code}</b></td><td class="n">${num(c.base)}</td>${c.prices.map((p, r) => { const q = r ? c.prices[r - 1] : c.base;
      return h`<td class="n ${r + 1 === s.round ? 'now' : ''}">${num(p)}<small class="${dir(p - q)}">${pct(p, q)}</small></td>`; })}</tr>`)}</tbody></table></div>
      ${s.round < s.rounds ? h`<h3>Berita ronde ${s.round + 1} (berikutnya)</h3><ul>${s.setup.marketNews[s.round] ? h`<li>Umum: ${s.setup.marketNews[s.round]}</li>` : ''}${s.setup.companies.map(c => h`<li><b>${c.code}</b>: ${c.news[s.round] || '–'}</li>`)}</ul>` : ''}`);
    const url = joinUrl(s);
    put(P('share'), h`<div class="cols share"><div>${qr(url)}</div><div><p>Tautan bergabung<br><b class="wrap">${url}</b></p><p>Kode room<br><b class="roomcode">${s.code}</b></p><p>Setiap peserta memakai PIN masing-masing dari tab Peserta. Bagikan PIN secara pribadi.</p><div class="row"><button id="copy">Salin tautan</button><button id="print">Cetak kartu PIN</button></div></div></div>`);
    put($('#pins'), s.players.map(p => h`<div class="pin">${qr(url)}<div><b>${p.name}</b><br>Room: <b>${s.code}</b><br>PIN: <b>${p.pin}</b></div></div>`));
  };
  const act = async (name, body) => { try { draw(await call('POST', `${base}/${name}`, body)); return true; } catch (e) { fail(e); conn?.refresh(); } };
  const detail = async id => {
    const entries = await call('GET', `${base}/log?player=${id}`), p = s.players.find(x => x.id === id), r = s.leaderboard.find(x => x.id === id);
    const d = document.createElement('dialog'); d.className = 'wide';
    const held = s.companies.filter(c => p.holdings[c.code]);
    put(d, h`<form method="dialog"><div class="row between"><h2>${p.name}</h2><button class="quiet">Tutup</button></div><p>Saldo ${rm(r.cash)} + saham ${rm(r.stock)} = <b>${rm(r.total)}</b></p><h3>Portofolio</h3>
      ${held.length ? h`<div class="scroll"><table><thead><tr><th>Saham</th><th class="n">Lembar</th><th class="n">Harga beli rata-rata</th><th class="n">Harga kini</th><th class="n">Nilai</th></tr></thead><tbody>${held.map(c => { const x = p.holdings[c.code]; return h`<tr><td><b>${c.code}</b></td><td class="n">${num(x.qty)}</td><td class="n">${num(x.cost / x.qty)}</td><td class="n">${num(c.price)}</td><td class="n">${num(x.qty * c.price)}</td></tr>`; })}</tbody></table></div>` : h`<p class="muted">Belum memiliki saham.</p>`}<h3>Riwayat</h3>${logTable(entries)}</form>`);
    document.body.append(d); d.onclose = () => d.remove(); d.showModal();
  };
  app.onclick = async e => {
    const { act: a, player } = e.target.dataset, round = s.round;
    if (player) return detail(player).catch(fail);
    if (e.target.id === 'print') return print();
    if (e.target.id === 'copy') return navigator.clipboard ? navigator.clipboard.writeText(joinUrl(s)).then(() => toast('Tautan disalin.'), () => toast('Tidak bisa menyalin otomatis.', true)) : toast('Salin manual dari teks di atas.', true);
    if (a === 'market') act('market', { open: !s.marketOpen });
    if (a === 'draft' && await ask('Ubah pengaturan?', 'Room ditutup sementara dan peserta tidak bisa masuk sampai dibuka lagi. PIN tidak berubah.', 'Ubah')) act('draft');
    if (a === 'start') { const no = s.players.filter(p => !p.joined).length; if (await ask('Mulai permainan?', no ? `${no} peserta belum bergabung. Mereka tetap bisa menyusul.` : 'Semua peserta sudah bergabung.', 'Mulai')) act('start'); }
    if (a === 'next' && await ask(`Lanjut ke ronde ${round + 1}?`, 'Harga semua saham akan diperbarui. Langkah ini tidak bisa dibatalkan.', 'Next Round')) act('next', { round });
    if (a === 'end' && await ask('Akhiri permainan?', 'Seluruh transaksi dan transfer dinonaktifkan, lalu pemenang ditampilkan.', 'Akhiri', true)) act('end');
    if (a === 'addplayer') { const name = prompt('Nama peserta baru (boleh dikosongkan):'); if (name !== null && await act('addplayer', { name })) toast('Peserta ditambahkan. PIN ada di daftar.'); }
  };
  draw(first); tabs($('#nav'));
  conn = live(first.code, async () => draw(await call('GET', base)));
}
route();
