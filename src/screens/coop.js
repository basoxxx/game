// Apex co-op · the guest's screen: join a friend's game (code, link or "Stesso computer"), then the waiting
// room while the host is somewhere the guest cannot follow (menus, weekend set-up, season end).
import '../styles/apex.css'; // styles only the Apex screens need (lazy CSS chunk)
import { App, registerScreen, trackName } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { normCode } from '../net/transport.js';
import { S } from '../engine/state.js';
import { joinCoop, leaveCoop, guestInfo, sendReady, resumeFromUrl, askLeave } from '../coop/guest.js';
import { myName, ssGet, JOIN_KEY } from '../coop/common.js';
import '../styles/pitwall.css';
import '../styles/coop.css';

registerScreen({
  id: 'coop', full: true,
  render(p = {}) {
    const g = guestInfo();
    if (!g.on) return joinHTML(p);
    return waitHTML(g);
  },
  mount(root, p = {}) {
    const g = guestInfo();
    if (!g.on) {
      // ?coop=CODE in the address (a link, a QR code or a reload): join at once when we know the player's name
      if (!p.manual && resumeFromUrl()) return;
      document.getElementById(document.getElementById('coop-name')?.value ? 'coop-code' : 'coop-name')?.focus();
    }
  },
  actions: {
    'coop-join'() {
      const name = document.getElementById('coop-name')?.value?.trim();
      const code = normCode(document.getElementById('coop-code')?.value);
      if (!name) { App.toast('Come ti chiami?', 'Il nome lo vede il tuo compagno.', 'bad'); document.getElementById('coop-name')?.focus(); return; }
      if (code.length < 6) { App.toast('Codice incompleto', 'Il codice ha 6 caratteri: lo trovi nel pannello «Gioca in co-op» dell’host.', 'bad'); document.getElementById('coop-code')?.focus(); return; }
      joinCoop(code, name);
    },
    'coop-local'() {
      const name = document.getElementById('coop-name')?.value?.trim() || 'Ospite';
      joinCoop('local', name);
    },
    'coop-ready'() { sendReady(); },
    'coop-leave'() { askLeave(); },
    'coop-cancel'() { leaveCoop(true); },
    'coop-retry'() { guestInfo().link?.retry(); },
    'coop-panel'() { import('../coop/panel.js').then((m) => m.openCoopPanel()); },
  },
});

function joinHTML(p) {
  const q = new URLSearchParams(location.search).get('coop');
  const saved = ssGet(JOIN_KEY);
  const code = p.code || (q && !/^local$/i.test(q) ? normCode(q) : saved?.code && saved.code !== 'local' ? saved.code : '');
  return `<div class="coop-screen"><div class="coop-box coop-join">
    <div class="coop-brand"><span class="coop-mark">${icon('users')}</span><div><b>Gioca in co-op</b><small>Apex Dynasty · due team principal, una squadra</small></div></div>
    <p class="muted">Un amico ospita la partita sul suo computer (menu di Apex → <b>Gioca in co-op</b>). Tu entri con il suo codice: ognuno guida un’auto della squadra, in gara e nella gestione.</p>
    <label class="tiny upper muted" for="coop-name">Il tuo nome</label>
    <input id="coop-name" class="coop-in" maxlength="24" autocomplete="off" placeholder="Come ti chiami?" value="${esc(saved?.name || (/^local$/i.test(q || '') ? '' : myName()) || '')}">
    <label class="tiny upper muted" for="coop-code">Codice della partita</label>
    <div class="coop-codein"><input id="coop-code" class="coop-in" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123" value="${esc(code)}"><button class="btn primary" data-a="coop-join">${icon('right')} Entra</button></div>
    <div class="pw-or"><span>oppure</span></div>
    <button class="btn" data-a="coop-local">${icon('display')} Stesso computer: la partita è aperta in un’altra finestra</button>
    <p class="tiny muted mt16">Tra due dispositivi l’abbinamento passa da un server pubblico gratuito (PeerJS): i dati della partita viaggiano poi direttamente tra voi. Alcune reti mobili o aziendali bloccano i collegamenti diretti: in quel caso usate la stessa rete Wi-Fi.</p>
    <button class="btn ghost sm mt8" data-a="nav" data-to="launcher">${icon('left')} Torna a Baso Hub</button>
  </div></div>`;
}

function waitHTML(g) {
  const st = S(); const c = g.meta?.coop;
  const up = g.status.state === 'live';
  const host = c?.names?.[c.host] || 'Host';
  const seat = c?.seats?.[g.pid];
  const ready = !!c?.ready?.[g.pid];
  const team = st ? st.teams?.[st.playerTeam] : null;
  let title, sub;
  if (!up && !g.meta) { title = g.status.state === 'error' ? 'Collegamento non riuscito' : 'Collegamento all’host…'; sub = g.status.error || (g.code ? `Codice ${g.code}: l’host deve avere Apex Dynasty aperto con la co-op attiva.` : 'Cerco la partita aperta nell’altra finestra di questo computer.'); }
  else if (!up) { title = 'Host non raggiungibile'; sub = g.status.error || 'Riconnessione in corso…'; }
  else if (c?.hidden) { title = 'L’host ha il gioco in secondo piano'; sub = 'La sua finestra è nascosta o ridotta a icona: la partita riparte quando torna.'; }
  else { title = g.waitLabel; sub = 'Quando l’host apre la gestione, una sessione o la gara, ci sei anche tu. Intanto puoi dirgli che sei pronto.'; }
  const ev = st && !st.quick && st.calendar?.[st.round];
  let next = ''; try { next = ev ? trackName(st, ev) : ''; } catch { /* */ }
  return `<div class="coop-screen"><div class="coop-box coop-wait">
    <div class="coop-brand"><span class="coop-mark">${icon('users')}</span><div><b>Co-op con ${esc(host)}</b><small>${g.code ? `Codice ${esc(g.code)}` : 'Stesso computer'} · ${up ? 'collegato' : 'non collegato'}</small></div></div>
    <div class="coop-wcard ${up ? '' : 'off'}">${icon(up ? 'hourglass' : 'radio')}<h2>${esc(title)}</h2><p class="muted">${esc(sub)}</p>${up ? '' : '<div class="pw-spin"></div>'}</div>
    ${team ? `<div class="coop-team"><span class="tiny upper muted">Squadra</span><b>${esc(team.name)}</b><span>${c?.shared ? 'Comandi condivisi' : seat >= 0 ? `Guidi l’<b>Auto ${seat + 1}</b>` : seat === -1 ? 'Spettatore: le auto sono già assegnate' : ''}</span>${next ? `<span class="coop-next tiny muted">Prossimo evento: <b>${esc(next)}</b></span>` : ''}</div>` : ''}
    <div class="row gap8 mt16 wrap" style="justify-content:center">
      ${up && g.meta ? `<button class="btn ${ready ? 'active' : 'primary'}" data-a="coop-ready">${icon('check')} ${ready ? 'Sei pronto' : 'Sono pronto'}</button>` : ''}
      ${!up ? `<button class="btn" data-a="coop-retry">${icon('reset')} Riprova</button>` : ''}
      <button class="btn ghost" data-a="${g.meta ? 'coop-leave' : 'coop-cancel'}">${icon('logout')} Esci dalla co-op</button>
    </div>
  </div></div>`;
}
