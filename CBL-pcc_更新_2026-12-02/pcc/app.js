{
/* ============ i18n: central dictionaries in /locales/<lang>/<ns>.json ============ */
const NS = ['common', 'dashboard', 'goals', 'reports', 'notifications'];
const LANGS = ['zh', 'en'];
const DICT = { zh: {}, en: {} };
let LANG = 'zh';
async function loadLocales() {
  const jobs = [];
  for (const lg of LANGS) for (const ns of NS)
    jobs.push(fetch(`locales/${lg}/${ns}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => { DICT[lg][ns] = j; }));
  await Promise.all(jobs);
}
function tl(lang, key, vars) {
  const i = key.indexOf(':');
  const ns = i > 0 ? key.slice(0, i) : 'common', path = i > 0 ? key.slice(i + 1) : key;
  let v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), DICT[lang][ns]);
  if (v == null) { console.warn('[i18n] missing', lang, key); v = key; }
  if (typeof v === 'string' && vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  return v;
}
const t = (k, v) => tl(LANG, k, v);

/* ============ helpers ============ */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const parseD = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const clean = v => String(v == null ? '' : v).replace(/,/g, '').trim();
const num = v => { const n = Number(clean(v)); return Number.isFinite(n) ? n : 0; };
const money = n => num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rm = n => 'RM' + money(n);
const moneyIn = v => (v === '' || v == null ? '' : money(v));
/* live formatting while typing: 1234567.5 -> 1,234,567.5 (max 2 decimals) */
function liveFmt(s) {
  s = String(s).replace(/[^\d.]/g, ''); const i = s.indexOf('.');
  let int = i < 0 ? s : s.slice(0, i); const dec = i < 0 ? null : s.slice(i + 1).replace(/\./g, '').slice(0, 2);
  int = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec == null ? int : (int || '0') + '.' + dec;
}
const pct = n => (n == null || !Number.isFinite(n)) ? '—' : Math.round(n * 100) + '%';
function fmtDate(s, lang = LANG) {
  if (!s) return '—';
  const d = typeof s === 'string' ? parseD(s) : s;
  return lang === 'zh' ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` : `${d.getDate()} ${tl('en', 'months')[d.getMonth()]} ${d.getFullYear()}`;
}
const monthName = (m, lang = LANG) => tl(lang, 'months')[m];
function weekStart(d) { const x = new Date(d); const day = x.getDay() || 7; x.setDate(x.getDate() - day + 1); x.setHours(0, 0, 0, 0); return x; }
function isoWeek(d) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() + 4 - day);
  const y = x.getUTCFullYear(); const w = Math.ceil(((x - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${pad(w)}`;
}
const monthKey = (y, m) => `${y}-${pad(m + 1)}`;

/* ============ state ============ */
const S = {
  db: null, user: null, me: null, isGM: false, dl: null,
  group: null, progress: null, roles: {},
  members: {}, goals: {}, feedback: {}, activity: {}, reports: {}, production: {}, coaching: {}, rank: {},
  prefs: null, view: 'dashboard', sel: null, draft: {}, errs: {}, loadedAt: 0, slow: false, offline: false, readonly: false,
  rankDim: 'anp', rankPer: 'ytd'
};
const DEF_GROUP = { year: 2027, anp: 1000000, collected: 750000, weights: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], goalDeadline: '2027-01-15', newAgentDays: 14, green: 0.9, yellow: 0.7 };
const G = () => Object.assign({}, DEF_GROUP, S.group || {});
const YR = () => G().year;

/* ============ calculations ============ */
function timeProgress(d = today()) {
  const y = YR(), s = new Date(y, 0, 1), e = new Date(y + 1, 0, 1);
  if (d < s) return 0; if (d >= e) return 1;
  return (d - s + 864e5) / (e - s);
}
function ytd(uid) {
  const m = (S.production[uid] || {}).months || {}; const y = String(YR());
  let anp = 0, col = 0, cases = 0;
  for (const k in m) if (k.startsWith(y)) { anp += num(m[k].anp); col += num(m[k].collected); cases += num(m[k].cases); }
  return { anp, col, cases };
}
function monthActual(uid, mk) { const r = ((S.production[uid] || {}).months || {})[mk] || {}; return { anp: num(r.anp), col: num(r.collected), cases: num(r.cases) }; }
const goalOf = uid => S.goals[uid] || null;
const hasGoal = g => g && (g.status === 'submitted' || g.status === 'confirmed');
function missedWeeks(uid, n = 2) {
  const tp = timeProgress(); if (tp === 0) return 0;
  const rep = ((S.reports[uid] || {}).weekly) || {}; const mem = S.members[uid] || {};
  const join = mem.joinDate ? parseD(mem.joinDate) : null; let miss = 0;
  let ws = addDays(weekStart(today()), -7);
  for (let i = 0; i < n; i++, ws = addDays(ws, -7)) {
    if (ws.getFullYear() < YR() && addDays(ws, 6).getFullYear() < YR()) continue;
    if (join && addDays(ws, 6) < join) continue;
    if (!rep[isoWeek(ws)]) miss++;
  }
  return miss;
}
function alertOf(uid) {
  const g = goalOf(uid), tp = timeProgress(), cfg = G();
  if (!hasGoal(g) || tp === 0 || !num(g.anp)) return { lv: 'na', ratio: null };
  const ach = ytd(uid).anp / num(g.anp), ratio = ach / tp;
  let lv = ratio >= cfg.green ? 'good' : ratio >= cfg.yellow ? 'warn' : 'bad';
  if (missedWeeks(uid, 2) >= 2) lv = 'bad';
  const now = today(); const mk = monthKey(now.getFullYear(), now.getMonth());
  if (now.getFullYear() === YR() && now.getDate() > 20 && monthActual(uid, mk).anp === 0) lv = 'bad';
  return { lv, ratio, ach };
}
function goalDeadline(uid) {
  const cfg = G(), mem = S.members[uid] || {};
  let dl = cfg.goalDeadline;
  if (mem.joinDate) { const j = ymd(addDays(parseD(mem.joinDate), num(cfg.newAgentDays) || 14)); if (j > dl) dl = j; }
  return dl;
}
function weeklyTarget(g) {
  if (!g) return null; const w = g.weekly || {}; const c = calcWeekly(g);
  return { appt: num(w.appt) || c.appt, pres: num(w.pres) || c.pres, close: num(w.close) || c.close, rec: num(w.rec) || c.rec };
}
function calcWeekly(g) {
  const anp = num(g.anp), avg = num(g.avgCase), p2c = num(g.presToClose) / 100, a2p = num(g.apptToPres) / 100;
  const close = anp && avg ? Math.ceil(anp / avg / 52) : (num(g.cases) ? Math.ceil(num(g.cases) / 52) : 0);
  const pres = close && p2c ? Math.ceil(close / p2c) : 0;
  const appt = pres && a2p ? Math.ceil(pres / a2p) : 0;
  const rec = num(g.recruits) ? Math.ceil(num(g.recruits) * 10 / 52) : 0;
  return { close, pres, appt, rec };
}
function weekTotals(uid, ws) {
  const days = ((S.activity[uid] || {}).days) || {}; const tot = { rec: 0, appt: 0, pres: 0, close: 0, anp: 0 };
  for (let i = 0; i < 7; i++) { const r = days[ymd(addDays(ws, i))]; if (r) for (const k in tot) tot[k] += num(r[k]); }
  return tot;
}
function memberIds() { return Object.keys(S.members); }
const nameOf = uid => (S.members[uid] && S.members[uid].name) || t('noName');
const roleOf = uid => (uid === S.ownerId ? 'gm' : (S.roles[uid] || 'agent'));

/* ============ reminders (rendered in viewer's language; text never stored) ============ */
function myReminders() {
  const out = [], me = S.me; if (!me) return out;
  const g = goalOf(me), now = today(), y = YR();
  if (!S.members[me] || !S.members[me].name) out.push({ lv: 'warn', title: t('notifications:profile.title'), body: t('notifications:profile.body'), go: 'account' });
  if (!hasGoal(g)) {
    const dl = goalDeadline(me); const late = ymd(now) > dl;
    out.push({ lv: late ? 'bad' : 'warn', title: t('notifications:goal.title', { y }), body: t(late ? 'notifications:goal.late' : 'notifications:goal.body', { y, date: fmtDate(dl) }), go: 'goals' });
  }
  const fb = S.feedback[me];
  if (fb && (fb.items || []).some(i => i.at > (fb.lastReadAt || ''))) out.push({ lv: 'info', title: t('notifications:feedback.title'), body: t('notifications:feedback.body'), go: 'goals' });
  const days = ((S.activity[me] || {}).days) || {};
  if (!days[ymd(now)]) out.push({ lv: 'info', title: t('notifications:activity.title'), body: t('notifications:activity.body'), go: 'activity' });
  if (now.getFullYear() >= y) {
    const rep = (S.reports[me] || {});
    const lastWs = addDays(weekStart(now), -7);
    if (lastWs.getFullYear() >= y || addDays(lastWs, 6).getFullYear() >= y) {
      if (!(rep.weekly || {})[isoWeek(lastWs)]) out.push({ lv: 'bad', title: t('notifications:weekly.overdueTitle'), body: t('notifications:weekly.overdueBody'), go: 'reports' });
    }
    const dow = now.getDay();
    if ((dow === 6 || dow === 0) && !(rep.weekly || {})[isoWeek(now)]) out.push({ lv: 'warn', title: t('notifications:weekly.dueTitle'), body: t('notifications:weekly.dueBody'), go: 'reports' });
    const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    if (pm.getFullYear() === y && !(rep.monthly || {})[monthKey(y, pm.getMonth())]) {
      const late = now.getDate() > 3;
      out.push({ lv: late ? 'bad' : 'warn', title: t(late ? 'notifications:monthly.overdueTitle' : 'notifications:monthly.dueTitle'), body: t(late ? 'notifications:monthly.overdueBody' : 'notifications:monthly.dueBody', { month: monthName(pm.getMonth()) }), go: 'reports' });
    }
  }
  for (const a of ((S.coaching[me] || {}).actions || [])) {
    if (a.done || !a.due) continue;
    if (a.due < ymd(now)) out.push({ lv: 'bad', title: t('notifications:action.overdueTitle'), body: t('notifications:action.body', { text: a.text, date: fmtDate(a.due) }), go: 'tasks', ugc: true });
    else if (a.due <= ymd(addDays(now, 1))) out.push({ lv: 'warn', title: t('notifications:action.dueTitle'), body: t('notifications:action.body', { text: a.text, date: fmtDate(a.due) }), go: 'tasks', ugc: true });
  }
  if (S.isGM) {
    const notSub = memberIds().filter(u => u !== me && !hasGoal(goalOf(u)));
    if (notSub.length) out.push({ lv: 'warn', title: t('notifications:gm.notSubmittedTitle'), body: t('notifications:gm.notSubmittedBody', { n: notSub.length }), go: 'team' });
    const red = memberIds().filter(u => alertOf(u).lv === 'bad');
    if (red.length) out.push({ lv: 'bad', title: t('notifications:gm.redTitle'), body: t('notifications:gm.redBody', { n: red.length }), go: 'team' });
  }
  return out;
}

/* ============ db plumbing ============ */
const chains = {};
function queue(path, fn) { const p = (chains[path] || Promise.resolve()).then(fn, fn); chains[path] = p.catch(() => { }); return p; }
async function writeDoc(path, data, mode = 'merge') {
  if (!S.db) { toast(t('err.noDb'), 'bad'); return false; }
  try {
    await queue(path, async () => {
      const ref = S.db.doc(path);
      if (mode === 'set') return ref.set(data);
      const cur = await ref.get();
      return cur.exists ? ref.update(data) : ref.set(data);
    });
    return true;
  } catch (e) {
    console.error(e);
    toast(e && e.code === 'quota_exceeded' ? t('err.quota') : e && (e.code === 'invalid_argument' || e.code === 'permission-denied') ? t('err.denied') : t('err.save'), 'bad');
    return false;
  }
}
let renderPending = false;
function schedule() {
  const a = document.activeElement;
  if (a && $('#main').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { renderPending = true; return; }
  requestAnimationFrame(render);
}
document.addEventListener('focusout', e => { const el = e.target; if (el && el.dataset && 'money' in el.dataset && clean(el.value) !== '') { const f = moneyIn(el.value); if (f !== el.value) { el.value = f; el.dispatchEvent(new Event('input', { bubbles: true })); } } });
document.addEventListener('focusout', () => { if (renderPending) { renderPending = false; setTimeout(() => { const a = document.activeElement; if (!(a && $('#main').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) render(); else renderPending = true; }, 120); } });
function onErr(e) { console.error(e); if (e && e.code === 'revoked') S.offline = true; schedule(); }
function subCol(name) {
  S.db.collection(name).onSnapshot(snap => {
    const m = {}; snap.docs.forEach(d => { if (d.exists) m[d.id] = d.data(); }); S[name] = m;
    if (!snap.metadata.fromCache) S.loadedAt = Date.now(); afterData();
  }, onErr);
}
function subDoc(path, cb) {
  S.db.doc(path).onSnapshot(d => { cb(d.exists ? d.data() : null); if (!d.metadata.fromCache) S.loadedAt = Date.now(); afterData(); }, onErr);
}
function afterData() { S.slow = false; schedule(); if (S.isGM) scheduleGmSync(); }

/* GM page keeps two small shared docs fresh: group progress (for agents) and each agent's own rank. Writes only on change. */
let gmT = null;
function scheduleGmSync() { clearTimeout(gmT); gmT = setTimeout(gmSync, 2500); }
async function gmSync() {
  if (!S.isGM || !S.db) return;
  const ids = memberIds(); let anp = 0, col = 0;
  for (const u of Object.keys(S.production)) { const y = ytd(u); anp += y.anp; col += y.col; }
  const p = S.progress || {};
  if (Math.round((p.anp || 0) * 100) !== Math.round(anp * 100) || Math.round((p.collected || 0) * 100) !== Math.round(col * 100) || p.year !== YR())
    await writeDoc('config/progress', { year: YR(), anp: Math.round(anp * 100) / 100, collected: Math.round(col * 100) / 100, at: ymd(today()) }, 'set');
  const byAnp = ids.slice().sort((a, b) => ytd(b).anp - ytd(a).anp);
  const withGoal = ids.filter(u => hasGoal(goalOf(u)) && num(goalOf(u).anp));
  const achOf = u => ytd(u).anp / num(goalOf(u).anp);
  const byAch = withGoal.slice().sort((a, b) => achOf(b) - achOf(a));
  for (const u of ids) {
    const want = { anp: { rank: byAnp.indexOf(u) + 1, of: byAnp.length }, ach: withGoal.includes(u) ? { rank: byAch.indexOf(u) + 1, of: byAch.length } : null };
    const cur = S.rank[u] || {};
    if (JSON.stringify({ anp: cur.anp || null, ach: cur.ach || null }) !== JSON.stringify(want)) await writeDoc('rank/' + u, Object.assign({ at: ymd(today()) }, want), 'set');
  }
}

/* ============ UI chrome ============ */
let toastT = null;
function toast(msg, kind) { let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.className = 'toast' + (kind ? ' ' + kind : ''); el.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => el.remove(), 3200); }
function confirmBox(msg) {
  return new Promise(res => {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true"><h3>${esc(t('confirm.title'))}</h3><p>${esc(msg)}</p><div class="btns"><button class="b" data-a="y">${esc(t('confirm.yes'))}</button><button class="b ghost" data-a="n">${esc(t('confirm.no'))}</button></div></div>`;
    m.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a || e.target === m) { m.remove(); res(a && a.dataset.a === 'y'); } });
    document.body.appendChild(m); m.querySelector('[data-a=y]').focus();
  });
}
const VIEWS = () => S.gate ? [] : ['dashboard', 'goals', 'activity', 'reports'].concat(S.isGM ? ['team'] : [], ['ranking', 'tasks', 'account']);
function renderChrome() {
  document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en';
  document.title = t('appTitle');
  $('#brandSub').textContent = t('appTitle');
  document.querySelectorAll('.lang button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === LANG)));
  $('#who').textContent = S.me ? `${nameOf(S.me)} · ${t('roles.' + roleOf(S.me))}` : '';
  const rem = myReminders().filter(r => r.lv === 'bad' || r.lv === 'warn').length;
  $('#tabs').innerHTML = VIEWS().map(v => `<a href="#${v}" ${S.view === v ? 'aria-current="page"' : ''}>${esc(t('nav.' + v))}${v === 'tasks' && rem ? `<span class="dot">${rem}</span>` : ''}</a>`).join('');
}

/* ============ views ============ */
function gauge(actual, target, tp) {
  const w = target ? Math.min(100, actual / target * 100) : 0;
  return `<div class="gauge" role="img" aria-label="${esc(pct(target ? actual / target : 0))}"><i style="width:${w.toFixed(1)}%"></i>${tp > 0 && tp < 1 ? `<b style="left:${(tp * 100).toFixed(1)}%" title="${esc(t('timeProgress'))}"></b>` : ''}</div>`;
}
const pill = lv => `<span class="pill ${lv}">${esc(t('alert.' + lv))}</span>`;
function remList(items, max) {
  if (!items.length) return `<div class="empty">${esc(t('dashboard:noReminders'))}</div>`;
  return `<ul class="list">${items.slice(0, max || 99).map(r => `<li><span class="ic ${r.lv}"></span><div><strong>${esc(r.title)}</strong><div class="small ${r.ugc ? 'ugc' : ''}">${esc(r.body)}</div><a class="small" href="#${r.go}">${esc(t('open'))}</a></div></li>`).join('')}</ul>`;
}
function vDashboard() {
  const me = S.me, g = goalOf(me), y = ytd(me), tp = timeProgress(), cfg = G(), al = alertOf(me);
  let h = `<h1>${esc(t('dashboard:title', { y: YR() }))}</h1><p class="lead">${esc(tp === 0 ? t('dashboard:beforeYear', { y: YR() }) : t('dashboard:timeLine', { p: pct(tp) }))}</p>`;
  if (S.isGM) {
    let anp = 0, col = 0, selfAnp = 0, selfCol = 0, subN = 0;
    for (const u of Object.keys(S.production)) { const a = ytd(u); anp += a.anp; col += a.col; }
    const ids = memberIds();
    for (const u of ids) { const gg = goalOf(u); if (hasGoal(gg)) { subN++; selfAnp += num(gg.anp); selfCol += num(gg.collected); } }
    const gap = cfg.anp - selfAnp, gapC = cfg.collected - selfCol;
    h += `<div class="hero"><div class="panel zone"><div class="kpi"><div class="lbl">${esc(t('dashboard:groupAnp'))}</div><div class="big num">${rm(anp)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(cfg.anp), p: pct(anp / cfg.anp) }))}</div></div>${gauge(anp, cfg.anp, tp)}
      <div class="kpi" style="margin-top:14px"><div class="lbl">${esc(t('kpi.collected'))}</div><div class="big num" style="font-size:26px">${rm(col)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(cfg.collected), p: pct(col / cfg.collected) }))}</div></div>${gauge(col, cfg.collected, tp)}
      <div class="small muted">${esc(t('dashboard:markerNote'))}</div></div>
      <div class="panel"><h3>${esc(t('goals:commitmentGap'))}</h3><div class="kpi"><div class="lbl">${esc(t('goals:selfSetTotal'))} · ANP</div><div class="big num">${rm(selfAnp)}</div><div class="sub">${esc(gap > 0 ? t('dashboard:gapShort', { g: rm(gap) }) : t('dashboard:gapCovered'))}</div></div>
      <div class="kpi" style="margin-top:10px"><div class="lbl">${esc(t('goals:selfSetTotal'))} · ${esc(t('kpi.collected'))}</div><div class="big num" style="font-size:24px">${rm(selfCol)}</div><div class="sub">${esc(gapC > 0 ? t('dashboard:gapShort', { g: rm(gapC) }) : t('dashboard:gapCovered'))}</div></div>
      <p class="small">${esc(t('dashboard:submittedN', { n: subN, all: ids.length }))} · <a href="#team">${esc(t('nav.team'))}</a></p></div></div>`;
    const alerts = ids.map(u => ({ u, a: alertOf(u) })).filter(x => x.a.lv === 'bad' || x.a.lv === 'warn');
    h += `<h2>${esc(t('alerts.title'))}</h2>` + (alerts.length ? `<ul class="list panel">${alerts.map(x => `<li><span class="ic ${x.a.lv}"></span><div><strong class="ugc">${esc(nameOf(x.u))}</strong> ${pill(x.a.lv)}<div class="small muted">${esc(t('dashboard:paceLine', { a: pct(x.a.ach), p: pct(tp) }))}</div></div></li>`).join('')}</ul>` : `<div class="empty">${esc(tp === 0 ? t('dashboard:alertsLater') : t('dashboard:noAlerts'))}</div>`);
  }
  // personal panel (everyone, GM included)
  h += S.isGM ? `<h2>${esc(t('dashboard:myOwn'))}</h2>` : '';
  if (!hasGoal(g)) {
    h += `<div class="panel zone"><h3>${esc(t('dashboard:setGoalTitle', { y: YR() }))}</h3><p>${esc(t('dashboard:setGoalBody', { date: fmtDate(goalDeadline(me)) }))}</p><div class="btns"><a class="b" href="#goals">${esc(t('goals:setMyGoals'))}</a></div></div>`;
  } else {
    const ga = num(g.anp), gc = num(g.collected), gk = num(g.cases);
    h += `<div class="hero"><div class="panel zone"><div class="kpi"><div class="lbl">${esc(t('dashboard:myAnp'))} ${pill(al.lv)}</div><div class="big num">${rm(y.anp)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(ga), p: pct(ga ? y.anp / ga : 0) }))} · ${esc(t('kpi.remaining'))} ${rm(Math.max(0, ga - y.anp))}</div></div>${gauge(y.anp, ga, tp)}</div>
      <div class="grid"><div class="panel kpi"><div class="lbl">${esc(t('kpi.collected'))}</div><div class="big num">${rm(y.col)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(gc), p: pct(gc ? y.col / gc : 0) }))}</div>${gauge(y.col, gc, tp)}</div>
      <div class="panel kpi"><div class="lbl">${esc(t('kpi.caseCount'))}</div><div class="big num">${y.cases}</div><div class="sub">${esc(t('dashboard:ofTargetN', { t: gk, p: pct(gk ? y.cases / gk : 0) }))}</div></div></div></div>`;
    if (!S.isGM) {
      const p = S.progress, r = S.rank[me];
      h += `<div class="grid" style="margin-top:14px"><div class="panel"><h3>${esc(t('dashboard:groupProgress'))}</h3>${p && p.year === YR() ? `<div class="kpi"><div class="big num" style="font-size:24px">${pct(p.anp / cfg.anp)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(cfg.anp), p: pct(p.anp / cfg.anp) }))}</div></div>${gauge(p.anp, cfg.anp, tp)}` : `<p class="muted small">${esc(t('dashboard:groupTarget', { anp: rm(cfg.anp), col: rm(cfg.collected) }))}</p>`}</div>
        <div class="panel"><h3>${esc(t('nav.ranking'))}</h3>${r && r.anp ? `<p>${esc(t('dashboard:myRank', { r: r.anp.rank, of: r.anp.of }))}</p>${r.ach ? `<p>${esc(t('dashboard:myRankAch', { r: r.ach.rank, of: r.ach.of }))}</p>` : ''}` : `<p class="muted small">${esc(t('dashboard:rankLater'))}</p>`}</div></div>`;
    }
  }
  h += `<h2>${esc(t('nav.tasks'))}</h2><div class="panel">${remList(myReminders(), 5)}</div>`;
  return h;
}

