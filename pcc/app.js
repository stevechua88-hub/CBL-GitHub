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
const today = () => { const d = (typeof S !== 'undefined' && S.demo) ? new Date(2027, 4, 14) : new Date(); d.setHours(0, 0, 0, 0); return d; };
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
const HEAD_EMAIL = String(window.CBL_GM_EMAIL || '').toLowerCase();
const S = {
  db: null, dl: null, uid: null, email: '', role: 'none', group: '', unit: '', googleName: '',
  groups: {}, roster: {}, members: {}, goals: {}, activity: {}, reports: {}, production: {}, coaching: {}, feedback: {}, goalReq: {}, rank: {},
  dhg: null, cfg: null, notify: null, myRoster: null,
  view: 'home', sel: null, teamGroup: '', draft: {}, errs: {}, gate: null, slow: false, loadedAt: 0,
  rankDim: 'anp', rankPer: 'ytd'
};
const DEF_CFG = { year: 2027, goalDeadline: '2027-01-15', newAgentDays: 14, green: 0.9, yellow: 0.7 };
const CFG = () => Object.assign({}, DEF_CFG, S.cfg || {});
const YR = () => CFG().year;
const isMgr = () => ['head', 'gm', 'um'].includes(S.role);
const canProd = () => ['head', 'gm', 'assistant'].includes(S.role);
const groupName = g => (S.groups[g] && S.groups[g].name) || g || '—';
function groupTarget(g) { const x = S.groups[g] || {}; const w = Array.isArray(x.weights) && x.weights.length === 12 ? x.weights : Array(12).fill(1); return { anp: num(x.anp), collected: num(x.collected), weights: w }; }
const stamp = () => ({ group: S.group, unit: S.unit });
const stampFor = u => { const m = S.members[u] || {}; return { group: m.group || '', unit: m.unit || '' }; };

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
  if (timeProgress() === 0) return 0;
  const rep = ((S.reports[uid] || {}).weekly) || {}; const mem = S.members[uid] || {};
  const join = mem.joinDate ? parseD(mem.joinDate) : null; let miss = 0;
  let ws = addDays(weekStart(today()), -7);
  for (let i = 0; i < n; i++, ws = addDays(ws, -7)) {
    if (addDays(ws, 6).getFullYear() < YR()) continue;
    if (join && addDays(ws, 6) < join) continue;
    if (!rep[isoWeek(ws)]) miss++;
  }
  return miss;
}
function alertOf(uid) {
  const g = goalOf(uid), tp = timeProgress(), cfg = CFG();
  if (!hasGoal(g) || tp === 0 || !num(g.anp)) return { lv: 'na', ratio: null };
  const ach = ytd(uid).anp / num(g.anp), ratio = ach / tp;
  let lv = ratio >= cfg.green ? 'good' : ratio >= cfg.yellow ? 'warn' : 'bad';
  if (missedWeeks(uid, 2) >= 2) lv = 'bad';
  const now = today(); if (now.getFullYear() === YR() && now.getDate() > 20 && monthActual(uid, monthKey(YR(), now.getMonth())).anp === 0) lv = 'bad';
  return { lv, ratio, ach };
}
function goalDeadline(uid) {
  const cfg = CFG(), mem = S.members[uid] || {}; let dl = cfg.goalDeadline;
  if (mem.joinDate) { const j = ymd(addDays(parseD(mem.joinDate), num(cfg.newAgentDays) || 14)); if (j > dl) dl = j; }
  return dl;
}
function calcWeekly(g) {
  const anp = num(g.anp), avg = num(g.avgCase), p2c = num(g.presToClose) / 100, a2p = num(g.apptToPres) / 100;
  const close = anp && avg ? Math.ceil(anp / avg / 52) : (num(g.cases) ? Math.ceil(num(g.cases) / 52) : 0);
  const pres = close && p2c ? Math.ceil(close / p2c) : 0;
  const appt = pres && a2p ? Math.ceil(pres / a2p) : 0;
  const rec = num(g.recruits) ? Math.ceil(num(g.recruits) * 10 / 52) : 0;
  return { close, pres, appt, rec };
}
function weeklyTarget(g) { if (!g) return null; const w = g.weekly || {}, c = calcWeekly(g); return { appt: num(w.appt) || c.appt, pres: num(w.pres) || c.pres, close: num(w.close) || c.close, rec: num(w.rec) || c.rec }; }
function weekTotals(uid, ws) {
  const days = ((S.activity[uid] || {}).days) || {}; const tot = { rec: 0, appt: 0, pres: 0, close: 0, anp: 0 };
  for (let i = 0; i < 7; i++) { const r = days[ymd(addDays(ws, i))]; if (r) for (const k in tot) tot[k] += num(r[k]); }
  return tot;
}
const roleOfUid = u => { const m = S.members[u] || {}; const r = m.email && S.roster[m.email]; return (r && r.role) || m.role || 'partner'; };
const nameOf = uid => (S.members[uid] && S.members[uid].name) || (S.members[uid] && S.members[uid].email) || t('noName');
/* people the viewer manages (never assistants); head can filter by group */
function teamIds(group) {
  return Object.keys(S.members).filter(u => roleOfUid(u) !== 'assistant' && (!group || (S.members[u] || {}).group === group));
}
function groupStats(g) {
  const ids = teamIds(g); let anp = 0, col = 0, selfAnp = 0, selfCol = 0, sub = 0;
  for (const u of Object.keys(S.production)) if (!g || (S.production[u] || {}).group === g) { const y = ytd(u); anp += y.anp; col += y.col; }
  for (const u of ids) { const gg = goalOf(u); if (hasGoal(gg)) { sub++; selfAnp += num(gg.anp); selfCol += num(gg.collected); } }
  return { ids, anp, col, selfAnp, selfCol, sub };
}

/* ============ reminders (computed, never stored, in the viewer's language) ============ */
function myReminders() {
  const out = [], me = S.uid; if (!me || S.role === 'assistant') return out;
  const g = goalOf(me), now = today(), y = YR(), req = S.goalReq[me];
  if (!S.members[me] || !S.members[me].name) out.push({ lv: 'warn', title: t('notifications:profile.title'), body: t('notifications:profile.body'), go: 'account' });
  if (!hasGoal(g)) { const dl = goalDeadline(me), late = ymd(now) > dl; out.push({ lv: late ? 'bad' : 'warn', title: t('notifications:goal.title', { y }), body: t(late ? 'notifications:goal.late' : 'notifications:goal.body', { y, date: fmtDate(dl) }), go: 'goals' }); }
  if (req && req.state === 'rejected' && !req.seen) out.push({ lv: 'warn', title: t('notifications:req.rejectedTitle'), body: req.note || t('notifications:req.rejectedBody'), go: 'goals', ugc: !!req.note });
  const fb = S.feedback[me];
  if (fb && (fb.items || []).some(i => i.at > (fb.lastReadAt || ''))) out.push({ lv: 'info', title: t('notifications:feedback.title'), body: t('notifications:feedback.body'), go: 'goals' });
  if (!(((S.activity[me] || {}).days) || {})[ymd(now)]) out.push({ lv: 'info', title: t('notifications:activity.title'), body: t('notifications:activity.body'), go: 'activity' });
  if (now.getFullYear() >= y) {
    const rep = S.reports[me] || {}, lastWs = addDays(weekStart(now), -7);
    if (addDays(lastWs, 6).getFullYear() >= y && !(rep.weekly || {})[isoWeek(lastWs)]) out.push({ lv: 'bad', title: t('notifications:weekly.overdueTitle'), body: t('notifications:weekly.overdueBody'), go: 'reports' });
    const dow = now.getDay(); if ((dow === 6 || dow === 0) && !(rep.weekly || {})[isoWeek(now)]) out.push({ lv: 'warn', title: t('notifications:weekly.dueTitle'), body: t('notifications:weekly.dueBody'), go: 'reports' });
    const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    if (pm.getFullYear() === y && !(rep.monthly || {})[monthKey(y, pm.getMonth())]) { const late = now.getDate() > 3; out.push({ lv: late ? 'bad' : 'warn', title: t(late ? 'notifications:monthly.overdueTitle' : 'notifications:monthly.dueTitle'), body: t(late ? 'notifications:monthly.overdueBody' : 'notifications:monthly.dueBody', { month: monthName(pm.getMonth()) }), go: 'reports' }); }
  }
  for (const a of ((S.coaching[me] || {}).actions || [])) {
    if (a.done || !a.due) continue;
    if (a.due < ymd(now)) out.push({ lv: 'bad', title: t('notifications:action.overdueTitle'), body: t('notifications:action.body', { text: a.text, date: fmtDate(a.due) }), go: 'goals', ugc: true });
    else if (a.due <= ymd(addDays(now, 1))) out.push({ lv: 'warn', title: t('notifications:action.dueTitle'), body: t('notifications:action.body', { text: a.text, date: fmtDate(a.due) }), go: 'goals', ugc: true });
  }
  if (S.role === 'gm' && S.groups[S.group] && !groupTarget(S.group).anp) out.push({ lv: 'bad', title: t('notifications:gt.gmTitle', { y }), body: t('notifications:gt.gmBody'), go: 'account' });
  if (S.role === 'head') { const ms = Object.keys(S.groups).filter(g => g !== S.group && !groupTarget(g).anp); if (ms.length) out.push({ lv: 'warn', title: t('notifications:gt.headTitle'), body: t('notifications:gt.headBody', { names: ms.map(groupName).join('、') }), go: 'home' }); }
  if (isMgr()) {
    const scope = S.role === 'head' ? '' : (S.role === 'gm' ? S.group : null);
    const ids = teamIds(scope).filter(u => u !== me);
    const pend = ids.filter(u => (S.goalReq[u] || {}).state === 'pending');
    if (pend.length && S.role !== 'um') out.push({ lv: 'bad', title: t('notifications:req.pendingTitle'), body: t('notifications:req.pendingBody', { n: pend.length }), go: 'team' });
    const notSub = ids.filter(u => !hasGoal(goalOf(u)));
    if (notSub.length) out.push({ lv: 'warn', title: t('notifications:gm.notSubmittedTitle'), body: t('notifications:gm.notSubmittedBody', { n: notSub.length }), go: 'team' });
    const red = ids.filter(u => alertOf(u).lv === 'bad');
    if (red.length) out.push({ lv: 'bad', title: t('notifications:gm.redTitle'), body: t('notifications:gm.redBody', { n: red.length }), go: 'team' });
  }
  return out;
}

