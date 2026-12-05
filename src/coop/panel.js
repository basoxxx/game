// Apex co-op · the lobby panel. Host: room code + QR + link for another device, "Stesso computer" (a second
// window of this browser), the players and their cars, shared commands, end the co-op. Guest: who drives what.
import { App } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { S, isRemote } from '../engine/state.js';
import { CATEGORIES } from '../data/categories.js';
import { brokerConfig, brokerOverride } from '../pitwall/link.js';
import { hostState, onPitwall } from '../pitwall/host.js';
import { startCoop, stopCoop, players, setSeat, swapSeats, setShared, coopHost, seatDriver, paintBar } from './host.js';
import { guestInfo, askLeave } from './guest.js';
import { myName, seatLabel } from './common.js';
import '../styles/pitwall.css';
import '../styles/coop.css';

const PUBLIC_PLAY = 'https://basoxxx.github.io/game/play/';
let off = null, lastQr = null;

export function coopUrl(code) {
  const web = /^https?:$/.test(location.protocol);
  const u = new URL(web ? `${location.origin}${location.pathname}` : PUBLIC_PLAY);
  u.searchParams.set('coop', code || 'local');
  const b = brokerOverride(); if (b && code) u.searchParams.set('pwbroker', b);
  return u.href;
}
function localUrl() {
  const u = new URL(location.href); u.search = ''; u.hash = '';
  u.searchParams.set('coop', 'local');
  return u.href;
}