/* ---- goals (agent sets own; nobody else can write them) ---- */
function goalDraft() {
  if (!S.draft.goal) { const g = goalOf(S.me) || {}; S.draft.goal = JSON.parse(JSON.stringify({ anp: g.anp || '', collected: g.collected || '', cases: g.cases || '', recruits: g.recruits || '', why: g.why || '', monthly: g.monthly || Array(12).fill(''), avgCase: g.avgCase || '', presToClose: g.presToClose || '', apptToPres: g.apptToPres || '', weekly: g.weekly || {}, reason: '' })); }
  return S.draft.goal;
}
function vGoals() {
  const me = S.me, g = goalOf(me), d = goalDraft(), e = S.errs, y = YR(), last = prevYear(me), st = (g && g.status) || 'none';
  const calc = calcWeekly(d), msum = d.monthly.reduce((a, b) => a + num(b), 0);
  const fb = S.feedback[me];
  let h = `<h1>${esc(t('goals:title', { y }))}</h1><p class="lead">${esc(t('goals:lead'))}</p>
  <p class="status">${esc(t('goals:statusLbl'))} <span class="pill ${st === 'confirmed' ? 'good' : st === 'submitted' ? 'warn' : 'na'}">${esc(t('status.' + st))}</span> · ${esc(t('goals:deadline', { date: fmtDate(goalDeadline(me)) }))}</p>`;
  if (fb && (fb.items || []).length) {
    h += `<div class="panel zone"><h3>${esc(t('goals:feedbackTitle'))}</h3><ul class="list">${fb.items.slice().reverse().map(i => `<li><div><div class="small muted">${esc(fmtDate(i.at))}</div><div class="ugc">${esc(i.text)}</div></div></li>`).join('')}</ul></div>`;
  }
  h += `<form id="goalForm" novalidate>
  <h2>1 · ${esc(t('goals:annualGoal'))}</h2>
  <div class="notice">${esc(t('goals:refLine', { y: y - 1, anp: last ? rm(last.anp) : '—', col: last ? rm(last.col) : '—', cases: last ? last.cases : '—', ganp: rm(G().anp), gcol: rm(G().collected) }))}</div>
  <div class="row">
    ${fld('anp', t('goals:f.anp'), d.anp, e.anp, 'RM')}${fld('collected', t('goals:f.collected'), d.collected, e.collected, 'RM')}
    ${fld('cases', t('kpi.caseCount'), d.cases, e.cases)}${fld('recruits', t('goals:f.recruits'), d.recruits, e.recruits, t('optional'))}
  </div>
  <label class="f">${esc(t('goals:f.why'))}<textarea data-k="why">${esc(d.why)}</textarea></label>
  <h2>2 · ${esc(t('goals:monthlyGoal'))}</h2>
  <p class="small muted">${esc(t('goals:monthlyHelp'))}</p>
  <div class="months">${d.monthly.map((v, i) => `<label class="f">${esc(monthName(i))}<input inputmode="decimal" data-m="${i}" data-money value="${esc(v === '' ? '' : liveFmt(v))}" placeholder="${d.anp ? esc(money(num(d.anp) / 12)) : ''}"></label>`).join('')}</div>
  <div class="btns"><button type="button" class="b ghost" data-act="splitMonths">${esc(t('goals:splitEven'))}</button></div>
  ${msum && num(d.anp) && Math.round(msum) !== Math.round(num(d.anp)) ? `<p class="err">${esc(t('goals:monthlyMismatch', { s: rm(msum), a: rm(d.anp) }))}</p>` : ''}
  <h2>3 · ${esc(t('goals:weeklyGoal'))}</h2>
  <p class="small muted">${esc(t('goals:weeklyHelp'))}</p>
  <div class="row">${fld('avgCase', t('goals:f.avgCase'), d.avgCase, e.avgCase, 'RM')}${fld('presToClose', t('goals:f.presToClose'), d.presToClose, e.presToClose, '%')}${fld('apptToPres', t('goals:f.apptToPres'), d.apptToPres, e.apptToPres, '%')}</div>
  <div class="row">${['appt', 'pres', 'close', 'rec'].map(k => `<label class="f">${esc(t('goals:perWeek', { k: t('kpi.' + kmap(k)) }))}<span class="h" data-calc="${k}">${esc(t('goals:calc', { n: calc[k] || '—' }))}</span><input inputmode="numeric" data-w="${k}" value="${esc(d.weekly[k] || '')}" placeholder="${calc[k] || ''}"></label>`).join('')}</div>
  ${st === 'submitted' || st === 'confirmed' ? `<label class="f">${esc(t('goals:f.reason'))}<span class="h">${esc(t('goals:reasonHelp'))}</span><textarea data-k="reason">${esc(d.reason)}</textarea></label>${e.reason ? `<div class="err">${esc(e.reason)}</div>` : ''}` : ''}
  <div class="btns">
    ${st === 'none' || st === 'draft' ? `<button type="button" class="b ghost" data-act="saveDraft">${esc(t('goals:saveDraft'))}</button>` : ''}
    <button type="button" class="b" data-act="submitGoal">${esc(st === 'submitted' || st === 'confirmed' ? t('goals:resubmit') : t('goals:submit'))}</button>
    ${st === 'submitted' ? `<button type="button" class="b ghost" data-act="confirmGoal">${esc(t('goals:confirmFinal'))}</button>` : ''}
  </div></form>`;
  if (g && (g.history || []).length) h += `<h2>${esc(t('goals:history'))}</h2><div class="scroll"><table class="stack"><thead><tr><th>${esc(t('date'))}</th><th class="n">ANP</th><th class="n">${esc(t('kpi.collected'))}</th><th>${esc(t('goals:f.reason'))}</th></tr></thead><tbody>${g.history.slice().reverse().map(r => `<tr><td>${esc(fmtDate(r.at))}</td><td class="n">${rm(r.from.anp)} → ${rm(r.to.anp)}</td><td class="n">${rm(r.from.collected)} → ${rm(r.to.collected)}</td><td class="ugc">${esc(r.reason)}</td></tr>`).join('')}</tbody></table></div>`;
  return h;
}
const kmap = k => ({ appt: 'appointment', pres: 'presentation', close: 'closing', rec: 'recruitment' }[k]);
function fld(k, label, v, err, hint) { const m = hint === 'RM'; return `<label class="f">${esc(label)}${hint ? `<span class="h">${esc(hint)}</span>` : ''}<input inputmode="decimal" data-k="${k}" ${m ? 'data-money' : ''} value="${esc(m ? (v === '' ? '' : liveFmt(v)) : v)}" aria-invalid="${err ? 'true' : 'false'}">${err ? `<div class="err">${esc(err)}</div>` : ''}</label>`; }
function prevYear(uid) { const m = (S.production[uid] || {}).months || {}; const y = String(YR() - 1); let anp = 0, col = 0, cases = 0, any = false; for (const k in m) if (k.startsWith(y)) { any = true; anp += num(m[k].anp); col += num(m[k].collected); cases += num(m[k].cases); } return any ? { anp, col, cases } : null; }
function validateGoal(d, needReason) {
  const e = {}; const nonneg = v => clean(v) !== '' && Number.isFinite(Number(clean(v))) && Number(clean(v)) >= 0;
  if (!(nonneg(d.anp) && num(d.anp) > 0)) e.anp = t('val.positive');
  if (!nonneg(d.collected)) e.collected = t('val.number');
  if (!(nonneg(d.cases) && Number.isInteger(num(d.cases)))) e.cases = t('val.integer');
  if (clean(d.recruits) !== '' && !(nonneg(d.recruits) && Number.isInteger(num(d.recruits)))) e.recruits = t('val.integer');
  for (const k of ['avgCase', 'presToClose', 'apptToPres']) if (clean(d[k]) !== '' && !nonneg(d[k])) e[k] = t('val.number');
  for (const k of ['presToClose', 'apptToPres']) if (num(d[k]) > 100) e[k] = t('val.percent');
  if (needReason && !String(d.reason || '').trim()) e.reason = t('val.reason');
  return e;
}
async function saveGoal(mode) {
  const me = S.me, g = goalOf(me), d = goalDraft(), st = (g && g.status) || 'none';
  const revising = (st === 'submitted' || st === 'confirmed') && mode === 'submit';
  const changed = g && (num(g.anp) !== num(d.anp) || num(g.collected) !== num(d.collected) || num(g.cases) !== num(d.cases));
  S.errs = mode === 'draft' ? {} : validateGoal(d, revising && changed);
  if (Object.keys(S.errs).length) { toast(t('val.fix'), 'bad'); render(); return; }
  const body = { year: YR(), anp: num(d.anp), collected: num(d.collected), cases: num(d.cases), recruits: clean(d.recruits) === '' ? null : num(d.recruits), why: String(d.why || ''), monthly: d.monthly.map(v => (clean(v) === '' ? '' : num(v))), avgCase: clean(d.avgCase) === '' ? '' : num(d.avgCase), presToClose: d.presToClose === '' ? '' : num(d.presToClose), apptToPres: d.apptToPres === '' ? '' : num(d.apptToPres), weekly: Object.fromEntries(Object.entries(d.weekly).filter(([, v]) => v !== '').map(([k, v]) => [k, num(v)])), updatedAt: new Date().toISOString() };
  body.status = mode === 'draft' ? 'draft' : mode === 'confirm' ? 'confirmed' : 'submitted';
  if (mode !== 'draft' && st !== 'submitted' && st !== 'confirmed') body.submittedAt = new Date().toISOString();
  const history = (g && g.history) || [];
  if (revising && changed) history.push({ at: ymd(today()), from: { anp: num(g.anp), collected: num(g.collected), cases: num(g.cases) }, to: { anp: body.anp, collected: body.collected, cases: body.cases }, reason: String(d.reason).trim() });
  body.history = history;
  if (mode === 'confirm' && !(await confirmBox(t('goals:confirmAsk')))) return;
  if (await writeDoc('goals/' + me, Object.assign({}, g || {}, body), 'set')) {
    toast(t(mode === 'draft' ? 'msg.draftSaved' : mode === 'confirm' ? 'goals:confirmedMsg' : 'goals:submittedMsg'));
    S.draft.goal = null; S.errs = {};
    const fb = S.feedback[me]; if (fb && (fb.items || []).length) writeDoc('feedback/' + me, { lastReadAt: new Date().toISOString() });
  }
}

