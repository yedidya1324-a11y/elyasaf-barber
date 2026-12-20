/* =========================================================
   דשבורד ניהול – אליסף אמיר
   כל הנתונים דרך window.REPO (Supabase או מצב הדגמה).
   ========================================================= */
(function () {
  'use strict';
  const S = window.SITE || {}, U = REPO.util;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const ils = n => '₪' + Math.round(n || 0).toLocaleString('he-IL');
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const DAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const DS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const MON = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const STATUS = { pending: 'ממתין', completed: 'הושלם', cancelled: 'בוטל', no_show: 'לא הגיע' };
  const EXP_CATS = ['שכירות', 'ציוד ומוצרים', 'חשמל ומים', 'שיווק', 'אחר'];
  const INC_CATS = ['לקוח מזדמן', 'מוצר', 'טיפ', 'אחר'];
  const METHODS = ['מזומן', 'ביט', 'פייבוקס', 'אשראי'];
  const SITE_URL = new URL('../', location.href).href;

  /* ---------------- זמנים ---------------- */
  const t0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const tm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const heDate = d => d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  const shortDate = d => d.getDate() + '.' + (d.getMonth() + 1);
  const relDay = d => { const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - t0()) / 864e5); return n === 0 ? 'היום' : n === 1 ? 'מחר' : n === -1 ? 'אתמול' : 'יום ' + DAY[new Date(d).getDay()] + ' ' + shortDate(new Date(d)); };
  const weekStart = d => addD(new Date(new Date(d).setHours(0, 0, 0, 0)), -new Date(d).getDay());
  const monthStart = (d, k = 0) => new Date(d.getFullYear(), d.getMonth() + k, 1);
  function range(p, ref = new Date()) {
    if (p === 'day') { const a = new Date(ref); a.setHours(0, 0, 0, 0); return [a, addD(a, 1)]; }
    if (p === 'week') { const a = weekStart(ref); return [a, addD(a, 7)]; }
    return [monthStart(ref), monthStart(ref, 1)];
  }
  const inR = (iso, [a, b]) => { const x = new Date(iso); return x >= a && x < b; };
  /** תקופה קודמת "עד אותה נקודה": החודש עד היום מול החודש שעבר עד אותו יום (השוואה הוגנת) */
  function prevSame(p, ref = new Date()) {
    const [a, b] = range(p, ref), cut = new Date(Math.min(+b, +ref));
    if (p === 'month') { const pa = monthStart(ref, -1), pb = new Date(pa.getFullYear(), pa.getMonth(), cut.getDate(), cut.getHours(), cut.getMinutes()); return [pa, new Date(Math.min(+pb, +a))]; }
    const n = p === 'week' ? 7 : 1; return [addD(a, -n), addD(cut, -n)];
  }
  const curSame = (p, ref = new Date()) => { const [a, b] = range(p, ref); return [a, new Date(Math.min(+b, +ref))]; };

  /* ---------------- מצב ---------------- */
  let D = null;           // כל הנתונים
  const ui = { tab: 'today', cal: t0(), calMode: 'day', fin: 'month', more: 'occ', q: '', open: {}, dirty: false };
  const charts = {};
  let clientMap = new Map(), stats = null;

  function index() {
    clientMap = new Map(D.clients.map(c => [c.id, c]));
    D.appointments.sort((a, b) => a.start_at < b.start_at ? -1 : 1);
    stats = clientStats();
  }
  const cl = id => clientMap.get(id) || null;
  const svc = id => D.services.find(s => s.id === id);
  const busyCtx = (exceptId) => ({
    settings: D.settings,
    busy: [
      ...D.appointments.filter(a => a.id !== exceptId && (a.status === 'pending' || a.status === 'completed')).map(a => ({ s: +new Date(a.start_at), e: +new Date(a.end_at), kind: 'busy' })),
      ...D.time_blocks.map(b => ({ s: +new Date(b.start_at), e: +new Date(b.end_at), kind: b.kind }))
    ]
  });
  const waNum = p => { let d = U.normPhone(p); return d ? '972' + d.slice(1) : ''; };
  const wa = (phone, text) => 'https://wa.me/' + waNum(phone) + (text ? '?text=' + encodeURIComponent(text) : '');
  const fill = (tpl, o) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
  const firstName = n => String(n || '').split(' ')[0];

  /* ---------------- סטטיסטיקות לקוחות ---------------- */
  function clientStats() {
    const m = new Map();
    D.appointments.forEach(a => {
      if (!a.client_id) return;
      const x = m.get(a.client_id) || { done: [], noShow: 0, future: null, spent: 0, favs: {} };
      if (a.status === 'completed') { x.done.push(new Date(a.start_at)); x.spent += +a.price || 0; x.favs[a.service_name] = (x.favs[a.service_name] || 0) + 1; }
      if (a.status === 'no_show') x.noShow++;
      if (a.status === 'pending' && new Date(a.start_at) > new Date() && !x.future) x.future = a;
      m.set(a.client_id, x);
    });
    m.forEach(x => {
      x.done.sort((a, b) => a - b);
      x.last = x.done[x.done.length - 1] || null;
      x.first = x.done[0] || null;
      const gaps = x.done.slice(1).map((d, i) => (d - x.done[i]) / 864e5);
      x.avgGap = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
      x.since = x.last ? Math.floor((t0() - new Date(x.last).setHours(0, 0, 0, 0)) / 864e5) : null;
      x.fav = Object.entries(x.favs).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      // "מתגעגעים": לפי הקצב האישי (ממוצע + 7), ברירת מחדל 30 יום
      x.due = x.avgGap ? Math.max(x.avgGap + 7, 14) : 30;
      x.missing = !x.future && x.since !== null && x.since > x.due && x.since < 200;
    });
    return m;
  }

  /* ---------------- כספים ---------------- */
  function money([a, b]) {
    const tx = D.transactions.filter(t => inR(t.at, [a, b]));
    const inc = tx.filter(t => t.kind === 'income').reduce((s, t) => s + +t.amount, 0);
    const exp = tx.filter(t => t.kind === 'expense').reduce((s, t) => s + +t.amount, 0);
    const done = D.appointments.filter(x => x.status === 'completed' && inR(x.start_at, [a, b]));
    const chairMin = done.reduce((s, x) => s + (new Date(x.end_at) - new Date(x.start_at)) / 6e4, 0);
    const svcInc = tx.filter(t => t.kind === 'income' && t.appointment_id).reduce((s, t) => s + +t.amount, 0);
    const lost = D.appointments.filter(x => x.status === 'no_show' && inR(x.start_at, [a, b])).reduce((s, x) => s + +x.price, 0);
    const open = openMin([a, b]);
    return { inc, exp, net: inc - exp, margin: pct(inc - exp, inc), perChair: chairMin ? svcInc / (chairMin / 60) : 0, perOpen: open ? (inc - exp) / (open / 60) : 0, lost, done: done.length, tx };
  }
  /** דקות שנפתחו בטווח (עד עכשיו לכל היותר) ודקות שנתפסו */
  function openMin([a, b], untilNow = true) {
    const ctx = busyCtx(), end = untilNow ? new Date(Math.min(+b, Date.now())) : b;
    let m = 0;
    for (let d = new Date(a); d < end; d = addD(d, 1)) m += U.openMinutes(U.dkey(d), ctx);
    return m;
  }
  function occupancy([a, b]) {
    const open = openMin([a, b], false);
    const booked = D.appointments.filter(x => ['pending', 'completed', 'no_show'].includes(x.status) && inR(x.start_at, [a, b]))
      .reduce((s, x) => s + (new Date(x.end_at) - new Date(x.start_at)) / 6e4, 0);
    return { open, booked, pct: pct(booked, open) };
  }
  /** מפת חום: יום × שעה, 8 שבועות אחרונים */
  function heatmap() {
    const end = t0(), start = addD(end, -56), ctx = busyCtx();
    const cells = {}; // key d-h -> {open, booked}
    for (let d = new Date(start); d < end; d = addD(d, 1)) {
      const k = U.dkey(d), dow = d.getDay();
      U.windows(k, ctx).forEach(([x, y]) => { for (let h = Math.floor(x / 60); h * 60 < y; h++) { const o = Math.min(y, (h + 1) * 60) - Math.max(x, h * 60); if (o > 0) { const c = cells[dow + '-' + h] || (cells[dow + '-' + h] = { open: 0, booked: 0 }); c.open += o; } } });
    }
    D.appointments.forEach(a => {
      if (!['completed', 'no_show', 'pending'].includes(a.status)) return;
      const s = new Date(a.start_at); if (s < start || s >= end) return;
      let t = s.getHours() * 60 + s.getMinutes(); const e = t + (new Date(a.end_at) - s) / 6e4;
      while (t < e) { const h = Math.floor(t / 60), nx = Math.min(e, (h + 1) * 60), c = cells[s.getDay() + '-' + h]; if (c) c.booked += nx - t; t = nx; }
    });
    return cells;
  }

  /* ---------------- רינדור כללי ---------------- */
  const view = () => $('#view');
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2800); }
  function plus(amount, el) {
    const r = (el || document.body).getBoundingClientRect(), p = document.createElement('div');
    p.className = 'plus'; p.textContent = '+' + ils(amount); p.style.left = (r.left + r.width / 2 - 30) + 'px'; p.style.top = (r.top + (el ? 0 : r.height / 2)) + 'px';
    document.body.append(p); setTimeout(() => p.remove(), 1300);
  }
  function render() {
    if (!D) return;
    Object.values(charts).forEach(c => c.destroy()); for (const k in charts) delete charts[k];
    $$('.tabs button').forEach(b => { const on = b.dataset.tab === ui.tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    const low = D.inventory.filter(i => i.qty <= i.min_qty).length;
    $('#moreBadge').hidden = !low; $('#moreBadge').textContent = low;
    ui.dirty = false;
    ({ today: vToday, cal: vCal, money: vMoney, clients: vClients, more: vMore })[ui.tab]();
  }
  /** אזור נפתח שזוכר את מצבו גם אחרי רענון */
  const fold = (k, label, html) => html ? `<details class="fold" data-k="${k}" ${ui.open[k] ? 'open' : ''}><summary>${label}</summary>${html}</details>` : '';
  const table = (head, rows) => `<div class="tbl"><table><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const arrow = (a, b, lowGood) => b ? `<span class="${a === b ? 'mute' : (a > b) !== !!lowGood ? 'up' : 'down'}">${a >= b ? '▲' : '▼'} ${Math.abs(pct(a - b, Math.abs(b)))}%</span>` : '<span class="mute">אין נתון קודם</span>';
  const kpi = (label, val, sub = '', cls = '') => `<div class="kpi ${cls}"><span>${label}</span><b>${val}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;

  function apRow(a, opts = {}) {
    const c = cl(a.client_id), s = new Date(a.start_at), now = new Date();
    const isNow = a.status === 'pending' && s <= now && new Date(a.end_at) > now;
    const ns = c && stats.get(c.id)?.noShow;
    return `<div class="ap ${a.status}${isNow ? ' now' : ''}" data-ap="${a.id}">
      <time>${tm(s)}</time>
      <div class="t"><b>${esc(c ? c.name : 'לקוח מזדמן')}</b>${ns ? ` <span class="tag red">${ns} הברזות</span>` : ''}<small>${esc(a.service_name)} · ${ils(a.price)}${opts.date ? ' · ' + relDay(s) : ''}${a.note ? ' · הערה: ' + esc(a.note) : ''}</small></div>
      <div class="acts">${a.status === 'pending'
        ? `<button class="icon-btn" data-act="done" aria-label="הושלם" title="הושלם">✓</button><button class="icon-btn" data-act="menu" aria-label="פעולות" title="פעולות">⋯</button>`
        : `<span class="st ${a.status}">${STATUS[a.status]}</span><button class="icon-btn" data-act="menu" aria-label="פעולות">⋯</button>`}</div>
    </div>`;
  }

  /* ================= היום ================= */
  function vToday() {
    const now = new Date(), today = range('day'), cfg = D.settings;
    const list = D.appointments.filter(a => inR(a.start_at, today) && a.status !== 'cancelled');
    const left = list.filter(a => a.status === 'pending'), over = list.filter(a => a.status !== 'pending'), tp = tips();
    const m = money(today), occ = occupancy(today);
    const goal = cfg.dailyGoal || 900, prog = Math.min(1, m.inc / goal), C = 2 * Math.PI * 46;
    const next = D.appointments.find(a => a.status === 'pending' && new Date(a.end_at) > now);
    const h = now.getHours(), hello = h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : 'ערב טוב';
    const tomorrow = D.appointments.filter(a => a.status === 'pending' && inR(a.start_at, range('day', addD(now, 1))));
    const gaps = gapSlots();
    const bdays = D.clients.filter(c => c.birthday && U.bdayDiff(now, c.birthday) <= 2 && daysToBday(c.birthday) >= 0 && daysToBday(c.birthday) <= 2);
    const missing = D.clients.filter(c => stats.get(c.id)?.missing).length;
    const low = D.inventory.filter(i => i.qty <= i.min_qty);
    view().innerHTML = `
      <div class="hello"><div><p class="mute small">${heDate(now)}</p><h1>${hello}, אליסף</h1></div>
        <button class="btn sm ghost" id="wrapBtn">סגירת יום</button></div>
      <div class="card goal">
        <div class="ring"><svg viewBox="0 0 108 108"><circle class="bg" cx="54" cy="54" r="46"/><circle class="fg" cx="54" cy="54" r="46" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${C * (1 - prog)}"/></svg>
          <div><b>${Math.round(prog * 100)}%</b><small>מהיעד</small></div></div>
        <div class="goal-txt"><b style="font-size:22px">${ils(m.inc)} <span class="mute" style="font-size:14px;font-weight:400">מתוך ${ils(goal)}</span></b>
          <span class="mute">${list.filter(a => a.status === 'completed').length} מתוך ${list.length} תורים הושלמו · תפוסה ${occ.pct}%</span>
          ${prog >= 1 ? '<span class="up">עברת את יעד היום!</span>' : next ? `<span>הבא: <b>${esc(cl(next.client_id)?.name || 'לקוח')}</b> ${relDay(new Date(next.start_at)) === 'היום' ? 'ב-' + tm(new Date(next.start_at)) : relDay(new Date(next.start_at))}</span>` : '<span class="mute">אין תורים נוספים היום</span>'}</div>
      </div>
      <div class="cols">
        <div style="display:grid;gap:14px">
          <section class="card"><h2>התורים של היום <small>${left.length ? 'נשארו ' + left.length : list.length ? 'הכול הסתיים' : ''}</small></h2>
            <div class="appts">${left.map(a => apRow(a)).join('') || (list.length ? '' : '<p class="empty">אין תורים היום. זמן טוב לפרסם סטורי.</p>')}</div>${fold('over', `הסתיימו (${over.length})`, over.length ? `<div class="appts">${over.map(a => apRow(a)).join('')}</div>` : '')}</section>
          ${tomorrow.length ? `<section class="card"><h2>תזכורות למחר <small>${tomorrow.length} תורים</small></h2><div class="list">${tomorrow.map(a => { const c = cl(a.client_id); return c ? `<div class="li"><div><b>${esc(c.name)}</b> <span class="meta">${tm(new Date(a.start_at))} · ${esc(a.service_name)}</span></div><a class="btn sm wa" target="_blank" rel="noopener" href="${wa(c.phone, fill(cfg.templates.reminder, { name: firstName(c.name), time: tm(new Date(a.start_at)), date: 'מחר' }))}">תזכורת</a></div>` : ''; }).join('')}</div></section>` : ''}
        </div>
        <div style="display:grid;gap:14px">
          ${bdays.length ? `<section class="card"><h2>ימי הולדת קרובים</h2><div class="list">${bdays.map(c => { const n = daysToBday(c.birthday); return `<div class="li"><div><b>${esc(c.name)}</b> <span class="meta">${n === 0 ? 'היום!' : n === 1 ? 'מחר' : 'בעוד יומיים'}</span></div><a class="btn sm wa" target="_blank" rel="noopener" href="${wa(c.phone, fill(cfg.templates.birthday, { name: firstName(c.name), pct: cfg.birthdayPct || 0, link: SITE_URL }))}">ברכה + הטבה</a></div>`; }).join('')}</div></section>` : ''}
          ${gaps.length ? `<section class="card"><h2>חורים ביומן <small>היום ומחר</small></h2><div class="list">${gaps.slice(0, 4).map(g => `<div class="li"><div><b>${relDay(g.d)} ${g.t}</b> <span class="meta">${g.len} דק׳ פנויות</span></div><button class="btn sm" data-gap="${g.d.toISOString()}|${g.t}">טקסט לסטורי</button></div>`).join('')}</div></section>` : ''}
          <section class="card"><h2>טיפים</h2><div class="tips">${tp.slice(0, 2).map(tipRow).join('') || '<p class="empty">אין כרגע טיפים</p>'}</div>${fold('tips', 'עוד טיפים', tp.slice(2).map(tipRow).join(''))}</section>
          ${missing ? `<button class="card li click" data-goto="clients" style="width:100%;text-align:start;cursor:pointer"><span><b>${missing}</b> לקוחות קבועים לא חזרו בזמן</span><span class="tag">לרשימה</span></button>` : ''}
          ${low.length ? `<button class="card li click pulse" data-goto="inv" style="width:100%;text-align:start;cursor:pointer"><span>מלאי נמוך: ${low.map(i => esc(i.name)).join(', ')}</span><span class="tag red">${low.length}</span></button>` : ''}
        </div>
      </div>`;
    requestAnimationFrame(() => { const fg = $('.ring .fg'); if (fg) fg.style.strokeDashoffset = fg.dataset.off; });
  }
  const tipRow = t => `<p class="tip">${t[1]}</p>`;
  function daysToBday(mmdd) {
    const [m, d] = mmdd.split('-').map(Number), now = t0();
    let b = new Date(now.getFullYear(), m - 1, 1); b.setDate(d);
    if (b < now) { b = new Date(now.getFullYear() + 1, m - 1, 1); b.setDate(d); }
    return Math.round((b - now) / 864e5);
  }
  /** חורים: רצפים פנויים של 30+ דק׳ היום (מעכשיו) ומחר */
  function gapSlots() {
    const ctx = busyCtx(), out = [], step = D.settings.slotStep || 30;
    [0, 1].forEach(off => {
      const d = addD(t0(), off), k = U.dkey(d), free = U.availability(k, step, { ...ctx, settings: { ...D.settings, leadMinutes: 15 } });
      let i = 0;
      while (i < free.length) {
        let j = i; while (j + 1 < free.length && U.hm(free[j + 1]) === U.hm(free[j]) + step) j++;
        out.push({ d, t: free[i], len: (j - i + 1) * step }); i = j + 1;
      }
    });
    return out.filter(g => g.len >= 30).slice(0, 6);
  }
  function tips() {
    const out = [], now = new Date(), cfg = D.settings;
    const cur = money([monthStart(now), addD(t0(), 1)]), prevEnd = new Date(monthStart(now, -1)); prevEnd.setDate(now.getDate() + 1);
    const prev = money([monthStart(now, -1), prevEnd]);
    if (prev.net && Math.abs(cur.net - prev.net) / Math.abs(prev.net) >= 0.1) out.push(cur.net > prev.net ? ['', `הרווח החודש גבוה ב-<b>${pct(cur.net - prev.net, Math.abs(prev.net))}%</b> לעומת אותה נקודה בחודש שעבר. יפה!`] : ['', `הרווח החודש נמוך ב-<b>${pct(prev.net - cur.net, Math.abs(prev.net))}%</b> לעומת אותה נקודה בחודש שעבר – אולי להפעיל את רשימת "מתגעגעים".`]);
    // שעות מתות
    const hm = heatmap(); let worst = null;
    Object.entries(hm).forEach(([k, c]) => { if (c.open >= 240) { const p = c.booked / c.open; if (!worst || p < worst.p) worst = { k, p }; } });
    if (worst && worst.p < 0.4) { const [d, h] = worst.k.split('-').map(Number); out.push(['', `ביום ${DAY[d]} בין ${pad(h)}:00 ל-${pad(h + 1)}:00 התפוסה רק <b>${Math.round(worst.p * 100)}%</b>. אפשר להציע שם "שעה שקטה" בהנחה קטנה – או לסגור אותה.`]); }
    const miss = D.clients.filter(c => stats.get(c.id)?.missing);
    if (miss.length) { const avg = Math.round(miss.reduce((s, c) => s + (stats.get(c.id).spent / Math.max(1, stats.get(c.id).done.length)), 0) / miss.length); out.push(['', `<b>${miss.length}</b> לקוחות קבועים עברו את הקצב הרגיל שלהם. אם רק חצי יחזרו – זה בערך <b>${ils(avg * Math.ceil(miss.length / 2))}</b>.`]); }
    // שירות פחות רווחי לשעה
    const act = D.services.filter(s => s.active && s.dur > 0 && !s.deal).map(s => ({ s, ph: (s.price / Math.max(s.dur, cfg.slotStep || 30)) * 60 })).sort((a, b) => a.ph - b.ph);
    if (act.length > 1 && act[0].ph < act[act.length - 1].ph * 0.8) out.push(['', `${esc(act[0].s.name)} מכניס <b>${ils(act[0].ph)} לשעה</b> לעומת ${ils(act[act.length - 1].ph)} ב${esc(act[act.length - 1].s.name)}. שווה לשקול העלאת מחיר קטנה.`]);
    const last30 = D.appointments.filter(a => inR(a.start_at, [addD(t0(), -30), t0()]) && a.status !== 'cancelled');
    const ns = last30.filter(a => a.status === 'no_show');
    if (last30.length && ns.length / last30.length > 0.04) out.push(['', `<b>${pct(ns.length, last30.length)}%</b> הברזות ב-30 הימים האחרונים (${ils(ns.reduce((s, a) => s + +a.price, 0))} שהלכו). תזכורת בוואטסאפ יום לפני מורידה את זה משמעותית.`]);
    if (cur.perChair) out.push(['', `החודש אתה מכניס בממוצע <b>${ils(cur.perChair)}</b> לכל שעה על הכיסא.`]);
    return out;
  }

  /* ================= יומן ================= */
  function vCal() {
    const d = ui.cal;
    view().innerHTML = `
      <div class="row" style="justify-content:space-between"><div class="seg" style="flex:0 0 auto;min-width:170px"><button data-cm="day" class="${ui.calMode === 'day' ? 'on' : ''}" aria-pressed="${ui.calMode === 'day'}">יום</button><button data-cm="week" class="${ui.calMode === 'week' ? 'on' : ''}" aria-pressed="${ui.calMode === 'week'}">שבוע</button></div>
        <div class="cal-acts"><button class="btn sm ghost" id="blockBtn">חסימה</button><button class="btn sm ghost" id="openBtn">פתיחה מיוחדת</button></div></div>
      <div class="card"><div class="calnav"><button class="icon-btn" id="calPrev" aria-label="הקודם">→</button><b>${ui.calMode === 'day' ? heDate(d) : 'שבוע ' + shortDate(weekStart(d)) + '–' + shortDate(addD(weekStart(d), 6))}</b><button class="icon-btn" id="calNext" aria-label="הבא">←</button></div>
        ${(ui.calMode === 'day' ? sameDay(d, new Date()) : sameDay(weekStart(d), weekStart(new Date()))) ? '' : '<div style="text-align:center;margin-top:8px"><button class="btn sm ghost" id="calToday">חזרה להיום</button></div>'}</div>
      <div id="calBody"></div>`;
    ui.calMode === 'day' ? calDay() : calWeek();
  }
  function calDay() {
    const d = ui.cal, k = U.dkey(d), ctx = busyCtx(), step = D.settings.slotStep || 30;
    const appts = D.appointments.filter(a => sameDay(new Date(a.start_at), d)).sort((a, b) => a.start_at < b.start_at ? -1 : 1);
    const blocks = D.time_blocks.filter(b => new Date(b.start_at) < addD(d, 1) && new Date(b.end_at) > d);
    const wins = U.windows(k, ctx), occ = occupancy([d, addD(d, 1)]);
    // ציר זמן: תורים, חסימות ומשבצות פנויות
    const items = [];
    appts.forEach(a => items.push({ t: new Date(a.start_at).getHours() * 60 + new Date(a.start_at).getMinutes(), html: apRow(a) }));
    blocks.forEach(b => { const s = new Date(b.start_at), e = new Date(b.end_at); items.push({ t: sameDay(s, d) ? s.getHours() * 60 + s.getMinutes() : 0, html: `<div class="blk"><span>${b.kind === 'open' ? 'פתיחה מיוחדת' : 'חסום'} ${sameDay(s, d) ? tm(s) : '00:00'}–${sameDay(e, d) ? tm(e) : '24:00'}${b.note ? ' · ' + esc(b.note) : ''}</span><button class="btn sm ghost" data-delblock="${b.id}">הסרה</button></div>` }); });
    const free = U.availability(k, step, { ...ctx, settings: { ...D.settings, leadMinutes: 0 } });
    free.forEach(t => items.push({ t: U.hm(t), html: `<button class="free" data-free="${k}|${t}"><span>${t} · פנוי</span><span>+ קביעה</span></button>` }));
    items.sort((a, b) => a.t - b.t);
    $('#calBody').innerHTML = `<section class="card"><h2>${wins.length ? `שעות פתיחה: ${wins.map(([a, b]) => U.hhmm(a) + '–' + U.hhmm(b)).join(', ')}` : 'סגור ביום הזה'} <small>תפוסה ${occ.pct}%</small></h2>
      <div class="appts">${items.length ? items.map(i => i.html).join('') : '<p class="empty">אין תורים ואין שעות פתוחות.</p>'}</div></section>`;
  }
  function calWeek() {
    const ws = weekStart(ui.cal), ctx = busyCtx();
    const cells = Array.from({ length: 7 }, (_, i) => {
      const d = addD(ws, i), o = occupancy([d, addD(d, 1)]), n = D.appointments.filter(a => sameDay(new Date(a.start_at), d) && a.status !== 'cancelled').length;
      const open = U.windows(U.dkey(d), ctx).length > 0;
      return `<button class="wd${sameDay(d, new Date()) ? ' today' : ''}${open ? '' : ' closed'}" data-day="${d.toISOString()}"><small>${DS[i]}</small><b>${d.getDate()}</b><div class="bar"><i style="width:${o.pct}%"></i></div><em>${open ? n + ' תורים' : 'סגור'}</em></button>`;
    }).join('');
    const list = D.appointments.filter(a => inR(a.start_at, [ws, addD(ws, 7)]) && a.status === 'pending');
    $('#calBody').innerHTML = `<section class="card"><div class="week">${cells}</div></section>
      <section class="card"><h2>תורים ממתינים השבוע <small>${list.length}</small></h2><div class="appts">${list.map(a => apRow(a, { date: true })).join('') || '<p class="empty">אין</p>'}</div></section>`;
  }

  /* ================= כספים ================= */
  function vMoney() {
    const r = range(ui.fin), m = money(r);
    const p = money(prevSame(ui.fin)), lbl = { day: 'מול אתמול באותה שעה', week: 'מול שבוע שעבר עד אותו יום', month: 'מול החודש שעבר עד אותו יום' }[ui.fin];
    const cats = {}; m.tx.filter(t => t.kind === 'expense').forEach(t => { cats[t.category] = (cats[t.category] || 0) + +t.amount; });
    const maxCat = Math.max(1, ...Object.values(cats));
    const txs = m.tx.slice().sort((a, b) => a.at < b.at ? 1 : -1);
    const txRow = t => `<div class="li"><div><b>${esc(t.category)}</b> <span class="meta">${shortDate(new Date(t.at))} · ${esc(t.method || '')}${t.note ? ' · ' + esc(t.note) : ''}</span></div><div class="row" style="flex:0 0 auto"><span class="amt ${t.kind === 'income' ? 'in' : 'out'}">${t.kind === 'income' ? '+' : '−'}${ils(t.amount)}</span>${t.appointment_id ? '' : `<button class="btn sm ghost" data-deltx="${t.id}">מחיקה</button>`}</div></div>`;
    view().innerHTML = `
      <div class="seg"><button data-fin="day" class="${ui.fin === 'day' ? 'on' : ''}" aria-pressed="${ui.fin === 'day'}">היום</button><button data-fin="week" class="${ui.fin === 'week' ? 'on' : ''}" aria-pressed="${ui.fin === 'week'}">שבוע</button><button data-fin="month" class="${ui.fin === 'month' ? 'on' : ''}" aria-pressed="${ui.fin === 'month'}">חודש</button></div>
      <div class="kpis main">
        ${kpi('רווח נקי', ils(m.net), arrow(m.net, p.net), 'hero')}
        ${kpi('הכנסות', ils(m.inc), arrow(m.inc, p.inc))}
        ${kpi('הוצאות', ils(m.exp), arrow(m.exp, p.exp, true))}
      </div>
      <p class="small mute cap">השינוי באחוזים: ${lbl}</p>
      ${fold('kpi', 'עוד נתונים', `<div class="kpis">
        ${kpi('רווח מתוך ההכנסות', m.margin + '%')}
        ${kpi('הכנסה לשעת כיסא', ils(m.perChair), 'מתורים שהושלמו')}
        ${kpi('רווח לשעת פתיחה', ils(m.perOpen), 'רווח נקי ÷ שעות שהמספרה פתוחה')}
        ${kpi('הפסד מהברזות', ils(m.lost), 'הכנסה שלא נכנסה, לא מנוכה מהרווח')}
      </div>`)}
      <div class="row"><button class="btn" id="addInc">+ הכנסה</button><button class="btn ghost" id="addExp">+ הוצאה</button><button class="btn ghost" id="csvBtn">ייצוא לרו״ח</button></div>
      <div class="cols">
        <section class="card"><h2>לפי חודשים</h2><div class="chart-box"><canvas id="chMonths" role="img" aria-label="הכנסות, הוצאות ורווח לפי חודשים. הנתונים בטבלה שמתחת"></canvas></div><div id="tbMonths"></div></section>
        <section class="card"><h2>הוצאות לפי קטגוריה</h2><div class="bars">${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="bar-row"><span>${esc(c)}</span><div class="tr"><i style="width:${pct(v, maxCat)}%"></i></div><b>${ils(v)}</b></div>`).join('') || '<p class="empty">אין הוצאות בתקופה</p>'}</div></section>
      </div>
      <section class="card"><h2>תנועות <small>${m.tx.length}</small></h2><div class="list">${txs.slice(0, 10).map(txRow).join('') || '<p class="empty">אין תנועות</p>'}</div>${fold('tx', txs.length > 80 ? 'עוד תנועות (80 האחרונות)' : 'עוד תנועות', txs.length > 10 ? `<div class="list">${txs.slice(10, 80).map(txRow).join('')}</div>` : '')}</section>`;
    if (window.Chart) {
      let months = Array.from({ length: 6 }, (_, i) => monthStart(new Date(), i - 5));
      months = months.filter(ms => D.transactions.some(t => inR(t.at, [ms, monthStart(ms, 1)])));
      const data = months.map(ms => money([ms, monthStart(ms, 1)]));
      charts.m = new Chart($('#chMonths'), {
        data: { labels: months.map(x => MON[x.getMonth()]), datasets: [
          { type: 'bar', label: 'הכנסות', data: data.map(x => x.inc), backgroundColor: '#B8892E', borderRadius: 4 },
          { type: 'bar', label: 'הוצאות', data: data.map(x => x.exp), backgroundColor: '#5B8DEF', borderRadius: 4 },
          { type: 'line', label: 'רווח נקי', data: data.map(x => x.net), borderColor: '#F4F4F0', backgroundColor: '#F4F4F0', borderWidth: 2, pointRadius: 4 }] },
        options: chartOpts()
      });
      $('#tbMonths').innerHTML = fold('tbm', 'הנתונים בטבלה', table(['חודש', 'הכנסות', 'הוצאות', 'רווח'], months.map((x, i) => [MON[x.getMonth()], ils(data[i].inc), ils(data[i].exp), ils(data[i].net)])));
    }
  }
  function chartOpts() {
    return { maintainAspectRatio: false, plugins: { legend: { rtl: true, labels: { color: '#c9c9c4', boxWidth: 12 } }, tooltip: { rtl: true, callbacks: { label: c => c.dataset.label + ': ' + (c.dataset.money === false ? c.raw : ils(c.raw)) } } },
      scales: { x: { reverse: true, ticks: { color: '#9A9AA3' }, grid: { display: false } }, y: { position: 'right', ticks: { color: '#9A9AA3' }, grid: { color: '#ffffff10' } } } };
  }

  /* ================= לקוחות ================= */
  function vClients() {
    const now = new Date(), cm = curSame('month'), pm = prevSame('month');
    const monthly = r => {
      const ids = new Set(D.appointments.filter(a => a.status === 'completed' && inR(a.start_at, r) && a.client_id).map(a => a.client_id));
      let nw = 0; ids.forEach(id => { const f = stats.get(id)?.first; if (f && inR(f.toISOString(), r)) nw++; });
      return { n: ids.size, nw, ret: ids.size - nw };
    };
    const c1 = monthly(cm), c0 = monthly(pm), m1 = money(cm), m0 = money(pm);
    const miss = D.clients.filter(c => stats.get(c.id)?.missing).sort((a, b) => stats.get(b.id).spent - stats.get(a.id).spent);
    const missRow = c => { const x = stats.get(c.id); return `<div class="li"><div class="click" role="button" tabindex="0" data-client="${c.id}"><b>${esc(c.name)}</b> <span class="meta">${x.since} ימים · בדרך כלל כל ${x.avgGap || '~30'}</span></div>${c.marketing ? `<a class="btn sm wa" target="_blank" rel="noopener" href="${wa(c.phone, fill(D.settings.templates.missYou, { name: firstName(c.name) }))}">הודעה</a>` : '<span class="tag">לא אישר דיוור</span>'}</div>`; };
    const q = ui.q.trim();
    const list = D.clients.filter(c => !q || c.name.includes(q) || c.phone.includes(q.replace(/\D/g, '') || '@'))
      .sort((a, b) => (stats.get(b.id)?.last || 0) - (stats.get(a.id)?.last || 0)).slice(0, 120);
    const cRow = c => { const x = stats.get(c.id) || {}; return `<div class="li click" role="button" tabindex="0" data-client="${c.id}"><div><b>${esc(c.name)}</b> ${x.noShow ? `<span class="tag red">${x.noShow} הברזות</span>` : ''}${c.blocked ? ' <span class="tag red">חסום</span>' : ''}<div class="meta">${x.last ? 'ביקור אחרון ' + relDay(x.last) : 'עוד לא הגיע'} · ${(x.done || []).length} ביקורים${x.fav ? ' · ' + esc(x.fav) : ''}</div></div><span class="mute">‹</span></div>`; };
    view().innerHTML = `
      <div class="kpis">
        ${kpi('לקוחות החודש', c1.n, arrow(c1.n, c0.n), 'hero')}
        ${kpi('חדשים / חוזרים', `${c1.nw} / ${c1.ret}`, `${pct(c1.ret, c1.n)}% חוזרים`)}
        ${kpi('הכנסות החודש', ils(m1.inc), arrow(m1.inc, m0.inc))}
        ${kpi('רווח נקי החודש', ils(m1.net), arrow(m1.net, m0.net))}
      </div>
      <p class="small mute cap">השינוי באחוזים: מול החודש שעבר עד אותו יום</p>
      <div class="cols">
        <section class="card"><h2>לא חזרו בזמן <small>לפי הקצב של כל לקוח</small></h2>
          <div class="list">${miss.slice(0, 5).map(missRow).join('') || '<p class="empty">כולם חוזרים בזמן</p>'}</div>${fold('miss', `עוד ${Math.min(miss.length, 30) - 5}`, miss.length > 5 ? `<div class="list">${miss.slice(5, 30).map(missRow).join('')}</div>` : '')}</section>
        <section class="card"><h2>חדשים מול חוזרים <small>6 חודשים</small></h2><div class="chart-box"><canvas id="chClients" role="img" aria-label="לקוחות חדשים מול חוזרים לפי חודשים. הנתונים בטבלה שמתחת"></canvas></div><div id="tbClients"></div></section>
      </div>
      <section class="card"><h2>כל הלקוחות <small>${D.clients.length}</small></h2>
        <div class="row"><input id="cq" type="search" placeholder="חיפוש לפי שם או טלפון" value="${esc(ui.q)}" aria-label="חיפוש לקוח"><button class="btn ghost" id="addClient" style="flex:0 0 auto">+ לקוח</button></div>
        <div class="list" id="clist">${list.slice(0, q ? 120 : 15).map(cRow).join('') || '<p class="empty">לא נמצאו לקוחות</p>'}</div>${fold('cl', 'עוד לקוחות', !q && list.length > 15 ? `<div class="list">${list.slice(15).map(cRow).join('')}</div>` : '')}</section>`;
    if (window.Chart) {
      const months = Array.from({ length: 6 }, (_, i) => monthStart(now, i - 5)).filter(ms => D.appointments.some(a => a.status === 'completed' && inR(a.start_at, [ms, monthStart(ms, 1)]))), data = months.map(ms => monthly([ms, monthStart(ms, 1)]));
      charts.c = new Chart($('#chClients'), { type: 'bar', data: { labels: months.map(x => MON[x.getMonth()]), datasets: [
        { label: 'חדשים', data: data.map(x => x.nw), backgroundColor: '#5B8DEF', borderColor: '#141418', borderWidth: 1, borderRadius: 4, stack: 's', money: false },
        { label: 'חוזרים', data: data.map(x => x.ret), backgroundColor: '#B8892E', borderColor: '#141418', borderWidth: 1, borderRadius: 4, stack: 's', money: false }] },
        options: { ...chartOpts(), scales: { ...chartOpts().scales, x: { ...chartOpts().scales.x, stacked: true }, y: { ...chartOpts().scales.y, stacked: true } } } });
      $('#tbClients').innerHTML = fold('tbc', 'הנתונים בטבלה', table(['חודש', 'חדשים', 'חוזרים'], months.map((x, i) => [MON[x.getMonth()], data[i].nw, data[i].ret])));
    }
    const inp = $('#cq'); inp.addEventListener('input', () => { ui.q = inp.value; const pos = inp.selectionStart; vClients(); const n = $('#cq'); n.focus(); n.setSelectionRange(pos, pos); });
  }

  /* ================= עוד ================= */
  function vMore() {
    const tabs = [['occ', 'תפוסה'], ['inv', 'מלאי'], ['set', 'הגדרות'], ['txt', 'טקסטים'], ['acc', 'חשבון']];
    view().innerHTML = `<div class="seg">${tabs.map(([k, l]) => `<button data-more="${k}" class="${ui.more === k ? 'on' : ''}" aria-pressed="${ui.more === k}">${l}</button>`).join('')}</div><div id="moreBody" style="display:grid;gap:14px"></div>`;
    ({ occ: mOcc, inv: mInv, set: mSet, txt: mTxt, acc: mAcc })[ui.more]();
  }
  function mOcc() {
    const now = new Date(), w = occupancy([weekStart(now), addD(weekStart(now), 7)]), pw = occupancy([addD(weekStart(now), -7), weekStart(now)]);
    const m = occupancy([monthStart(now), monthStart(now, 1)]), pmo = occupancy([monthStart(now, -1), monthStart(now)]);
    const hm = heatmap(), hrs = new Set(); Object.keys(hm).forEach(k => hrs.add(+k.split('-')[1]));
    const H = [...hrs].sort((a, b) => a - b), days = [0, 1, 2, 3, 4, 5, 6].filter(d => H.some(h => hm[d + '-' + h]));
    const col = p => p === null ? 'transparent' : `hsl(${40 + p * 0.1}, ${30 + p * 0.5}%, ${18 + p * 0.45}%)`;
    let best = null, worst = null;
    Object.entries(hm).forEach(([k, c]) => { if (c.open < 120) return; const p = c.booked / c.open; if (!best || p > best.p) best = { k, p }; if (!worst || p < worst.p) worst = { k, p }; });
    const nm = o => o ? `${DAY[+o.k.split('-')[0]]} ${pad(+o.k.split('-')[1])}:00 (${Math.round(o.p * 100)}%)` : '—';
    $('#moreBody').innerHTML = `
      <div class="kpis k4">${kpi('תפוסה השבוע', w.pct + '%', `${Math.round(w.booked / 60)} מתוך ${Math.round(w.open / 60)} שעות`, 'hero')}${kpi('שבוע שעבר', pw.pct + '%')}${kpi('תפוסה החודש', m.pct + '%')}${kpi('חודש שעבר', pmo.pct + '%')}</div>
      <section class="card"><h2>מפת חום <small>8 שבועות · שעה × יום</small></h2>
        <div class="heat" style="grid-template-columns:3.2em repeat(${days.length},minmax(34px,1fr))">
          <span></span>${days.map(d => `<span class="h">${DS[d]}</span>`).join('')}
          ${H.map(h => `<span class="h">${pad(h)}:00</span>${days.map(d => { const c = hm[d + '-' + h]; const p = c && c.open ? Math.round(c.booked / c.open * 100) : null; return `<span class="c" style="background:${col(p)}${p !== null && p < 40 ? ';color:#F4F4F0' : ''}" title="${DAY[d]} ${pad(h)}:00 – ${p ?? 'סגור'}${p !== null ? '%' : ''}">${p ?? ''}</span>`; }).join('')}`).join('')}
        </div>
        <div class="legend">ריק <i style="background:${col(0)}"></i><i style="background:${col(50)}"></i><i style="background:${col(100)}"></i> מלא</div>
        <p class="small mute">השעה הכי עמוסה: <b>${nm(best)}</b> · הכי שקטה: <b>${nm(worst)}</b></p>
        <p class="small mute">תפוסה = דקות שנקבעו (כולל הברזות) ÷ דקות שנפתחו לקביעה. זמן חסום ותורים שבוטלו לא נספרים.</p></section>`;
  }
  function mInv() {
    $('#moreBody').innerHTML = `<section class="card"><h2>מלאי מוצרים וציוד <button class="btn sm" id="addItem">+ פריט</button></h2>
      <div class="list">${D.inventory.map(i => `<div class="li"><div class="click" role="button" tabindex="0" data-item="${i.id}"><b>${esc(i.name)}</b> ${i.qty <= i.min_qty ? '<span class="tag red">נמוך</span>' : ''}<div class="meta">מינימום ${i.min_qty}${i.sell_price ? ' · מחיר מכירה ' + ils(i.sell_price) : ''}</div></div>
        <div class="qty"><button class="icon-btn" data-q="${i.id}|-1" aria-label="הורדה">−</button><b>${i.qty}</b><button class="icon-btn" data-q="${i.id}|1" aria-label="הוספה">+</button></div></div>`).join('') || '<p class="empty">אין פריטים</p>'}</div></section>`;
  }
  function mSet() {
    const c = D.settings, hrs = c.hours || [];
    $('#moreBody').innerHTML = `
      <section class="card"><h2>שירותים ומחירים <button class="btn sm" id="addSvc">+ שירות</button></h2>
        <div class="svc-row mute small"><span>שם</span><span>מחיר ₪</span><span>דקות</span><span>פעיל</span></div>
        ${D.services.slice().sort((a, b) => a.sort - b.sort).map(s => `<div class="svc-row" data-svc="${esc(s.id)}"><input value="${esc(s.name)}" data-f="name" aria-label="שם"><input type="number" inputmode="numeric" value="${s.price}" data-f="price" aria-label="מחיר"><input type="number" inputmode="numeric" value="${s.dur}" data-f="dur" aria-label="משך"><input type="checkbox" ${s.active ? 'checked' : ''} data-f="active" aria-label="פעיל"></div>`).join('')}
      </section>
      <section class="card"><h2>שעות פעילות</h2>
        ${DAY.map((n, i) => { const h = hrs[i]; return `<div class="hours-row" data-day="${i}"><b>${n}</b><div class="in"><label class="row" style="margin:0;flex:0 0 auto;gap:6px;color:var(--ink)"><input type="checkbox" data-f="on" ${h ? 'checked' : ''}> פתוח</label>
          <input type="time" data-f="open" value="${h ? h.open : '10:00'}" aria-label="פתיחה"> – <input type="time" data-f="close" value="${h ? h.close : '20:00'}" aria-label="סגירה">
          <span class="mute small">הפסקה</span><input type="time" data-f="b0" value="${h && h.break ? h.break[0] : ''}" aria-label="תחילת הפסקה"> – <input type="time" data-f="b1" value="${h && h.break ? h.break[1] : ''}" aria-label="סוף הפסקה"></div></div>`; }).join('')}
      </section>
      <section class="card"><h2>כללי</h2><div class="grid2">
        <div><label for="sStep">מרווח בין תורים (דק׳)</label><input id="sStep" type="number" value="${c.slotStep}"></div>
        <div><label for="sLead">מינימום זמן מראש (דק׳)</label><input id="sLead" type="number" value="${c.leadMinutes}"></div>
        <div><label for="sAhead">ימים קדימה לקביעה</label><input id="sAhead" type="number" value="${c.daysAhead}"></div>
        <div><label for="sCancel">ביטול עד (שעות לפני)</label><input id="sCancel" type="number" value="${c.cancelHours}"></div>
        <div><label for="sGoal">יעד הכנסה יומי ₪</label><input id="sGoal" type="number" value="${c.dailyGoal || 900}"></div>
        <div><label for="sFirst">הנחת ביקור ראשון %</label><input id="sFirst" type="number" value="${c.firstVisitPct || 0}"></div>
        <div><label for="sBday">הנחת יום הולדת %</label><input id="sBday" type="number" value="${c.birthdayPct || 0}"></div>
        <div><label for="sLoyal">כרטיסייה: כל X תספורות</label><input id="sLoyal" type="number" value="${c.loyaltyEvery || 0}"></div>
      </div></section>
      <section class="card"><h2>תבניות הודעות וואטסאפ</h2><p class="small mute">משתנים: {name} {date} {time} {link} {pct}</p>
        ${[['confirm', 'אישור תור'], ['reminder', 'תזכורת יום לפני'], ['missYou', 'מתגעגעים'], ['gap', 'חור ביומן (סטורי)'], ['birthday', 'יום הולדת']].map(([k, l]) => `<label for="tp_${k}">${l}</label><textarea id="tp_${k}" data-tpl="${k}">${esc((c.templates || {})[k] || '')}</textarea>`).join('')}
      </section>
      <button class="btn big" id="saveSet">שמירת ההגדרות</button>`;
  }
  /* ---------------- טקסטים באתר ---------------- */
  const realPhone = p => { const d = U.normPhone(p || ''); return /[1-9]/.test(d.slice(3)) ? d : ''; }; // מספר דמה = ריק
  const CONTACT = [
    ['address', 'כתובת מלאה', 'ביאליק 12, רמת גן', 'מופיעה באתר ומפעילה את הניווט ב-Waze'],
    ['city', 'עיר או שכונה', 'רמת גן', 'מופיעה בראש האתר'],
    ['phone', 'טלפון לחיוג', '050-1234567', ''],
    ['whatsapp', 'נייד לוואטסאפ', '050-1234567', 'כפתורי הוואטסאפ מופיעים רק כשיש כאן מספר'],
    ['instagram', 'שם המשתמש באינסטגרם', 'eliasaf_amir', '']
  ];
  const faqRow = f => `<div class="faq-ed"><label>שאלה<input data-fq maxlength="120" value="${esc(f.q)}"></label><label>תשובה<textarea data-fa maxlength="600">${esc(f.a)}</textarea></label><button type="button" class="btn sm ghost" data-faqdel>מחיקת השאלה</button></div>`;
  function mTxt() {
    const t = D.settings.texts || {}, faq = t.faq || S.faq || [];
    const field = i => { const v = t[i.k] || i.d, a = `id="tx_${i.k}" data-tx="${i.k}" maxlength="${i.max || 300}"`;
      return `<div class="tx"><label for="tx_${i.k}">${i.l}</label>${i.long ? `<textarea ${a}>${esc(v)}</textarea>` : `<input ${a} value="${esc(v)}">`}<button type="button" class="link-btn" data-back="${i.k}" ${v === i.d ? 'hidden' : ''}>החזרה לנוסח המקורי</button></div>`; };
    const card = (k, title, html) => `<section class="card tx-card">${fold(k, title, html)}</section>`;
    $('#moreBody').innerHTML = `<p class="mute cap">בוחרים נושא, משנים את הכיתוב ושומרים. שדה ריק חוזר לנוסח המקורי.</p>
      ${card('tx-contact', 'כתובת, טלפון ואינסטגרם', CONTACT.map(([k, l, ph, hint]) => { const v = k === 'phone' || k === 'whatsapp' ? (realPhone(t[k]) || realPhone(String(S[k] || '').replace(/^972/, '0'))) : (t[k] || S[k] || ''); const tel = k === 'phone' || k === 'whatsapp';
        return `<div class="tx"><label for="ct_${k}">${l}</label><input id="ct_${k}" data-ct="${k}" maxlength="80" placeholder="${ph}" value="${esc(v)}" ${tel ? 'type="tel" dir="ltr"' : k === 'instagram' ? 'dir="ltr"' : ''}>${hint ? `<small class="mute">${hint}</small>` : ''}<p class="err" id="ct_${k}_e" role="alert" hidden></p></div>`; }).join(''))}
      ${TEXTS.map(g => card('tx-' + g.id, g.title, (g.id === 'rest' ? '<p class="mute small">במקום <bdi>{cancel}</bdi> האתר כותב לבד כמה שעות לפני התור אפשר לבטל.</p>' : '') + g.items.map(field).join(''))).join('')}
      ${card('tx-svc', 'תיאורי השירותים', D.services.slice().sort((a, b) => a.sort - b.sort).map(s => `<div class="tx"><label for="sd_${esc(s.id)}">${esc(s.name)}</label><input id="sd_${esc(s.id)}" data-sd="${esc(s.id)}" maxlength="120" value="${esc(s.descr || '')}"></div>`).join('') + '<p class="mute small">שם ומחיר של שירות משנים במסך "הגדרות".</p>')}
      ${card('tx-faq', 'שאלות ותשובות', `<p class="mute small">במקום <bdi>{cancel}</bdi> האתר כותב את שעות הביטול, ובמקום <bdi>{wa}</bdi> את האפשרות לפנות בוואטסאפ.</p><div id="faqList">${faq.map(faqRow).join('')}</div><div class="row" style="margin-top:12px"><button type="button" class="btn sm ghost" id="faqAdd">הוספת שאלה</button><button type="button" class="btn sm ghost" id="faqBack">החזרת השאלות המקוריות</button></div>`)}
      <div class="save-bar"><button class="btn big" id="saveTxt">שמירת הטקסטים</button><a class="btn ghost" href="../" target="_blank" rel="noopener">צפייה באתר</a></div>`;
    const defs = Object.fromEntries(TEXTS.flatMap(g => g.items).map(i => [i.k, i.d])), body = $('#moreBody');
    const mark = e => { const b = $(`[data-back="${e.dataset.tx}"]`, body); if (b) b.hidden = e.value.trim() === defs[e.dataset.tx]; };
    $$('[data-tx]', body).forEach(e => e.addEventListener('input', () => mark(e)));
    $$('[data-back]', body).forEach(b => b.addEventListener('click', () => { const e = $('#tx_' + b.dataset.back); e.value = defs[b.dataset.back]; ui.dirty = true; mark(e); e.focus(); }));
    const list = $('#faqList');
    list.addEventListener('click', e => { const b = e.target.closest('[data-faqdel]'); if (!b) return; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'בטוח? לחץ שוב'; return; } b.parentElement.remove(); ui.dirty = true; });
    $('#faqAdd').addEventListener('click', () => { list.insertAdjacentHTML('beforeend', faqRow({ q: '', a: '' })); ui.dirty = true; $('[data-fq]', list.lastElementChild).focus(); });
    $('#faqBack').addEventListener('click', () => { if (!confirm('להחזיר את השאלות המקוריות? השינויים בשאלות יימחקו בשמירה.')) return; list.innerHTML = (S.faq || []).map(faqRow).join(''); ui.dirty = true; });
  }
  async function saveTexts() {
    const t = {}, bad = [];
    TEXTS.flatMap(g => g.items).forEach(i => { const v = $('#tx_' + i.k).value.trim(); if (v && v !== i.d) t[i.k] = v; });
    const ct = k => $('#ct_' + k).value.trim(), err = (k, m) => { const e = $('#ct_' + k + '_e'), f = $('#ct_' + k); e.textContent = m; e.hidden = !m; if (m) { f.setAttribute('aria-invalid', 'true'); f.setAttribute('aria-describedby', e.id); bad.push(f); } else { f.removeAttribute('aria-invalid'); f.removeAttribute('aria-describedby'); } };
    ['address', 'city'].forEach(k => { if (ct(k)) t[k] = ct(k); });
    const ph = ct('phone').replace(/\D/g, '').replace(/^972/, '0');
    err('phone', ph && !(/^0\d{8,9}$/.test(ph) && /[1-9]/.test(ph.slice(3))) ? 'מספר טלפון ישראלי, למשל 050-1234567' : '');
    if (ph) t.phone = ph.length === 10 ? ph.slice(0, 3) + '-' + ph.slice(3) : ph.slice(0, 2) + '-' + ph.slice(2);
    const w = U.normPhone(ct('whatsapp')); err('whatsapp', ct('whatsapp') && !(/^05\d{8}$/.test(w) && realPhone(w)) ? 'מספר נייד ישראלי, למשל 050-1234567' : ''); if (w) t.whatsapp = w;
    const ig = ct('instagram').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
    err('instagram', ig && !/^[\w.]{1,30}$/.test(ig) ? 'רק שם המשתמש, באנגלית ובלי רווחים' : ''); if (ig && ig !== S.instagram) t.instagram = ig;
    if (bad.length) { bad[0].closest('details').open = true; bad[0].focus(); return toast('יש פרט שצריך לתקן'); }
    const faq = $$('.faq-ed').map(r => ({ q: $('[data-fq]', r).value.trim(), a: $('[data-fa]', r).value.trim() })).filter(f => f.q || f.a);
    const half = $$('.faq-ed').find(r => !$('[data-fq]', r).value.trim() !== !$('[data-fa]', r).value.trim());
    if (half) { half.closest('details').open = true; const q = $('[data-fq]', half); (q.value.trim() ? $('[data-fa]', half) : q).focus(); return toast('חסרה שאלה או תשובה'); }
    if (JSON.stringify(faq) !== JSON.stringify((S.faq || []).map(f => ({ q: f.q, a: f.a })))) t.faq = faq;
    const svcs = $$('[data-sd]').map(e => ({ s: D.services.find(x => x.id === e.dataset.sd), v: e.value.trim() })).filter(x => x.s && (x.s.descr || '') !== x.v);
    const btn = $('#saveTxt'); btn.disabled = true;
    const rs = await Promise.all([REPO.saveSettings({ ...JSON.parse(JSON.stringify(D.settings)), texts: t }), ...svcs.map(x => REPO.saveService({ ...x.s, descr: x.v }))]);
    btn.disabled = false;
    if (rs.every(r => r.ok)) { ui.dirty = false; toast('הטקסטים נשמרו והאתר מתעדכן'); await reload(); } else toast('חלק מהשינויים לא נשמרו – נסה שוב');
  }
  function mAcc() {
    $('#moreBody').innerHTML = `<section class="card"><h2>חשבון</h2>
      <p>${REPO.mode === 'demo' ? '<b>מצב הדגמה</b> – נתונים לדוגמה שנשמרים רק בדפדפן הזה. לחיבור לענן: README ← "חיבור Supabase".' : '<b>מחובר לענן</b> – כל שינוי מסתנכרן מיד בין הטלפון למחשב.'}</p>
      <div class="acts" style="display:grid;gap:10px">
        <a class="btn ghost" href="../" target="_blank" rel="noopener">פתיחת אתר הלקוחות</a>
        ${REPO.mode === 'demo' ? '<button class="btn ghost" id="resetDemo">איפוס נתוני ההדגמה</button>' : ''}
        <button class="btn bad" id="logout">יציאה</button>
      </div></section>`;
  }

  /* ================= גיליונות פעולה ================= */
  function sheet(html, onMount) {
    const old = $('#sheetBody'), nb = old.cloneNode(false); old.replaceWith(nb); // מאזינים ישנים לא נשארים
    if ($('#sheet').hidden) ui.back = document.activeElement;
    nb.innerHTML = html; $('#sheet').hidden = false;
    const f = $('#sheetBody input, #sheetBody select, #sheetBody button'); if (f && matchMedia('(min-width:700px)').matches) f.focus();
    if (onMount) onMount($('#sheetBody'));
  }
  const closeSheet = () => { $('#sheet').hidden = true; $('#sheetBody').innerHTML = ''; if (ui.back && ui.back.isConnected) ui.back.focus({ preventScroll: true }); };

  function apMenu(a) {
    const c = cl(a.client_id), s = new Date(a.start_at), cfg = D.settings, vars = { name: firstName(c?.name), date: relDay(s), time: tm(s) };
    sheet(`<h3>${esc(c ? c.name : 'לקוח מזדמן')}</h3><p class="mute">${esc(a.service_name)} · ${heDate(s)} ${tm(s)} · ${ils(a.price)} · <span class="st ${a.status}">${STATUS[a.status]}</span></p>
      ${a.note ? `<p>הערה: ${esc(a.note)}</p>` : ''}
      <div class="acts">
        ${a.status === 'pending' ? `<button class="btn ok" data-a="done">✓ הושלם (קופה)</button>` : ''}
        ${c ? `<a class="btn wa" target="_blank" rel="noopener" href="${wa(c.phone, fill(cfg.templates.confirm, vars))}">אישור בוואטסאפ</a>` : ''}
        ${a.status === 'pending' ? `<button class="btn ghost" data-a="move">שינוי מועד</button><button class="btn ghost" data-a="noshow">לא הגיע</button><button class="btn bad" data-a="cancel">ביטול התור</button>`
          : `<button class="btn ghost" data-a="reopen">החזרה לממתין</button>`}
        ${c ? `<button class="btn ghost" data-a="client">כרטיס לקוח</button>` : ''}
      </div>`, box => {
      box.addEventListener('click', async e => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        const act = b.dataset.a;
        if (act === 'done') return checkout(a);
        if (act === 'move') return moveSheet(a);
        if (act === 'client') return clientSheet(c.id);
        const patch = { noshow: { status: 'no_show' }, cancel: { status: 'cancelled', cancelled_by: 'barber' }, reopen: { status: 'pending' } }[act];
        const r = await REPO.updateAppointment(a.id, patch);
        if (!r.ok) return toast(r.reason === 'taken' ? 'השעה כבר תפוסה' : 'שגיאה – נסה שוב');
        closeSheet(); toast({ noshow: 'סומן "לא הגיע"', cancel: 'התור בוטל והשעה שוחררה', reopen: 'הוחזר לממתין' }[act]); await reload();
      });
    });
  }

  /** קופה: טיפ, מוצר, אמצעי תשלום – והכנסה נרשמת אוטומטית */
  function checkout(a) {
    const prods = D.inventory.filter(i => i.sell_price > 0);
    const st = { tip: 0, method: 'מזומן', prod: '', qty: 1 };
    const total = () => +a.price + st.tip + (st.prod ? (D.inventory.find(i => i.id === st.prod)?.sell_price || 0) * st.qty : 0);
    sheet(`<h3>סיום תור ✓</h3><p class="mute">${esc(cl(a.client_id)?.name || 'לקוח')} · ${esc(a.service_name)}</p>
      <label>טיפ</label><div class="chips" data-g="tip">${[0, 10, 20, 30].map(v => `<button type="button" class="chip${v === 0 ? ' on' : ''}" data-v="${v}">${v ? ils(v) : 'בלי'}</button>`).join('')}</div>
      ${prods.length ? `<label for="coProd">מוצר שנמכר</label><select id="coProd"><option value="">—</option>${prods.map(p => `<option value="${p.id}">${esc(p.name)} · ${ils(p.sell_price)} (במלאי ${p.qty})</option>`).join('')}</select>` : ''}
      <label>אמצעי תשלום</label><div class="chips" data-g="method">${METHODS.map((m, i) => `<button type="button" class="chip${i === 0 ? ' on' : ''}" data-v="${m}">${m}</button>`).join('')}</div>
      <div class="sum"><div><span>שירות</span><b>${ils(a.price)}</b></div><div class="tot"><span>סה״כ</span><b id="coTot">${ils(total())}</b></div></div>
      <div class="acts"><button class="btn ok big" id="coGo">רישום ${ils(total())}</button></div>`, box => {
      const upd = () => { $('#coTot').textContent = ils(total()); $('#coGo').textContent = 'רישום ' + ils(total()); };
      box.addEventListener('click', e => { const ch = e.target.closest('.chip'); if (!ch) return; const g = ch.parentElement.dataset.g; $$('.chip', ch.parentElement).forEach(x => x.classList.toggle('on', x === ch)); st[g] = g === 'tip' ? +ch.dataset.v : ch.dataset.v; upd(); });
      const ps = $('#coProd'); if (ps) ps.addEventListener('change', () => { st.prod = ps.value; upd(); });
      $('#coGo').addEventListener('click', async e => {
        const btn = e.currentTarget; btn.disabled = true;
        const r = await REPO.completeAppointment(a.id, { tip: st.tip, method: st.method, productId: st.prod || null, qty: st.qty });
        if (!r || !r.ok) { btn.disabled = false; return toast('שגיאה – נסה שוב'); }
        plus(total(), btn); await reload();
        const c = cl(a.client_id), x = c && stats.get(c.id);
        const weeks = x && x.avgGap ? Math.max(1, Math.round(x.avgGap / 7)) : 3;
        sheet(`<div class="wrap-up"><div class="big">+${ils(total())}</div><p>נרשם! ${c ? `ל${esc(firstName(c.name))} יש עכשיו ${x ? x.done.length : 1} ביקורים.` : ''}</p>
          ${c ? `<button class="btn" id="rebook">לקבוע לו שוב בעוד ${weeks} שבועות</button>` : ''}<button class="btn ghost" data-close>סגירה</button></div>`, b2 => {
          const rb = $('#rebook', b2); if (rb) rb.addEventListener('click', () => newAppt({ phone: c.phone, name: c.name, service: a.service_id, date: addD(new Date(a.start_at), weeks * 7), time: tm(new Date(a.start_at)) }));
        });
      });
    });
  }

  function slotOptions(k, serviceId, exceptId, keep) {
    const s = svc(serviceId) || D.services[0];
    const list = U.availability(k, s ? s.dur : 30, { ...busyCtx(exceptId), settings: { ...D.settings, leadMinutes: 0 } });
    if (keep && !list.includes(keep)) list.unshift(keep);
    return list.map(t => `<option ${t === keep ? 'selected' : ''}>${t}</option>`).join('') + '<option value="other">שעה אחרת…</option>';
  }
  /** תור חדש (ידני) */
  function newAppt(pre = {}) {
    const d0 = pre.date ? new Date(pre.date) : t0(), k0 = U.dkey(d0);
    const svcs = D.services.filter(s => s.active);
    sheet(`<h3>תור חדש</h3>
      <label for="naPhone">טלפון</label><input id="naPhone" type="tel" dir="ltr" list="naList" value="${esc(pre.phone || '')}" placeholder="050-1234567">
      <datalist id="naList">${D.clients.slice(0, 300).map(c => `<option value="${esc(c.phone)}">${esc(c.name)}</option>`).join('')}</datalist>
      <label for="naName">שם</label><input id="naName" value="${esc(pre.name || '')}" placeholder="שם הלקוח (לא חובה למזדמן)">
      <label for="naSvc">שירות</label><select id="naSvc">${svcs.map(s => `<option value="${esc(s.id)}" ${s.id === pre.service ? 'selected' : ''}>${esc(s.name)} · ${s.dur} דק׳ · ${ils(s.price)}</option>`).join('')}</select>
      <div class="grid2"><div><label for="naDate">תאריך</label><input id="naDate" type="date" value="${k0}"></div><div><label for="naTime">שעה</label><select id="naTime"></select><input id="naTimeX" type="time" hidden></div></div>
      <label for="naNote">הערה</label><input id="naNote">
      <p class="err" id="naErr" hidden></p>
      <div class="acts"><button class="btn big" id="naGo">קביעת התור</button></div>`, () => {
      const fillTimes = () => { $('#naTime').innerHTML = slotOptions($('#naDate').value, $('#naSvc').value, null, pre.time); pre.time = null; $('#naTimeX').hidden = $('#naTime').value !== 'other'; };
      fillTimes();
      $('#naDate').addEventListener('change', fillTimes); $('#naSvc').addEventListener('change', fillTimes);
      $('#naTime').addEventListener('change', () => { $('#naTimeX').hidden = $('#naTime').value !== 'other'; });
      $('#naPhone').addEventListener('change', () => { const c = D.clients.find(x => x.phone === U.normPhone($('#naPhone').value)); if (c && !$('#naName').value) $('#naName').value = c.name; });
      $('#naGo').addEventListener('click', async () => {
        const t = $('#naTime').value === 'other' ? $('#naTimeX').value : $('#naTime').value;
        if (!t) { $('#naErr').textContent = 'בחר שעה'; $('#naErr').hidden = false; return; }
        const r = await REPO.createAppointment({ phone: $('#naPhone').value, name: $('#naName').value.trim(), service: $('#naSvc').value, start: U.at($('#naDate').value, U.hm(t)).toISOString(), note: $('#naNote').value });
        if (!r.ok) { $('#naErr').textContent = r.reason === 'taken' ? 'השעה הזו כבר תפוסה' : 'שגיאה – נסה שוב'; $('#naErr').hidden = false; return; }
        closeSheet(); toast('התור נקבע ✓'); await reload();
      });
    });
  }
  function moveSheet(a) {
    const s = new Date(a.start_at);
    sheet(`<h3>שינוי מועד</h3><p class="mute">${esc(cl(a.client_id)?.name || '')} · ${esc(a.service_name)}</p>
      <div class="grid2"><div><label for="mvDate">תאריך</label><input id="mvDate" type="date" value="${U.dkey(s)}"></div><div><label for="mvTime">שעה</label><select id="mvTime"></select><input id="mvX" type="time" hidden></div></div>
      <p class="err" id="mvErr" hidden></p><div class="acts"><button class="btn big" id="mvGo">שמירה</button></div>`, () => {
      const f = () => { $('#mvTime').innerHTML = slotOptions($('#mvDate').value, a.service_id, a.id); $('#mvX').hidden = $('#mvTime').value !== 'other'; };
      f(); $('#mvDate').addEventListener('change', f); $('#mvTime').addEventListener('change', () => { $('#mvX').hidden = $('#mvTime').value !== 'other'; });
      $('#mvGo').addEventListener('click', async () => {
        const t = $('#mvTime').value === 'other' ? $('#mvX').value : $('#mvTime').value; if (!t) return;
        const st = U.at($('#mvDate').value, U.hm(t)), len = new Date(a.end_at) - new Date(a.start_at);
        const r = await REPO.updateAppointment(a.id, { start_at: st.toISOString(), end_at: new Date(+st + len).toISOString() });
        if (!r.ok) { $('#mvErr').textContent = r.reason === 'taken' ? 'השעה תפוסה' : 'שגיאה'; $('#mvErr').hidden = false; return; }
        const c = cl(a.client_id); closeSheet(); await reload();
        if (c) sheet(`<h3>המועד עודכן ✓</h3><p>לעדכן את ${esc(firstName(c.name))}?</p><div class="acts"><a class="btn wa" target="_blank" rel="noopener" href="${wa(c.phone, `היי ${firstName(c.name)}, התור שלך הועבר ל${relDay(st)} ב-${tm(st)} ✂️ – אליסף`)}">שליחת עדכון בוואטסאפ</a><button class="btn ghost" data-close>לא צריך</button></div>`);
      });
    });
  }
  function blockSheet(kind) {
    const k = U.dkey(ui.cal);
    sheet(`<h3>${kind === 'open' ? 'פתיחה מיוחדת' : 'חסימת זמן / חופש'}</h3><p class="mute small">${kind === 'open' ? 'פתיחת שעות מחוץ לשעות הרגילות (למשל ערב חג).' : 'הפסקה, סידורים או חופשה – הזמן ייעלם מהאתר. תורים קיימים לא נמחקים.'}</p>
      <div class="grid2"><div><label for="bFrom">מתאריך</label><input id="bFrom" type="date" value="${k}"></div><div><label for="bTo">עד תאריך</label><input id="bTo" type="date" value="${k}"></div></div>
      <label class="row" style="color:var(--ink);gap:8px;flex-wrap:nowrap"><input type="checkbox" id="bAll" ${kind === 'open' ? '' : 'checked'}> <span>כל היום</span></label>
      <div class="grid2" id="bHours" ${kind === 'open' ? '' : 'hidden'}><div><label for="bS">משעה</label><input id="bS" type="time" value="${kind === 'open' ? '20:00' : '12:00'}"></div><div><label for="bE">עד שעה</label><input id="bE" type="time" value="${kind === 'open' ? '22:00' : '13:00'}"></div></div>
      <label for="bNote">הערה</label><input id="bNote" placeholder="${kind === 'open' ? 'ערב חג' : 'חופשה / מילואים / סידורים'}">
      <div class="acts"><button class="btn big" id="bGo">שמירה</button></div>`, () => {
      $('#bAll').addEventListener('change', () => { $('#bHours').hidden = $('#bAll').checked; });
      $('#bGo').addEventListener('click', async () => {
        const all = $('#bAll').checked, a = $('#bFrom').value, b = $('#bTo').value || a;
        const s = all ? U.at(a, 0) : U.at(a, U.hm($('#bS').value)), e = all ? addD(U.fromKey(b), 1) : U.at(b, U.hm($('#bE').value));
        if (e <= s) return toast('טווח לא תקין');
        const r = await REPO.addBlock({ start_at: s.toISOString(), end_at: e.toISOString(), kind, note: $('#bNote').value });
        if (!r.ok) return toast('שגיאה'); closeSheet(); toast('נשמר ✓'); await reload();
      });
    });
  }
  function clientSheet(id) {
    const c = id ? cl(id) : { name: '', phone: '', notes: '', formula: '', blocked: false, marketing: false, birthday: null };
    const x = (id && stats.get(id)) || { done: [], noShow: 0 };
    const hist = id ? D.appointments.filter(a => a.client_id === id).slice(-12).reverse() : [];
    const [bm, bd] = (c.birthday || '-').split('-');
    sheet(`<h3>${id ? esc(c.name) : 'לקוח חדש'}</h3>
      ${id ? `<div class="row" style="margin:6px 0 4px"><a class="btn wa sm" target="_blank" rel="noopener" href="${wa(c.phone, '')}">וואטסאפ</a><a class="btn ghost sm" href="tel:${esc(c.phone)}">חיוג</a><span class="mute" dir="ltr">${esc(c.phone)}</span></div>
      <div class="kpis" style="margin-top:10px">${kpi('ביקורים', x.done.length)}${kpi('סה״כ הוציא', ils(x.spent || 0))}${kpi('קצב', x.avgGap ? 'כל ' + x.avgGap + ' ימים' : '—')}${kpi('אחרון', x.last ? relDay(x.last) : '—')}${kpi('שירות אהוב', esc(x.fav || '—'))}${kpi('הברזות', x.noShow, x.noShow ? 'הפסד ' + ils(D.appointments.filter(a => a.client_id === id && a.status === 'no_show').reduce((s, a) => s + +a.price, 0)) : '')}</div>` : ''}
      <div class="grid2"><div><label for="ccName">שם</label><input id="ccName" value="${esc(c.name)}"></div><div><label for="ccPhone">טלפון</label><input id="ccPhone" type="tel" dir="ltr" value="${esc(c.phone)}"></div></div>
      <label for="ccFormula">נוסחת התספורת</label><textarea id="ccFormula" placeholder="למשל: דירוג 0.5–1.5 בצדדים, מספריים למעלה, קו זקן טבעי">${esc(c.formula)}</textarea>
      <label for="ccNotes">הערות פרטיות</label><textarea id="ccNotes">${esc(c.notes)}</textarea>
      <label>יום הולדת</label><div class="grid2"><select id="ccBd"><option value="">יום</option>${Array.from({ length: 31 }, (_, i) => `<option ${+bd === i + 1 ? 'selected' : ''} value="${pad(i + 1)}">${i + 1}</option>`).join('')}</select><select id="ccBm"><option value="">חודש</option>${MON.map((m, i) => `<option ${+bm === i + 1 ? 'selected' : ''} value="${pad(i + 1)}">${m}</option>`).join('')}</select></div>
      <label class="row" style="color:var(--ink);gap:8px;flex-wrap:nowrap"><input type="checkbox" id="ccMk" ${c.marketing ? 'checked' : ''}> <span>הסכים לקבל הודעות והטבות</span></label>
      <label class="row" style="color:var(--ink);gap:8px;flex-wrap:nowrap"><input type="checkbox" id="ccBl" ${c.blocked ? 'checked' : ''}> <span>חסימת קביעה דרך האתר (מבריז קבוע)</span></label>
      <div class="acts"><button class="btn big" id="ccSave">שמירה</button></div>
      ${hist.length ? `<h3 style="margin-top:18px;font-size:16px">היסטוריה</h3><div class="list">${hist.map(a => `<div class="li"><span>${shortDate(new Date(a.start_at))} · ${esc(a.service_name)}</span><span class="st ${a.status}">${STATUS[a.status]}</span></div>`).join('')}</div>` : ''}`, () => {
      $('#ccSave').addEventListener('click', async () => {
        const bdv = $('#ccBd').value && $('#ccBm').value ? $('#ccBm').value + '-' + $('#ccBd').value : null;
        const row = { name: $('#ccName').value.trim() || 'לקוח', phone: U.normPhone($('#ccPhone').value), formula: $('#ccFormula').value, notes: $('#ccNotes').value, marketing: $('#ccMk').checked, blocked: $('#ccBl').checked, birthday: bdv };
        if (!/^05\d{8}$/.test(row.phone)) return toast('מספר נייד לא תקין');
        const r = await REPO.saveClient(id ? { id, ...row } : row);
        if (!r.ok) return toast(r.error && r.error.code === '23505' ? 'הטלפון כבר קיים' : 'שגיאה'); closeSheet(); toast('נשמר ✓'); await reload();
      });
    });
  }
  function txSheet(kind) {
    const cats = kind === 'income' ? INC_CATS : EXP_CATS;
    sheet(`<h3>${kind === 'income' ? 'הכנסה ידנית' : 'הוצאה'}</h3>
      <label>קטגוריה</label><div class="chips" data-g="cat">${cats.map((c, i) => `<button type="button" class="chip${i === 0 ? ' on' : ''}" data-v="${c}">${c}</button>`).join('')}</div>
      <label for="txAmt">סכום ₪</label><input id="txAmt" type="number" inputmode="decimal" min="0" placeholder="0">
      <label>אמצעי תשלום</label><div class="chips" data-g="m">${[...METHODS, 'העברה'].map((m, i) => `<button type="button" class="chip${i === 0 ? ' on' : ''}" data-v="${m}">${m}</button>`).join('')}</div>
      <div class="grid2"><div><label for="txDate">תאריך</label><input id="txDate" type="date" value="${U.dkey(new Date())}"></div><div><label for="txNote">הערה</label><input id="txNote"></div></div>
      <div class="acts"><button class="btn big" id="txGo">שמירה</button></div>`, box => {
      const st = { cat: cats[0], m: METHODS[0] };
      box.addEventListener('click', e => { const ch = e.target.closest('.chip'); if (!ch) return; $$('.chip', ch.parentElement).forEach(x => x.classList.toggle('on', x === ch)); st[ch.parentElement.dataset.g] = ch.dataset.v; });
      setTimeout(() => $('#txAmt').focus(), 50);
      $('#txGo').addEventListener('click', async e => {
        const amt = +$('#txAmt').value; if (!(amt > 0)) return toast('הכנס סכום');
        const now = new Date(); let d = U.fromKey($('#txDate').value); if (sameDay(d, now)) d = now; else d.setHours(12);
        const r = await REPO.addTx({ kind, category: st.cat, amount: amt, method: st.m, at: d.toISOString(), note: $('#txNote').value });
        if (!r.ok) return toast('שגיאה'); if (kind === 'income') plus(amt, e.currentTarget); closeSheet(); await reload();
      });
    });
  }
  function itemSheet(id) {
    const it = id ? D.inventory.find(x => x.id === id) : { name: '', qty: 0, min_qty: 2, unit_cost: 0, sell_price: 0 };
    sheet(`<h3>${id ? 'עריכת פריט' : 'פריט חדש'}</h3>
      <label for="itName">שם</label><input id="itName" value="${esc(it.name)}">
      <div class="grid2"><div><label for="itQty">כמות</label><input id="itQty" type="number" value="${it.qty}"></div><div><label for="itMin">התראה מתחת ל-</label><input id="itMin" type="number" value="${it.min_qty}"></div>
      <div><label for="itCost">עלות ליחידה ₪</label><input id="itCost" type="number" value="${it.unit_cost}"></div><div><label for="itSell">מחיר מכירה ₪ (0 = לא למכירה)</label><input id="itSell" type="number" value="${it.sell_price}"></div></div>
      <div class="acts"><button class="btn big" id="itGo">שמירה</button>${id ? '<button class="btn bad" id="itDel">מחיקה</button>' : ''}</div>`, () => {
      $('#itGo').addEventListener('click', async () => {
        const row = { ...(id ? { id } : {}), name: $('#itName').value.trim(), qty: +$('#itQty').value || 0, min_qty: +$('#itMin').value || 0, unit_cost: +$('#itCost').value || 0, sell_price: +$('#itSell').value || 0 };
        if (!row.name) return toast('שם חסר');
        const r = await REPO.saveItem(row); if (!r.ok) return toast('שגיאה'); closeSheet(); await reload();
      });
      const del = $('#itDel'); if (del) del.addEventListener('click', async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'בטוח? לחץ שוב'; return; } await REPO.deleteItem(id); closeSheet(); await reload(); });
    });
  }
  function gapSheet(iso, t) {
    const d = new Date(iso), txt = fill(D.settings.templates.gap, { date: relDay(d), time: t, link: SITE_URL });
    const regulars = D.clients.filter(c => { const x = stats.get(c.id); return x && x.done.length >= 2 && !x.future && x.since >= (x.avgGap || 30) - 5; }).slice(0, 6);
    sheet(`<h3>התפנה ${relDay(d)} ב-${t}</h3><label for="gpTxt">טקסט לסטורי / הודעת תפוצה</label><textarea id="gpTxt" style="min-height:110px">${esc(txt)}</textarea>
      <div class="acts"><button class="btn" id="gpCopy">העתקה</button></div>
      ${regulars.length ? `<h3 style="font-size:16px;margin-top:16px">לקוחות שהגיע זמנם</h3><div class="list">${regulars.map(c => `<div class="li"><span>${esc(c.name)} <span class="meta">${stats.get(c.id).since} ימים</span></span><a class="btn sm wa" target="_blank" rel="noopener" href="${wa(c.phone, `היי ${firstName(c.name)}, התפנה לי ${relDay(d)} ב-${t} – רוצה? ✂️`)}">הצעה</a></div>`).join('')}</div>` : ''}`, () => {
      $('#gpCopy').addEventListener('click', () => { const v = $('#gpTxt').value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast('הועתק – הדבק בסטורי'), () => { $('#gpTxt').select(); toast('סמן והעתק ידנית'); }); });
    });
  }
  /** סיכום יום ב-10 שניות */
  function wrapUp() {
    const today = range('day'), list = D.appointments.filter(a => inR(a.start_at, today)), m = money(today);
    const nextA = D.appointments.find(a => a.status === 'pending' && new Date(a.start_at) >= addD(t0(), 1));
    const pend = list.filter(a => a.status === 'pending' && new Date(a.end_at) < new Date());
    sheet(`<div class="wrap-up"><p class="mute">${heDate(new Date())}</p><div class="big">${ils(m.inc)}</div><p>הכנסות היום</p>
      <div class="kpis">${kpi('תספורות', list.filter(a => a.status === 'completed').length)}${kpi('הברזות', list.filter(a => a.status === 'no_show').length)}${kpi('רווח נקי היום', ils(m.net))}</div>
      ${pend.length ? `<p class="down">${pend.length} תורים שעברו עדיין מסומנים "ממתין" – כדאי לסמן אותם.</p>` : ''}
      <p>${nextA ? `התור הראשון הבא: <b>${relDay(new Date(nextA.start_at))} ב-${tm(new Date(nextA.start_at))}</b> – ${esc(cl(nextA.client_id)?.name || '')}` : 'אין עדיין תורים קדימה.'}</p>
      <p style="font-size:22px">${m.inc >= (D.settings.dailyGoal || 900) ? 'יום חזק! ' : 'יום טוב. מחר עוד אחד '}</p>
      <button class="btn ghost" data-close>סגירה</button></div>`);
  }
  function exportCsv() {
    const now = new Date();
    sheet(`<h3>ייצוא לרואה החשבון</h3><div class="acts">
      <button class="btn" data-exp="cur">החודש (${MON[now.getMonth()]})</button><button class="btn ghost" data-exp="prev">חודש שעבר (${MON[monthStart(now, -1).getMonth()]})</button><button class="btn ghost" data-exp="year">השנה כולה</button></div>`, box => {
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-exp]'); if (!b) return;
        const r = b.dataset.exp === 'cur' ? [monthStart(now), monthStart(now, 1)] : b.dataset.exp === 'prev' ? [monthStart(now, -1), monthStart(now)] : [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear() + 1, 0, 1)];
        const rows = [['תאריך', 'סוג', 'קטגוריה', 'סכום', 'אמצעי תשלום', 'לקוח', 'הערה']];
        D.transactions.filter(t => inR(t.at, r)).sort((a, b) => a.at < b.at ? -1 : 1).forEach(t => {
          const a = t.appointment_id && D.appointments.find(x => x.id === t.appointment_id);
          rows.push([U.dkey(new Date(t.at)), t.kind === 'income' ? 'הכנסה' : 'הוצאה', t.category, t.amount, t.method || '', a ? (cl(a.client_id)?.name || '') : '', t.note || '']);
        });
        const csv = '﻿' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `אליסף-הכנסות-הוצאות-${U.dkey(r[0])}.csv`; document.body.append(a); a.click(); a.remove();
        toast(`יוצאו ${rows.length - 1} שורות`);
      });
    });
  }

  /* ================= הגדרות – שמירה ================= */
  async function saveSettings() {
    const c = JSON.parse(JSON.stringify(D.settings));
    c.hours = $$('.hours-row').map(r => {
      const g = f => $(`[data-f="${f}"]`, r);
      if (!g('on').checked) return null;
      const h = { open: g('open').value, close: g('close').value };
      if (g('b0').value && g('b1').value) h.break = [g('b0').value, g('b1').value];
      return h;
    });
    const n = (id, def) => { const v = parseInt($(id).value, 10); return isNaN(v) ? def : v; };
    Object.assign(c, { slotStep: n('#sStep', 30), leadMinutes: n('#sLead', 30), daysAhead: n('#sAhead', 14), cancelHours: n('#sCancel', 3), dailyGoal: n('#sGoal', 900), firstVisitPct: n('#sFirst', 0), birthdayPct: n('#sBday', 0), loyaltyEvery: n('#sLoyal', 0) });
    c.templates = c.templates || {}; $$('[data-tpl]').forEach(t => { c.templates[t.dataset.tpl] = t.value; });
    const svcRows = $$('.svc-row[data-svc]').map(r => { const s = D.services.find(x => x.id === r.dataset.svc); const g = f => $(`[data-f="${f}"]`, r); return { ...s, name: g('name').value.trim() || s.name, price: +g('price').value || 0, dur: +g('dur').value || 30, active: g('active').checked }; });
    const btn = $('#saveSet'); btn.disabled = true;
    const rs = await Promise.all([REPO.saveSettings(c), ...svcRows.map(s => REPO.saveService(s))]);
    btn.disabled = false;
    if (rs.every(r => r.ok)) { ui.dirty = false; toast('ההגדרות נשמרו – האתר מתעדכן מיד'); await reload(); } else toast('חלק מהשינויים לא נשמרו');
  }
  function addService() {
    if (ui.dirty) return toast('קודם שומרים את השינויים');
    sheet(`<h3>שירות חדש</h3><label for="nsName">שם</label><input id="nsName"><div class="grid2"><div><label for="nsPrice">מחיר ₪</label><input id="nsPrice" type="number"></div><div><label for="nsDur">משך (דק׳)</label><input id="nsDur" type="number" value="30"></div></div>
      <label for="nsDesc">תיאור קצר</label><input id="nsDesc"><div class="acts"><button class="btn big" id="nsGo">הוספה</button></div>`, () => {
      $('#nsGo').addEventListener('click', async () => {
        const name = $('#nsName').value.trim(); if (!name) return toast('שם חסר');
        const r = await REPO.saveService({ id: 's' + Date.now().toString(36), name, price: +$('#nsPrice').value || 0, dur: +$('#nsDur').value || 30, descr: $('#nsDesc').value, popular: false, deal: false, active: true, sort: D.services.length + 1 });
        if (!r.ok) return toast('שגיאה'); closeSheet(); await reload();
      });
    });
  }

  /* ================= אירועים ================= */
  const leave = () => !ui.dirty || confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור?');
  function bind() {
    $('#view').addEventListener('input', () => { if (ui.tab === 'more' && (ui.more === 'set' || ui.more === 'txt')) ui.dirty = true; });
    $('#view').addEventListener('toggle', e => { if (e.target.dataset.k) ui.open[e.target.dataset.k] = e.target.open; }, true);
    $('#view').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button]')) { e.preventDefault(); e.target.click(); } });
    addEventListener('beforeunload', e => { if (ui.dirty) e.preventDefault(); });
    $('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b || !leave()) return; ui.tab = b.dataset.tab; render(); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); });
    $('#quickAdd').addEventListener('click', () => newAppt());
    $('#sheet').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
    $('#view').addEventListener('click', async e => {
      const t = e.target, q = s => t.closest(s);
      const ap = q('[data-ap]');
      if (ap) { const a = D.appointments.find(x => x.id === ap.dataset.ap); const act = q('[data-act]')?.dataset.act; if (act === 'done') return checkout(a); return apMenu(a); }
      if (q('[data-client]')) return clientSheet(q('[data-client]').dataset.client);
      if (q('[data-goto]')) { const g = q('[data-goto]').dataset.goto; if (g === 'inv') { ui.tab = 'more'; ui.more = 'inv'; } else ui.tab = g; return render(); }
      if (q('[data-gap]')) { const [iso, tt] = q('[data-gap]').dataset.gap.split('|'); return gapSheet(iso, tt); }
      if (q('[data-free]')) { const [k, tt] = q('[data-free]').dataset.free.split('|'); return newAppt({ date: U.fromKey(k), time: tt }); }
      if (q('[data-delblock]')) { await REPO.deleteBlock(q('[data-delblock]').dataset.delblock); toast('הוסר'); return reload(); }
      if (q('[data-cm]')) { ui.calMode = q('[data-cm]').dataset.cm; return render(); }
      if (q('[data-day]') && ui.tab === 'cal') { ui.cal = new Date(q('[data-day]').dataset.day); ui.calMode = 'day'; return render(); }
      if (q('[data-fin]')) { ui.fin = q('[data-fin]').dataset.fin; return render(); }
      if (q('[data-more]')) { if (!leave()) return; ui.more = q('[data-more]').dataset.more; return render(); }
      if (q('[data-deltx]')) { const b = q('[data-deltx]'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'בטוח?'; return; } await REPO.deleteTx(b.dataset.deltx); return reload(); }
      if (q('[data-item]')) return itemSheet(q('[data-item]').dataset.item);
      if (q('[data-q]')) { const [id, d] = q('[data-q]').dataset.q.split('|'); const it = D.inventory.find(x => x.id === id); await REPO.saveItem({ ...it, qty: Math.max(0, it.qty + +d) }); return reload(); }
      const id = t.closest('button, a')?.id;
      const acts = {
        wrapBtn: wrapUp, calPrev: () => { ui.cal = addD(ui.cal, ui.calMode === 'day' ? -1 : -7); render(); }, calNext: () => { ui.cal = addD(ui.cal, ui.calMode === 'day' ? 1 : 7); render(); },
        calToday: () => { ui.cal = t0(); render(); }, blockBtn: () => blockSheet('block'), openBtn: () => blockSheet('open'),
        addInc: () => txSheet('income'), addExp: () => txSheet('expense'), csvBtn: exportCsv, addClient: () => clientSheet(null),
        addItem: () => itemSheet(null), saveSet: saveSettings, saveTxt: saveTexts, addSvc: addService,
        resetDemo: async () => { REPO.resetDemo(); await reload(); toast('נתוני ההדגמה אופסו'); },
        logout: async () => { await REPO.signOut(); location.reload(); }
      };
      if (acts[id]) acts[id]();
    });
  }

  /* ================= טעינה וכניסה ================= */
  async function reload() {
    $('#sync').classList.add('wait');
    const r = await REPO.loadAll();
    $('#sync').classList.remove('wait');
    if (!r.ok) { toast('בעיה בטעינת הנתונים'); return; }
    D = r; index();
    if (ui.dirty) return; /* באמצע עריכת הגדרות */
    const y = scrollY; render(); scrollTo(0, y);
  }
  async function start() {
    if (window.Chart) { Chart.defaults.font.family = "'IBM Plex Sans Hebrew', system-ui, sans-serif"; Chart.defaults.color = '#c9c9c4'; }
    const demo = REPO.mode === 'demo';
    $('#modeTag').textContent = demo ? 'מצב הדגמה' : 'מסונכרן לענן';
    const ses = await REPO.session();
    if (!ses) {
      $('#login').hidden = false;
      if (demo) { $('#cloudFields').hidden = true; $('#demoNote').hidden = false; $('#loginBtn').textContent = 'כניסה להדגמה'; $('#loginSub').textContent = 'הדשבורד של אליסף – עם נתונים לדוגמה'; }
      $('#loginForm').addEventListener('submit', async e => {
        e.preventDefault(); const btn = $('#loginBtn'); btn.disabled = true;
        const r = await REPO.signIn($('#lEmail').value.trim(), $('#lPass').value);
        btn.disabled = false;
        if (!r.ok) { $('#loginErr').textContent = 'אימייל או סיסמה שגויים'; $('#loginErr').hidden = false; return; }
        location.reload();
      });
      return;
    }
    $('#app').hidden = false; bind(); await reload();
    REPO.subscribe(() => reload());
    setInterval(() => { if (!document.hidden && $('#sheet').hidden && (ui.tab === 'today' || ui.tab === 'cal')) render(); }, 60000); // "עכשיו" מתעדכן
  }
  start();
})();
