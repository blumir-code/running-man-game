const token = store.get('player');
let S = null, seenLog = null, T = null; // T = dialog transaksi yang sedang terbuka
const leave = () => { store.del('player'); location.href = '/' + (S ? '?room=' + S.code : ''); };
const call = (method, path, body) => api(method, path, body, token);

async function refresh() {
  try { render(await call('GET', 'me')); }
  catch (e) { if (e.status === 401) leave(); throw e; }
}
function render(s) {
  const old = S; S = s;
  const me = s.me, rank = s.leaderboard.find(r => r.id === me.id);
  $('#app').hidden = false;
  put($('#top'), h`<div class="row between"><div class="tag"><small>${s.code}</small><b>${me.name}</b></div>
    <div class="right"><b>${roundLabel(s)}</b><br>${marketBadge(s)}</div></div>
    <div class="stats"><div><small>Total kekayaan</small><b>${num(rank.total)}</b></div><div><small>Saldo RM</small><b>${num(me.cash)}</b></div>
    <div><small>Nilai saham</small><b>${num(rank.stock)}</b></div><div><small>Peringkat</small><b>${rank.rank} / ${s.leaderboard.length}</b></div></div>
    ${s.status === 'ended' ? h`<p class="notice"><b>Pemenang: ${winners(s).map(w => w.name).join(', ')}</b> dengan ${rm(winners(s)[0].total)}</p>` : ''}
    ${s.status === 'lobby' ? h`<p class="notice">Menunggu admin memulai permainan. Anda bisa melihat harga awal di bawah.</p>` : ''}
    ${s.status === 'running' && s.marketNews ? h`<p class="notice"><b>Kabar pasar:</b> ${s.marketNews}</p>` : ''}`);

  const canTrade = s.status === 'running' && s.marketOpen;
  const openRows = $$('#market details[open]').map(d => d.dataset.code);
  put($('#market'), s.companies.map(c => {
    const own = me.holdings[c.code]?.qty || 0;
    return h`<article class="stock"><div class="row between"><div><b>${c.code}</b><small>${c.name} · ${c.sector}</small></div>
      <div class="right"><b class="price">${num(c.price)}</b><small>${change(c)}</small></div></div>
      ${c.prev != null && h`<p>${c.news || 'Tidak ada berita khusus.'}</p>`}
      <div class="row between"><span class="muted">Dimiliki: ${num(own)} lembar</span><div class="row">
      <button data-side="sell" data-code="${c.code}" ${canTrade && own ? '' : 'disabled'}>Jual</button><button class="primary" data-side="buy" data-code="${c.code}" ${canTrade ? '' : 'disabled'}>Beli</button></div></div>
      <details data-code="${c.code}" ${openRows.includes(c.code) ? 'open' : ''}><summary>Info dan riwayat harga</summary><p>${c.info}</p>
      <div class="scroll"><table><thead><tr><th>Ronde</th><th class="n">Harga</th><th class="n">Ubah</th><th>Berita</th></tr></thead><tbody>${c.history.map((p, i) => {
        const d = i ? p - c.history[i - 1] : 0;
        return h`<tr><td>${i || 'Awal'}</td><td class="n">${num(p)}</td><td class="n ${dir(d)}">${i ? pct(p, c.history[i - 1]) : '–'}</td><td class="news">${i ? c.newsHistory[i - 1] : ''}</td></tr>`;
      }).reverse()}</tbody></table></div></details></article>`;
  }));

  const held = s.companies.filter(c => me.holdings[c.code]);
  put($('#folio'), h`<h2>Portofolio</h2>${held.length ? h`<div class="scroll"><table><thead><tr><th>Saham</th><th class="n">Lembar</th><th class="n">Harga beli rata-rata</th><th class="n">Harga kini</th><th class="n">Nilai</th><th class="n">Untung / rugi</th></tr></thead>
    <tbody>${held.map(c => { const x = me.holdings[c.code], v = x.qty * c.price, d = Math.round(v - x.cost);
      return h`<tr><td><b>${c.code}</b></td><td class="n">${num(x.qty)}</td><td class="n">${num(x.cost / x.qty)}</td><td class="n">${num(c.price)}</td><td class="n"><b>${num(v)}</b></td><td class="n ${dir(d)}">${signed(d)} (${pct(v, x.cost)})</td></tr>`; })}</tbody></table></div>` : h`<p class="muted">Anda belum memiliki saham.</p>`}
    <p>Saldo ${rm(me.cash)} + saham ${rm(rank.stock)} = <b>${rm(rank.total)}</b></p>`);
  put($('#board'), h`<h2>${s.status === 'ended' ? 'Peringkat akhir' : 'Peringkat sementara'}</h2>${boardTable(s.leaderboard, me.id)}`);
  put($('#log'), h`<h2>Riwayat transaksi</h2>${logTable(me.log, me.id)}`);

  const sel = $('#transfer [name=to]'), others = s.leaderboard.filter(r => r.id !== me.id).sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
  const key = JSON.stringify(others.map(r => [r.id, r.name]));
  if (sel.dataset.key !== key) { const v = sel.value; put(sel, h`<option value="">Pilih peserta</option>${others.map(r => h`<option value="${r.id}">${r.name}</option>`)}`); sel.value = v; sel.dataset.key = key; }
  $('#tinfo').textContent = s.status === 'ended' ? 'Permainan sudah berakhir, transfer dinonaktifkan.' : `Saldo Anda ${rm(me.cash)}. Transfer tanpa biaya.`;
  $$('#transfer input, #transfer select, #transfer button').forEach(x => { x.disabled = s.status === 'ended'; });

  if (T && (!canTrade || T.round !== s.round)) { $('#trade').close(); toast(canTrade ? 'Ronde berganti dan harga berubah. Silakan ulangi transaksi.' : 'Pasar ditutup.', true); }
  else if (T) drawTotals();
  if (old && s.round > old.round) toast(`Ronde ${s.round} dimulai. Harga sudah diperbarui.`);
  if (seenLog != null) for (const l of me.log) if (l.n > seenLog && l.type === 'transfer' && l.b === me.id) toast(`Anda menerima ${rm(l.total)} dari ${l.aName}.`);
  seenLog = me.log[0]?.n || 0;
  if (!me.named && !$('#naming').open) $('#naming').showModal();
}

