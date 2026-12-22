const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
let S, page = 0;
const perPage = () => (S.status === 'ended' ? 9 : 12); // baris peringkat per halaman
function draw() {
  const s = S, app = $('#app');
  if (s.status === 'draft') return put(app, h`<div class="lobby"><h1>${s.name}</h1><p>Room belum dibuka.</p></div>`);
  const pages = Math.ceil(s.leaderboard.length / perPage()); page %= pages;
  const rows = s.leaderboard.slice(page * perPage(), (page + 1) * perPage());
  const board = h`${boardTable(rows)}${pages > 1 ? h`<p class="muted">Halaman ${page + 1} dari ${pages}</p>` : ''}`;
  const head = h`<header class="row between"><h1>${s.name}</h1><div class="row"><b class="round">${roundLabel(s)}</b>${marketBadge(s)}</div></header>`;
  if (s.status === 'lobby') {
    const joined = s.leaderboard.filter(r => r.joined);
    return put(app, h`${head}<div class="cols lobbycols"><section class="joinbox">${qr(joinUrl(s))}<p>${joinUrl(s).replace(/^https?:\/\//, '')}</p><p>Kode room</p><b class="roomcode">${s.code}</b></section>
      <section><h2>${joined.length} dari ${s.leaderboard.length} peserta bergabung</h2><p class="names">${joined.map(r => h`<span class="tag"><b>${r.name}</b></span>`)}</p><p>Modal awal: <b>${rm(s.capital)}</b></p><h2>Harga awal</h2>
      <div class="prices">${s.companies.map(c => h`<div><b>${c.code}</b> ${num(c.price)}</div>`)}</div></section></div>`);
  }
  if (s.status === 'ended') return put(app, h`${head}<div class="winner"><p>${winners(s).length > 1 ? 'Pemenang bersama' : 'Pemenang'}</p><div class="tag"><b>${winners(s).map(w => w.name).join(', ')}</b></div><p>Total kekayaan <b>${rm(winners(s)[0].total)}</b></p></div><section class="final"><h2>Peringkat akhir</h2>${board}</section>`);
  put(app, h`${head}${s.marketNews ? h`<p class="notice"><b>Kabar pasar:</b> ${s.marketNews}</p>` : ''}<div class="cols"><section>${marketTable(s)}</section><section><h2>Peringkat</h2>${board}</section></div>`);
}
if (!code) put($('#app'), h`<form class="lobby"><h1>Layar publik</h1><label>Kode room<input name="room" class="code" required maxlength="5"></label><button class="primary">Tampilkan</button></form>`);
else {
  live(code, async () => {
    try { S = await api('GET', 'room/' + encodeURIComponent(code)); draw(); }
    catch (e) { if (e.status === 404) put($('#app'), h`<div class="lobby"><h1>${e.message}</h1></div>`); throw e; }
  });
  setInterval(() => { if (S?.leaderboard?.length > perPage()) { page++; draw(); } }, 8000);
}