/* ---- daily activity ---- */
function vActivity() {
  const me = S.me; if (!S.draft.act) S.draft.act = { date: ymd(today()) };
  const d = S.draft.act; const days = ((S.activity[me] || {}).days) || {}; const cur = S.draft.actVals || days[d.date] || {};
  const ws = weekStart(parseD(d.date)), tot = weekTotals(me, ws), wt = weeklyTarget(goalOf(me));
  const F = ['rec', 'appt', 'pres', 'close'];
  return `<h1>${esc(t('reports:dailyTitle'))}</h1><p class="lead">${esc(t('reports:dailyLead'))}</p>
  <form id="actForm" class="panel" novalidate><div class="row"><label class="f">${esc(t('date'))}<input type="date" data-a="date" value="${esc(d.date)}"></label></div>
  <div class="row">${F.map(k => `<label class="f">${esc(t('kpi.' + kmap(k)))}<input inputmode="numeric" data-v="${k}" value="${esc(cur[k] ?? '')}"></label>`).join('')}<label class="f">${esc(t('reports:closedAnp'))}<span class="h">RM</span><input inputmode="decimal" data-v="anp" data-money value="${esc(cur.anp == null || cur.anp === '' ? '' : liveFmt(cur.anp))}"></label></div>
  <label class="f">${esc(t('note'))} <span class="h">${esc(t('optional'))}</span><textarea data-v="note">${esc(cur.note || '')}</textarea></label>
  ${S.errs.act ? `<div class="err">${esc(S.errs.act)}</div>` : ''}
  <div class="btns"><button type="button" class="b" data-act="saveAct">${esc(t('save'))}</button></div></form>
  <h2>${esc(t('reports:weekOf', { d: fmtDate(ws) }))}</h2>
  <div class="scroll"><table><thead><tr><th>${esc(t('date'))}</th>${F.map(k => `<th class="n">${esc(t('kpi.' + kmap(k)))}</th>`).join('')}<th class="n">ANP</th></tr></thead><tbody>
  ${[0, 1, 2, 3, 4, 5, 6].map(i => { const dd = ymd(addDays(ws, i)), r = days[dd] || {}; return `<tr><td>${esc(fmtDate(dd))}</td>${F.map(k => `<td class="n">${r[k] != null && r[k] !== '' ? num(r[k]) : '—'}</td>`).join('')}<td class="n">${r.anp ? rm(r.anp) : '—'}</td></tr>`; }).join('')}
  <tr><th>${esc(t('total'))}</th>${F.map(k => `<th class="n">${tot[k]}</th>`).join('')}<th class="n">${rm(tot.anp)}</th></tr>
  ${wt ? `<tr><td class="muted">${esc(t('goals:weeklyTarget'))}</td>${F.map(k => `<td class="n muted">${wt[k] || '—'}</td>`).join('')}<td></td></tr>` : ''}
  </tbody></table></div>`;
}
async function saveAct() {
  const me = S.me, d = S.draft.act, v = Object.assign({}, ((S.activity[me] || {}).days || {})[d.date] || {}, S.draft.actVals || {});
  const out = {}; for (const k of ['rec', 'appt', 'pres', 'close', 'anp']) { const x = clean(v[k]); if (x === '') continue; if (!Number.isFinite(Number(x)) || Number(x) < 0) { S.errs.act = t('val.number'); render(); return; } out[k] = Number(x); }
  out.note = String(v.note || ''); S.errs.act = null;
  if (await writeDoc('activity/' + me, { days: { [d.date]: out } })) { toast(t('msg.saved')); S.draft.actVals = null; }
}

