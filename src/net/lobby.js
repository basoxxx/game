// Baso Hub · "Gioca insieme": the lobby modal shared by every online game (create a room with a big code, QR
// and link; join with a code; seat list with ready; "Stesso computer" for a second window of this browser).
//   openLobby({
//     game: 'tavolo',             hub game id (room channel / peer prefix and the ?join=CODE&g=<game> link)
//     title: 'Quattro in fila',   shown in the head; sub: optional line under it
//     max: 2, min: 2,             seats (host included) / players needed to start
//     meta: {…},                  host: given to the guests on join (room.meta)
//     mode: 'choose'|'host'|'join', code: 'ABC123', local: false,   (join with a code straight away)
//     startCfg: (room) => cfg,    host: the cfg passed to room.start
//     onStart(room, cfg),         both sides, when the host starts: the lobby closes and hands the room over
//     fast: false,                rooms with the unreliable side channel (real-time games)
//     onRoom(room),               both sides, as soon as the room object exists (e.g. to swap loadouts)
//     canHost: false              'choose' shows only "Entra con un codice"
//   }) -> { close() }
import { App } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { Room, shareUrl, netName } from './room.js';
import { normCode, brokerConfig } from './transport.js';
import './net.css';

export const CLOSED_WHY = {
  'host-left': 'L’host ha chiuso la stanza.',
  lost: 'Collegamento con l’host perso.',
  notfound: 'Nessuna stanza risponde a questo codice. Controlla il codice e che la stanza sia ancora aperta. Su reti diverse, alcune reti mobili o aziendali bloccano i collegamenti diretti tra dispositivi: prova con lo stesso Wi-Fi.',
  full: 'La stanza è piena.',
  started: 'In questa stanza la partita è già iniziata.',
  closed: 'Stanza chiusa.',
};
const NOTE = 'Il codice passa da un server pubblico di abbinamento (PeerJS); la partita viaggia direttamente tra i dispositivi. Alcune reti mobili o aziendali bloccano i collegamenti diretti: se non si collega, provate sulla stessa rete Wi-Fi o usate “Stesso computer”.';
let uidN = 0;