/* Beli / jual */
$('#market').addEventListener('click', e => {
  const b = e.target.closest('[data-side]');
  if (!b) return;
  const c = S.companies.find(x => x.code === b.dataset.code), buy = b.dataset.side === 'buy';
  T = { side: b.dataset.side, code: c.code, price: c.price, round: S.round, reqId: reqId() };
  put($('#trade form'), h`<h2>${buy ? 'Beli' : 'Jual'} ${c.code}</h2><p>${c.name}, ${rm(c.price)} per lembar</p>
    <label>Jumlah lembar<span class="row"><input name="qty" type="number" inputmode="numeric" min="1" step="1" required><button type="button" id="max">${buy ? 'Maks' : 'Semua'}</button></span></label>
    <p id="totals"></p><p class="error" role="alert"></p>
    <div class="row end"><button type="button" class="quiet" id="cancel">Batal</button><button class="primary" id="ok"></button></div>`);
  $('#trade').showModal(); $('#trade [name=qty]').focus(); drawTotals();
});
const limit = () => (T.side === 'buy' ? Math.floor(S.me.cash / T.price) : S.me.holdings[T.code]?.qty || 0);
function drawTotals() {
  const q = Number($('#trade [name=qty]').value), valid = Number.isSafeInteger(q) && q > 0, over = valid && q > limit(), buy = T.side === 'buy';
  put($('#totals'), h`Maksimal ${num(limit())} lembar<br>Total: <b>${rm(valid ? q * T.price : 0)}</b><br>Saldo setelahnya: ${over ? '–' : rm(S.me.cash + (valid ? q * T.price : 0) * (buy ? -1 : 1))}`);
  $('#trade .error').textContent = over ? (buy ? 'Saldo tidak cukup.' : 'Melebihi saham yang dimiliki.') : '';
  $('#ok').disabled = !valid || over || T.busy;
  $('#ok').textContent = `Konfirmasi ${buy ? 'beli' : 'jual'}${valid ? ` ${num(q)} lembar` : ''}`;
}
$('#trade').addEventListener('input', drawTotals);
$('#trade').addEventListener('close', () => { T = null; });
$('#trade').addEventListener('click', e => {
  if (e.target.id === 'cancel') $('#trade').close();
  if (e.target.id === 'max') { $('#trade [name=qty]').value = limit() || ''; drawTotals(); }
});
$('#trade').addEventListener('submit', async e => {
  e.preventDefault();
  if (!T || T.busy) return;
  const t = T, qty = Number($('#trade [name=qty]').value);
  t.busy = true; $('#ok').disabled = true;
  try {
    const s = await call('POST', 'trade', { side: t.side, code: t.code, qty, round: t.round, reqId: t.reqId });
    $('#trade').close(); render(s);
    toast(`${t.side === 'buy' ? 'Membeli' : 'Menjual'} ${num(qty)} lembar ${t.code}.`);
  } catch (err) {
    t.busy = false;
    if (T === t) { drawTotals(); $('#trade .error').textContent = err.message; } else toast(err.message, true);
  }
});

/* Transfer */
let transferId = reqId();
$('#transfer').addEventListener('input', () => { transferId = reqId(); });
$('#transfer').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, amount = Number(f.amount.value), to = f.to.value, name = f.to.selectedOptions[0].text;
  if (amount > S.me.cash) return toast('Saldo Running Money tidak cukup.', true);
  if (!await ask('Konfirmasi transfer', h`Kirim <b>${rm(amount)}</b> ke <b>${name}</b>? Transfer tidak bisa dibatalkan.`, 'Kirim')) return;
  try { const s = await call('POST', 'transfer', { to, amount, reqId: transferId }); transferId = reqId(); f.reset(); render(s); toast(`${rm(amount)} terkirim ke ${name}.`); }
  catch (err) { toast(err.message, true); }
});

$('#naming').addEventListener('cancel', e => e.preventDefault());
$('#naming').addEventListener('submit', async e => {
  e.preventDefault();
  try { const s = await call('POST', 'name', { name: e.target.name.value }); $('#naming').close(); render(s); }
  catch (err) { $('#naming .error').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { if (await ask('Keluar?', 'Anda bisa masuk lagi dengan kode room dan PIN yang sama.', 'Keluar')) leave(); });
if (!token) leave(); else { tabs($('#nav')); live(token.split('.')[1], refresh); }