/* ---- weekly / monthly reports ---- */
function vReports() {
  const me = S.me, rep = S.reports[me] || {}, g = goalOf(me), wt = weeklyTarget(g);
  if (!S.draft.rep) S.draft.rep = { week: isoWeek(today()), month: monthKey(Math.max(YR(), today().getFullYear()) === YR() ? today().getFullYear() : YR(), today().getFullYear() === YR() ? today().getMonth() : 0) };
  const d = S.draft.rep; const weeks = []; let ws = weekStart(today());
  for (let i = 0; i < 9; i++, ws = addDays(ws, -7)) weeks.push({ k: isoWeek(ws), ws });
  const sel = weeks.find(w => w.k === d.week) || weeks[0]; const tot = weekTotals(me, sel.ws);
  const wr = S.draft.wr || (rep.weekly || {})[sel.k] || {};
  const [my, mm] = d.month.split('-').map(Number); const mr = S.draft.mr || (rep.monthly || {})[d.month] || {};
  const act = monthActual(me, d.month), mg = g ? num((g.monthly || [])[mm - 1]) || Math.round(num(g.anp) / 12) : 0;
  const F = ['rec', 'appt', 'pres', 'close'];
  return `<h1>${esc(t('reports:title'))}</h1><p class="lead">${esc(t('reports:lead'))}</p>
  <h2>${esc(t('reports:weekly'))}</h2>
  <form class="panel" id="wrForm" novalidate><div class="row"><label class="f">${esc(t('reports:week'))}<select data-r="week">${weeks.map(w => `<option value="${w.k}" ${w.k === sel.k ? 'selected' : ''}>${esc(t('reports:weekOf', { d: fmtDate(w.ws) }))}${(rep.weekly || {})[w.k] ? ' ✓' : ''}</option>`).join('')}</select></label></div>
  <div class="scroll"><table><thead><tr><th></th>${F.map(k => `<th class="n">${esc(t('kpi.' + kmap(k)))}</th>`).join('')}</tr></thead><tbody><tr><td>${esc(t('kpi.actual'))}</td>${F.map(k => `<td class="n">${tot[k]}</td>`).join('')}</tr>${wt ? `<tr><td>${esc(t('goals:weeklyTarget'))}</td>${F.map(k => `<td class="n">${wt[k] || '—'}</td>`).join('')}</tr>` : ''}</tbody></table></div>
  ${['wins', 'issues', 'next', 'help'].map(k => `<label class="f">${esc(t('reports:w.' + k))}<textarea data-wr="${k}">${esc(wr[k] || '')}</textarea></label>`).join('')}
  ${(rep.weekly || {})[sel.k] ? `<p class="small muted">${esc(t('reports:submittedOn', { d: fmtDate(((rep.weekly || {})[sel.k].at || '').slice(0, 10)) }))}</p>` : ''}
  <div class="btns"><button type="button" class="b" data-act="saveWr">${esc(t('reports:submitWeekly'))}</button></div></form>
  <h2>${esc(t('reports:monthly'))}</h2>
  <form class="panel" id="mrForm" novalidate><div class="row"><label class="f">${esc(t('reports:month'))}<select data-r="month">${Array.from({ length: 12 }, (_, i) => monthKey(YR(), i)).map((k, i) => `<option value="${k}" ${k === d.month ? 'selected' : ''}>${esc(monthName(i))} ${YR()}${(rep.monthly || {})[k] ? ' ✓' : ''}</option>`).join('')}</select></label></div>
  <div class="grid"><div class="kpi"><div class="lbl">ANP</div><div class="big num" style="font-size:24px">${rm(act.anp)}</div><div class="sub">${esc(t('dashboard:ofTarget', { t: rm(mg), p: pct(mg ? act.anp / mg : 0) }))}</div></div><div class="kpi"><div class="lbl">${esc(t('kpi.collected'))}</div><div class="big num" style="font-size:24px">${rm(act.col)}</div></div><div class="kpi"><div class="lbl">${esc(t('kpi.caseCount'))}</div><div class="big num" style="font-size:24px">${act.cases}</div></div></div>
  <p class="small muted">${esc(t('reports:actualSource'))}</p>
  ${['reflect', 'plan'].map(k => `<label class="f">${esc(t('reports:m.' + k))}<textarea data-mr="${k}">${esc(mr[k] || '')}</textarea></label>`).join('')}
  <div class="btns"><button type="button" class="b" data-act="saveMr">${esc(t('reports:submitMonthly'))}</button></div></form>`;
}
async function saveRep(kind) {
  const me = S.me, d = S.draft.rep, src = kind === 'w' ? S.draft.wr : S.draft.mr;
  const prev = ((S.reports[me] || {})[kind === 'w' ? 'weekly' : 'monthly'] || {})[kind === 'w' ? d.week : d.month] || {};
  const v = Object.assign({}, prev, src || {}); const keys = kind === 'w' ? ['wins', 'issues', 'next', 'help'] : ['reflect', 'plan'];
  if (!keys.some(k => String(v[k] || '').trim())) { toast(t('val.reportEmpty'), 'bad'); return; }
  const body = {}; keys.forEach(k => body[k] = String(v[k] || '')); body.at = new Date().toISOString();
  const ok = await writeDoc('reports/' + me, kind === 'w' ? { weekly: { [d.week]: body } } : { monthly: { [d.month]: body } });
  if (ok) { toast(t('reports:submittedMsg')); if (kind === 'w') S.draft.wr = null; else S.draft.mr = null; }
}