export function openLobby(o) {
  const L = { o, room: null, uid: `nl${++uidN}`, done: false, why: null, qr: null, watch: 0, offs: [] };
  const min = o.min || 2;
  const wrap = (inner) => `<div class="nl" data-nl="${L.uid}">
    <div class="nl-head"><div class="nl-ic">${icon('globe')}</div><div><div class="tiny upper muted nl-eye">Gioca insieme</div><h2>${esc(o.title || 'Partita online')}</h2>${o.sub ? `<p class="muted small">${esc(o.sub)}</p>` : ''}</div></div>
    ${inner}</div>`;
  const nameRow = () => `<label class="nl-name"><span class="tiny upper muted">Il tuo nome</span><input id="nl-name" maxlength="24" value="${esc(netName() || '')}" placeholder="Giocatore" autocomplete="off"></label>`;
  const readName = () => { const v = document.getElementById('nl-name')?.value?.trim(); if (v) netName(v); return v || netName() || ''; };
  const alive = () => !!document.querySelector(`.modal-wrap .nl[data-nl="${L.uid}"]`);

  function teardown() { clearInterval(L.watch); for (const f of L.offs) f(); L.offs = []; }
  function close() { teardown(); if (!L.done) { L.room?.close(); L.room = null; } if (alive()) App.closeModal(); }
  function watch() { clearInterval(L.watch); L.watch = setInterval(() => { if (!alive()) { teardown(); if (!L.done) { L.room?.close(); L.room = null; } } }, 400); }

  // ── choose
  function choose() {
    teardown(); L.room?.close(); L.room = null;
    App.modal(wrap(`<div class="nl-grid ${o.canHost === false ? 'one' : ''}">
      ${o.canHost === false ? '' : `<section class="nl-card"><h3>${icon('plus')} Crea una stanza</h3><p class="small muted">Ricevi un codice da dare all’altro giocatore (anche con QR o link).</p><button class="btn primary" data-a="nl-host">${icon('globe')} Crea stanza</button></section>`}
      <section class="nl-card"><h3>${icon('right')} Entra con un codice</h3>
        <input id="nl-code" class="nl-codein" maxlength="8" placeholder="ABC 123" autocomplete="off" autocapitalize="characters" value="${esc(o.code || '')}" aria-label="Codice della stanza">
        <label class="nl-chk"><input type="checkbox" id="nl-local" ${o.local ? 'checked' : ''}> Stesso computer (stanza aperta in un’altra finestra di questo browser)</label>
        <button class="btn" data-a="nl-join">${icon('play')} Entra</button></section>
    </div>${nameRow()}<p class="tiny muted nl-note">${NOTE}</p>
    <div class="nl-btns"><button class="btn ghost" data-a="close-modal">Annulla</button></div>`), {
      'nl-host'() { readName(); host(); },
      'nl-join'() { readName(); const c = normCode(document.getElementById('nl-code')?.value); if (c.length < 4) { App.toast('Codice incompleto', 'Il codice della stanza ha 6 caratteri.', 'bad'); return; } join(c, !!document.getElementById('nl-local')?.checked); },
      mount(w) { w.querySelector('#nl-code')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); w.querySelector('[data-a="nl-join"]')?.click(); } }); },
    }, 'wide nl-modal');
  }

  // ── host
  function host() {
    teardown();
    const room = L.room = Room.host({ game: o.game, max: o.max || 2, name: netName() || 'Host', meta: o.meta || {}, online: true, fast: !!o.fast });
    const url = shareUrl(room.code, o.game), lurl = shareUrl(room.code, o.game, { local: true });
    const b = brokerConfig({ brokerParam: 'netbroker', brokerKey: 'baso_net_broker' });
    App.modal(wrap(`<div class="nl-pair">
        <div class="nl-qr" id="nl-qr" aria-label="Codice QR per entrare"><span class="tiny muted">…</span></div>
        <div class="nl-codebox"><div class="tiny upper muted">Codice della stanza</div><div class="nl-code" data-code="${esc(room.code)}">${esc(room.code.slice(0, 3) + ' ' + room.code.slice(3))}</div>
          <div class="tiny muted">Sull’altro dispositivo: inquadra il QR, apri il link, oppure Baso Hub → stesso gioco → <b>Online</b> → <b>Entra con un codice</b>.</div>
          <div class="nl-link"><input readonly value="${esc(url)}" aria-label="Link della stanza"><button class="btn sm" data-a="nl-copy">${icon('check')} Copia</button></div>
          <button class="btn sm ghost" data-a="nl-win">${icon('display')} Stesso computer: apri una seconda finestra</button></div>
      </div>
      <div class="nl-status small" id="nl-status"></div>
      <div class="nl-seats" id="nl-seats"></div>
      ${nameRow()}
      <p class="tiny muted nl-note">${b.public ? NOTE : `Server di abbinamento: ${esc(b.host)} (rete locale).`}</p>
      <div class="nl-btns"><button class="btn ghost" data-a="close-modal">Chiudi la stanza</button><button class="btn primary" data-a="nl-start" id="nl-start" disabled>${icon('play')} Inizia la partita</button></div>`), {
      mount(w) { paint(); qr(url); w.querySelector('#nl-name')?.addEventListener('change', () => room.setName(readName())); },
      'nl-copy'() { const v = url; (navigator.clipboard?.writeText(v) || Promise.reject()).then(() => App.toast('Link copiato', 'Mandalo all’altro giocatore.', 'good'), () => { const i = document.querySelector('.nl-link input'); i?.select(); document.execCommand?.('copy'); }); },
      'nl-win'() { const w = window.open(lurl, '_blank'); if (!w) App.toast('Finestra bloccata', 'Il browser ha bloccato la nuova finestra: consenti i popup e riprova.', 'bad'); },
      'nl-retry'() { room.retry(); },
      'nl-start'() { if (!room.canStart(min)) return; room.start(o.startCfg ? o.startCfg(room) : {}); },
    }, 'wide nl-modal');
    hook(room); watch();
    try { o.onRoom?.(room); } catch (e) { console.error(e); }
  }

  // ── guest
  function join(code, local) {
    teardown();
    const room = L.room = Room.join(code, { game: o.game, name: netName() || 'Ospite', local, fast: !!o.fast });
    App.modal(wrap(`<div class="nl-joinbox"><div class="tiny upper muted">Stanza</div><div class="nl-code sm">${esc(code.slice(0, 3) + ' ' + code.slice(3))}</div><div class="tiny muted">${local ? 'Stesso computer' : 'Online'}</div></div>
      <div class="nl-status small" id="nl-status"></div>
      <div class="nl-seats" id="nl-seats"></div>
      ${nameRow()}
      <p class="tiny muted nl-note">${local ? 'Stanza aperta in un’altra finestra di questo browser.' : NOTE}</p>
      <div class="nl-btns"><button class="btn ghost" data-a="close-modal">Esci</button><button class="btn" data-a="nl-ready" id="nl-ready" disabled>${icon('check')} Pronto</button></div>`), {
      mount(w) { paint(); w.querySelector('#nl-name')?.addEventListener('change', () => room.setName(readName())); },
      'nl-ready'() { L.ready = !L.ready; room.setReady(L.ready); paint(); },
      'nl-retry'() { room.retry(); },
      'nl-back'() { choose(); },
    }, 'wide nl-modal');
    L.ready = true;
    hook(room); watch();
    try { o.onRoom?.(room); } catch (e) { console.error(e); }
  }

  function hook(room) {
    L.offs.push(room.on('seats', paint), room.on('status', paint));
    L.offs.push(room.on('closed', (why) => { if (L.done) return; L.why = why; L.room = null; paint(); }));
    L.offs.push(room.on('start', (cfg) => {
      if (L.done) return;
      L.done = true; teardown();
      if (alive()) App.closeModal();
      try { o.onStart?.(room, cfg); } catch (e) { console.error(e); }
    }));
  }

  function paint() {
    const st = document.getElementById('nl-status'), se = document.getElementById('nl-seats'); if (!st || !se) return;
    const room = L.room;
    if (!room) {
      st.innerHTML = `<span class="nl-dot bad"></span>${esc(CLOSED_WHY[L.why] || 'Stanza chiusa.')} <button class="btn sm" data-a="nl-back">${icon('left')} Indietro</button>`;
      se.innerHTML = ''; const r = document.getElementById('nl-ready'); if (r) r.disabled = true; return;
    }
    const s = room.status || {};
    let dot = 'wait', txt;
    if (room.isHost) {
      const n = room.seats.filter((x) => x.connected).length;
      if (s.state === 'ready') { dot = 'ok'; txt = n >= min ? 'Tutti dentro: puoi iniziare' : 'Stanza aperta: in attesa degli altri giocatori'; }
      else if (s.state === 'error') { dot = 'bad'; txt = `${s.error || 'Server di abbinamento non raggiungibile'} · riprovo da solo. Su questo computer la stanza funziona comunque.`; }
      else if (s.state === 'off') { dot = 'ok'; txt = 'Stanza aperta su questo computer'; }
      else txt = s.error || 'Collegamento al server di abbinamento…';
      if (n >= min && s.state !== 'ready') txt = 'Tutti dentro: puoi iniziare';
    } else {
      if (s.state === 'live') { dot = 'ok'; txt = room.started ? 'Collegato: la partita è in corso' : 'Collegato: aspetta che l’host avvii la partita'; }
      else if (s.state === 'error') { dot = 'bad'; txt = s.error || 'Errore di collegamento'; }
      else if (s.state === 'lost') { txt = s.error || 'Collegamento perso: riconnessione…'; }
      else txt = s.error || `Ricerca della stanza ${esc(room.code)}…`;
    }
    st.innerHTML = `<span class="nl-dot ${dot}"></span>${esc(txt)}${s.state === 'error' ? ' <button class="btn sm ghost" data-a="nl-retry">Riprova ora</button>' : ''}`;
    const seats = room.seats || [], max = room.max || o.max || 2;
    let h = '';
    for (let i = 0; i < max; i++) {
      const x = seats.find((q) => q.seat === i);
      h += x ? `<div class="nl-seat ${x.connected ? '' : 'off'} ${i === room.mySeat ? 'me' : ''}"><i>${i + 1}</i><b>${esc(x.name)}${i === room.mySeat ? ' <em>(tu)</em>' : ''}</b><span>${x.host ? 'host' : !x.connected ? 'disconnesso' : x.ready ? `${icon('check')} pronto` : 'non pronto'}</span></div>`
        : `<div class="nl-seat empty"><i>${i + 1}</i><b>Posto libero</b><span>in attesa…</span></div>`;
    }
    se.innerHTML = h;
    const sb = document.getElementById('nl-start'); if (sb) sb.disabled = !room.canStart?.(min);
    const rb = document.getElementById('nl-ready'); if (rb) { rb.disabled = room.mySeat < 0; rb.classList.toggle('primary', !L.ready); rb.innerHTML = `${icon('check')} ${L.ready ? 'Pronto (tocca per annullare)' : 'Sono pronto'}`; }
  }

  function qr(url) {
    if (L.qr?.url === url) { const el = document.getElementById('nl-qr'); if (el) el.innerHTML = L.qr.svg; return; }
    import('qrcode').then((m) => (m.default || m).toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0d12', light: '#ffffff' } }))
      .then((svg) => { L.qr = { url, svg }; const el = document.getElementById('nl-qr'); if (el) el.innerHTML = svg; })
      .catch((e) => console.warn('qr', e));
  }

  if (o.mode === 'host') host();
  else if (o.mode === 'join' && o.code) { if (o.name) netName(o.name); join(normCode(o.code), !!o.local); }
  else choose();
  return { close, get room() { return L.room; } };
}