/* ============ db plumbing ============ */
const chains = {};
function queue(path, fn) { const p = (chains[path] || Promise.resolve()).then(fn, fn); chains[path] = p.catch(() => { }); return p; }
async function writeDoc(path, data, mode = 'merge', quiet) {
  if (!S.db) { toast(t('err.noDb'), 'bad'); return false; }
  try {
    await queue(path, async () => { const ref = S.db.doc(path); if (mode === 'set') return ref.set(data); return ref.update(data); });
    return true;
  } catch (e) {
    console.error(path, e);
    if (!quiet) toast(e && e.code === 'quota_exceeded' ? t('err.quota') : e && /permission/.test(e.code || '') ? t('err.denied') : t('err.save'), 'bad');
    return false;
  }
}
let renderPending = false;
const editing = () => { const a = document.activeElement; return a && $('#main').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
function schedule() { if (editing()) { renderPending = true; return; } requestAnimationFrame(render); }
document.addEventListener('focusout', e => { const el = e.target; if (el && el.dataset && 'money' in el.dataset && clean(el.value) !== '') { const f = moneyIn(el.value); if (f !== el.value) { el.value = f; el.dispatchEvent(new Event('input', { bubbles: true })); } } });
document.addEventListener('focusout', () => { if (renderPending) setTimeout(() => { if (!editing() && renderPending) { renderPending = false; render(); } }, 150); });
function onErr(e) { console.error(e); schedule(); }
function subQuery(name, q) {
  q.onSnapshot(snap => { const m = {}; snap.docs.forEach(d => { if (d.exists) m[d.id] = d.data(); }); S[name] = m; S.loadedAt = Date.now(); afterData(); }, onErr);
}
function subDoc(path, cb) { S.db.doc(path).onSnapshot(d => { cb(d.exists ? d.data() : null); S.loadedAt = Date.now(); afterData(); }, onErr); }
function afterData() { S.slow = false; schedule(); scheduleSync(); }

/* ============ background upkeep (only writes when something changed) ============ */
let syncT = null; const once = {};
function scheduleSync() { clearTimeout(syncT); syncT = setTimeout(sync, 2500); }
async function sync() {
  if (!S.db || !S.uid) return;
  const me = S.uid;
  // 1. my own docs carry my current group/unit so the right GM/UM can see them
  if (S.role !== 'none') {
    const m = S.members[me];
    if (m && (m.group !== S.group || m.unit !== S.unit || m.email !== S.email || m.role !== S.role)) await writeDoc('members/' + me, Object.assign({}, stamp(), { email: S.email, role: S.role }), 'merge', true);
    for (const c of ['goals', 'activity', 'reports']) { const d = S[c][me]; if (d && (d.group !== S.group || d.unit !== S.unit)) await writeDoc(`${c}/${me}`, stamp(), 'merge', true); }
    const req = S.goalReq[me];
    if (req && req.state === 'approved' && !req.applied && !once.apply) { once.apply = true; await applyApproved(req); }
  }
  // 2. head: first-run setup and migration from the single-group version
  if (S.role === 'head' && !once.setup) {
    once.setup = true;
    if (!Object.keys(S.groups).length) {
      const old = S.oldGroup || {};
      await writeDoc('groups/cbl', { name: 'CBL Group', anp: num(old.anp) || 1000000, collected: num(old.collected) || 750000, weights: old.weights || Array(12).fill(1) }, 'set', true);
      await writeDoc('groups/eric', { name: 'Eric Goh 组', anp: 0, collected: 0, weights: Array(12).fill(1) }, 'set', true);
      await writeDoc('groups/onghui', { name: 'Onghui Huang 组', anp: 0, collected: 0, weights: Array(12).fill(1) }, 'set', true);
    }
    for (const e of ((S.oldAccess && S.oldAccess.emails) || [])) if (!S.roster[e]) await writeDoc('roster/' + e, { email: e, role: 'partner', group: 'cbl', unit: '' }, 'set', true);
    if (!S.roster[S.email]) await writeDoc('roster/' + S.email, { email: S.email, role: 'head', group: 'cbl', unit: '' }, 'set', true);
  }
  // 3. head: give manager-written docs the owner's group/unit
  if (S.role === 'head') for (const c of ['production', 'feedback', 'coaching', 'goalReq']) for (const u in S[c]) {
    const d = S[c][u], s = stampFor(u); if (s.group && (d.group !== s.group || d.unit !== s.unit)) await writeDoc(`${c}/${u}`, s, 'merge', true);
  }
  // 4. totals: DHG (head, assistant) and per-group (head, assistant, own group for GM)
  if (['head', 'assistant'].includes(S.role)) {
    let anp = 0, col = 0, tgtA = 0, tgtC = 0;
    for (const u in S.production) { const y = ytd(u); anp += y.anp; col += y.col; }
    for (const g in S.groups) { tgtA += num(S.groups[g].anp); tgtC += num(S.groups[g].collected); }
    const d = S.dhg || {}, want = { year: YR(), anp: Math.round(anp * 100) / 100, collected: Math.round(col * 100) / 100, targetAnp: tgtA, targetCollected: tgtC };
    if (Object.keys(want).some(k => d[k] !== want[k])) await writeDoc('dhg/total', Object.assign({ at: ymd(today()) }, want), 'set', true);
  }
  const gs = S.role === 'gm' ? [S.group] : ['head', 'assistant'].includes(S.role) ? Object.keys(S.groups) : [];
  for (const g of gs) {
    if (!S.groups[g]) continue;
    const st = groupStats(g), cur = S.groups[g].actual || {}, want = { anp: Math.round(st.anp * 100) / 100, collected: Math.round(st.col * 100) / 100 };
    if (cur.anp !== want.anp || cur.collected !== want.collected) await writeDoc('groups/' + g, { actual: Object.assign({ at: ymd(today()) }, want) }, 'merge', true);
  }
  // 5. each partner's own rank inside their group (head: all groups, GM: own)
  if (['head', 'gm'].includes(S.role)) for (const g of (S.role === 'head' ? Object.keys(S.groups) : [S.group])) {
    const ids = teamIds(g); const byAnp = ids.slice().sort((a, b) => ytd(b).anp - ytd(a).anp);
    const wg = ids.filter(u => hasGoal(goalOf(u)) && num(goalOf(u).anp)), ach = u => ytd(u).anp / num(goalOf(u).anp), byAch = wg.slice().sort((a, b) => ach(b) - ach(a));
    for (const u of ids) {
      const want = { anp: { rank: byAnp.indexOf(u) + 1, of: byAnp.length }, ach: wg.includes(u) ? { rank: byAch.indexOf(u) + 1, of: byAch.length } : null };
      const cur = S.rank[u] || {};
      if (JSON.stringify({ a: cur.anp || null, b: cur.ach || null }) !== JSON.stringify({ a: want.anp, b: want.ach })) await writeDoc('rank/' + u, Object.assign({ at: ymd(today()) }, stampFor(u), want), 'set', true);
    }
  }
}

/* ============ email alerts through the GM's Google Apps Script (optional) ============ */
async function notifyScript(payload) {
  if (S.demo) return;
  try {
    const d = await S.db.doc('config/notify').get(); const url = d.exists && d.data().url;
    if (url && /^https:\/\/script\.google\.com\//.test(url)) await fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(Object.assign({ at: new Date().toISOString() }, payload)) });
  } catch (e) { console.warn(e); }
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
function VIEWS() {
  if (S.gate) return [];
  if (S.role === 'assistant') return ['import', 'account'];
  return ['home', 'goals', 'activity', 'reports'].concat(isMgr() ? ['team'] : [], ['account']);
}
function renderChrome() {
  document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en';
  document.title = t('appTitle'); $('#brandSub').textContent = t('appTitle');
  document.querySelectorAll('.lang button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === LANG)));
  $('#who').textContent = S.uid && !S.gate ? `${(S.members[S.uid] || {}).name || S.email} · ${t('roles.' + S.role)}${S.group && S.role !== 'assistant' ? ' · ' + groupName(S.group) : ''}` : '';
  const rem = myReminders().filter(r => r.lv === 'bad' || r.lv === 'warn').length;
  $('#tabs').innerHTML = VIEWS().map(v => `<a href="#${v}" ${S.view === v ? 'aria-current="page"' : ''}>${esc(t('nav.' + v))}${v === 'home' && rem ? `<span class="dot">${rem}</span>` : ''}</a>`).join('');
}
function gauge(actual, target, tp) {
  const w = target ? Math.min(100, actual / target * 100) : 0;
  return `<div class="gauge" role="img" aria-label="${esc(pct(target ? actual / target : 0))}"><i style="width:${w.toFixed(1)}%"></i>${tp > 0 && tp < 1 ? `<b style="left:${(tp * 100).toFixed(1)}%" title="${esc(t('timeProgress'))}"></b>` : ''}</div>`;
}
const pill = lv => `<span class="pill ${lv}">${esc(t('alert.' + lv))}</span>`;
function remList(items, max) {
  if (!items.length) return `<div class="empty">${esc(t('dashboard:noReminders'))}</div>`;
  return `<ul class="list">${items.slice(0, max || 99).map(r => `<li><span class="ic ${r.lv}"></span><div style="flex:1"><strong>${esc(r.title)}</strong><div class="small ${r.ugc ? 'ugc' : ''}">${esc(r.body)}</div></div><a class="b ghost sm" href="#${r.go}">${esc(t('open'))}</a></li>`).join('')}</ul>`;
}
function kpi(label, val, sub, big) { return `<div class="kpi"><div class="lbl">${esc(label)}</div><div class="big num" ${big ? '' : 'style="font-size:24px"'}>${val}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>`; }

/* ============ HOME ============ */
function vHome() {
  const me = S.uid, tp = timeProgress(); const nm = (S.members[me] || {}).name; let h = `<h1>${esc(nm ? t('dashboard:hello', { name: nm }) : t('nav.home'))}</h1><p class="lead">${esc(tp === 0 ? t('dashboard:beforeYear', { y: YR() }) : t('dashboard:timeLine', { p: pct(tp) }))}</p>`;
  const rem = myReminders();
  h += `<div class="panel">${remList(rem, 6)}</div>`;
  // managers: DHG total + group cards first
  if (S.role === 'head' || S.role === 'gm') {
    const d = S.dhg;
    h += `<h2>${esc(t('dashboard:dhgTotal'))}</h2><div class="panel zone">`;
    {
      const sumAct = k => Object.keys(S.groups).reduce((a, g) => a + num((S.groups[g].actual || {})[k]), 0);
      const anp = S.role === 'head' ? groupStats('').anp : (d && d.year === YR() ? num(d.anp) : sumAct('anp')), col = S.role === 'head' ? groupStats('').col : (d && d.year === YR() ? num(d.collected) : sumAct('collected'));
      const ta = Object.keys(S.groups).reduce((a, g) => a + groupTarget(g).anp, 0);
      const tc = Object.keys(S.groups).reduce((a, g) => a + groupTarget(g).collected, 0);
      h += `<div class="grid"><div>${kpi('ANP', rm(anp), ta ? t('dashboard:ofTarget', { t: rm(ta), p: pct(anp / ta) }) : t('dashboard:noTarget'), true)}${gauge(anp, ta, tp)}</div><div>${kpi(t('kpi.collected'), rm(col), tc ? t('dashboard:ofTarget', { t: rm(tc), p: pct(col / tc) }) : t('dashboard:noTarget'))}${gauge(col, tc, tp)}</div></div>`;
      h += dhgBreakdown();
      if (S.role === 'gm' && d && d.at) h += `<p class="small muted">${esc(t('dashboard:updated', { d: fmtDate(d.at) }))}</p>`;
    }
    h += `</div>`;
    const gl = S.role === 'head' ? Object.keys(S.groups) : [S.group];
    h += `<h2>${esc(S.role === 'head' ? t('dashboard:groupsTitle') : t('dashboard:myGroup'))}</h2>`;
    h += gl.map(g => groupCard(g, tp)).join('');
  }
  if (S.role === 'um') {
    const st = groupStats(null);
    h += `<h2>${esc(t('dashboard:myUnit'))}</h2><div class="panel zone"><div class="grid">${kpi('ANP', rm(st.anp), t('dashboard:submittedN', { n: st.sub, all: st.ids.length }))}${kpi(t('goals:selfSetTotal'), rm(st.selfAnp), '')}</div></div>`;
  }
  // everyone who sells: own progress
  const g = goalOf(me), y = ytd(me), al = alertOf(me);
  h += `<h2>${esc(isMgr() ? t('dashboard:myOwn') : t('dashboard:myProgress'))}</h2>`;
  if (!hasGoal(g)) h += `<div class="panel zone"><h3>${esc(t('dashboard:setGoalTitle', { y: YR() }))}</h3><p>${esc(t('dashboard:setGoalBody', { date: fmtDate(goalDeadline(me)) }))}</p><a class="b" href="#goals">${esc(t('goals:setMyGoals'))}</a></div>`;
  else {
    const ga = num(g.anp), gc = num(g.collected), r = S.rank[me];
    h += `<div class="panel zone"><div class="grid"><div>${kpi(t('dashboard:myAnp'), rm(y.anp), t('dashboard:ofTarget', { t: rm(ga), p: pct(ga ? y.anp / ga : 0) }), true)}${gauge(y.anp, ga, tp)}<div style="margin-top:6px">${pill(al.lv)}</div></div>
      <div>${kpi(t('kpi.collected'), rm(y.col), t('dashboard:ofTarget', { t: rm(gc), p: pct(gc ? y.col / gc : 0) }))}${gauge(y.col, gc, tp)}</div>
      <div>${kpi(t('nav.ranking'), r && r.anp ? `${r.anp.rank} / ${r.anp.of}` : '—', r && r.ach ? t('dashboard:myRankAch', { r: r.ach.rank, of: r.ach.of }) : t('dashboard:rankLater'))}</div></div></div>`;
  }
  if (!isMgr() && S.groups[S.group]) {
    const tg = groupTarget(S.group), a = (S.groups[S.group].actual || {});
    h += `<h2>${esc(t('dashboard:groupProgress'))}</h2><div class="panel">${kpi(groupName(S.group), rm(a.anp), tg.anp ? t('dashboard:ofTarget', { t: rm(tg.anp), p: pct(num(a.anp) / tg.anp) }) : t('dashboard:noTarget'))}${gauge(num(a.anp), tg.anp, tp)}</div>`;
  }
  return h;
}
function groupGM(g) { return Object.keys(S.roster || {}).find(e => (S.roster[e] || {}).role === 'gm' && S.roster[e].group === g); }
function dhgBreakdown() {
  const gl = Object.keys(S.groups); if (!gl.length) return '';
  const missing = gl.filter(g => !groupTarget(g).anp).length;
  return `<div class="small" style="margin-top:10px"><strong>${esc(t('dashboard:dhgFormula'))}</strong><ul class="list" style="margin-top:4px">${gl.map(g => { const tg = groupTarget(g); return `<li style="padding:6px 0;display:block"><div><strong>${esc(groupName(g))}</strong></div><span class="num">${tg.anp ? 'ANP ' + rm(tg.anp) + ' · ' + esc(t('kpi.collected')) + ' ' + rm(tg.collected) : `<span class="pill warn">${esc(t('dashboard:gmNotSet'))}</span>`}</span></li>`; }).join('')}</ul>${missing ? `<p class="muted">${esc(t('dashboard:dhgPartial', { n: missing }))}</p>` : ''}</div>`;
}
function groupCard(g, tp) {
  const st = groupStats(g), tg = groupTarget(g), gap = tg.anp - st.selfAnp;
  const pend = st.ids.filter(u => (S.goalReq[u] || {}).state === 'pending').length, red = st.ids.filter(u => alertOf(u).lv === 'bad').length;
  return `<div class="panel" style="margin-bottom:12px"><h3>${esc(groupName(g))}</h3><div class="grid">
    <div>${kpi('ANP', rm(st.anp), tg.anp ? t('dashboard:ofTarget', { t: rm(tg.anp), p: pct(st.anp / tg.anp) }) : t('dashboard:noTarget'))}${gauge(st.anp, tg.anp, tp)}</div>
    ${kpi(t('goals:selfSetTotal'), rm(st.selfAnp), tg.anp ? (gap > 0 ? t('dashboard:gapShort', { g: rm(gap) }) : t('dashboard:gapCovered')) : '')}
    ${kpi(t('dashboard:submitted'), `${st.sub} / ${st.ids.length}`, (pend ? t('dashboard:pendingN', { n: pend }) + ' · ' : '') + (red ? t('dashboard:redN', { n: red }) : ''))}</div>
    <div class="btns"><button class="b ghost sm" data-teamgo="${esc(g)}">${esc(t('dashboard:openTeam'))}</button></div></div>`;
}

/* ============ GOALS (partner sets own; after confirmation changes need GM approval) ============ */
function goalDraft() {
  if (!S.draft.goal) { const g = goalOf(S.uid) || {}; S.draft.goal = JSON.parse(JSON.stringify({ anp: g.anp || '', collected: g.collected || '', cases: g.cases || '', recruits: g.recruits == null ? '' : g.recruits, why: g.why || '', monthly: g.monthly || Array(12).fill(''), avgCase: g.avgCase || '', presToClose: g.presToClose || '', apptToPres: g.apptToPres || '', weekly: g.weekly || {}, reason: '' })); }
  return S.draft.goal;
}
const kmap = k => ({ appt: 'appointment', pres: 'presentation', close: 'closing', rec: 'recruitment' }[k]);
function fld(k, label, v, err, hint) { const m = hint === 'RM'; return `<label class="f">${esc(label)}${hint ? `<span class="h">${esc(hint)}</span>` : ''}<input inputmode="decimal" data-k="${k}" ${m ? 'data-money' : ''} value="${esc(m ? (v === '' ? '' : liveFmt(v)) : v)}" aria-invalid="${err ? 'true' : 'false'}">${err ? `<div class="err">${esc(err)}</div>` : ''}</label>`; }
function prevYear(uid) { const m = (S.production[uid] || {}).months || {}; const y = String(YR() - 1); let anp = 0, col = 0, cases = 0, any = false; for (const k in m) if (k.startsWith(y)) { any = true; anp += num(m[k].anp); col += num(m[k].collected); cases += num(m[k].cases); } return any ? { anp, col, cases } : null; }
function vGoals() {
  const me = S.uid, g = goalOf(me), d = goalDraft(), e = S.errs, y = YR(), last = prevYear(me), st = (g && g.status) || 'none', req = S.goalReq[me] || null;
  const calc = calcWeekly(d), msum = d.monthly.reduce((a, b) => a + num(b), 0), locked = st === 'confirmed', pending = req && req.state === 'pending';
  let h = `<h1>${esc(t('goals:title', { y }))}</h1><p class="lead">${esc(t('goals:lead'))}</p>
  <p class="status">${esc(t('goals:statusLbl'))} <span class="pill ${st === 'confirmed' ? 'good' : st === 'submitted' ? 'warn' : 'na'}">${esc(t('status.' + st))}</span> · ${esc(t('goals:deadline', { date: fmtDate(goalDeadline(me)) }))}</p>`;
  if (pending) h += `<div class="notice">${esc(t('goals:reqPending', { d: fmtDate((req.at || '').slice(0, 10)) }))} <button class="link" data-act="cancelReq">${esc(t('goals:reqCancel'))}</button></div>`;
  else if (req && req.state === 'rejected') h += `<div class="notice">${esc(t('goals:reqRejected'))}${req.note ? `<div class="ugc"><b>${esc(t('goals:gmNote'))}</b> ${esc(req.note)}</div>` : ''}</div>`;
  else if (locked) h += `<div class="notice">${esc(t('goals:lockedNote'))}</div>`;
  const fb = S.feedback[me];
  if (fb && (fb.items || []).length) h += `<div class="panel zone"><h3>${esc(t('goals:feedbackTitle'))}</h3><ul class="list">${fb.items.slice().reverse().map(i => `<li><div><div class="small muted">${esc(fmtDate((i.at || '').slice(0, 10)))}${i.by ? ' · ' + esc(i.by) : ''}</div><div class="ugc">${esc(i.text)}</div></div></li>`).join('')}</ul></div>`;
  h += `<form id="goalForm" novalidate>
  <h2>1 · ${esc(t('goals:annualGoal'))}</h2>
  <div class="notice">${esc(t('goals:refLine', { y: y - 1, anp: last ? rm(last.anp) : '—', col: last ? rm(last.col) : '—', cases: last ? last.cases : '—' }))}</div>
  <div class="row">${fld('anp', t('goals:f.anp'), d.anp, e.anp, 'RM')}${fld('collected', t('goals:f.collected'), d.collected, e.collected, 'RM')}${fld('cases', t('kpi.caseCount'), d.cases, e.cases)}${fld('recruits', t('goals:f.recruits'), d.recruits, e.recruits, t('optional'))}</div>
  <label class="f">${esc(t('goals:f.why'))}<textarea data-k="why">${esc(d.why)}</textarea></label>
  <h2>2 · ${esc(t('goals:monthlyGoal'))}</h2><p class="small muted">${esc(t('goals:monthlyHelp'))}</p>
  <div class="months">${d.monthly.map((v, i) => `<label class="f">${esc(monthName(i))}<input inputmode="decimal" data-m="${i}" data-money value="${esc(v === '' ? '' : liveFmt(v))}" placeholder="${d.anp ? esc(money(num(d.anp) / 12)) : ''}"></label>`).join('')}</div>
  <div class="btns"><button type="button" class="b ghost" data-act="splitMonths">${esc(t('goals:splitEven'))}</button></div>
  ${msum && num(d.anp) && Math.round(msum) !== Math.round(num(d.anp)) ? `<p class="err">${esc(t('goals:monthlyMismatch', { s: rm(msum), a: rm(d.anp) }))}</p>` : ''}
  <h2>3 · ${esc(t('goals:weeklyGoal'))}</h2><p class="small muted">${esc(t('goals:weeklyHelp'))}</p>
  <div class="row">${fld('avgCase', t('goals:f.avgCase'), d.avgCase, e.avgCase, 'RM')}${fld('presToClose', t('goals:f.presToClose'), d.presToClose, e.presToClose, '%')}${fld('apptToPres', t('goals:f.apptToPres'), d.apptToPres, e.apptToPres, '%')}</div>
  <div class="row">${['appt', 'pres', 'close', 'rec'].map(k => `<label class="f">${esc(t('goals:perWeek', { k: t('kpi.' + kmap(k)) }))}<span class="h" data-calc="${k}">${esc(t('goals:calc', { n: calc[k] || '—' }))}</span><input inputmode="numeric" data-w="${k}" value="${esc(d.weekly[k] || '')}" placeholder="${calc[k] || ''}"></label>`).join('')}</div>
  ${st !== 'none' && st !== 'draft' ? `<label class="f">${esc(t('goals:f.reason'))}<span class="h">${esc(t(locked ? 'goals:reasonHelpLocked' : 'goals:reasonHelp'))}</span><textarea data-k="reason">${esc(d.reason)}</textarea></label>${e.reason ? `<div class="err">${esc(e.reason)}</div>` : ''}` : ''}
  <div class="btns">
    ${st === 'none' || st === 'draft' ? `<button type="button" class="b ghost" data-act="saveDraft">${esc(t('goals:saveDraft'))}</button>` : ''}
    ${locked ? `<button type="button" class="b" data-act="requestChange" ${pending ? 'disabled' : ''}>${esc(t('goals:requestChange'))}</button>` : `<button type="button" class="b" data-act="submitGoal">${esc(st === 'submitted' ? t('goals:resubmit') : t('goals:submit'))}</button>`}
    ${st === 'submitted' ? `<button type="button" class="b ghost" data-act="confirmGoal">${esc(t('goals:confirmFinal'))}</button>` : ''}
  </div></form>`;
  if (g && (g.history || []).length) h += `<h2>${esc(t('goals:history'))}</h2><div class="scroll"><table class="stack"><thead><tr><th>${esc(t('date'))}</th><th class="n">ANP</th><th class="n">${esc(t('kpi.collected'))}</th><th>${esc(t('goals:f.reason'))}</th></tr></thead><tbody>${g.history.slice().reverse().map(r => `<tr><td>${esc(fmtDate(r.at))}${r.approvedBy ? `<div class="small muted">${esc(t('goals:approvedBy', { n: r.approvedBy }))}</div>` : ''}</td><td class="n">${rm(r.from.anp)} → ${rm(r.to.anp)}</td><td class="n">${rm(r.from.collected)} → ${rm(r.to.collected)}</td><td class="ugc">${esc(r.reason)}</td></tr>`).join('')}</tbody></table></div>`;
  return h;
}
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
function goalBody(d) {
  return { year: YR(), anp: num(d.anp), collected: num(d.collected), cases: num(d.cases), recruits: clean(d.recruits) === '' ? null : num(d.recruits), why: String(d.why || ''), monthly: d.monthly.map(v => (clean(v) === '' ? '' : num(v))), avgCase: clean(d.avgCase) === '' ? '' : num(d.avgCase), presToClose: clean(d.presToClose) === '' ? '' : num(d.presToClose), apptToPres: clean(d.apptToPres) === '' ? '' : num(d.apptToPres), weekly: Object.fromEntries(Object.entries(d.weekly).filter(([, v]) => v !== '').map(([k, v]) => [k, num(v)])) };
}
async function saveGoal(mode) {
  const me = S.uid, g = goalOf(me), d = goalDraft(), st = (g && g.status) || 'none';
  const changed = g && (num(g.anp) !== num(d.anp) || num(g.collected) !== num(d.collected) || num(g.cases) !== num(d.cases));
  S.errs = mode === 'draft' ? {} : validateGoal(d, st === 'submitted' && changed && mode === 'submit');
  if (Object.keys(S.errs).length) { toast(t('val.fix'), 'bad'); render(); return; }
  if (mode === 'confirm' && !(await confirmBox(t('goals:confirmAsk')))) return;
  const body = Object.assign({}, g || {}, goalBody(d), stamp(), { updatedAt: new Date().toISOString() });
  body.status = mode === 'draft' ? 'draft' : mode === 'confirm' ? 'confirmed' : 'submitted';
  if (mode !== 'draft' && st !== 'submitted' && st !== 'confirmed') body.submittedAt = new Date().toISOString();
  const history = ((g && g.history) || []).slice();
  if (st === 'submitted' && changed && mode === 'submit') history.push({ at: ymd(today()), from: { anp: num(g.anp), collected: num(g.collected), cases: num(g.cases) }, to: { anp: body.anp, collected: body.collected, cases: body.cases }, reason: String(d.reason).trim() });
  body.history = history;
  if (await writeDoc('goals/' + me, body, 'set')) {
    toast(t(mode === 'draft' ? 'msg.draftSaved' : mode === 'confirm' ? 'goals:confirmedMsg' : 'goals:submittedMsg'));
    S.draft.goal = null; S.errs = {};
    const fb = S.feedback[me]; if (fb && (fb.items || []).length) writeDoc('feedback/' + me, { lastReadAt: new Date().toISOString() }, 'merge', true);
  }
}
async function requestChange() {
  const me = S.uid, g = goalOf(me), d = goalDraft();
  S.errs = validateGoal(d, true);
  if (Object.keys(S.errs).length) { toast(t('val.fix'), 'bad'); render(); return; }
  const to = goalBody(d);
  if (num(g.anp) === to.anp && num(g.collected) === to.collected && num(g.cases) === to.cases && JSON.stringify(g.monthly) === JSON.stringify(to.monthly)) { toast(t('goals:noChange'), 'bad'); return; }
  const req = Object.assign({ state: 'pending', at: new Date().toISOString(), reason: String(d.reason).trim(), from: { anp: num(g.anp), collected: num(g.collected), cases: num(g.cases) }, to, applied: false, name: (S.members[me] || {}).name || S.email }, stamp());
  if (await writeDoc('goalReq/' + me, req, 'set')) { toast(t('goals:reqSent')); S.draft.goal = null; notifyScript({ type: 'goalChange', email: S.email, name: req.name, group: S.group, from: req.from, to: { anp: to.anp, collected: to.collected, cases: to.cases }, reason: req.reason }); }
}
async function applyApproved(req) {
  const me = S.uid, g = goalOf(me) || {};
  const body = Object.assign({}, g, req.to, stamp(), { status: 'confirmed', updatedAt: new Date().toISOString() });
  body.history = (g.history || []).concat([{ at: ymd(today()), from: req.from, to: { anp: req.to.anp, collected: req.to.collected, cases: req.to.cases }, reason: req.reason, approvedBy: req.decidedBy || 'GM' }]);
  if (await writeDoc('goals/' + me, body, 'set', true)) { await writeDoc('goalReq/' + me, { applied: true }, 'merge', true); S.draft.goal = null; toast(t('goals:reqApplied')); }
}

/* ============ DAILY ACTIVITY: +/- steppers, one minute on a phone ============ */
function vActivity() {
  const me = S.uid; if (!S.draft.act) S.draft.act = { date: ymd(today()) };
  const d = S.draft.act, days = ((S.activity[me] || {}).days) || {}, cur = S.draft.actVals || Object.assign({}, days[d.date] || {});
  S.draft.actVals = cur;
  const ws = weekStart(parseD(d.date)), tot = weekTotals(me, ws), wt = weeklyTarget(goalOf(me)), F = ['appt', 'pres', 'close', 'rec'];
  return `<h1>${esc(t('reports:dailyTitle'))}</h1><p class="lead">${esc(t('reports:dailyLead'))}</p>
  <div class="panel"><label class="f" style="max-width:240px">${esc(t('date'))}<input type="date" data-a="date" value="${esc(d.date)}"></label>
  <div class="steppers">${F.map(k => `<div class="stp"><div class="stp-l">${esc(t('kpi.' + kmap(k)))}${wt && wt[k] ? `<span class="small muted"> · ${esc(t('reports:weekGoalShort', { n: wt[k] }))}</span>` : ''}</div><div class="stp-c"><button type="button" class="sb" data-step="${k}|-1" aria-label="−">−</button><output data-out="${k}">${num(cur[k])}</output><button type="button" class="sb" data-step="${k}|1" aria-label="+">+</button></div></div>`).join('')}</div>
  <label class="f">${esc(t('reports:closedAnp'))}<span class="h">RM</span><input inputmode="decimal" data-v="anp" data-money value="${esc(cur.anp == null || cur.anp === '' ? '' : liveFmt(cur.anp))}"></label>
  <label class="f">${esc(t('note'))} <span class="h">${esc(t('optional'))}</span><textarea data-v="note">${esc(cur.note || '')}</textarea></label>
  <div class="btns"><button type="button" class="b" data-act="saveAct">${esc(days[d.date] ? t('reports:updateDay') : t('save'))}</button>${days[d.date] ? `<span class="pill good">${esc(t('reports:dayDone'))}</span>` : ''}</div></div>
  <h2>${esc(t('reports:weekOf', { d: fmtDate(ws) }))}</h2>
  <div class="scroll"><table><thead><tr><th>${esc(t('date'))}</th>${F.map(k => `<th class="n">${esc(t('kpi.' + kmap(k)))}</th>`).join('')}<th class="n">ANP</th></tr></thead><tbody>
  ${[0, 1, 2, 3, 4, 5, 6].map(i => { const dd = ymd(addDays(ws, i)), r = days[dd] || {}; return `<tr><td>${esc(fmtDate(dd))}</td>${F.map(k => `<td class="n">${r[k] != null && r[k] !== '' ? num(r[k]) : '—'}</td>`).join('')}<td class="n">${r.anp ? rm(r.anp) : '—'}</td></tr>`; }).join('')}
  <tr><th>${esc(t('total'))}</th>${F.map(k => `<th class="n">${tot[k]}${wt && wt[k] ? ` / ${wt[k]}` : ''}</th>`).join('')}<th class="n">${rm(tot.anp)}</th></tr></tbody></table></div>`;
}
async function saveAct() {
  const me = S.uid, d = S.draft.act, v = S.draft.actVals || {}; const out = {};
  for (const k of ['rec', 'appt', 'pres', 'close']) out[k] = Math.max(0, Math.round(num(v[k])));
  const a = clean(v.anp); if (a !== '') { if (!Number.isFinite(Number(a)) || Number(a) < 0) { toast(t('val.number'), 'bad'); return; } out.anp = Number(a); }
  out.note = String(v.note || '');
  if (await writeDoc('activity/' + me, Object.assign({ days: { [d.date]: out } }, stamp()))) { toast(t('msg.saved')); S.draft.actVals = Object.assign({}, out); render(); }
}

/* ============ REPORTS ============ */
function vReports() {
  const me = S.uid, rep = S.reports[me] || {}, g = goalOf(me), wt = weeklyTarget(g), now = today();
  if (!S.draft.rep) S.draft.rep = { week: isoWeek(now), month: now.getFullYear() === YR() ? monthKey(YR(), now.getMonth()) : monthKey(YR(), 0) };
  const d = S.draft.rep, weeks = []; let ws = weekStart(now);
  for (let i = 0; i < 9; i++, ws = addDays(ws, -7)) weeks.push({ k: isoWeek(ws), ws });
  const sel = weeks.find(w => w.k === d.week) || weeks[0], tot = weekTotals(me, sel.ws);
  const wr = S.draft.wr || (rep.weekly || {})[sel.k] || {}, mr = S.draft.mr || (rep.monthly || {})[d.month] || {};
  const mm = Number(d.month.slice(5)), act = monthActual(me, d.month), mg = g ? num((g.monthly || [])[mm - 1]) || num(g.anp) / 12 : 0, F = ['appt', 'pres', 'close', 'rec'];
  return `<h1>${esc(t('reports:title'))}</h1><p class="lead">${esc(t('reports:lead'))}</p>
  <h2>${esc(t('reports:weekly'))}</h2><form class="panel" novalidate><label class="f">${esc(t('reports:week'))}<select data-r="week">${weeks.map(w => `<option value="${w.k}" ${w.k === sel.k ? 'selected' : ''}>${esc(t('reports:weekOf', { d: fmtDate(w.ws) }))}${(rep.weekly || {})[w.k] ? ' ✓' : ''}</option>`).join('')}</select></label>
  <p class="small">${F.map(k => `${esc(t('kpi.' + kmap(k)))} <b>${tot[k]}</b>${wt && wt[k] ? ` / ${wt[k]}` : ''}`).join(' · ')}</p>
  ${['wins', 'issues', 'next', 'help'].map(k => `<label class="f">${esc(t('reports:w.' + k))}<textarea data-wr="${k}">${esc(wr[k] || '')}</textarea></label>`).join('')}
  ${(rep.weekly || {})[sel.k] ? `<p class="small muted">${esc(t('reports:submittedOn', { d: fmtDate(((rep.weekly || {})[sel.k].at || '').slice(0, 10)) }))}</p>` : ''}
  <div class="btns"><button type="button" class="b" data-act="saveWr">${esc(t('reports:submitWeekly'))}</button></div></form>
  <h2>${esc(t('reports:monthly'))}</h2><form class="panel" novalidate><label class="f">${esc(t('reports:month'))}<select data-r="month">${Array.from({ length: 12 }, (_, i) => monthKey(YR(), i)).map((k, i) => `<option value="${k}" ${k === d.month ? 'selected' : ''}>${esc(monthName(i))} ${YR()}${(rep.monthly || {})[k] ? ' ✓' : ''}</option>`).join('')}</select></label>
  <div class="grid">${kpi('ANP', rm(act.anp), t('dashboard:ofTarget', { t: rm(mg), p: pct(mg ? act.anp / mg : 0) }))}${kpi(t('kpi.collected'), rm(act.col), '')}${kpi(t('kpi.caseCount'), act.cases, '')}</div>
  <p class="small muted">${esc(t('reports:actualSource'))}</p>
  ${['reflect', 'plan'].map(k => `<label class="f">${esc(t('reports:m.' + k))}<textarea data-mr="${k}">${esc(mr[k] || '')}</textarea></label>`).join('')}
  <div class="btns"><button type="button" class="b" data-act="saveMr">${esc(t('reports:submitMonthly'))}</button></div></form>`;
}
async function saveRep(kind) {
  const me = S.uid, d = S.draft.rep, src = kind === 'w' ? S.draft.wr : S.draft.mr;
  const prev = ((S.reports[me] || {})[kind === 'w' ? 'weekly' : 'monthly'] || {})[kind === 'w' ? d.week : d.month] || {};
  const v = Object.assign({}, prev, src || {}), keys = kind === 'w' ? ['wins', 'issues', 'next', 'help'] : ['reflect', 'plan'];
  if (!keys.some(k => String(v[k] || '').trim())) { toast(t('val.reportEmpty'), 'bad'); return; }
  const body = {}; keys.forEach(k => body[k] = String(v[k] || '')); body.at = new Date().toISOString();
  if (await writeDoc('reports/' + me, Object.assign(kind === 'w' ? { weekly: { [d.week]: body } } : { monthly: { [d.month]: body } }, stamp()))) { toast(t('reports:submittedMsg')); if (kind === 'w') S.draft.wr = null; else S.draft.mr = null; }
}

/* ============ TEAM (UM: own unit, GM: own group, head: any group) ============ */
function vTeam() {
  if (S.sel) return vAgent(S.sel);
  const scope = S.role === 'head' ? S.teamGroup : S.role === 'gm' ? S.group : '';
  const ids = teamIds(scope).filter(u => u !== S.uid || S.role === 'um'), tp = timeProgress(), lastWk = isoWeek(addDays(weekStart(today()), -7));
  let h = `<h1>${esc(t('dashboard:teamTitle'))}</h1><p class="lead">${esc(t('dashboard:teamLead'))}</p>`;
  if (S.role === 'head') h += `<div class="seg" role="group" style="margin-bottom:12px"><button data-tg="" aria-pressed="${!S.teamGroup}">${esc(t('dashboard:allGroups'))}</button>${Object.keys(S.groups).map(g => `<button data-tg="${esc(g)}" aria-pressed="${S.teamGroup === g}">${esc(groupName(g))}</button>`).join('')}</div>`;
  const pend = ids.filter(u => (S.goalReq[u] || {}).state === 'pending');
  if (pend.length && S.role !== 'um') h += `<div class="panel zone" style="margin-bottom:12px"><h3>${esc(t('goals:pendingTitle'))}</h3><ul class="list">${pend.map(u => { const r = S.goalReq[u]; return `<li><div style="flex:1"><strong class="ugc">${esc(nameOf(u))}</strong><div class="small">ANP ${rm(r.from.anp)} → <b>${rm(r.to.anp)}</b> · ${esc(t('kpi.collected'))} ${rm(r.from.collected)} → <b>${rm(r.to.collected)}</b></div><div class="small ugc">${esc(t('goals:f.reason'))}: ${esc(r.reason)}</div></div><button class="b sm" data-sel="${esc(u)}">${esc(t('goals:review'))}</button></li>`; }).join('')}</ul></div>`;
  if (!ids.length) h += `<div class="empty">${esc(t('dashboard:noMembers'))}</div>`;
  else h += `<div class="scroll"><table class="stack"><thead><tr><th>${esc(t('name'))}</th>${S.role === 'head' && !S.teamGroup ? `<th>${esc(t('group'))}</th>` : ''}<th>${esc(t('goals:statusLbl'))}</th><th class="n">${esc(t('kpi.annualTarget'))}</th><th class="n">${esc(t('kpi.actual'))}</th><th class="n">${esc(t('kpi.achievement'))}</th><th>${esc(t('alerts.title'))}</th><th>${esc(t('reports:weekly'))}</th></tr></thead><tbody>
  ${ids.sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map(u => { const g = goalOf(u), y = ytd(u), a = alertOf(u), st = (g && g.status) || 'none'; return `<tr class="click" data-sel="${esc(u)}" tabindex="0"><td><strong class="ugc">${esc(nameOf(u))}</strong><div class="small muted">${esc(t('roles.' + roleOfUid(u)))}${(S.members[u] || {}).code ? ' · ' + esc(S.members[u].code) : ''}</div></td>${S.role === 'head' && !S.teamGroup ? `<td>${esc(groupName((S.members[u] || {}).group))}</td>` : ''}<td>${esc(t('status.' + st))}${(S.goalReq[u] || {}).state === 'pending' ? ` <span class="pill warn">${esc(t('goals:pendingShort'))}</span>` : ''}</td><td class="n">${hasGoal(g) ? rm(g.anp) : '—'}</td><td class="n">${rm(y.anp)}</td><td class="n">${hasGoal(g) && num(g.anp) ? pct(y.anp / num(g.anp)) : '—'}</td><td>${pill(a.lv)}</td><td>${tp === 0 ? '—' : ((S.reports[u] || {}).weekly || {})[lastWk] ? esc(t('reports:done')) : `<span style="color:var(--bad)">${esc(t('reports:missing'))}</span>`}</td></tr>`; }).join('')}
  </tbody></table></div>`;
  h += vRanking(ids);
  if (canProd()) h += importPanel();
  h += exportPanel('team');
  return h;
}
function vRanking(ids) {
  const dims = ['anp', 'collected', 'cases', 'achievement', 'activity'], pers = S.rankDim === 'activity' ? ['week', 'month'] : ['month', 'ytd'];
  if (!pers.includes(S.rankPer)) S.rankPer = pers[0];
  const now = today(), mk = monthKey(YR(), now.getFullYear() === YR() ? now.getMonth() : 0);
  const val = u => {
    const g = goalOf(u);
    if (S.rankDim === 'activity') { if (S.rankPer === 'week') { const w = weekTotals(u, weekStart(now)); return w.appt + w.pres + w.close + w.rec; } const days = ((S.activity[u] || {}).days) || {}; let s = 0; for (const k in days) if (k.startsWith(mk)) { const r = days[k]; s += num(r.appt) + num(r.pres) + num(r.close) + num(r.rec); } return s; }
    const src = S.rankPer === 'ytd' ? ytd(u) : monthActual(u, mk);
    if (S.rankDim === 'anp') return src.anp; if (S.rankDim === 'collected') return src.col; if (S.rankDim === 'cases') return src.cases;
    if (!hasGoal(g) || !num(g.anp)) return null;
    return src.anp / (S.rankPer === 'ytd' ? num(g.anp) : (num((g.monthly || [])[Number(mk.slice(5)) - 1]) || num(g.anp) / 12));
  };
  const rows = ids.map(u => ({ u, v: val(u) })).filter(r => r.v != null).sort((a, b) => b.v - a.v);
  const fmt = v => S.rankDim === 'achievement' ? pct(v) : (S.rankDim === 'anp' || S.rankDim === 'collected') ? rm(v) : String(v);
  return `<h2>${esc(t('dashboard:rankTitle'))}</h2><div class="btns"><div class="seg" role="group">${dims.map(d => `<button data-rdim="${d}" aria-pressed="${S.rankDim === d}">${esc(t('dashboard:dim.' + d))}</button>`).join('')}</div><div class="seg" role="group">${pers.map(p => `<button data-rper="${p}" aria-pressed="${S.rankPer === p}">${esc(t('dashboard:per.' + p))}</button>`).join('')}</div></div>
  ${rows.length ? `<div class="scroll" style="margin-top:10px"><table><tbody>${rows.map((r, i) => `<tr><td class="n" style="width:40px">${i + 1}</td><td class="ugc">${esc(nameOf(r.u))}</td><td class="n">${esc(fmt(r.v))}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty" style="margin-top:10px">${esc(t('dashboard:noData'))}</div>`}`;
}
function vAgent(u) {
  const g = goalOf(u), y = ytd(u), a = alertOf(u), fb = S.feedback[u] || {}, co = S.coaching[u] || {}, rep = S.reports[u] || {}, mem = S.members[u] || {}, req = S.goalReq[u];
  const prod = (S.production[u] || {}).months || {}, wt = weeklyTarget(g), tot = weekTotals(u, weekStart(today()));
  let h = `<p><button class="link" data-act="back">← ${esc(t('back'))}</button></p><h1 class="ugc">${esc(nameOf(u))}</h1><p class="lead">${esc(t('roles.' + roleOfUid(u)))} · ${esc(groupName(mem.group))}${mem.code ? ' · ' + esc(mem.code) : ''}${mem.joinDate ? ' · ' + esc(t('joined', { d: fmtDate(mem.joinDate) })) : ''} ${pill(a.lv)}</p>`;
  if (req && req.state === 'pending' && S.role !== 'um') h += `<div class="panel zone"><h3>${esc(t('goals:pendingTitle'))}</h3><table><tbody><tr><td></td><th class="n">${esc(t('goals:now'))}</th><th class="n">${esc(t('goals:wants'))}</th></tr><tr><td>ANP</td><td class="n">${rm(req.from.anp)}</td><td class="n"><b>${rm(req.to.anp)}</b></td></tr><tr><td>${esc(t('kpi.collected'))}</td><td class="n">${rm(req.from.collected)}</td><td class="n"><b>${rm(req.to.collected)}</b></td></tr><tr><td>${esc(t('kpi.caseCount'))}</td><td class="n">${num(req.from.cases)}</td><td class="n"><b>${num(req.to.cases)}</b></td></tr></tbody></table>
    <p class="ugc"><b>${esc(t('goals:f.reason'))}:</b> ${esc(req.reason)}</p><label class="f">${esc(t('goals:decisionNote'))}<textarea id="reqNote">${esc(S.draft.reqNote || '')}</textarea></label>
    <div class="btns"><button class="b" data-decide="approved">${esc(t('goals:approve'))}</button><button class="b ghost" data-decide="rejected">${esc(t('goals:reject'))}</button></div><p class="small muted">${esc(t('goals:approveNote'))}</p></div>`;
  else if (req && req.state === 'approved' && !req.applied) h += `<div class="notice">${esc(t('goals:approvedWaiting'))}</div>`;
  h += `<h2>${esc(t('goals:title', { y: YR() }))}</h2>`;
  if (!g) h += `<div class="empty">${esc(t('goals:notSet'))}</div>`;
  else h += `<div class="panel"><p class="small muted">${esc(t('goals:readOnlyNote'))}</p><div class="grid">${kpi('ANP · ' + t('status.' + (g.status || 'draft')), rm(g.anp), t('kpi.actual') + ' ' + rm(y.anp) + ' · ' + pct(num(g.anp) ? y.anp / num(g.anp) : 0))}${kpi(t('kpi.collected'), rm(g.collected), t('kpi.actual') + ' ' + rm(y.col))}${kpi(t('kpi.caseCount'), num(g.cases), t('kpi.actual') + ' ' + y.cases)}${kpi(t('kpi.recruitment'), g.recruits == null ? '—' : num(g.recruits), '')}</div>
  ${g.why ? `<p><strong>${esc(t('goals:f.why'))}</strong></p><p class="ugc">${esc(g.why)}</p>` : ''}${wt ? `<p class="small">${esc(t('goals:weeklyTarget'))}: ${['appt', 'pres', 'close', 'rec'].map(k => `${esc(t('kpi.' + kmap(k)))} ${wt[k] || '—'}`).join(' · ')}</p>` : ''}${(g.history || []).length ? `<p class="small muted">${esc(t('goals:revisedN', { n: g.history.length }))}</p>` : ''}</div>`;
  h += `<h2>${esc(t('goals:feedbackTitle'))}</h2><div class="panel">${(fb.items || []).length ? `<ul class="list">${fb.items.slice().reverse().map(i => `<li><div><div class="small muted">${esc(fmtDate((i.at || '').slice(0, 10)))}${i.by ? ' · ' + esc(i.by) : ''}</div><div class="ugc">${esc(i.text)}</div></div></li>`).join('')}</ul>` : `<p class="muted small">${esc(t('goals:noFeedback'))}</p>`}
  <label class="f">${esc(t('goals:writeFeedback'))}<textarea id="fbText" placeholder="${esc(t('goals:feedbackPh'))}">${esc(S.draft.fb || '')}</textarea></label><div class="btns"><button class="b" data-act="sendFb">${esc(t('send'))}</button></div></div>`;
  h += `<h2>${esc(t('reports:thisWeek'))}</h2><p>${['appt', 'pres', 'close', 'rec'].map(k => `${esc(t('kpi.' + kmap(k)))} <strong>${tot[k]}</strong>${wt ? ` / ${wt[k] || '—'}` : ''}`).join(' · ')}</p>`;
  const wk = Object.keys(rep.weekly || {}).sort().reverse().slice(0, 4);
  h += `<h2>${esc(t('reports:recent'))}</h2>` + (wk.length ? wk.map(k => { const r = rep.weekly[k]; return `<details class="panel" style="margin-bottom:8px"><summary>${esc(k)} · ${esc(fmtDate((r.at || '').slice(0, 10)))}</summary>${['wins', 'issues', 'next', 'help'].map(f => r[f] ? `<p><strong>${esc(t('reports:w.' + f))}</strong></p><p class="ugc">${esc(r[f])}</p>` : '').join('')}</details>`; }).join('') : `<div class="empty">${esc(t('reports:none'))}</div>`);
  if (canProd()) h += `<h2>${esc(t('dashboard:production', { y: YR() }))}</h2><p class="small muted">${esc(t('dashboard:prodHelp'))}</p><div class="scroll"><table><thead><tr><th>${esc(t('reports:month'))}</th><th class="n">ANP</th><th class="n">${esc(t('kpi.collected'))}</th><th class="n">${esc(t('kpi.caseCount'))}</th></tr></thead><tbody>${Array.from({ length: 12 }, (_, i) => { const k = monthKey(YR(), i), r = prod[k] || {}; return `<tr><td style="white-space:nowrap">${esc(monthName(i))}</td>${['anp', 'collected', 'cases'].map(f => `<td class="n"><input style="max-width:130px;text-align:right;margin:0" inputmode="decimal" data-prod="${k}|${f}" ${f === 'cases' ? '' : 'data-money'} value="${r[f] != null ? esc(f === 'cases' ? r[f] : money(r[f])) : ''}" aria-label="${esc(monthName(i) + ' ' + f)}"></td>`).join('')}</tr>`; }).join('')}</tbody></table></div><div class="btns"><button class="b" data-act="saveProd">${esc(t('save'))}</button></div>`;
  else h += `<h2>${esc(t('kpi.actual'))}</h2><p>ANP ${rm(y.anp)} · ${esc(t('kpi.collected'))} ${rm(y.col)} · ${esc(t('kpi.caseCount'))} ${y.cases}</p>`;
  h += `<h2>${esc(t('coaching.title'))}</h2><div class="panel">${(co.notes || []).length ? `<ul class="list">${co.notes.slice().reverse().map(n => `<li><div><div class="small muted">${esc(fmtDate((n.at || '').slice(0, 10)))}${n.by ? ' · ' + esc(n.by) : ''}</div><div class="ugc">${esc(n.text)}</div></div></li>`).join('')}</ul>` : `<p class="muted small">${esc(t('coaching.noNotes'))}</p>`}
  <label class="f">${esc(t('coaching.addNote'))}<textarea id="noteText">${esc(S.draft.note || '')}</textarea></label><div class="btns"><button class="b" data-act="addNote">${esc(t('save'))}</button></div></div>`;
  h += `<h2>${esc(t('coaching.actionPlan'))}</h2>${actionsTable(u)}<div class="panel"><div class="row"><label class="f">${esc(t('coaching.action'))}<input id="acText" value="${esc(S.draft.acText || '')}"></label><label class="f">${esc(t('coaching.owner'))}<input id="acOwner" value="${esc(S.draft.acOwner || '')}"></label><label class="f">${esc(t('coaching.due'))}<input type="date" id="acDue" value="${esc(S.draft.acDue || '')}"></label></div><div class="btns"><button class="b" data-act="addAction">${esc(t('coaching.addAction'))}</button></div></div>`;
  h += exportPanel('agent', u);
  return h;
}
function actionsTable(u) {
  const acts = ((S.coaching[u] || {}).actions) || [], td = ymd(today());
  if (!acts.length) return `<div class="empty">${esc(t('coaching.noActions'))}</div>`;
  return `<div class="scroll"><table class="stack"><thead><tr><th>${esc(t('coaching.action'))}</th><th>${esc(t('coaching.owner'))}</th><th>${esc(t('coaching.due'))}</th><th>${esc(t('goals:statusLbl'))}</th><th></th></tr></thead><tbody>${acts.map(a => `<tr><td class="ugc">${esc(a.text)}</td><td class="ugc">${esc(a.owner || '')}</td><td>${esc(fmtDate(a.due))}</td><td>${a.done ? `<span class="pill good">${esc(t('tasks.done'))}</span>` : a.due && a.due < td ? `<span class="pill bad">${esc(t('tasks.overdue'))}</span>` : `<span class="pill warn">${esc(t('tasks.outstanding'))}</span>`}</td><td><button class="link" data-toggle="${esc(u)}|${esc(a.id)}">${esc(a.done ? t('tasks.reopen') : t('tasks.markDone'))}</button></td></tr>`).join('')}</tbody></table></div>`;
}
const myName = () => (S.members[S.uid] || {}).name || S.email;
async function decide(state) {
  const u = S.sel, note = String(S.draft.reqNote || '').trim();
  if (state === 'rejected' && !note) { toast(t('goals:rejectNeedsNote'), 'bad'); return; }
  if (!(await confirmBox(t(state === 'approved' ? 'goals:approveAsk' : 'goals:rejectAsk', { n: nameOf(u) })))) return;
  if (await writeDoc('goalReq/' + u, { state, note, decidedAt: new Date().toISOString(), decidedBy: myName() })) { S.draft.reqNote = null; toast(t(state === 'approved' ? 'goals:approvedMsg' : 'goals:rejectedMsg')); }
}
async function sendFb() {
  const u = S.sel, txt = String(S.draft.fb || '').trim(); if (!txt) { toast(t('val.empty'), 'bad'); return; }
  const items = ((S.feedback[u] || {}).items || []).concat([{ at: new Date().toISOString(), text: txt, by: myName() }]);
  if (await writeDoc('feedback/' + u, Object.assign({ items }, stampFor(u)))) { S.draft.fb = null; toast(t('msg.sent')); }
}
async function addNote() {
  const u = S.sel, txt = String(S.draft.note || '').trim(); if (!txt) { toast(t('val.empty'), 'bad'); return; }
  const notes = ((S.coaching[u] || {}).notes || []).concat([{ at: new Date().toISOString(), text: txt, by: myName() }]);
  if (await writeDoc('coaching/' + u, Object.assign({ notes }, stampFor(u)))) { S.draft.note = null; toast(t('msg.saved')); }
}
async function addAction() {
  const u = S.sel, txt = String(S.draft.acText || '').trim(); if (!txt || !S.draft.acDue) { toast(t('val.actionFields'), 'bad'); return; }
  const actions = ((S.coaching[u] || {}).actions || []).concat([{ id: Math.random().toString(36).slice(2, 10), text: txt, owner: String(S.draft.acOwner || ''), due: S.draft.acDue, done: false }]);
  if (await writeDoc('coaching/' + u, Object.assign({ actions }, stampFor(u)))) { S.draft.acText = S.draft.acOwner = S.draft.acDue = null; toast(t('msg.saved')); }
}
async function toggleAction(u, id) {
  const actions = (((S.coaching[u] || {}).actions) || []).map(a => (a.id === id ? Object.assign({}, a, { done: !a.done }) : a));
  if (await writeDoc('coaching/' + u, { actions })) toast(t('msg.saved'));
}
async function saveProd() {
  const u = S.sel, dp = S.draft.prod || {}, months = JSON.parse(JSON.stringify(((S.production[u] || {}).months) || {}));
  for (const key in dp) { const [mk, f] = key.split('|'); const v = clean(dp[key]); months[mk] = months[mk] || {}; if (v === '') delete months[mk][f]; else if (!Number.isFinite(Number(v)) || Number(v) < 0) { toast(t('val.number'), 'bad'); return; } else months[mk][f] = Number(v); }
  if (await writeDoc('production/' + u, Object.assign({ months }, stampFor(u)), 'set')) { S.draft.prod = null; toast(t('msg.saved')); }
}

/* ============ DCMS IMPORT (assistant, GM for own group, head) ============ */
function importPanel() {
  return `<h2>${esc(t('dashboard:importTitle'))}</h2><div class="panel"><p class="small">${esc(t('dashboard:importHelp'))}</p><pre class="small" style="background:var(--zone);padding:8px;border-radius:8px;overflow:auto">code,month,anp,collected,cases
6954585,${YR()}-01,8500.00,6200.00,3</pre><label class="b ghost">${esc(t('dashboard:chooseCsv'))}<input type="file" accept=".csv,text/csv" id="csvIn" class="vh"></label><div id="csvOut" class="small" style="margin-top:8px" role="status">${esc(S.draft.importMsg || '')}</div></div>`;
}
function vImport() { return `<h1>${esc(t('nav.import'))}</h1><p class="lead">${esc(t('dashboard:importLead'))}</p>${importPanel()}<p class="small muted">${esc(t('dashboard:importCount', { n: Object.keys(S.members).length }))}</p>`; }
function csvSplit(line) { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(s => s.trim()); }
async function importCsv(file) {
  const text = await file.text(), lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim()), out = $('#csvOut');
  const head = csvSplit(lines.shift()).map(s => s.toLowerCase()), ix = k => head.indexOf(k);
  if (['code', 'month', 'anp'].some(k => ix(k) < 0)) { out.textContent = t('dashboard:importBadHead'); return; }
  const byCode = {}; for (const u in S.members) { const c = String((S.members[u] || {}).code || '').trim(); if (c) byCode[c] = u; }
  const upd = {}, unknown = new Set(); let n = 0;
  for (const l of lines) {
    const c = csvSplit(l), u = byCode[c[ix('code')]], mk = c[ix('month')];
    if (!u) { unknown.add(c[ix('code')]); continue; } if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    upd[u] = upd[u] || JSON.parse(JSON.stringify(((S.production[u] || {}).months) || {}));
    upd[u][mk] = { anp: num(c[ix('anp')]), collected: ix('collected') >= 0 ? num(c[ix('collected')]) : 0, cases: ix('cases') >= 0 ? num(c[ix('cases')]) : 0 }; n++;
  }
  let ok = 0; for (const u in upd) if (await writeDoc('production/' + u, Object.assign({ months: upd[u] }, stampFor(u)), 'set', true)) ok++;
  S.draft.importMsg = t('dashboard:importDone', { n, a: ok }) + (unknown.size ? ' ' + t('dashboard:importUnknown', { codes: [...unknown].join(', ') }) : ''); render();
}

/* ============ SETTINGS ============ */
function vAccount() {
  const me = S.uid, mem = S.draft.prof || S.members[me] || { name: S.googleName || '' };
  let h = `<h1>${esc(t('nav.account'))}</h1>
  <h2>${esc(t('account.language'))}</h2><div class="panel"><div class="seg" role="group">${LANGS.map(l => `<button data-setlang="${l}" aria-pressed="${LANG === l}" lang="${l}">${l === 'zh' ? '中文' : 'English'}</button>`).join('')}</div><p class="small muted">${esc(t('account.langHelp'))}</p></div>
  <h2>${esc(t('account.profile'))}</h2><form class="panel" novalidate><div class="row"><label class="f">${esc(t('name'))}<input data-p="name" value="${esc(mem.name || '')}" autocomplete="name"></label><label class="f">${esc(t('account.code'))}<input data-p="code" inputmode="numeric" value="${esc(mem.code || '')}"></label><label class="f">${esc(t('account.joinDate'))}<span class="h">${esc(t('account.joinHelp'))}</span><input type="date" data-p="joinDate" value="${esc(mem.joinDate || '')}"></label></div>
  <p class="small muted">Gmail: ${esc(S.email)} · ${esc(t('roles.' + S.role))}${S.group ? ' · ' + esc(groupName(S.group)) : ''}</p>${S.errs.prof ? `<div class="err">${esc(S.errs.prof)}</div>` : ''}<div class="btns"><button type="button" class="b" data-act="saveProf">${esc(t('save'))}</button></div></form>`;
  if (S.role === 'head' || S.role === 'gm') h += rosterPanel() + groupsPanel();
  if (S.role === 'head') h += settingsPanel();
  const standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
  h += `<h2>${esc(t('install.title'))}</h2><div class="panel">${standalone ? `<p>${esc(t('install.done'))}</p>` : `<p class="small muted">${esc(t('install.help'))}</p>${installEvt ? `<div class="btns"><button class="b" data-act="install">${esc(t('install.btn'))}</button></div>` : ''}<p class="small">${esc(t('install.android'))}</p><p class="small">${esc(t('install.ios'))}</p>`}</div>`;
  if (S.role !== 'assistant') h += exportPanel('me');
  h += `<p class="small muted" style="margin-top:28px">${esc(t('account.privacy'))}</p><div class="btns"><button class="b ghost" data-act="signOut">${esc(t('login.signOut'))}</button></div>`;
  return h;
}
function rosterPanel() {
  const isHead = S.role === 'head', list = Object.values(S.roster).filter(r => isHead || r.group === S.group).sort((a, b) => (a.group + a.role + a.email).localeCompare(b.group + b.role + b.email));
  const roles = isHead ? ['gm', 'um', 'partner', 'assistant'] : ['um', 'partner'], d = S.draft.ros || (S.draft.ros = { email: '', role: 'partner', group: isHead ? 'cbl' : S.group, unit: '' });
  const ums = Object.values(S.roster).filter(r => r.role === 'um' && r.group === d.group);
  return `<h2>${esc(t('roster.title'))}</h2><div class="panel"><p class="small muted">${esc(t('roster.help'))}</p>
  ${list.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Gmail</th><th>${esc(t('role'))}</th><th>${esc(t('group'))}</th><th>UM</th><th></th></tr></thead><tbody>${list.map(r => `<tr><td class="ugc">${esc(r.email)}</td><td>${esc(t('roles.' + r.role))}</td><td>${esc(r.role === 'assistant' ? '—' : groupName(r.group))}</td><td class="ugc">${esc(r.unit || '—')}</td><td>${r.role !== 'head' && (isHead || ['um', 'partner'].includes(r.role)) ? `<button class="link" data-editros="${esc(r.email)}">${esc(t('roster.edit'))}</button> · <button class="link" data-rmros="${esc(r.email)}">${esc(t('access.remove'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(t('access.none'))}</div>`}
  <h3 style="margin-top:16px">${esc(t('roster.add'))}</h3><div class="row">
    <label class="f">Gmail<input id="rosEmail" type="email" inputmode="email" autocomplete="off" placeholder="name@gmail.com" value="${esc(d.email)}"></label>
    <label class="f">${esc(t('role'))}<select id="rosRole">${roles.map(r => `<option value="${r}" ${d.role === r ? 'selected' : ''}>${esc(t('roles.' + r))}</option>`).join('')}</select></label>
    ${isHead && d.role !== 'assistant' ? `<label class="f">${esc(t('group'))}<select id="rosGroup">${Object.keys(S.groups).map(g => `<option value="${esc(g)}" ${d.group === g ? 'selected' : ''}>${esc(groupName(g))}</option>`).join('')}</select></label>` : ''}
    ${d.role === 'partner' ? `<label class="f">${esc(t('roster.unit'))}<select id="rosUnit"><option value="">${esc(t('roster.noUm'))}</option>${ums.map(r => `<option value="${esc(r.email)}" ${d.unit === r.email ? 'selected' : ''}>${esc(r.email)}</option>`).join('')}</select></label>` : ''}
  </div>${S.errs.ros ? `<div class="err">${esc(S.errs.ros)}</div>` : ''}<div class="btns"><button class="b" data-act="saveRos">${esc(t('roster.save'))}</button></div>
  <p class="small">${esc(t('access.link'))} <span class="ugc">${esc(location.origin + location.pathname)}#register</span></p></div>`;
}
async function saveRos() {
  const d = S.draft.ros || {}, email = String(d.email || '').trim().toLowerCase(), isHead = S.role === 'head';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { S.errs.ros = t('access.bad'); render(); return; }
  if (email === HEAD_EMAIL) { S.errs.ros = t('roster.isHead'); render(); return; }
  const role = isHead ? d.role : (['um', 'partner'].includes(d.role) ? d.role : 'partner');
  const group = role === 'assistant' ? '' : (isHead ? d.group : S.group);
  const unit = role === 'um' ? email : role === 'partner' ? (d.unit || '') : '';
  S.errs.ros = null;
  if (await writeDoc('roster/' + email, { email, role, group, unit }, 'set')) { toast(t('access.added', { e: email })); S.draft.ros = { email: '', role: 'partner', group: isHead ? group || 'cbl' : S.group, unit: '' }; render(); }
}
async function rmRos(email) {
  if (!(await confirmBox(t('access.rmAsk', { e: email })))) return;
  try { await S.db.doc('roster/' + email).delete(); toast(t('msg.saved')); } catch (e) { console.error(e); toast(t('err.denied'), 'bad'); }
}
function groupsPanel() {
  const gl = S.role === 'head' ? Object.keys(S.groups) : [S.group];
  return `<h2>${esc(t('groups.title'))}</h2><p class="small muted">${esc(t('groups.help'))}</p>${gl.map(g => { const x = S.draft['g_' + g] || groupTarget(g);
    if (S.role === 'head' && g !== S.group && groupGM(g)) return `<div class="panel" style="margin-bottom:12px"><h3>${esc(groupName(g))}</h3><p class="small muted">${esc(t('groups.byGM', { e: groupGM(g) }))}</p><div class="row">${kpi('ANP', x.anp ? rm(x.anp) : '—', '')}${kpi(t('kpi.collected'), x.collected ? rm(x.collected) : '—', '')}</div></div>`;
    return `<div class="panel" style="margin-bottom:12px"><h3>${esc(groupName(g))}</h3>
    ${S.role === 'head' ? `<label class="f">${esc(t('groups.name'))}<input data-gn="${esc(g)}" value="${esc((S.draft['n_' + g] != null ? S.draft['n_' + g] : groupName(g)))}"></label>` : ''}
    <div class="row"><label class="f">ANP (RM)<input data-gt="${esc(g)}|anp" data-money inputmode="decimal" value="${esc(liveFmt(x.anp))}"></label><label class="f">${esc(t('kpi.collected'))} (RM)<input data-gt="${esc(g)}|collected" data-money inputmode="decimal" value="${esc(liveFmt(x.collected))}"></label></div>
    <details><summary class="small">${esc(t('account.weightsHelp'))}</summary><div class="months">${x.weights.map((w, i) => `<label class="f">${esc(monthName(i))}<input data-gw="${esc(g)}|${i}" inputmode="decimal" value="${esc(w)}"></label>`).join('')}</div></details>
    <div class="btns"><button class="b" data-savegroup="${esc(g)}">${esc(t('save'))}</button></div></div>`; }).join('')}
  ${S.role === 'head' ? `<div class="panel"><div class="row"><label class="f">${esc(t('groups.newName'))}<input id="newGroup" value="${esc(S.draft.newGroup || '')}"></label></div><div class="btns"><button class="b ghost" data-act="addGroup">${esc(t('groups.add'))}</button></div></div>` : ''}`;
}
async function saveGroup(g) {
  const x = S.draft['g_' + g] || groupTarget(g), body = { anp: num(x.anp), collected: num(x.collected), weights: x.weights.map(num) };
  if (body.anp < 0 || body.collected < 0 || body.weights.some(w => w < 0)) { toast(t('val.number'), 'bad'); return; }
  if (S.role === 'head' && S.draft['n_' + g] != null && String(S.draft['n_' + g]).trim()) body.name = String(S.draft['n_' + g]).trim();
  if (await writeDoc('groups/' + g, body)) { S.draft['g_' + g] = null; S.draft['n_' + g] = null; toast(t('msg.saved')); }
}
async function addGroup() {
  const name = String(S.draft.newGroup || '').trim(); if (!name) { toast(t('val.empty'), 'bad'); return; }
  const id = 'g' + Date.now().toString(36);
  if (await writeDoc('groups/' + id, { name, anp: 0, collected: 0, weights: Array(12).fill(1) }, 'set')) { S.draft.newGroup = null; toast(t('msg.saved')); }
}
function settingsPanel() {
  const c = S.draft.cfg || CFG(), cur = (S.notify && S.notify.url) || '', v = S.draft.notifyUrl != null ? S.draft.notifyUrl : cur;
  return `<h2>${esc(t('account.admin'))}</h2><form class="panel" novalidate><div class="row">
    <label class="f">${esc(t('account.year'))}<input data-c="year" inputmode="numeric" value="${esc(c.year)}"></label>
    <label class="f">${esc(t('account.goalDeadline'))}<input type="date" data-c="goalDeadline" value="${esc(c.goalDeadline)}"></label>
    <label class="f">${esc(t('account.newAgentDays'))}<input data-c="newAgentDays" inputmode="numeric" value="${esc(c.newAgentDays)}"></label>
    <label class="f">${esc(t('account.green'))}<input data-c="green" inputmode="decimal" value="${esc(c.green)}"></label>
    <label class="f">${esc(t('account.yellow'))}<input data-c="yellow" inputmode="decimal" value="${esc(c.yellow)}"></label></div>
    ${S.errs.cfg ? `<div class="err">${esc(S.errs.cfg)}</div>` : ''}<div class="btns"><button type="button" class="b" data-act="saveCfg">${esc(t('save'))}</button></div></form>
  <h2>${esc(t('notify.title'))}</h2><div class="panel"><p class="small muted">${esc(t('notify.help'))}</p><p class="small">${esc(cur ? t('notify.on') : t('notify.off'))}</p>
    <label class="f">${esc(t('notify.url'))}<input id="notifyUrl" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/.../exec" value="${esc(v)}"></label>
    ${S.errs.notify ? `<div class="err">${esc(S.errs.notify)}</div>` : ''}<div class="btns"><button class="b" data-act="saveNotify">${esc(t('save'))}</button></div></div>`;
}
async function saveCfg() {
  const c = S.draft.cfg; if (!c) { toast(t('msg.saved')); return; }
  const body = { year: Math.round(num(c.year)), goalDeadline: c.goalDeadline, newAgentDays: Math.round(num(c.newAgentDays)), green: num(c.green), yellow: num(c.yellow) };
  if (body.year < 2026 || !(body.yellow > 0 && body.yellow < body.green && body.green <= 1.5)) { S.errs.cfg = t('val.cfg'); render(); return; }
  S.errs.cfg = null; if (await writeDoc('config/settings', body, 'set')) { S.draft.cfg = null; toast(t('msg.saved')); }
}
async function saveNotify() {
  const v = String(S.draft.notifyUrl != null ? S.draft.notifyUrl : ((S.notify && S.notify.url) || '')).trim();
  if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v)) { S.errs.notify = t('notify.bad'); render(); return; }
  S.errs.notify = null; if (await writeDoc('config/notify', { url: v }, 'set')) { S.draft.notifyUrl = null; toast(t('msg.saved')); }
}
async function saveProf() {
  const p = S.draft.prof || S.members[S.uid] || { name: S.googleName || '' }; if (!String(p.name || '').trim()) { S.errs.prof = t('val.name'); render(); return; }
  S.errs.prof = null;
  if (await writeDoc('members/' + S.uid, Object.assign({ name: String(p.name).trim(), code: String(p.code || '').trim(), joinDate: p.joinDate || '', email: S.email, role: S.role }, stamp()), 'set')) { S.draft.prof = null; toast(t('msg.saved')); }
}

/* ============ EXPORT (language chosen at export) ============ */
function exportPanel(kind, u) {
  if (!S.dl) return '';
  const lx = S.draft.exLang || LANG;
  return `<h2>${esc(t('export.title'))}</h2><div class="panel"><p class="small muted">${esc(t('export.help'))}</p><label class="f" style="max-width:220px">${esc(t('export.lang'))}<select data-exlang>${LANGS.map(l => `<option value="${l}" ${l === lx ? 'selected' : ''}>${l === 'zh' ? '中文报告' : 'English Report'}</option>`).join('')}</select></label>
  <div class="btns">${['csv', 'xlsx', 'html'].map(f => `<button class="b ghost" data-export="${kind}|${f}|${esc(u || '')}">${esc(t('export.' + f))}</button>`).join('')}</div><p class="small muted">${esc(t('export.pdfNote'))}</p></div>`;
}
function exportRows(kind, u, L) {
  const T = (k, v) => tl(L, k, v), r2 = n => Math.round(n * 100) / 100;
  if (kind === 'team') {
    const scope = S.role === 'head' ? S.teamGroup : S.role === 'gm' ? S.group : '';
    const head = [T('name'), T('account.code'), T('group'), T('role'), T('goals:statusLbl'), T('kpi.annualTarget') + ' ANP', T('kpi.actual') + ' ANP', T('kpi.achievement'), T('kpi.annualTarget') + ' ' + T('kpi.collected'), T('kpi.actual') + ' ' + T('kpi.collected'), T('kpi.caseCount'), T('alerts.title')];
    const rows = teamIds(scope).map(x => { const g = goalOf(x), y = ytd(x); return [nameOf(x), (S.members[x] || {}).code || '', groupName((S.members[x] || {}).group), T('roles.' + roleOfUid(x)), T('status.' + ((g && g.status) || 'none')), hasGoal(g) ? num(g.anp) : '', r2(y.anp), hasGoal(g) && num(g.anp) ? pct(y.anp / num(g.anp)) : '', hasGoal(g) ? num(g.collected) : '', r2(y.col), y.cases, T('alert.' + alertOf(x).lv)]; });
    return { title: T('export.teamTitle', { y: YR() }) + (scope ? ' · ' + groupName(scope) : ''), file: T('export.teamFile'), head, rows };
  }
  const id = kind === 'me' ? S.uid : u, g = goalOf(id) || {}, y = ytd(id), rep = S.reports[id] || {};
  const head = [T('reports:month'), T('goals:monthlyGoal') + ' ANP', T('kpi.actual') + ' ANP', T('kpi.actual') + ' ' + T('kpi.collected'), T('kpi.caseCount'), T('reports:m.reflect'), T('reports:m.plan')];
  const rows = Array.from({ length: 12 }, (_, i) => { const k = monthKey(YR(), i), a = monthActual(id, k), mr = (rep.monthly || {})[k] || {}; return [`${tl(L, 'months')[i]} ${YR()}`, num((g.monthly || [])[i]) || (g.anp ? r2(num(g.anp) / 12) : ''), a.anp, a.col, a.cases, mr.reflect || '', mr.plan || '']; });
  const summary = [[T('kpi.annualTarget') + ' ANP', g.anp || ''], [T('kpi.annualTarget') + ' ' + T('kpi.collected'), g.collected || ''], [T('kpi.caseCount'), g.cases || ''], [T('kpi.actual') + ' ANP', r2(y.anp)], [T('goals:statusLbl'), T('status.' + (g.status || 'none'))], [T('goals:f.why'), g.why || '']];
  return { title: T('export.personalTitle', { y: YR(), name: nameOf(id) }), file: T('export.personalFile') + '_' + nameOf(id).replace(/[\\/:*?"<>|]/g, ''), head, rows, summary };
}
async function doExport(kind, fmt, u) {
  const L = S.draft.exLang || LANG, R = exportRows(kind, u, L), date = ymd(today()), filename = `${R.file}_${date}.${fmt}`;
  const fmtCell = v => typeof v === 'number' ? money(v) : v;
  let data;
  try {
    if (fmt === 'csv') { const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; data = '﻿' + [[R.title], []].concat(R.summary ? R.summary.concat([[]]) : [], [R.head], R.rows).map(r => r.map(q).join(',')).join('\r\n'); }
    else if (fmt === 'xlsx') { await loadXlsx(); const X = window.XLSX, ws = X.utils.aoa_to_sheet([[R.title], []].concat(R.summary ? R.summary.concat([[]]) : [], [R.head], R.rows)); for (const k in ws) if (k[0] !== '!' && typeof ws[k].v === 'number') ws[k].z = '#,##0.00'; const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Report'); data = new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' })); }
    else data = `<!DOCTYPE html><html lang="${L === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><title>${esc(R.title)}</title><style>body{font:13px/1.5 "Noto Sans SC","PingFang SC","Microsoft YaHei",Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;color:#1240e0}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #ccd;padding:5px 7px;text-align:left;vertical-align:top}th{background:#eef2ff}td{white-space:pre-wrap}@page{size:A4 landscape;margin:12mm}</style></head><body><h1>${esc(R.title)}</h1><p>${esc(tl(L, 'export.generated', { d: fmtDate(date, L) }))}</p>${R.summary ? `<table>${R.summary.map(r => `<tr><th>${esc(r[0])}</th><td>${esc(fmtCell(r[1]))}</td></tr>`).join('')}</table>` : ''}<table><thead><tr>${R.head.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${R.rows.map(r => `<tr>${r.map(x => `<td>${esc(fmtCell(x))}</td>`).join('')}</tr>`).join('')}</tbody></table><p style="color:#666">${esc(tl(L, 'export.printHint'))}</p></body></html>`;
    await S.dl.save({ filename, data }); toast(t('export.saved'));
  } catch (e) { console.error(e); toast(t('export.failed'), 'bad'); }
}
let xlsxP = null;
function loadXlsx() { if (window.XLSX) return Promise.resolve(); if (!xlsxP) xlsxP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); return xlsxP; }
const fileSaver = { save: async ({ filename, data }) => { const blob = data instanceof Blob ? data : new Blob([data]); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); return { status: 'saved' }; } };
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
    <div class="panel" style="margin-top:18px"><strong>${esc(t('demo.tryTitle'))}</strong><p class="small muted" style="margin:4px 0 10px">${esc(t('demo.tryHelp'))}</p><button class="b ghost" data-act="demoPick">${esc(t('demo.tryBtn'))}</button></div>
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
    if (S.authMode === 'register') { await firebase.auth().createUserWithEmailAndPassword(email, pw); try { const r = await firebase.firestore().doc('roster/' + email).get(); S.db = S.db || fbDb(firebase.firestore()); await notifyScript({ type: 'register', email, group: r.exists ? r.data().group : '' }); } catch (x) { } }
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
async function signIn() {
  const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await firebase.auth().signInWithPopup(p); location.reload(); }
  catch (e) { if (e && /popup-blocked|operation-not-supported/.test(e.code || '')) { try { await firebase.auth().signInWithRedirect(p); } catch (x) { toast(t('login.failed'), 'bad'); } } else if (e && !/popup-closed|cancelled-popup/.test(e.code || '')) { console.error(e); toast(t('login.failed'), 'bad'); } }
}


/* ============ demo mode (try without registering; sample data in memory, nothing saved) ============ */
const DEMO = (() => { try { return /^#demo/.test(location.hash) || sessionStorage.getItem('pcc.demo') ? (sessionStorage.getItem('pcc.demo') || 'pick') : ''; } catch (e) { return /^#demo/.test(location.hash) ? 'pick' : ''; } })();
const DEMO_DAY = new Date(2027, 4, 14);
function demoDb() {
  const store = {}, subs = [];
  const fire = () => setTimeout(() => subs.forEach(f => f()), 0);
  const cp = x => x == null ? x : JSON.parse(JSON.stringify(x));
  const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], b[k]); else a[k] = b[k]; } return a; };
  const snap = p => ({ id: p.split('/').pop(), exists: p in store, data: () => cp(store[p]), metadata: { fromCache: false } });
  const doc = p => ({ id: p.split('/').pop(), path: p, get: async () => snap(p),
    set: async d => { store[p] = cp(d); fire(); }, update: async d => { store[p] = store[p] ? merge(store[p], cp(d)) : cp(d); fire(); },
    delete: async () => { delete store[p]; fire(); }, onSnapshot: n => { const f = () => n(snap(p)); subs.push(f); setTimeout(f, 0); return () => { }; } });
  const coll = (p, fl = []) => ({ where: (f, op, v) => coll(p, fl.concat([[f, v]])),
    onSnapshot: n => { const f = () => { const docs = Object.keys(store).filter(k => k.startsWith(p + '/') && k.split('/').length === 2 && fl.every(([a, b]) => store[k][a] === b)).map(snap); n({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }); }; subs.push(f); setTimeout(f, 0); return () => { }; } });
  return { doc, collection: p => coll(p), store };
}
function demoSeed(store) {
  const y = 2027, mk = m => `${y}-${pad(m)}`;
  store['groups/cbl'] = { name: 'CBL Group', anp: 1000000, collected: 750000, weights: Array(12).fill(1) };
  store['groups/eric'] = { name: 'Eric Goh 组', anp: 600000, collected: 450000, weights: Array(12).fill(1) };
  store['groups/onghui'] = { name: 'Onghui Huang 组', anp: 0, collected: 0, weights: Array(12).fill(1) };
  const ppl = [
    ['demo-me', 'demo@gmail.com', 'partner', 'cbl', 'um@demo', 'Wong Jia Hui', 150000, 112500, [9800, 12000, 8600, 15500, 4200]],
    ['demo-gm', 'gm@demo', 'gm', 'cbl', '', 'GM (Demo)', 300000, 225000, [28000, 31000, 22000, 35000, 12000]],
    ['d-um', 'um@demo', 'um', 'cbl', 'um@demo', 'Lee Mei Ling', 200000, 150000, [15000, 18000, 16500, 21000, 7000]],
    ['d-p2', 'p2@demo', 'partner', 'cbl', 'um@demo', 'Tan Wei Jie', 120000, 90000, [6000, 4500, 3000, 5200, 0]],
    ['d-p3', 'p3@demo', 'partner', 'cbl', '', 'Siti Aisyah', 100000, 75000, [9500, 10200, 7800, 11000, 6500]],
    ['d-p4', 'p4@demo', 'partner', 'cbl', '', 'Kelvin Ng', 0, 0, [2000, 0, 1500, 0, 0]],
    ['d-e1', 'e1@demo', 'partner', 'eric', '', 'Eric 组伙伴', 120000, 90000, [8000, 9000, 9500, 10000, 3000]]];
  ppl.forEach(([u, email, role, group, unit, name, anp, col, months], i) => {
    store['members/' + u] = { name, email, role, group, unit, code: String(6100000 + i * 137), joinDate: u === 'demo-me' ? '2027-05-10' : '2024-03-01' };
    const m = {}; months.forEach((a, k) => { if (a) m[mk(k + 1)] = { anp: a, collected: Math.round(a * 0.78), cases: Math.max(1, Math.round(a / 4500)) }; });
    store['production/' + u] = { months: m, group, unit };
    if (anp && u !== 'demo-me') store['goals/' + u] = { status: 'confirmed', anp, collected: col, cases: Math.round(anp / 4500), recruits: 2, why: '', monthly: Array(12).fill(''), avgCase: 4500, presToClose: 30, apptToPres: 60, weekly: {}, group, unit };
    store['roster/' + email] = { email, role, group, unit };
  });
  const days = {}; for (let i = 1; i <= 10; i++) { const d = addDays(DEMO_DAY, -i); if (d.getDay() % 6) days[ymd(d)] = { rec: i % 3 ? 0 : 1, appt: 2 + (i % 3), pres: 1 + (i % 2), close: i % 4 ? 0 : 1, anp: i % 4 ? 0 : 4800, note: '' }; }
  store['activity/demo-me'] = { days, group: 'cbl', unit: 'um@demo' };
  store['activity/demo-gm'] = { days, group: 'cbl', unit: '' };
  const wk = { [isoWeek(addDays(weekStart(DEMO_DAY), -7))]: { wins: '成交 1 份医疗卡', issues: '', next: '约 3 位老客户做保单检查', help: '', at: ymd(addDays(DEMO_DAY, -6)) } }, mo = { [mk(4)]: { wins: '4 月完成 3 个案件', issues: '', next: '5 月多约见新客户', help: '', at: ymd(new Date(y, 4, 2)) } };
  store['reports/demo-me'] = { weekly: wk, monthly: mo, group: 'cbl', unit: 'um@demo' };
  store['reports/demo-gm'] = { weekly: wk, monthly: mo, group: 'cbl', unit: '' };
  store['goalReq/d-p3'] = { state: 'pending', at: ymd(addDays(DEMO_DAY, -2)), reason: '上半年有两个大单延后，想把全年目标调整一下', from: { anp: 100000, collected: 75000, cases: 22 }, to: { anp: 90000, collected: 67500, cases: 20 }, applied: false, name: 'Siti Aisyah', group: 'cbl', unit: '' };
  store['groups/eric'].actual = { anp: 39500, collected: 30810 };
}
function startDemo(role) {
  try { sessionStorage.setItem('pcc.demo', role); } catch (e) { }
  const db = demoDb(); demoSeed(db.store);
  S.demo = role; S.db = db; S.dl = fileSaver; S.gate = null;
  if (role === 'gm') { S.uid = 'demo-gm'; S.email = 'gm@demo'; S.role = 'gm'; S.group = 'cbl'; S.unit = ''; }
  else { S.uid = 'demo-me'; S.email = 'demo@gmail.com'; S.role = 'partner'; S.group = 'cbl'; S.unit = 'um@demo'; }
  S.cfg = null;
  const C = ['members', 'goals', 'activity', 'reports', 'production', 'coaching', 'feedback', 'goalReq', 'rank'];
  if (role === 'gm') { C.forEach(c => subQuery(c, S.db.collection(c).where('group', '==', 'cbl'))); subQuery('roster', S.db.collection('roster').where('group', '==', 'cbl')); subQuery('groups', S.db.collection('groups')); subDoc('dhg/total', d => { S.dhg = d; }); }
  else { for (const c of C) subDoc(`${c}/${S.uid}`, d => { S[c] = d ? { [S.uid]: d } : {}; }); subDoc('groups/cbl', d => { S.groups = d ? { cbl: d } : {}; }); }
  if (/^#demo/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#home');
  route();
}
function exitDemo() { try { sessionStorage.removeItem('pcc.demo'); } catch (e) { } location.hash = ''; location.reload(); }
function demoBar() {
  if (!S.demo) return '';
  return `<div class="notice" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px"><span style="flex:1 1 260px"><strong>${esc(t('demo.bar'))}</strong> ${esc(t('demo.barHelp', { d: fmtDate(ymd(DEMO_DAY)) }))}</span>
  <button class="b ghost sm" data-act="${S.demo === 'gm' ? 'demoPartner' : 'demoGm'}">${esc(t(S.demo === 'gm' ? 'demo.asPartner' : 'demo.asGm'))}</button>
  <button class="b sm" data-act="demoRegister">${esc(t('demo.register'))}</button></div>`;
}
function vDemoPick() {
  return `<div class="panel zone" style="max-width:560px"><h1>${esc(t('demo.title'))}</h1><p>${esc(t('demo.lead'))}</p>
  <div class="btns" style="flex-direction:column;align-items:stretch"><button class="b" data-act="demoPartner">${esc(t('demo.pickPartner'))}</button><button class="b ghost" data-act="demoGm">${esc(t('demo.pickGm'))}</button></div>
  <p class="small muted" style="margin-top:16px">${esc(t('demo.note'))}</p><p><button class="link" data-act="exitDemo">${esc(t('demo.back'))}</button></p></div>`;
}

/* ---- Firebase adapter: the small API the app uses (doc, collection, where) ---- */
function fbDb(fs) {
  const snap = s => ({ id: s.id, exists: s.exists, data: () => s.data(), metadata: s.metadata });
  const wrapQ = q => ({ where: (f, op, v) => wrapQ(q.where(f, op, v)), onSnapshot: (n, e) => q.onSnapshot(r => n({ docs: r.docs.map(snap), size: r.size, empty: r.empty, metadata: r.metadata }), e) });
  const doc = p => { const r = fs.doc(p); return { id: r.id, path: p, get: async () => snap(await r.get()), set: d => r.set(d), update: d => r.set(d, { merge: true }), delete: () => r.delete(), onSnapshot: (n, e) => r.onSnapshot(s => n(snap(s)), e) }; };
  return { doc, collection: p => wrapQ(fs.collection(p)) };
}

/* ============ render + routing ============ */
function render() {
  renderPending = false; renderChrome();
  const main = $('#main');
  if (S.gate) { main.innerHTML = S.gate === 'demo' ? vDemoPick() : vGate(S.gate); return; }
  if (!S.db || !S.uid) { main.innerHTML = `<div class="empty">${esc(t('loading'))}</div>`; return; }
  const v = S.view, top = demoBar() + (S.slow ? `<div class="notice">${esc(t('err.slow'))}</div>` : '');
  main.innerHTML = top + (v === 'goals' ? vGoals() : v === 'activity' ? vActivity() : v === 'reports' ? vReports() : v === 'team' ? vTeam() : v === 'account' ? vAccount() : v === 'import' ? vImport() : vHome());
}
function route() { const h = (location.hash || '').slice(1), vs = VIEWS(); S.view = vs.includes(h) ? h : vs[0]; if (S.view !== 'team') S.sel = null; S.errs = {}; render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', () => { if (!S.gate) route(); });
async function setLang(l) {
  if (!LANGS.includes(l) || l === LANG) return;
  LANG = l; try { localStorage.setItem('pcc.lang', l); } catch (e) { }
  render();
  if (S.db && S.uid && !S.gate) await writeDoc('prefs/' + S.uid, { lang: l }, 'merge', true);
}

/* ============ events ============ */
document.addEventListener('click', e => {
  const lb = e.target.closest('.lang button,[data-setlang]'); if (lb) { setLang(lb.dataset.lang || lb.dataset.setlang); return; }
  const a = e.target.closest('[data-act]'), act = a && a.dataset.act;
  const acts = {
    splitMonths: () => { const d = goalDraft(), w = groupTarget(S.group).weights, tw = w.reduce((x, y) => x + num(y), 0) || 12; d.monthly = w.map(x => money(num(d.anp) * num(x) / tw)); render(); },
    saveDraft: () => saveGoal('draft'), submitGoal: () => saveGoal('submit'), confirmGoal: () => saveGoal('confirm'), requestChange,
    cancelReq: async () => { if (await confirmBox(t('goals:cancelAsk'))) writeDoc('goalReq/' + S.uid, { state: 'cancelled' }); },
    saveAct, saveWr: () => saveRep('w'), saveMr: () => saveRep('m'),
    back: () => { S.sel = null; S.draft.fb = S.draft.note = S.draft.reqNote = null; render(); },
    sendFb, addNote, addAction, saveProd, saveProf, saveCfg, saveNotify, saveRos, addGroup,
    signIn, signOut: () => S.demo ? exitDemo() : firebase.auth().signOut().then(() => { location.hash = ''; location.reload(); }),
    demoRegister: () => { try { sessionStorage.removeItem('pcc.demo'); } catch (e) { } location.hash = '#register'; location.reload(); }, demoPick: () => { S.gate = 'demo'; render(); }, demoPartner: () => { try { sessionStorage.setItem('pcc.demo', 'partner'); } catch (e) { } location.hash = ''; location.reload(); }, demoGm: () => { try { sessionStorage.setItem('pcc.demo', 'gm'); } catch (e) { } location.hash = ''; location.reload(); }, exitDemo,
    modeRegister: () => { S.authMode = 'register'; S.loginErr = S.loginMsg = null; render(); },
    modeLogin: () => { S.authMode = 'login'; S.loginErr = S.loginMsg = null; render(); }, forgotPw,
    install: () => { if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; render(); }); } }
  };
  if (act && acts[act]) { acts[act](); return; }
  const q = (attr) => e.target.closest(`[${attr}]`);
  let el;
  if ((el = q('data-step'))) { const [k, dlt] = el.dataset.step.split('|'); const v = S.draft.actVals || (S.draft.actVals = {}); v[k] = Math.max(0, num(v[k]) + Number(dlt)); const o = document.querySelector(`[data-out="${k}"]`); if (o) o.textContent = v[k]; return; }
  if ((el = q('data-sel'))) { S.sel = el.dataset.sel; S.draft.prod = null; render(); window.scrollTo(0, 0); return; }
  if ((el = q('data-toggle'))) { toggleAction(...el.dataset.toggle.split('|')); return; }
  if ((el = q('data-decide'))) { decide(el.dataset.decide); return; }
  if ((el = q('data-rdim'))) { S.rankDim = el.dataset.rdim; render(); return; }
  if ((el = q('data-rper'))) { S.rankPer = el.dataset.rper; render(); return; }
  if ((el = q('data-tg'))) { S.teamGroup = el.dataset.tg; render(); return; }
  if ((el = q('data-teamgo'))) { S.teamGroup = el.dataset.teamgo; location.hash = 'team'; return; }
  if ((el = q('data-export'))) { const [k, f, u] = el.dataset.export.split('|'); doExport(k, f, u); return; }
  if ((el = q('data-savegroup'))) { saveGroup(el.dataset.savegroup); return; }
  if ((el = q('data-rmros'))) { rmRos(el.dataset.rmros); return; }
  if ((el = q('data-editros'))) { const r = S.roster[el.dataset.editros]; if (r) { S.draft.ros = { email: r.email, role: r.role, group: r.group || 'cbl', unit: r.role === 'partner' ? r.unit || '' : '' }; render(); setTimeout(() => { const i = $('#rosEmail'); if (i) i.scrollIntoView({ block: 'center' }); }, 50); } }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter') { const sel = e.target.closest && e.target.closest('tr[data-sel]'); if (sel) { S.sel = sel.dataset.sel; render(); } } });
document.addEventListener('input', e => {
  const el = e.target, ds = el.dataset;
  if ('money' in ds) {
    const old = el.value, pos = el.selectionStart == null ? old.length : el.selectionStart, keep = old.slice(0, pos).replace(/[^\d.]/g, '').length, nv = liveFmt(old);
    if (nv !== old) { el.value = nv; let c = 0, p = 0; while (p < nv.length && c < keep) { if (/[\d.]/.test(nv[p])) c++; p++; } try { el.setSelectionRange(p, p); } catch (x) { } }
  }
  if (el.closest('#goalForm')) {
    const d = goalDraft(); if (ds.k) d[ds.k] = el.value; if (ds.m != null) d.monthly[+ds.m] = el.value; if (ds.w) d.weekly[ds.w] = el.value;
    const c = calcWeekly(d); document.querySelectorAll('[data-calc]').forEach(s => { const k = s.dataset.calc; s.textContent = t('goals:calc', { n: c[k] || '—' }); const inp = document.querySelector(`[data-w="${k}"]`); if (inp) inp.placeholder = c[k] || ''; });
    return;
  }
  const map = { fbText: 'fb', noteText: 'note', acText: 'acText', acOwner: 'acOwner', notifyUrl: 'notifyUrl', reqNote: 'reqNote', newGroup: 'newGroup' };
  if (map[el.id]) { S.draft[map[el.id]] = el.value; return; }
  if (el.id === 'rosEmail') { (S.draft.ros = S.draft.ros || {}).email = el.value; return; }
  if (ds.v) { (S.draft.actVals = S.draft.actVals || {})[ds.v] = el.value; return; }
  if (ds.wr) { S.draft.wr = S.draft.wr || Object.assign({}, ((S.reports[S.uid] || {}).weekly || {})[S.draft.rep.week] || {}); S.draft.wr[ds.wr] = el.value; return; }
  if (ds.mr) { S.draft.mr = S.draft.mr || Object.assign({}, ((S.reports[S.uid] || {}).monthly || {})[S.draft.rep.month] || {}); S.draft.mr[ds.mr] = el.value; return; }
  if (ds.prod) { (S.draft.prod = S.draft.prod || {})[ds.prod] = el.value; return; }
  if (ds.p) { S.draft.prof = S.draft.prof || Object.assign({}, S.members[S.uid] || { name: S.googleName || '' }); S.draft.prof[ds.p] = el.value; return; }
  if (ds.c) { S.draft.cfg = S.draft.cfg || JSON.parse(JSON.stringify(CFG())); S.draft.cfg[ds.c] = el.value; return; }
  if (ds.gt) { const [g, f] = ds.gt.split('|'); const x = S.draft['g_' + g] || (S.draft['g_' + g] = JSON.parse(JSON.stringify(groupTarget(g)))); x[f] = el.value; return; }
  if (ds.gw) { const [g, i] = ds.gw.split('|'); const x = S.draft['g_' + g] || (S.draft['g_' + g] = JSON.parse(JSON.stringify(groupTarget(g)))); x.weights[+i] = el.value; return; }
  if (ds.gn) { S.draft['n_' + ds.gn] = el.value; return; }
});
document.addEventListener('change', e => {
  const el = e.target, ds = el.dataset;
  if (ds.a === 'date') { S.draft.act.date = el.value || ymd(today()); S.draft.actVals = null; render(); }
  else if (ds.r === 'week') { S.draft.rep.week = el.value; S.draft.wr = null; render(); }
  else if (ds.r === 'month') { S.draft.rep.month = el.value; S.draft.mr = null; render(); }
  else if ('exlang' in ds) S.draft.exLang = el.value;
  else if (el.id === 'acDue') S.draft.acDue = el.value;
  else if (el.id === 'csvIn' && el.files[0]) importCsv(el.files[0]);
  else if (el.id === 'rosRole' || el.id === 'rosGroup' || el.id === 'rosUnit') { const d = S.draft.ros = S.draft.ros || {}; d[{ rosRole: 'role', rosGroup: 'group', rosUnit: 'unit' }[el.id]] = el.value; if (el.id !== 'rosUnit') { if (el.id === 'rosGroup') d.unit = ''; render(); } }
});

let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; schedule(); });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));

/* ============ boot ============ */
(async () => {
  try { const l = localStorage.getItem('pcc.lang'); if (LANGS.includes(l)) LANG = l; else if (!/^zh/i.test(navigator.language || '')) LANG = 'en'; } catch (e) { }
  try { await loadLocales(); } catch (e) { $('#boot').textContent = 'Could not load language files · 无法载入语言文件'; return; }
  if (DEMO) { if (DEMO === 'pick') { S.gate = 'demo'; render(); } else startDemo(DEMO); return; }
  if (!window.firebase || !window.FIREBASE_CONFIG || !window.FIREBASE_CONFIG.apiKey) { $('#boot').textContent = 'Firebase not configured · 尚未设定 Firebase'; return; }
  firebase.initializeApp(window.FIREBASE_CONFIG);
  try { await firebase.auth().getRedirectResult(); } catch (e) { console.error(e); }
  const u = await new Promise(res => { const off = firebase.auth().onAuthStateChanged(x => { off(); res(x); }); });
  if (!u) { if (location.hash === '#register') S.authMode = 'register'; S.gate = 'login'; render(); return; }
  S.uid = u.uid; S.email = String(u.email || '').toLowerCase(); S.googleName = u.displayName || '';
  S.db = fbDb(firebase.firestore()); S.dl = fileSaver;
  const isHead = !!HEAD_EMAIL && S.email === HEAD_EMAIL && u.emailVerified;
  let ros = null; try { const r = await S.db.doc('roster/' + S.email).get(); ros = r.exists ? r.data() : null; } catch (e) { ros = null; }
  if (isHead) { S.role = 'head'; S.group = (ros && ros.group) || 'cbl'; S.unit = ''; }
  else if (ros && ['gm', 'um', 'partner', 'assistant'].includes(ros.role)) { S.role = ros.role; S.group = ros.group || ''; S.unit = ros.role === 'um' ? S.email : (ros.unit || ''); }
  else { S.gate = 'denied'; render(); return; }
  const slowT = setTimeout(() => { if (!S.loadedAt) { S.slow = true; render(); } }, 10000);
  subDoc('prefs/' + S.uid, d => { if (d && LANGS.includes(d.lang) && d.lang !== LANG) { LANG = d.lang; try { localStorage.setItem('pcc.lang', LANG); } catch (e) { } } clearTimeout(slowT); });
  subDoc('config/settings', d => { S.cfg = d; });
  const C = ['members', 'goals', 'activity', 'reports', 'production', 'coaching', 'feedback', 'goalReq', 'rank'];
  if (S.role === 'head') {
    C.forEach(c => subQuery(c, S.db.collection(c)));
    subQuery('roster', S.db.collection('roster')); subQuery('groups', S.db.collection('groups'));
    subDoc('dhg/total', d => { S.dhg = d; }); subDoc('config/notify', d => { S.notify = d; });
    subDoc('config/group', d => { S.oldGroup = d; }); subDoc('config/access', d => { S.oldAccess = d; });
  } else if (S.role === 'gm') {
    C.forEach(c => subQuery(c, S.db.collection(c).where('group', '==', S.group)));
    subQuery('roster', S.db.collection('roster').where('group', '==', S.group));
    subQuery('groups', S.db.collection('groups'));
    subDoc('dhg/total', d => { S.dhg = d; });
  } else if (S.role === 'um') {
    C.forEach(c => subQuery(c, S.db.collection(c).where('unit', '==', S.email)));
    subDoc('groups/' + S.group, d => { S.groups = d ? { [S.group]: d } : {}; });
  } else if (S.role === 'assistant') {
    subQuery('members', S.db.collection('members')); subQuery('production', S.db.collection('production')); subQuery('groups', S.db.collection('groups'));
    subDoc('dhg/total', d => { S.dhg = d; });
  } else {
    for (const c of C) subDoc(`${c}/${S.uid}`, d => { S[c] = d ? { [S.uid]: d } : {}; });
    if (S.group) subDoc('groups/' + S.group, d => { S.groups = d ? { [S.group]: d } : {}; });
  }
  // a member's own docs are always visible to them, even before their group stamp is set
  if (['gm', 'um'].includes(S.role)) for (const c of C) subDoc(`${c}/${S.uid}`, d => { if (d) S[c] = Object.assign({}, S[c], { [S.uid]: d }); });
  route();
})();
}