/* ---- team (GM only) ---- */
function vTeam() {
  if (S.sel) return vAgent(S.sel);
  const ids = memberIds(), tp = timeProgress(), lastWk = isoWeek(addDays(weekStart(today()), -7));
  let h = `<h1>${esc(t('dashboard:teamTitle'))}</h1><p class="lead">${esc(t('dashboard:teamLead'))}</p>`;
  if (!ids.length) h += `<div class="empty">${esc(t('dashboard:noMembers'))}</div>`;
  else h += `<div class="scroll"><table class="stack"><thead><tr><th>${esc(t('name'))}</th><th>${esc(t('role'))}</th><th>${esc(t('goals:statusLbl'))}</th><th class="n">${esc(t('kpi.annualTarget'))}</th><th class="n">${esc(t('kpi.actual'))}</th><th class="n">${esc(t('kpi.achievement'))}</th><th>${esc(t('alerts.title'))}</th><th>${esc(t('reports:weekly'))}</th></tr></thead><tbody>
  ${ids.sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map(u => { const g = goalOf(u), y = ytd(u), a = alertOf(u), st = (g && g.status) || 'none'; return `<tr class="click" data-sel="${esc(u)}" tabindex="0"><td><strong class="ugc">${esc(nameOf(u))}</strong><div class="small muted">${esc((S.members[u] || {}).code || '')}</div></td><td>${esc(t('roles.' + roleOf(u)))}</td><td>${esc(t('status.' + st))}</td><td class="n">${hasGoal(g) ? rm(g.anp) : '—'}</td><td class="n">${rm(y.anp)}</td><td class="n">${hasGoal(g) && num(g.anp) ? pct(y.anp / num(g.anp)) : '—'}</td><td>${pill(a.lv)}</td><td>${tp === 0 ? '—' : ((S.reports[u] || {}).weekly || {})[lastWk] ? esc(t('reports:done')) : `<span style="color:var(--bad)">${esc(t('reports:missing'))}</span>`}</td></tr>`; }).join('')}
  </tbody></table></div>`;
  h += `<h2>${esc(t('dashboard:importTitle'))}</h2><div class="panel"><p class="small">${esc(t('dashboard:importHelp'))}</p><pre class="small" style="background:var(--zone);padding:8px;border-radius:8px">code,month,anp,collected,cases
6954585,${YR()}-01,8500,6200,3</pre><label class="b ghost">${esc(t('dashboard:chooseCsv'))}<input type="file" accept=".csv,text/csv" id="csvIn" class="vh"></label><div id="csvOut" class="small"></div></div>`;
  h += exportPanel('team');
  return h;
}
function vAgent(u) {
  const g = goalOf(u), y = ytd(u), a = alertOf(u), fb = S.feedback[u] || {}, co = S.coaching[u] || {}, rep = S.reports[u] || {}, mem = S.members[u] || {};
  const prod = (S.production[u] || {}).months || {}; const wt = weeklyTarget(g); const tot = weekTotals(u, weekStart(today()));
  let h = `<p><button class="link" data-act="back">← ${esc(t('back'))}</button></p><h1 class="ugc">${esc(nameOf(u))}</h1><p class="lead">${esc(mem.code || '')} ${mem.joinDate ? '· ' + esc(t('joined', { d: fmtDate(mem.joinDate) })) : ''} ${pill(a.lv)}</p>
  <div class="row" style="max-width:320px"><label class="f">${esc(t('role'))}<select data-role="${esc(u)}" ${u === S.ownerId ? 'disabled' : ''}>${['agent', 'um'].map(r => `<option value="${r}" ${roleOf(u) === r ? 'selected' : ''}>${esc(t('roles.' + r))}</option>`).join('')}${u === S.ownerId ? `<option selected>${esc(t('roles.gm'))}</option>` : ''}</select></label></div>
  <h2>${esc(t('goals:title', { y: YR() }))}</h2>`;
  if (!g) h += `<div class="empty">${esc(t('goals:notSet'))}</div>`;
  else h += `<div class="panel"><p class="small muted">${esc(t('goals:readOnlyNote'))}</p><div class="grid"><div class="kpi"><div class="lbl">ANP · ${esc(t('status.' + (g.status || 'draft')))}</div><div class="big num" style="font-size:24px">${rm(g.anp)}</div><div class="sub">${esc(t('kpi.actual'))} ${rm(y.anp)} · ${pct(num(g.anp) ? y.anp / num(g.anp) : 0)}</div></div><div class="kpi"><div class="lbl">${esc(t('kpi.collected'))}</div><div class="big num" style="font-size:24px">${rm(g.collected)}</div><div class="sub">${esc(t('kpi.actual'))} ${rm(y.col)}</div></div><div class="kpi"><div class="lbl">${esc(t('kpi.caseCount'))}</div><div class="big num" style="font-size:24px">${num(g.cases)}</div><div class="sub">${esc(t('kpi.actual'))} ${y.cases}</div></div><div class="kpi"><div class="lbl">${esc(t('kpi.recruitment'))}</div><div class="big num" style="font-size:24px">${g.recruits == null ? '—' : num(g.recruits)}</div></div></div>
  ${g.why ? `<p><strong>${esc(t('goals:f.why'))}</strong></p><p class="ugc">${esc(g.why)}</p>` : ''}
  ${wt ? `<p class="small">${esc(t('goals:weeklyTarget'))}: ${['appt', 'pres', 'close', 'rec'].map(k => `${esc(t('kpi.' + kmap(k)))} ${wt[k] || '—'}`).join(' · ')}</p>` : ''}
  ${(g.history || []).length ? `<p class="small muted">${esc(t('goals:revisedN', { n: g.history.length }))}</p>` : ''}</div>`;
  h += `<h2>${esc(t('goals:feedbackTitle'))}</h2><div class="panel">${(fb.items || []).length ? `<ul class="list">${fb.items.slice().reverse().map(i => `<li><div><div class="small muted">${esc(fmtDate(i.at))}</div><div class="ugc">${esc(i.text)}</div></div></li>`).join('')}</ul>` : `<p class="muted small">${esc(t('goals:noFeedback'))}</p>`}
  <label class="f">${esc(t('goals:writeFeedback'))}<textarea id="fbText" placeholder="${esc(t('goals:feedbackPh'))}">${esc(S.draft.fb || '')}</textarea></label><div class="btns"><button class="b" data-act="sendFb">${esc(t('send'))}</button></div></div>`;
  h += `<h2>${esc(t('reports:thisWeek'))}</h2><p>${['appt', 'pres', 'close', 'rec'].map(k => `${esc(t('kpi.' + kmap(k)))} <strong>${tot[k]}</strong>${wt ? ` / ${wt[k] || '—'}` : ''}`).join(' · ')}</p>`;
  const wk = Object.keys(rep.weekly || {}).sort().reverse().slice(0, 4);
  h += `<h2>${esc(t('reports:recent'))}</h2>` + (wk.length ? wk.map(k => { const r = rep.weekly[k]; return `<details class="panel" style="margin-bottom:8px"><summary>${esc(k)} · ${esc(fmtDate((r.at || '').slice(0, 10)))}</summary>${['wins', 'issues', 'next', 'help'].map(f => r[f] ? `<p><strong>${esc(t('reports:w.' + f))}</strong></p><p class="ugc">${esc(r[f])}</p>` : '').join('')}</details>`; }).join('') : `<div class="empty">${esc(t('reports:none'))}</div>`);
  h += `<h2>${esc(t('dashboard:production', { y: YR() }))}</h2><p class="small muted">${esc(t('dashboard:prodHelp'))}</p><div class="scroll"><table><thead><tr><th>${esc(t('reports:month'))}</th><th class="n">ANP</th><th class="n">${esc(t('kpi.collected'))}</th><th class="n">${esc(t('kpi.caseCount'))}</th></tr></thead><tbody>${Array.from({ length: 12 }, (_, i) => { const k = monthKey(YR(), i), r = prod[k] || {}; return `<tr><td>${esc(monthName(i))}</td>${['anp', 'collected', 'cases'].map(f => `<td class="n"><input style="max-width:120px;text-align:right;margin:0" inputmode="decimal" data-prod="${k}|${f}" ${f === 'cases' ? '' : 'data-money'} value="${r[f] != null ? esc(f === 'cases' ? r[f] : money(r[f])) : ''}" aria-label="${esc(monthName(i) + ' ' + f)}"></td>`).join('')}</tr>`; }).join('')}</tbody></table></div><div class="btns"><button class="b" data-act="saveProd">${esc(t('save'))}</button></div>`;
  h += `<h2>${esc(t('coaching.title'))}</h2><div class="panel">${(co.notes || []).length ? `<ul class="list">${co.notes.slice().reverse().map(n => `<li><div><div class="small muted">${esc(fmtDate(n.at))}</div><div class="ugc">${esc(n.text)}</div></div></li>`).join('')}</ul>` : `<p class="muted small">${esc(t('coaching.noNotes'))}</p>`}
  <label class="f">${esc(t('coaching.addNote'))}<textarea id="noteText">${esc(S.draft.note || '')}</textarea></label><div class="btns"><button class="b" data-act="addNote">${esc(t('save'))}</button></div></div>`;
  h += `<h2>${esc(t('coaching.actionPlan'))}</h2>${actionsTable(u, true)}<div class="panel"><div class="row"><label class="f">${esc(t('coaching.action'))}<input id="acText" value="${esc(S.draft.acText || '')}"></label><label class="f">${esc(t('coaching.owner'))}<input id="acOwner" value="${esc(S.draft.acOwner || '')}"></label><label class="f">${esc(t('coaching.due'))}<input type="date" id="acDue" value="${esc(S.draft.acDue || '')}"></label></div><div class="btns"><button class="b" data-act="addAction">${esc(t('coaching.addAction'))}</button></div></div>`;
  h += exportPanel('agent', u);
  return h;
}
function actionsTable(u, gm) {
  const acts = ((S.coaching[u] || {}).actions) || []; const td = ymd(today());
  if (!acts.length) return `<div class="empty">${esc(t('coaching.noActions'))}</div>`;
  return `<div class="scroll"><table class="stack"><thead><tr><th>${esc(t('coaching.action'))}</th><th>${esc(t('coaching.owner'))}</th><th>${esc(t('coaching.due'))}</th><th>${esc(t('goals:statusLbl'))}</th><th></th></tr></thead><tbody>${acts.map(a => `<tr><td class="ugc">${esc(a.text)}</td><td class="ugc">${esc(a.owner || '')}</td><td>${esc(fmtDate(a.due))}</td><td>${a.done ? `<span class="pill good">${esc(t('tasks.done'))}</span>` : a.due && a.due < td ? `<span class="pill bad">${esc(t('tasks.overdue'))}</span>` : `<span class="pill warn">${esc(t('tasks.outstanding'))}</span>`}</td><td><button class="link" data-toggle="${esc(u)}|${esc(a.id)}">${esc(a.done ? t('tasks.reopen') : t('tasks.markDone'))}</button></td></tr>`).join('')}</tbody></table></div>`;
}

/* ---- ranking ---- */
function vRanking() {
  let h = `<h1>${esc(t('dashboard:rankTitle'))}</h1>`;
  if (!S.isGM) {
    const r = S.rank[S.me];
    h += `<p class="lead">${esc(t('dashboard:rankAgentLead'))}</p><div class="grid"><div class="panel kpi"><div class="lbl">${esc(t('dashboard:rankAnpYtd'))}</div><div class="big num">${r && r.anp ? `${r.anp.rank} / ${r.anp.of}` : '—'}</div></div><div class="panel kpi"><div class="lbl">${esc(t('dashboard:rankAchYtd'))}</div><div class="big num">${r && r.ach ? `${r.ach.rank} / ${r.ach.of}` : '—'}</div></div></div>${r ? `<p class="small muted">${esc(t('dashboard:updated', { d: fmtDate(r.at) }))}</p>` : `<div class="empty">${esc(t('dashboard:rankLater'))}</div>`}`;
    return h;
  }
  const dims = ['anp', 'collected', 'cases', 'achievement', 'activity'], pers = S.rankDim === 'activity' ? ['week', 'month'] : ['month', 'ytd'];
  if (!pers.includes(S.rankPer)) S.rankPer = pers[0];
  const now = today(), mk = monthKey(now.getFullYear() === YR() ? YR() : YR(), now.getFullYear() === YR() ? now.getMonth() : 0);
  const val = u => {
    const g = goalOf(u);
    if (S.rankDim === 'activity') {
      if (S.rankPer === 'week') { const w = weekTotals(u, weekStart(now)); return w.appt + w.pres + w.close + w.rec; }
      const days = ((S.activity[u] || {}).days) || {}; let s = 0; for (const k in days) if (k.startsWith(mk)) { const r = days[k]; s += num(r.appt) + num(r.pres) + num(r.close) + num(r.rec); } return s;
    }
    const src = S.rankPer === 'ytd' ? ytd(u) : monthActual(u, mk);
    if (S.rankDim === 'anp') return src.anp; if (S.rankDim === 'collected') return src.col; if (S.rankDim === 'cases') return src.cases;
    if (!hasGoal(g) || !num(g.anp)) return null;
    const tgt = S.rankPer === 'ytd' ? num(g.anp) : (num((g.monthly || [])[Number(mk.slice(5)) - 1]) || num(g.anp) / 12);
    return src.anp / tgt;
  };
  const rows = memberIds().map(u => ({ u, v: val(u) })).filter(r => r.v != null).sort((a, b) => b.v - a.v);
  const fmt = v => S.rankDim === 'achievement' ? pct(v) : (S.rankDim === 'anp' || S.rankDim === 'collected') ? rm(v) : String(v);
  h += `<p class="lead">${esc(t('dashboard:rankGmLead'))}</p><div class="btns"><div class="seg" role="group">${dims.map(d => `<button data-rdim="${d}" aria-pressed="${S.rankDim === d}">${esc(t('dashboard:dim.' + d))}</button>`).join('')}</div><div class="seg" role="group">${pers.map(p => `<button data-rper="${p}" aria-pressed="${S.rankPer === p}">${esc(t('dashboard:per.' + p))}</button>`).join('')}</div></div>`;
  h += rows.length ? `<div class="scroll" style="margin-top:12px"><table><thead><tr><th class="n">#</th><th>${esc(t('name'))}</th><th class="n">${esc(t('dashboard:dim.' + S.rankDim))}</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="n">${i + 1}</td><td class="ugc">${esc(nameOf(r.u))}</td><td class="n">${esc(fmt(r.v))}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty" style="margin-top:12px">${esc(t('dashboard:noData'))}</div>`;
  return h;
}

