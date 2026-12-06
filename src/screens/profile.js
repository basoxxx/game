// Baso Hub profile: name + procedural avatar editor, level/XP, stats and achievements (src/platform).
import '../styles/apex.css'; // styles only the Apex screens need (lazy CSS chunk)
import { App, registerScreen } from '../app.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { sfx } from '../ui/audio.js';
import { getProfile, setIdentity, avatarSvg, AVATAR_PARTS, levelInfo, dailyStreak, dailiesToday } from '../platform/profile.js';
import { checkAchievements } from '../platform/progress.js';
import { GLOBAL_ACHIEVEMENTS } from '../platform/achievements.js';
import { GAMES } from './launcher.js';
import '../styles/platform.css';

const PARTS = [['face', 'Viso'], ['eyes', 'Occhi'], ['mouth', 'Bocca'], ['hat', 'Cappello']];
const when = (t) => new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });

function achievements(p) {
  const rows = GLOBAL_ACHIEVEMENTS.map((a) => ({ name: a.name, desc: a.desc, at: p.ach[a.id], scope: 'Hub' }));
  for (const g of GAMES) for (const a of g.achievements || []) rows.push({ name: a.name, desc: a.desc, at: p.ach[`${g.id}:${a.id}`], scope: g.title });
  return rows.sort((a, b) => (!!b.at - !!a.at) || (b.at || 0) - (a.at || 0));
}

registerScreen({
  id: 'profile', full: true,
  render() {
    const p = getProfile(), li = levelInfo(p), ach = achievements(p), got = ach.filter((a) => a.at).length;
    const plays = Object.values(p.stats).reduce((a, s) => a + (s.plays || 0), 0), wins = Object.values(p.stats).reduce((a, s) => a + (s.wins || 0), 0);
    const per = Object.entries(p.stats).map(([id, s]) => [GAMES.find((g) => g.id === id), s]).filter(([g]) => g).sort((a, b) => b[1].plays - a[1].plays);
    return `<div class="lg-screen bh pf-screen">
      <div class="lg-bg" aria-hidden="true"><i></i><i></i><i></i></div>
      <header class="lg-head pf-head"><button class="btn icon-btn ph-back" data-a="pf-back" aria-label="Indietro" data-tip="Indietro (Esc)">${icon('left')}</button><h1 class="pf-title">Profilo</h1></header>
      <div class="pf-grid">
        <section class="pf-card pf-edit" aria-label="Modifica profilo">
          <div class="pf-big" id="pf-av">${avatarSvg(p.avatar, 132)}</div>
          <label class="pf-field">Nome<input id="pf-name" data-input="pf-name" maxlength="16" autocomplete="off" value="${esc(p.name)}" aria-label="Nome del giocatore"></label>
          ${PARTS.map(([k, l]) => `<div class="pf-part"><span>${l}</span><button class="btn ghost sm" data-a="pf-part" data-k="${k}" data-d="-1" aria-label="${l} precedente">${icon('left')}</button><b data-pf="${k}">${p.avatar[k] + 1}/${AVATAR_PARTS[k]}</b><button class="btn ghost sm" data-a="pf-part" data-k="${k}" data-d="1" aria-label="${l} successivo">${icon('right')}</button></div>`).join('')}
          <label class="pf-field">Colore<input id="pf-hue" type="range" min="0" max="359" value="${p.avatar.hue}" data-input="pf-hue" aria-label="Colore dell’avatar"></label>
          <div class="pf-row"><button class="btn" data-a="pf-rand">${icon('reset')} Casuale</button><button class="btn primary" data-a="pf-back">${icon('check')} Fatto</button></div>
        </section>
        <section class="pf-card" aria-label="Livello e statistiche">
          <div class="pf-lv"><b>Livello ${li.level}</b><span>${li.xp.toLocaleString('it-IT')} / ${li.to.toLocaleString('it-IT')} XP</span></div>
          <i class="pf-bar big"><u style="width:${(li.pct * 100).toFixed(1)}%"></u></i>
          <div class="pf-stats"><div><b>${plays}</b><small>partite aperte</small></div><div><b>${wins}</b><small>vittorie</small></div><div><b>${dailyStreak(p)}</b><small>giorni di serie</small></div><div><b>${dailiesToday(p).length}</b><small>sfide di oggi</small></div></div>
          ${per.length ? `<h3 class="hb-h">Per gioco</h3><ul class="pf-per">${per.map(([g, s]) => `<li style="--acc:${g.accent}"><b>${esc(g.title)}</b><span>${s.plays} aperture · ${s.wins || 0} vittorie</span></li>`).join('')}</ul>` : '<p class="hb-empty">Gioca per riempire le statistiche.</p>'}
        </section>
        <section class="pf-card pf-ach" aria-label="Obiettivi"><h3 class="hb-h">${icon('trophy')} Obiettivi <em>${got}/${ach.length}</em></h3>
          <ul>${ach.map((a) => `<li class="${a.at ? 'on' : ''}"><i>${icon(a.at ? 'check' : 'trophy')}</i><span><b>${esc(a.name)}</b><small>${esc(a.scope)} · ${esc(a.desc)}${a.at ? ` · ${when(a.at)}` : ''}</small></span></li>`).join('')}</ul></section>
      </div></div>`;
  },
  actions: {
    'pf-back'() { try { checkAchievements(); } catch { /* */ } sfx.back?.(); App.go('launcher'); },
    'pf-name'(el) { setIdentity({ name: el.value }); },
    'pf-hue'(el) { setIdentity({ avatar: { hue: +el.value } }); redraw(); },
    'pf-part'(el) {
      const k = el.dataset.k, n = AVATAR_PARTS[k], p = getProfile();
      setIdentity({ avatar: { [k]: (p.avatar[k] + +el.dataset.d + n) % n } });
      const b = document.querySelector(`[data-pf="${k}"]`); if (b) b.textContent = `${getProfile().avatar[k] + 1}/${n}`;
      redraw();
    },
    'pf-rand'() {
      const r = (n) => Math.floor(Math.random() * n);
      setIdentity({ avatar: { hue: r(360), face: r(5), eyes: r(5), mouth: r(5), hat: r(6) } });
      App.refresh();
    },
  },
});
function redraw() { const a = document.getElementById('pf-av'); if (a) a.innerHTML = avatarSvg(getProfile().avatar, 132); }