export function openCoopPanel() {
  if (isRemote()) { guestPanel(); return; }
  startCoop();
  const seats = () => { const st = S(); const n = Math.max(1, CATEGORIES[st?.category]?.cars || 2); return Array.from({ length: n }, (_, i) => i); };
  const html = () => {
    const { remote } = hostState();
    const c = remote.code; const url = c ? coopUrl(c) : '';
    const st = S(); const ps = players();
    const b = brokerConfig();
    const status = remote.state === 'ready' ? '<span class="pwp-dot ok"></span>Pronto: aspetto il tuo compagno' : remote.state === 'connecting' ? `<span class="pwp-dot wait"></span>${esc(remote.error || 'Collegamento al server di abbinamento…')}` : remote.state === 'error' ? `<span class="pwp-dot bad"></span>${esc(remote.error || 'Non disponibile')} · riprovo da solo` : '<span class="pwp-dot"></span>Spento';
    const seatBtns = (p) => seats().map((i) => { const d = st ? seatDriver(st, i) : ''; return `<button class="btn sm ${p.seat === i ? 'active' : ''}" data-a="cp-seat" data-pid="${esc(p.pid)}" data-i="${i}" ${coopHost.shared ? 'disabled' : ''}>${seatLabel(i)}${d ? ` · ${esc(d)}` : ''}</button>`; }).join('');
    const rows = ps.map((p) => `<div class="cp-player ${p.online ? '' : 'off'}">
        <span class="cp-av">${esc((p.name || '?').slice(0, 1).toUpperCase())}</span>
        <div class="grow"><b>${esc(p.host ? `${p.name} (tu, host)` : p.name)}</b><div class="tiny muted">${p.host ? 'Questo computer · salva la partita' : p.online ? (p.via === 'webrtc' ? 'Altro dispositivo' : 'Finestra su questo computer') : 'Scollegato: le sue auto tornano a te'}${!p.host && coopHost.ready[p.pid] ? ' · <span class="good">pronto</span>' : ''}</div></div>
        <div class="cp-seats">${seatBtns(p)}<button class="btn sm ${p.seat < 0 ? 'active' : ''}" data-a="cp-seat" data-pid="${esc(p.pid)}" data-i="-1" ${coopHost.shared || p.host ? 'disabled' : ''}>Spettatore</button></div>
      </div>`).join('');
    return `<div class="cpn">
      <div class="pwp-head"><div class="pwp-ic">${icon('users')}</div><div><div class="tiny upper muted" style="letter-spacing:.28em">Due team principal, una squadra</div><h2>Gioca in co-op</h2>
        <p class="muted small">Il tuo compagno guida un’auto della squadra: in gara chiama i box, cambia ritmo e risponde alle sue chiamate dal muretto box; tra un weekend e l’altro lavora con te su sviluppo, piloti, staff e sponsor. La partita gira e si salva qui.</p></div></div>
      <label class="cp-name"><span class="tiny upper muted">Il tuo nome</span><input id="cp-name" maxlength="24" value="${esc(myName() || '')}" placeholder="Host" autocomplete="off"></label>
      <div class="pwp-grid">
        <section class="pwp-card">
          <h3>${icon('globe')} Altro dispositivo</h3>
          <div class="pwp-pair">
            <div class="pwp-qr" id="cp-qr" aria-label="Codice QR per entrare">${c ? '' : '<span class="tiny muted">…</span>'}</div>
            <div class="pwp-codebox">
              <div class="tiny upper muted">Codice</div>
              <div class="pwp-code cp-code" data-code="${esc(c || '')}">${c ? esc(c.slice(0, 3) + ' ' + c.slice(3)) : '— — —'}</div>
              <div class="tiny muted">Inquadra il QR, oppure: Baso Hub → Apex Dynasty → <b>Gioca in co-op</b> → inserisci il codice.</div>
            </div>
          </div>
          ${url ? `<div class="pwp-link"><input readonly value="${esc(url)}" aria-label="Link della co-op"><button class="btn sm" data-a="cp-copy">${icon('check')} Copia link</button></div>` : ''}
          <div class="pwp-status small">${status}${remote.state === 'error' ? ' <button class="btn sm ghost" data-a="cp-retry">Riprova ora</button>' : ''}</div>
        </section>
        <section class="pwp-card">
          <h3>${icon('display')} Stesso computer</h3>
          <p class="small muted">Apre una seconda finestra di questo browser per il tuo compagno (due monitor, o a turno). Funziona anche senza Internet.</p>
          <button class="btn primary" data-a="cp-window">${icon('fullscreen')} Apri la finestra del compagno</button>
          <p class="tiny muted mt8">Tieni visibili tutte e due le finestre: un browser rallenta le schede in secondo piano.</p>
        </section>
      </div>
      <h3 class="cp-h">${icon('car')} Chi guida cosa</h3>
      <div class="cp-players">${rows}${ps.length < 2 ? '<div class="cp-empty tiny muted">Nessun compagno ancora: condividi il codice o apri la finestra.</div>' : ''}</div>
      <div class="cp-opts">
        <button class="btn sm" data-a="cp-swap" ${ps.filter((p) => p.online).length < 2 || coopHost.shared ? 'disabled' : ''}>${icon('swap')} Scambia le auto</button>
        <label class="cp-toggle"><input type="checkbox" data-change="cp-shared" ${coopHost.shared ? 'checked' : ''}> <span><b>Comandi condivisi</b> · tutti e due comandano entrambe le auto</span></label>
      </div>
      <p class="tiny muted">In gara: chiunque può mettere in pausa (lo vedete scritto), la velocità è la più bassa scelta dai due, le fasi (gara, sessione successiva, weekend) le fa partire l’host quando il compagno è pronto. Server di abbinamento: ${b.public ? 'PeerJS pubblico e gratuito' : esc(b.host)}; nessun dato della partita passa da lì.</p>
      <div class="row mt16 between"><button class="btn ghost danger-t" data-a="cp-stop">${icon('logout')} Termina co-op</button><button class="btn primary" data-a="close-modal">Fatto</button></div>
    </div>`;
  };
  const paint = () => {
    const w = document.querySelector('.modal-wrap .cpn'); if (!w) return;
    const f = document.activeElement; const fid = f?.id, fa = f?.dataset?.a;
    if (fid === 'cp-name') return; // typing
    w.outerHTML = html(); qr();
    if (fa) document.querySelector(`.modal-wrap [data-a="${fa}"]`)?.focus({ preventScroll: true });
  };
  const qr = () => {
    const c = hostState().remote.code; const el = document.getElementById('cp-qr'); if (!c || !el) return;
    const url = coopUrl(c);
    if (lastQr?.url === url && lastQr.svg) { el.innerHTML = lastQr.svg; return; }
    import('qrcode').then((m) => (m.default || m).toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0d12', light: '#ffffff' } }))
      .then((svg) => { lastQr = { url, svg }; const e2 = document.getElementById('cp-qr'); if (e2) e2.innerHTML = svg; })
      .catch((e) => console.warn('qr', e));
  };
  const sigOf = () => { const { remote } = hostState(); return JSON.stringify([remote.state, remote.code, remote.error, players(), coopHost.shared, coopHost.ready]); };
  let sig = sigOf();
  App.modal(html(), {
    mount(w) { qr(); w.querySelector('#cp-name')?.addEventListener('change', (e) => { myName(e.target.value.trim()); paintBar(); }); },
    'cp-window'() {
      const w = window.open(localUrl(), 'apex-coop', 'popup=yes,width=1400,height=880');
      if (!w) App.toast('Finestra bloccata', 'Il browser ha bloccato la nuova finestra: consenti i popup per questo sito e riprova.', 'bad');
    },
    'cp-copy'() { const v = document.querySelector('.cpn .pwp-link input')?.value; if (!v) return; (navigator.clipboard?.writeText(v) || Promise.reject()).then(() => App.toast('Link copiato', 'Mandalo al tuo compagno.', 'good'), () => { const i = document.querySelector('.cpn .pwp-link input'); i?.select(); document.execCommand?.('copy'); }); },
    'cp-retry'() { import('../pitwall/host.js').then((m) => { const H = m.pitwallHost(); H?.stopRemote(); H?.startRemote(hostState().remote.code || undefined); }); },
    'cp-seat'(el) { setSeat(el.dataset.pid, +el.dataset.i); paint(); },
    'cp-swap'() { swapSeats(); paint(); },
    'cp-shared'(el) { setShared(el.checked); paint(); },
    'cp-stop'() { App.confirm('Terminare la co-op?', 'Il tuo compagno viene scollegato. La partita resta qui.', () => { stopCoop(); App.toast('Co-op terminata', '', ''); }, 'Termina', true); },
  }, 'wide pw-modal coop-modal');
  off?.(); off = onPitwall(() => { if (!document.querySelector('.modal-wrap .cpn')) { off?.(); off = null; return; } const s = sigOf(); if (s !== sig) { sig = s; paint(); } });
  // ready flags and seats change without a pit wall event
  const iv = setInterval(() => { if (!document.querySelector('.modal-wrap .cpn')) { clearInterval(iv); return; } const s = sigOf(); if (s !== sig) { sig = s; paint(); } }, 700);
}

function guestPanel() {
  const g = guestInfo(); const c = g.meta?.coop; const st = S();
  const rows = Object.entries(c?.names || {}).map(([pid, name]) => {
    const seat = c.seats?.[pid];
    return `<div class="cp-player ${c.online?.[pid] === false ? 'off' : ''}"><span class="cp-av">${esc(name.slice(0, 1).toUpperCase())}</span><div class="grow"><b>${esc(name)}${pid === g.pid ? ' (tu)' : pid === c.host ? ' (host)' : ''}</b><div class="tiny muted">${c.shared ? 'Comandi condivisi' : seat >= 0 ? `${seatLabel(seat)}${st ? ` · ${esc(seatDriver(st, seat))}` : ''}` : 'Spettatore'}</div></div>${c.ready?.[pid] ? '<span class="chip good">Pronto</span>' : ''}</div>`;
  }).join('');
  App.modal(`<div class="cpn">
    <div class="pwp-head"><div class="pwp-ic">${icon('users')}</div><div><div class="tiny upper muted" style="letter-spacing:.28em">Co-op</div><h2>Squadra condivisa</h2>
    <p class="muted small">La partita gira sul computer dell’host, che la salva. Tu comandi la tua auto in gara e lavori sulla gestione: le tue modifiche arrivano all’host in un attimo. Le fasi successive le avvia l’host: premi «Pronto».</p></div></div>
    <div class="cp-players">${rows || '<div class="tiny muted">In attesa dei dati dell’host…</div>'}</div>
    <div class="row mt16 between"><button class="btn ghost" data-a="cg-leave">${icon('logout')} Esci dalla co-op</button><button class="btn primary" data-a="close-modal">Chiudi</button></div>
  </div>`, { 'cg-leave'() { askLeave(); } }, 'wide pw-modal coop-modal');
}