/* ---- tasks / calendar ---- */
function vTasks() {
  const me = S.me, rem = myReminders(), now = today(), cfg = G();
  const cal = [];
  if (!hasGoal(goalOf(me))) cal.push({ d: goalDeadline(me), what: t('notifications:cal.goal') });
  const sun = addDays(weekStart(now), 6); cal.push({ d: ymd(sun), what: t('notifications:cal.weekly') });
  const m3 = new Date(now.getFullYear(), now.getMonth() + 1, 3); if (m3.getFullYear() <= cfg.year + 1) cal.push({ d: ymd(m3), what: t('notifications:cal.monthly', { month: monthName(now.getMonth()) }) });
  for (const a of ((S.coaching[me] || {}).actions || [])) if (!a.done && a.due) cal.push({ d: a.due, what: a.text, ugc: true });
  cal.sort((a, b) => (a.d < b.d ? -1 : 1));
  return `<h1>${esc(t('nav.tasks'))}</h1><p class="lead">${esc(t('tasks.lead'))}</p><div class="panel">${remList(rem)}</div>
  <h2>${esc(t('coaching.actionPlan'))}</h2>${actionsTable(me, false)}
  <h2>${esc(t('tasks.calendar'))}</h2><div class="scroll"><table class="stack"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('tasks.item'))}</th></tr></thead><tbody>${cal.map(c => `<tr><td>${esc(fmtDate(c.d))}</td><td class="${c.ugc ? 'ugc' : ''}">${esc(c.what)}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---- account / settings ---- */
function vAccount() {
  const me = S.me, mem = S.draft.prof || S.members[me] || { name: S.googleName || '' }, cfg = S.draft.cfg || G();
  let h = `<h1>${esc(t('nav.account'))}</h1>
  <h2>${esc(t('account.language'))}</h2><div class="panel"><p class="small muted">${esc(t('account.langHelp'))}</p><div class="seg" role="group">${LANGS.map(l => `<button data-setlang="${l}" aria-pressed="${LANG === l}" lang="${l}">${l === 'zh' ? '中文' : 'English'}</button>`).join('')}</div></div>
  <h2>${esc(t('account.profile'))}</h2><form class="panel" novalidate><div class="row"><label class="f">${esc(t('name'))}<input data-p="name" value="${esc(mem.name || '')}" autocomplete="name"></label><label class="f">${esc(t('account.code'))}<input data-p="code" inputmode="numeric" value="${esc(mem.code || '')}"></label><label class="f">${esc(t('account.joinDate'))}<span class="h">${esc(t('account.joinHelp'))}</span><input type="date" data-p="joinDate" value="${esc(mem.joinDate || '')}"></label></div>${S.errs.prof ? `<div class="err">${esc(S.errs.prof)}</div>` : ''}<div class="btns"><button type="button" class="b" data-act="saveProf">${esc(t('save'))}</button></div></form>`;
  if (S.isGM) {
    const em = (S.access && S.access.emails) || [];
    h += `<h2>${esc(t('access.title'))}</h2><div class="panel"><p class="small muted">${esc(t('access.help'))}</p>
    ${em.length ? `<ul class="list">${em.map(x => `<li><div style="flex:1" class="ugc">${esc(x)}</div><button class="link" data-rmemail="${esc(x)}">${esc(t('access.remove'))}</button></li>`).join('')}</ul>` : `<div class="empty">${esc(t('access.none'))}</div>`}
    <div class="row" style="margin-top:12px"><label class="f">${esc(t('access.add'))}<input id="newEmail" type="email" inputmode="email" autocomplete="off" placeholder="name@gmail.com" value="${esc(S.draft.newEmail || '')}"></label></div>
    ${S.errs.email ? `<div class="err">${esc(S.errs.email)}</div>` : ''}<div class="btns"><button class="b" data-act="addEmail">${esc(t('access.addBtn'))}</button></div>
    <p class="small">${esc(t('access.link'))} <span class="ugc">${esc(location.origin + location.pathname)}</span></p></div>`;
  }
  h += exportPanel('me');
  if (S.isGM) {
    h += `<h2>${esc(t('account.admin'))}</h2><form class="panel" novalidate><h3>${esc(t('kpi.groupTarget'))}</h3><div class="row">
    <label class="f">${esc(t('account.year'))}<input data-c="year" inputmode="numeric" value="${esc(cfg.year)}"></label>
    <label class="f">ANP (RM)<input data-c="anp" data-money inputmode="decimal" value="${esc(liveFmt(cfg.anp))}"></label>
    <label class="f">${esc(t('kpi.collected'))} (RM)<input data-c="collected" data-money inputmode="decimal" value="${esc(liveFmt(cfg.collected))}"></label></div>
    <p class="small muted">${esc(t('account.weightsHelp'))}</p><div class="months">${cfg.weights.map((w, i) => `<label class="f">${esc(monthName(i))}<input data-cw="${i}" inputmode="decimal" value="${esc(w)}"></label>`).join('')}</div>
    <p class="small">${esc(t('account.monthlyPreview'))} ${cfg.weights.map((w, i) => `${esc(monthName(i))} ${rm(num(cfg.anp) * num(w) / (cfg.weights.reduce((a, b) => a + num(b), 0) || 12))}`).join(' · ')}</p>
    <div class="row"><label class="f">${esc(t('account.goalDeadline'))}<input type="date" data-c="goalDeadline" value="${esc(cfg.goalDeadline)}"></label><label class="f">${esc(t('account.newAgentDays'))}<input data-c="newAgentDays" inputmode="numeric" value="${esc(cfg.newAgentDays)}"></label><label class="f">${esc(t('account.green'))}<input data-c="green" inputmode="decimal" value="${esc(cfg.green)}"></label><label class="f">${esc(t('account.yellow'))}<input data-c="yellow" inputmode="decimal" value="${esc(cfg.yellow)}"></label></div>
    ${S.errs.cfg ? `<div class="err">${esc(S.errs.cfg)}</div>` : ''}<div class="btns"><button type="button" class="b" data-act="saveCfg">${esc(t('save'))}</button></div></form>`;
  }
  const standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
  h += `<h2>${esc(t('install.title'))}</h2><div class="panel">${standalone ? `<p>${esc(t('install.done'))}</p>` : `<p class="small muted">${esc(t('install.help'))}</p>${installEvt ? `<div class="btns"><button class="b" data-act="install">${esc(t('install.btn'))}</button></div>` : ''}<p class="small">${esc(t('install.android'))}</p><p class="small">${esc(t('install.ios'))}</p>`}</div>`;
  h += `<p class="small muted" style="margin-top:32px">${esc(t('account.privacy'))}</p><div class="btns"><button class="b ghost" data-act="signOut">${esc(t('login.signOut'))}</button></div>`;
  return h;
}

/* ---- export (language chosen at export, independent of UI and of who typed the data) ---- */
function exportPanel(kind, u) {
  if (!S.dl) return '';
  const lx = S.draft.exLang || LANG;
  return `<h2>${esc(t('export.title'))}</h2><div class="panel"><p class="small muted">${esc(t('export.help'))}</p><div class="btns"><label class="f" style="max-width:220px">${esc(t('export.lang'))}<select data-exlang>${LANGS.map(l => `<option value="${l}" ${l === lx ? 'selected' : ''}>${l === 'zh' ? '中文报告' : 'English Report'}</option>`).join('')}</select></label></div>
  <div class="btns">${['csv', 'xlsx', 'html'].map(f => `<button class="b ghost" data-export="${kind}|${f}|${esc(u || '')}">${esc(t('export.' + f))}</button>`).join('')}</div><p class="small muted">${esc(t('export.pdfNote'))}</p></div>`;
}
function exportRows(kind, u, L) {
  const T = (k, v) => tl(L, k, v);
  if (kind === 'team') {
    const head = [T('name'), T('account.code'), T('role'), T('goals:statusLbl'), T('kpi.annualTarget') + ' ANP', T('kpi.actual') + ' ANP', T('kpi.achievement'), T('kpi.annualTarget') + ' ' + T('kpi.collected'), T('kpi.actual') + ' ' + T('kpi.collected'), T('kpi.caseCount'), T('alerts.title')];
    const rows = memberIds().map(x => { const g = goalOf(x), y = ytd(x); return [nameOf(x), (S.members[x] || {}).code || '', T('roles.' + roleOf(x)), T('status.' + ((g && g.status) || 'none')), hasGoal(g) ? num(g.anp) : '', Math.round(y.anp * 100) / 100, hasGoal(g) && num(g.anp) ? pct(y.anp / num(g.anp)) : '', hasGoal(g) ? num(g.collected) : '', Math.round(y.col * 100) / 100, y.cases, T('alert.' + alertOf(x).lv)]; });
    return { title: T('export.teamTitle', { y: YR() }), file: T('export.teamFile'), head, rows };
  }
  const id = kind === 'me' ? S.me : u, g = goalOf(id) || {}, y = ytd(id), rep = S.reports[id] || {};
  const head = [T('reports:month'), T('goals:monthlyGoal') + ' ANP', T('kpi.actual') + ' ANP', T('kpi.actual') + ' ' + T('kpi.collected'), T('kpi.caseCount'), T('reports:m.reflect'), T('reports:m.plan')];
  const rows = Array.from({ length: 12 }, (_, i) => { const k = monthKey(YR(), i), a = monthActual(id, k), mr = (rep.monthly || {})[k] || {}; return [`${tl(L, 'months')[i]} ${YR()}`, num((g.monthly || [])[i]) || (g.anp ? Math.round(num(g.anp) / 12) : ''), a.anp, a.col, a.cases, mr.reflect || '', mr.plan || '']; });
  const summary = [[T('kpi.annualTarget') + ' ANP', g.anp || ''], [T('kpi.annualTarget') + ' ' + T('kpi.collected'), g.collected || ''], [T('kpi.caseCount'), g.cases || ''], [T('kpi.actual') + ' ANP', y.anp], [T('goals:statusLbl'), T('status.' + (g.status || 'none'))], [T('goals:f.why'), g.why || '']];
  return { title: T('export.personalTitle', { y: YR(), name: nameOf(id) }), file: T('export.personalFile') + '_' + nameOf(id).replace(/[\\/:*?"<>|]/g, ''), head, rows, summary };
}
async function doExport(kind, fmt, u) {
  const L = S.draft.exLang || LANG, R = exportRows(kind, u, L), date = ymd(today());
  const filename = `${R.file}_${date}.${fmt}`;
  let data;
  try {
    if (fmt === 'csv') {
      const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const lines = [[R.title], []].concat(R.summary ? R.summary.concat([[]]) : [], [R.head], R.rows).map(r => r.map(q).join(','));
      data = '﻿' + lines.join('\r\n');
    } else if (fmt === 'xlsx') {
      await loadXlsx();
      const aoa = [[R.title], []].concat(R.summary ? R.summary.concat([[]]) : [], [R.head], R.rows);
      const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(aoa), 'Report');
      data = new Uint8Array(window.XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    } else {
      const T = k => tl(L, k);
      data = `<!DOCTYPE html><html lang="${L === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><title>${esc(R.title)}</title><style>body{font:13px/1.5 "Noto Sans SC","PingFang SC","Microsoft YaHei",Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;color:#1240e0}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #ccd;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eef2ff}td{white-space:pre-wrap}@page{size:A4 landscape;margin:12mm}</style></head><body><h1>${esc(R.title)}</h1><p>${esc(tl(L, 'export.generated', { d: fmtDate(date, L) }))}</p>${R.summary ? `<table>${R.summary.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</table>` : ''}<table><thead><tr>${R.head.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${R.rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table><p style="color:#666">${esc(T('export.printHint'))}</p></body></html>`;
    }
    await S.dl.save({ filename, data });
    toast(t('export.saved'));
  } catch (e) { console.error(e); if (e && e.code === 'declined') return; toast(t('export.failed'), 'bad'); }
}
let xlsxP = null;
function loadXlsx() { if (window.XLSX) return Promise.resolve(); if (!xlsxP) xlsxP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); return xlsxP; }

/* ============ render + events ============ */
function render() {
  renderPending = false; renderChrome();
  const main = $('#main');
  if (S.gate) { main.innerHTML = vGate(S.gate); return; }
  if (!S.db) { main.innerHTML = `<div class="panel zone"><h1>${esc(t('err.noDbTitle'))}</h1><p>${esc(t('err.noDb'))}</p></div>`; return; }
  if (!S.me) { main.innerHTML = `<div class="empty">${esc(t('loading'))}</div>`; return; }
  const v = S.view;
  const top = (S.offline ? `<div class="notice">${esc(t('err.revoked'))}</div>` : '') + (S.slow ? `<div class="notice">${esc(t('err.slow'))}</div>` : '');
  const html = v === 'goals' ? vGoals() : v === 'activity' ? vActivity() : v === 'reports' ? vReports() : v === 'team' && S.isGM ? vTeam() : v === 'ranking' ? vRanking() : v === 'tasks' ? vTasks() : v === 'account' ? vAccount() : vDashboard();
  main.innerHTML = top + html;
}
function route() { const h = (location.hash || '').slice(1); S.view = VIEWS().includes(h) ? h : 'dashboard'; if (S.view !== 'team') S.sel = null; S.errs = {}; render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', route);

async function setLang(l) {
  if (!LANGS.includes(l) || l === LANG) return;
  LANG = l; try { localStorage.setItem('pcc.lang', l); } catch (e) { }
  render(); // drafts live in S.draft, so a half-filled form survives the switch
  if (S.db && S.uid) await writeDoc('prefs/' + S.uid, { lang: l });
}
document.addEventListener('click', e => {
  const lb = e.target.closest('.lang button,[data-setlang]'); if (lb) { setLang(lb.dataset.lang || lb.dataset.setlang); return; }
  const a = e.target.closest('[data-act]'); const act = a && a.dataset.act;
  if (act === 'splitMonths') { const d = goalDraft(); const w = G().weights, tw = w.reduce((x, y) => x + num(y), 0) || 12; d.monthly = w.map(x => money(num(d.anp) * num(x) / tw)); render(); }
  else if (act === 'saveDraft') saveGoal('draft');
  else if (act === 'submitGoal') saveGoal('submit');
  else if (act === 'confirmGoal') saveGoal('confirm');
  else if (act === 'saveAct') saveAct();
  else if (act === 'saveWr') saveRep('w');
  else if (act === 'saveMr') saveRep('m');
  else if (act === 'back') { S.sel = null; S.draft.fb = S.draft.note = null; render(); }
  else if (act === 'sendFb') sendFb();
  else if (act === 'addNote') addNote();
  else if (act === 'addAction') addAction();
  else if (act === 'saveProd') saveProd();
  else if (act === 'saveProf') saveProf();
  else if (act === 'saveCfg') saveCfg();
  else if (act === 'addEmail') addEmail();
  else if (act === 'install' && installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; render(); }); }
  else if (act === 'signIn') signIn();
  else if (act === 'modeRegister') { S.authMode = 'register'; S.loginErr = S.loginMsg = null; render(); }
  else if (act === 'modeLogin') { S.authMode = 'login'; S.loginErr = S.loginMsg = null; render(); }
  else if (act === 'forgotPw') forgotPw();
  else if (act === 'signOut') { firebase.auth().signOut().then(() => location.reload()); }
  const rme = e.target.closest('[data-rmemail]'); if (rme) rmEmail(rme.dataset.rmemail);
  const sel = e.target.closest('[data-sel]'); if (sel) { S.sel = sel.dataset.sel; S.draft.prod = null; render(); window.scrollTo(0, 0); }
  const tg = e.target.closest('[data-toggle]'); if (tg) toggleAction(...tg.dataset.toggle.split('|'));
  const rd = e.target.closest('[data-rdim]'); if (rd) { S.rankDim = rd.dataset.rdim; render(); }
  const rp = e.target.closest('[data-rper]'); if (rp) { S.rankPer = rp.dataset.rper; render(); }
  const ex = e.target.closest('[data-export]'); if (ex) { const [k, f, u] = ex.dataset.export.split('|'); doExport(k, f, u); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter') { const sel = e.target.closest && e.target.closest('tr[data-sel]'); if (sel) { S.sel = sel.dataset.sel; render(); } } });
document.addEventListener('input', e => {
  const el = e.target, ds = el.dataset;
  if ('money' in ds) {
    const old = el.value, pos = el.selectionStart == null ? old.length : el.selectionStart;
    const keep = old.slice(0, pos).replace(/[^\d.]/g, '').length; const nv = liveFmt(old);
    if (nv !== old) { el.value = nv; let c = 0, p = 0; while (p < nv.length && c < keep) { if (/[\d.]/.test(nv[p])) c++; p++; } try { el.setSelectionRange(p, p); } catch (x) { } }
  }
  if (el.closest('#goalForm')) {
    const d = goalDraft(); if (ds.k) d[ds.k] = el.value; if (ds.m != null) d.monthly[+ds.m] = el.value; if (ds.w) d.weekly[ds.w] = el.value;
    const c = calcWeekly(d); document.querySelectorAll('[data-calc]').forEach(s => { const k = s.dataset.calc; s.textContent = t('goals:calc', { n: c[k] || '—' }); const inp = document.querySelector(`[data-w="${k}"]`); if (inp) inp.placeholder = c[k] || ''; });
  }
  else if (ds.v) { S.draft.actVals = S.draft.actVals || Object.assign({}, ((S.activity[S.me] || {}).days || {})[S.draft.act.date] || {}); S.draft.actVals[ds.v] = el.value; }
  else if (ds.wr) { S.draft.wr = S.draft.wr || Object.assign({}, ((S.reports[S.me] || {}).weekly || {})[S.draft.rep.week] || {}); S.draft.wr[ds.wr] = el.value; }
  else if (ds.mr) { S.draft.mr = S.draft.mr || Object.assign({}, ((S.reports[S.me] || {}).monthly || {})[S.draft.rep.month] || {}); S.draft.mr[ds.mr] = el.value; }
  else if (el.id === 'fbText') S.draft.fb = el.value;
  else if (el.id === 'noteText') S.draft.note = el.value;
  else if (el.id === 'acText') S.draft.acText = el.value;
  else if (el.id === 'newEmail') S.draft.newEmail = el.value;
  else if (el.id === 'acOwner') S.draft.acOwner = el.value;
  else if (ds.prod) { S.draft.prod = S.draft.prod || {}; S.draft.prod[ds.prod] = el.value; }
  else if (ds.p) { S.draft.prof = S.draft.prof || Object.assign({}, S.members[S.me] || { name: S.googleName || '' }); S.draft.prof[ds.p] = el.value; }
  else if (ds.c) { S.draft.cfg = S.draft.cfg || JSON.parse(JSON.stringify(G())); S.draft.cfg[ds.c] = el.value; }
  else if (ds.cw != null) { S.draft.cfg = S.draft.cfg || JSON.parse(JSON.stringify(G())); S.draft.cfg.weights[+ds.cw] = el.value; }
});
document.addEventListener('change', e => {
  const el = e.target, ds = el.dataset;
  if (ds.a === 'date') { S.draft.act.date = el.value || ymd(today()); S.draft.actVals = null; render(); }
  else if (ds.r === 'week') { S.draft.rep.week = el.value; S.draft.wr = null; render(); }
  else if (ds.r === 'month') { S.draft.rep.month = el.value; S.draft.mr = null; render(); }
  else if ('exlang' in ds) { S.draft.exLang = el.value; }
  else if (ds.role) setRole(ds.role, el.value);
  else if (el.id === 'acDue') S.draft.acDue = el.value;
  else if (el.id === 'csvIn' && el.files[0]) importCsv(el.files[0]);
});

/* GM actions */
async function sendFb() {
  const u = S.sel, txt = String(S.draft.fb || '').trim(); if (!txt) { toast(t('val.empty'), 'bad'); return; }
  const items = ((S.feedback[u] || {}).items || []).concat([{ at: new Date().toISOString(), text: txt }]);
  if (await writeDoc('feedback/' + u, { items })) { S.draft.fb = null; toast(t('msg.sent')); }
}
async function addNote() {
  const u = S.sel, txt = String(S.draft.note || '').trim(); if (!txt) { toast(t('val.empty'), 'bad'); return; }
  const notes = ((S.coaching[u] || {}).notes || []).concat([{ at: new Date().toISOString(), text: txt }]);
  if (await writeDoc('coaching/' + u, { notes })) { S.draft.note = null; toast(t('msg.saved')); }
}
async function addAction() {
  const u = S.sel, txt = String(S.draft.acText || '').trim(); if (!txt || !S.draft.acDue) { toast(t('val.actionFields'), 'bad'); return; }
  const actions = ((S.coaching[u] || {}).actions || []).concat([{ id: Math.random().toString(36).slice(2, 10), text: txt, owner: String(S.draft.acOwner || ''), due: S.draft.acDue, done: false }]);
  if (await writeDoc('coaching/' + u, { actions })) { S.draft.acText = S.draft.acOwner = S.draft.acDue = null; toast(t('msg.saved')); }
}
async function toggleAction(u, id) {
  const actions = (((S.coaching[u] || {}).actions) || []).map(a => (a.id === id ? Object.assign({}, a, { done: !a.done }) : a));
  if (await writeDoc('coaching/' + u, { actions })) toast(t('msg.saved'));
}
async function saveProd() {
  const u = S.sel, dp = S.draft.prod || {}; const months = JSON.parse(JSON.stringify(((S.production[u] || {}).months) || {}));
  for (const key in dp) { const [mk, f] = key.split('|'); const v = clean(dp[key]); months[mk] = months[mk] || {}; if (v === '') delete months[mk][f]; else if (!Number.isFinite(Number(v)) || Number(v) < 0) { toast(t('val.number'), 'bad'); return; } else months[mk][f] = Number(v); }
  if (await writeDoc('production/' + u, { months }, 'set')) { S.draft.prod = null; toast(t('msg.saved')); }
}
async function setRole(u, r) { const roles = Object.assign({}, S.roles, { [u]: r }); if (await writeDoc('config/roles', { roles, owner: S.ownerId }, 'set')) toast(t('msg.saved')); }
async function importCsv(file) {
  const text = await file.text(); const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const head = lines.shift().split(',').map(s => s.trim().toLowerCase()); const ix = k => head.indexOf(k);
  const out = $('#csvOut');
  if (['code', 'month', 'anp'].some(k => ix(k) < 0)) { out.textContent = t('dashboard:importBadHead'); return; }
  const byCode = {}; for (const u of memberIds()) { const c = String((S.members[u] || {}).code || '').trim(); if (c) byCode[c] = u; }
  const upd = {}, unknown = new Set(); let n = 0;
  for (const l of lines) {
    const c = l.split(',').map(s => s.trim()); const u = byCode[c[ix('code')]]; const mk = c[ix('month')];
    if (!u) { unknown.add(c[ix('code')]); continue; } if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    upd[u] = upd[u] || JSON.parse(JSON.stringify(((S.production[u] || {}).months) || {}));
    upd[u][mk] = { anp: num(c[ix('anp')]), collected: ix('collected') >= 0 ? num(c[ix('collected')]) : 0, cases: ix('cases') >= 0 ? num(c[ix('cases')]) : 0 }; n++;
  }
  for (const u in upd) await writeDoc('production/' + u, { months: upd[u] }, 'set');
  out.textContent = t('dashboard:importDone', { n, a: Object.keys(upd).length }) + (unknown.size ? ' ' + t('dashboard:importUnknown', { codes: [...unknown].join(', ') }) : '');
}
async function saveProf() {
  const p = S.draft.prof || S.members[S.me] || { name: S.googleName || '' }; if (!String(p.name || '').trim()) { S.errs.prof = t('val.name'); render(); return; }
  S.errs.prof = null;
  if (await writeDoc('members/' + S.me, { name: String(p.name).trim(), code: String(p.code || '').trim(), joinDate: p.joinDate || '' }, 'set')) { S.draft.prof = null; toast(t('msg.saved')); }
}
async function saveCfg() {
  const c = S.draft.cfg; if (!c) { toast(t('msg.saved')); return; }
  const body = { year: Math.round(num(c.year)), anp: num(c.anp), collected: num(c.collected), weights: c.weights.map(num), goalDeadline: c.goalDeadline, newAgentDays: Math.round(num(c.newAgentDays)), green: num(c.green), yellow: num(c.yellow) };
  if (body.year < 2026 || body.anp <= 0 || body.collected <= 0 || body.weights.some(w => w < 0) || !(body.yellow > 0 && body.yellow < body.green && body.green <= 1.5)) { S.errs.cfg = t('val.cfg'); render(); return; }
  S.errs.cfg = null;
  if (await writeDoc('config/group', body, 'set')) { S.draft.cfg = null; toast(t('msg.saved')); }
}

async function addEmail() {
  const v = String(S.draft.newEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { S.errs.email = t('access.bad'); render(); return; }
  S.errs.email = null; const emails = Array.from(new Set(((S.access && S.access.emails) || []).concat([v]))).sort();
  if (await writeDoc('config/access', { emails }, 'set')) { S.draft.newEmail = null; toast(t('access.added', { e: v })); }
}
async function rmEmail(v) {
  if (!(await confirmBox(t('access.rmAsk', { e: v })))) return;
  const emails = ((S.access && S.access.emails) || []).filter(x => x !== v);
  if (await writeDoc('config/access', { emails }, 'set')) toast(t('msg.saved'));
}
/* ---- Firebase adapter: the same small API the app already uses ---- */
function fbDb(fs) {
  const snap = s => ({ id: s.id, exists: s.exists, data: () => s.data(), metadata: s.metadata });
  const doc = p => { const r = fs.doc(p); return { id: r.id, path: p, get: async () => snap(await r.get()), set: d => r.set(d), update: d => r.set(d, { merge: true }), delete: () => r.delete(), onSnapshot: (n, e) => r.onSnapshot(s => n(snap(s)), e) }; };
  const collection = p => { const c = fs.collection(p); return { onSnapshot: (n, e) => c.onSnapshot(q => n({ docs: q.docs.map(snap), size: q.size, empty: q.empty, metadata: q.metadata }), e) }; };
  return { doc, collection };
}
const fileSaver = { save: async ({ filename, data }) => { const blob = data instanceof Blob ? data : new Blob([data]); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); return { status: 'saved' }; } };
async function signIn() {
  const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await firebase.auth().signInWithPopup(p); location.reload(); }
  catch (e) { if (e && /popup-blocked|operation-not-supported/.test(e.code || '')) { try { await firebase.auth().signInWithRedirect(p); } catch (x) { toast(t('login.failed'), 'bad'); } } else if (e && !/popup-closed|cancelled-popup/.test(e.code || '')) { console.error(e); toast(t('login.failed'), 'bad'); } }
}
function vGate(kind) {
  if (kind === 'login') {
    const reg = S.authMode === 'register', L = S.loginDraft || (S.loginDraft = { email: '', pw: '', pw2: '' });
    return `<div class="panel zone" style="max-width:560px"><h1>${esc(t('appTitle'))}</h1><p>${esc(t(reg ? 'login.regLead' : 'login.lead'))}</p>
    <form id="loginForm" novalidate>
      <label class="f">Gmail<input id="lgEmail" type="email" inputmode="email" autocomplete="email" placeholder="name@gmail.com" value="${esc(L.email)}"></label>
      <label class="f">${esc(t('login.pw'))}<span class="h">${esc(t('login.pwHelp'))}</span><input id="lgPw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" value="${esc(L.pw)}"></label>
      ${reg ? `<label class="f">${esc(t('login.pw2'))}<input id="lgPw2" type="password" autocomplete="new-password" value="${esc(L.pw2)}"></label>` : ''}
      ${S.loginErr ? `<div class="err" role="alert">${esc(S.loginErr)}</div>` : ''}${S.loginMsg ? `<div class="notice" style="margin-top:10px">${esc(S.loginMsg)}</div>` : ''}
      <div class="btns"><button type="submit" class="b">${esc(t(reg ? 'login.registerBtn' : 'login.loginBtn'))}</button></div>
    </form>
    <p>${reg ? `<button class="link" data-act="modeLogin">${esc(t('login.haveAccount'))}</button>` : `<button class="link" data-act="modeRegister">${esc(t('login.firstTime'))}</button> · <button class="link" data-act="forgotPw">${esc(t('login.forgot'))}</button>`}</p>
    <p class="small muted" style="margin-top:22px">${esc(t('login.gmNote'))} <button class="link" data-act="signIn">${esc(t('login.google'))}</button></p></div>`;
  }
  return `<div class="panel zone" style="max-width:560px"><h1>${esc(t('login.notAllowedTitle'))}</h1><p class="ugc">${esc(t('login.notAllowed', { e: S.email || '' }))}</p><div class="btns"><button class="b ghost" data-act="signOut">${esc(t('login.switch'))}</button></div></div>`;
}
function authErr(e) {
  const c = (e && e.code) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return t('login.e.wrong');
  if (/email-already-in-use/.test(c)) return t('login.e.exists');
  if (/weak-password/.test(c)) return t('login.e.weak');
  if (/invalid-email/.test(c)) return t('login.e.email');
  if (/too-many-requests/.test(c)) return t('login.e.many');
  if (/operation-not-allowed/.test(c)) return t('login.e.disabled');
  if (/network/.test(c)) return t('login.e.network');
  return t('login.failed');
}
async function emailAuth() {
  const L = S.loginDraft || {}, email = String(L.email || '').trim().toLowerCase(), pw = String(L.pw || '');
  S.loginMsg = null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { S.loginErr = t('login.e.email'); render(); return; }
  if (pw.length < 6) { S.loginErr = t('login.e.weak'); render(); return; }
  if (S.authMode === 'register' && pw !== String(L.pw2 || '')) { S.loginErr = t('login.e.mismatch'); render(); return; }
  S.loginErr = null; const btn = document.querySelector('#loginForm button[type=submit]'); if (btn) btn.disabled = true;
  try {
    if (S.authMode === 'register') await firebase.auth().createUserWithEmailAndPassword(email, pw);
    else await firebase.auth().signInWithEmailAndPassword(email, pw);
    location.reload();
  } catch (e) { console.error(e); S.loginErr = authErr(e); render(); }
}
async function forgotPw() {
  const email = String((S.loginDraft || {}).email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { S.loginErr = t('login.e.forgotEmail'); S.loginMsg = null; render(); return; }
  try { firebase.auth().languageCode = LANG === 'zh' ? 'zh-CN' : 'en'; await firebase.auth().sendPasswordResetEmail(email); S.loginErr = null; S.loginMsg = t('login.resetSent', { e: email }); }
  catch (e) { S.loginErr = authErr(e); S.loginMsg = null; }
  render();
}
document.addEventListener('submit', e => { if (e.target.id === 'loginForm') { e.preventDefault(); emailAuth(); } });
document.addEventListener('input', e => { const id = e.target.id; if (!S.loginDraft || !/^lg/.test(id)) return; S.loginDraft[{ lgEmail: 'email', lgPw: 'pw', lgPw2: 'pw2' }[id]] = e.target.value; });
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; schedule(); });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
/* ============ boot ============ */
(async () => {
  try { const l = localStorage.getItem('pcc.lang'); if (LANGS.includes(l)) LANG = l; else if (!/^zh/i.test(navigator.language || '')) LANG = 'en'; } catch (e) { }
  try { await loadLocales(); } catch (e) { $('#boot').textContent = 'Could not load language files · 无法载入语言文件'; return; }
  render();
  if (!window.firebase || !window.FIREBASE_CONFIG || !window.FIREBASE_CONFIG.apiKey) { $('#boot').textContent = 'Firebase not configured · 尚未设定 Firebase'; return; }
  firebase.initializeApp(window.FIREBASE_CONFIG);
  const GM = String(window.CBL_GM_EMAIL || '').toLowerCase();
  try { await firebase.auth().getRedirectResult(); } catch (e) { console.error(e); }
  const u = await new Promise(res => { const off = firebase.auth().onAuthStateChanged(x => { off(); res(x); }); });
  if (!u) { S.gate = 'login'; render(); return; }
  S.uid = u.uid; S.email = String(u.email || '').toLowerCase(); S.isGM = !!GM && S.email === GM && u.emailVerified; S.me = S.uid;
  S.db = fbDb(firebase.firestore()); S.dl = fileSaver; S.googleName = u.displayName || '';
  if (!S.isGM) { try { await firebase.firestore().doc('config/group').get(); } catch (e) { S.gate = 'denied'; render(); return; } }
  const slowT = setTimeout(() => { if (!S.loadedAt) { S.slow = true; render(); } }, 10000);
  subDoc('prefs/' + S.uid, d => { S.prefs = d; if (d && LANGS.includes(d.lang) && d.lang !== LANG) { LANG = d.lang; try { localStorage.setItem('pcc.lang', LANG); } catch (e) { } } clearTimeout(slowT); });
  subDoc('config/group', d => { S.group = d; });
  subDoc('config/progress', d => { S.progress = d; });
  subDoc('config/roles', d => { S.roles = (d && d.roles) || {}; S.ownerId = (d && d.owner) || S.ownerId; });
  if (S.isGM) {
    S.ownerId = S.uid;
    subDoc('config/access', d => { S.access = d; });
    ['members', 'goals', 'feedback', 'activity', 'reports', 'production', 'coaching', 'rank'].forEach(subCol);
  } else {
    subDoc('members/' + S.uid, d => { S.members = d ? { [S.uid]: d } : {}; });
    for (const n of ['goals', 'feedback', 'activity', 'reports', 'production', 'coaching', 'rank']) subDoc(`${n}/${S.uid}`, d => { S[n] = d ? { [S.uid]: d } : {}; });
  }
  route();
})();
}
