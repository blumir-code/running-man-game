const f = $('#join'), code = new URLSearchParams(location.search).get('room');
if (code) { f.room.value = code.toUpperCase(); f.pin.focus(); } else f.room.focus();
f.addEventListener('submit', async e => {
  e.preventDefault();
  const b = $('button', f), room = f.room.value.trim().toUpperCase();
  b.disabled = true; $('.error', f).textContent = '';
  try {
    const { token } = await api('POST', 'join', { room, pin: f.pin.value });
    store.set('player', token);
    location.href = '/play';
  } catch (err) { $('.error', f).textContent = err.message; b.disabled = false; }
});
