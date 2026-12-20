/* =========================================================
   שכבת הנתונים המשותפת – אתר הלקוחות + דשבורד הניהול
   ---------------------------------------------------------
   SITE.supabaseUrl + SITE.supabaseKey מוגדרים  → ענן (Supabase)
   ריקים                                         → מצב הדגמה (נשמר בדפדפן הזה)
   שני המצבים חושפים בדיוק את אותו ממשק: window.REPO
   ========================================================= */
(function () {
  'use strict';
  const S = window.SITE || {};
  const CLOUD = !!(S.supabaseUrl && S.supabaseKey);
  const SB_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';

  /* ---------------- עזרי זמן ---------------- */
  const pad = n => String(n).padStart(2, '0');
  const dkey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hm = t => { const a = String(t).split(':'); return +a[0] * 60 + +a[1]; };
  const hhmm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const at = (k, min) => { const d = fromKey(k); d.setMinutes(min); return d; };
  const normPhone = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d; };
  /** מרחק בימים בין תאריך לבין יום ההולדת ('MM-DD') הקרוב אליו */
  function bdayDiff(date, mmdd) {
    if (!/^\d{2}-\d{2}$/.test(mmdd || '')) return 999;
    const [m, d] = mmdd.split('-').map(Number), x = new Date(date); x.setHours(0, 0, 0, 0);
    return Math.min(...[-1, 0, 1].map(k => { const b = new Date(x.getFullYear() + k, m - 1, 1); b.setDate(d); return Math.abs(Math.round((x - b) / 864e5)); }));
  }
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36));

  /** ברירת מחדל להגדרות התפעוליות – מתוך config.js */
  function defaultSettings() {
    return {
      hours: S.hours || [], closedDates: S.closedDates || [], slotStep: S.slotStep || 30,
      leadMinutes: S.leadMinutes ?? 30, daysAhead: S.daysAhead || 14, cancelHours: S.cancelHours ?? 3,
      addons: S.addons || [], firstVisitPct: S.firstVisitPct || 0, birthdayPct: S.birthdayPct || 0,
      loyaltyEvery: S.loyaltyEvery || 0, dailyGoal: 900,
      templates: {
        confirm: 'היי {name}, מאשר את התור שלך ל{date} ב-{time} ✂️ נתראה! – אליסף',
        reminder: 'היי {name}, תזכורת: מחר ב-{time} יש לך תור אצל אליסף ✂️',
        missYou: 'היי {name}! עבר זמן מאז התספורת האחרונה 🙂 רוצה שאשמור לך מקום השבוע? – אליסף',
        gap: '✂️ התפנה תור ל{date} ב-{time}! הראשון שתופס – שלו. לקביעה: {link}',
        birthday: 'מזל טוב {name}! 🎉 לכבוד יום ההולדת מחכה לך אצלי הטבה של {pct}% על תספורת (עד 3 ימים מיום ההולדת). לקביעת תור: {link} – אליסף'
      }
    };
  }
  const defaultServices = () => (S.services || []).map((s, i) => ({ id: s.id, name: s.name, price: s.price, dur: s.dur, descr: s.desc || '', popular: !!s.popular, deal: !!s.deal, active: true, sort: i + 1 }));

  /* =========================================================
     חישוב זמינות – משותף לאתר ולדשבורד
     ctx = { settings, busy:[{s:Date,e:Date,kind}] }
     ========================================================= */
  /** חלונות עבודה של יום (בדקות מחצות), כולל פתיחות מיוחדות ופחות חסימות */
  function windows(k, ctx) {
    const cfg = ctx.settings, d = fromKey(k), out = [];
    const h = (cfg.closedDates || []).includes(k) ? null : (cfg.hours || [])[d.getDay()];
    if (h) {
      const o = hm(h.open), c = hm(h.close);
      if (h.break) { out.push([o, hm(h.break[0])], [hm(h.break[1]), c]); } else out.push([o, c]);
    }
    const day0 = d.getTime(), day1 = day0 + 864e5;
    (ctx.busy || []).forEach(b => {
      if (b.kind !== 'open' || b.e <= day0 || b.s >= day1) return;
      out.push([Math.max(0, (b.s - day0) / 6e4), Math.min(1440, (b.e - day0) / 6e4)]);
    });
    // מיזוג חלונות חופפים
    out.sort((a, b) => a[0] - b[0]);
    const merged = [];
    out.forEach(w => { const l = merged[merged.length - 1]; if (l && w[0] <= l[1]) l[1] = Math.max(l[1], w[1]); else merged.push(w.slice()); });
    // הורדת חסימות
    const blocks = (ctx.busy || []).filter(b => b.kind === 'block' && b.e > day0 && b.s < day1).map(b => [(b.s - day0) / 6e4, (b.e - day0) / 6e4]);
    let res = merged;
    blocks.forEach(([bs, be]) => {
      res = res.flatMap(([a, z]) => (be <= a || bs >= z) ? [[a, z]] : [[a, bs], [be, z]].filter(([x, y]) => y - x > 0));
    });
    return res;
  }
  /** דקות פתוחות ביום (לתפוסה) */
  const openMinutes = (k, ctx) => windows(k, ctx).reduce((a, [x, y]) => a + (y - x), 0);
  /** שעות התחלה פנויות לשירות באורך dur */
  function availability(k, dur, ctx) {
    const cfg = ctx.settings, step = cfg.slotStep || 30, len = Math.max(dur, step);
    const day0 = fromKey(k).getTime(), minStart = Date.now() + (cfg.leadMinutes || 0) * 6e4;
    const busy = (ctx.busy || []).filter(b => b.kind === 'busy');
    const out = [];
    windows(k, ctx).forEach(([a, z]) => {
      for (let t = Math.ceil(a / step) * step; t + len <= z; t += step) {
        const s = day0 + t * 6e4, e = s + len * 6e4;
        if (s < minStart) continue;
        if (busy.some(b => b.s < e && b.e > s)) continue;
        out.push(hhmm(t));
      }
    });
    return out;
  }

  /* =========================================================
     מצב הדגמה – localStorage עם 3 חודשי נתונים
     ========================================================= */
  const DB_KEY = 'ea_demo_v4', AUTH_KEY = 'ea_demo_admin';
  let mem = null;
  const listeners = new Set();
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function seed() {
    const r = rng(20261217), pick = a => a[Math.floor(r() * a.length)];
    const settings = defaultSettings(), services = defaultServices();
    const first = ['משה', 'דוד', 'יוסי', 'איתי', 'אורי', 'נועם', 'עומר', 'אלון', 'רועי', 'יונתן', 'אביב', 'תומר', 'אריאל', 'עידו', 'שחר', 'ליאור', 'בן', 'אסף', 'גיא', 'נתנאל', 'אליה', 'מתן', 'דניאל', 'שגיא', 'אופיר', 'ניר', 'עמית', 'אלעד', 'יאיר', 'רון', 'אור', 'טל', 'הראל', 'נדב', 'איתמר', 'אדיר', 'שי', 'אוהד', 'מאור', 'אלמוג', 'דור', 'יהלי', 'ליעד', 'עדן', 'ינון'];
    const last = ['כהן', 'לוי', 'מזרחי', 'פרץ', 'ביטון', 'אברהם', 'דהן', 'אוחיון', 'שלום', 'אזולאי', 'גבאי', 'חדד', 'עמר', 'יוסף', 'מלכה', 'שמעוני', 'חזן', 'בן דוד', 'אלמוג', 'סויסה', 'טל', 'רביבו', 'אדרי', 'וקנין', 'זכאי', 'קדוש', 'בוזגלו', 'ששון', 'נחום', 'גולן', 'חסון', 'שושן', 'אשכנזי', 'רוזן', 'שרעבי', 'פינטו', 'מימון', 'בכר', 'יעקב', 'סעדה', 'טייב', 'פרידמן', 'ברק', 'נגר', 'דאהן'];
    const formulas = ['דירוג 0.5–1.5 בצדדים, מספריים 2 ס״מ למעלה, קו זקן טבעי', 'סקין פייד גבוה, טקסטורה למעלה, בלי קו חד במצח', 'מכונה 3 בצדדים, 6 למעלה, זקן מסודר 4 מ״מ', 'פייד נמוך, פוני קדימה, משאירים אורך מאחור', 'קרופ טקסטורה, פייד אמצעי, זקן 6 מ״מ עם קו לחיים', ''];
    const notes = ['אוהב לדבר על כדורגל ⚽', 'רגיש בעור – בלי אלכוהול אחרי', 'מגיע תמיד עם הבן', 'מעדיף שקט 🙂', 'מאחר בדרך כלל 10 דק׳', '', '', ''];
    const now = new Date(), t0 = new Date(now); t0.setHours(0, 0, 0, 0);
    const clients = [], appointments = [], transactions = [], blocks = [];
    // לקוחות: קצב אישי, שירות מועדף, מתי הצטרף
    const N = 170;
    for (let i = 0; i < N; i++) {
      const joined = i < 40 ? -95 : -95 + Math.floor(r() * 92); // חלק חדשים לאורך התקופה
      clients.push({ id: uid(), phone: '05' + pick(['0', '2', '3', '4', '8']) + String(Math.floor(1e6 + r() * 8999999)), name: first[i % first.length] + ' ' + pick(last), notes: pick(notes), formula: pick(formulas), blocked: false, marketing: r() < 0.6, created_at: new Date(t0.getTime() + joined * 864e5).toISOString(),
        birthday: r() < 0.65 ? pad(1 + Math.floor(r() * 12)) + '-' + pad(1 + Math.floor(r() * 28)) : null,
        _cad: pick([14, 18, 21, 21, 25, 28, 35, 42]), _fav: pick(['cut', 'cut', 'cut', 'combo', 'combo', 'beard', 'kid']), _next: joined + Math.floor(r() * 12), _flaky: r() < 0.08, _join: joined, _gone: r() < 0.12 });
    }
    const svc = id => services.find(s => s.id === id);
    const ctx = { settings, busy: [] };
    for (let off = -92; off <= 9; off++) {
      const day = new Date(t0.getTime() + off * 864e5), k = dkey(day);
      const busyDay = [];
      const wins = windows(k, { settings, busy: [] });
      if (!wins.length) continue;
      // מי מגיע היום: לקוחות שהגיע זמנם
      const due = clients.filter(c => c._join <= off && c._next <= off && !(c._gone && off > -30)).sort(() => r() - 0.5);
      const step = settings.slotStep;
      due.forEach(c => {
        if (off > 0 && r() < 0.3 + off * 0.08) return; // בעתיד – פחות תורים כבר נקבעו
        const s = svc(c._fav) || services[0], len = Math.max(s.dur, step);
        // חיפוש משבצת פנויה (נטייה לערב ולחמישי)
        const cands = [];
        wins.forEach(([a, z]) => { for (let t = a; t + len <= z; t += step) if (!busyDay.some(([x, y]) => x < t + len && y > t)) cands.push(t); });
        if (!cands.length || (off <= 0 && r() < 0.12)) { c._next = off + 1; return; }
        const evening = cands.filter(t => t >= 16 * 60);
        const t = (evening.length && r() < 0.55) ? pick(evening) : pick(cands);
        busyDay.push([t, t + len]);
        const st = at(k, t), en = new Date(st.getTime() + len * 6e4);
        let status = 'pending';
        if (en < now) { const x = r(); status = c._flaky && x < 0.35 ? 'no_show' : x < 0.035 ? 'no_show' : x < 0.09 ? 'cancelled' : 'completed'; }
        const a = { id: uid(), client_id: c.id, service_id: s.id, service_name: s.name, start_at: st.toISOString(), end_at: en.toISOString(), price: s.price, status, source: r() < 0.82 ? 'online' : 'admin', note: '', perk: '', addons: '', cancel_token: uid(), cancelled_by: status === 'cancelled' ? 'client' : null, created_at: new Date(st.getTime() - (1 + Math.floor(r() * 6)) * 864e5).toISOString() };
        appointments.push(a);
        if (status === 'completed') {
          const method = pick(['מזומן', 'ביט', 'ביט', 'פייבוקס', 'אשראי']);
          transactions.push({ id: uid(), kind: 'income', category: 'שירות', amount: a.price, method, at: a.start_at, appointment_id: a.id, note: a.service_name });
          if (r() < 0.3) transactions.push({ id: uid(), kind: 'income', category: 'טיפ', amount: pick([10, 10, 20, 20, 30]), method, at: a.start_at, appointment_id: a.id, note: '' });
          if (r() < 0.07) transactions.push({ id: uid(), kind: 'income', category: 'מוצר', amount: 55, method, at: a.start_at, appointment_id: a.id, note: 'ווקס מאט' });
        }
        c._next = off + c._cad + Math.floor(r() * 7) - 3;
      });
      // לקוח מזדמן ומוצרים
      if (off < 0 && r() < 0.18) transactions.push({ id: uid(), kind: 'income', category: 'לקוח מזדמן', amount: 70, method: 'מזומן', at: at(k, 12 * 60).toISOString(), appointment_id: null, note: '' });
      // הוצאות
      if (day.getDate() === 1) {
        transactions.push({ id: uid(), kind: 'expense', category: 'שכירות', amount: 3500, method: 'העברה', at: at(k, 9 * 60).toISOString(), appointment_id: null, note: 'שכירות חודשית' });
        transactions.push({ id: uid(), kind: 'expense', category: 'שיווק', amount: 250, method: 'אשראי', at: at(k, 9 * 60).toISOString(), appointment_id: null, note: 'קידום באינסטגרם' });
      }
      if (day.getDate() === 15 && day.getMonth() % 2 === 0) transactions.push({ id: uid(), kind: 'expense', category: 'חשמל ומים', amount: 420 + Math.round(r() * 160), method: 'הוראת קבע', at: at(k, 9 * 60).toISOString(), appointment_id: null, note: '' });
      if (off < 0 && r() < 0.07) transactions.push({ id: uid(), kind: 'expense', category: 'ציוד ומוצרים', amount: pick([180, 240, 320, 450, 600]), method: 'אשראי', at: at(k, 11 * 60).toISOString(), appointment_id: null, note: pick(['ווקס ופומייד', 'להבים למכונה', 'רצועות צוואר', 'שמן למכונה', 'מגבות']) });
    }
    // חופשה לדוגמה בעוד שבוע + הפסקה מחר
    const tom = new Date(t0.getTime() + 864e5), tk = dkey(tom);
    if (windows(tk, ctx).length) blocks.push({ id: uid(), start_at: at(tk, 12 * 60).toISOString(), end_at: at(tk, 13 * 60).toISOString(), kind: 'block', note: 'סידורים' });
    // שני תורים שהתבטלו היום/מחר – כדי שיהיה "חור" להציע
    const inventory = [
      { id: uid(), name: 'ווקס מאט', qty: 3, min_qty: 5, unit_cost: 22, sell_price: 55 },
      { id: uid(), name: 'פומייד מבריק', qty: 8, min_qty: 4, unit_cost: 25, sell_price: 60 },
      { id: uid(), name: 'להבים למכונה', qty: 2, min_qty: 3, unit_cost: 45, sell_price: 0 },
      { id: uid(), name: 'רצועות צוואר (חבילה)', qty: 6, min_qty: 2, unit_cost: 18, sell_price: 0 },
      { id: uid(), name: 'שמן זקן', qty: 5, min_qty: 3, unit_cost: 30, sell_price: 70 }
    ];
    // שני לקוחות שיום ההולדת שלהם בעוד יומיים / היום – כדי לראות את ההתראה בדשבורד
    [2, 0].forEach((dd, i) => { const b = new Date(t0.getTime() + dd * 864e5); clients[3 + i * 5].birthday = pad(b.getMonth() + 1) + '-' + pad(b.getDate()); });
    clients.forEach(c => Object.keys(c).forEach(k => k[0] === '_' && delete c[k]));
    return { v: 2, settings, services, clients, appointments, transactions, time_blocks: blocks, inventory };
  }
  function db() {
    if (mem) return mem;
    try { mem = JSON.parse(localStorage.getItem(DB_KEY) || 'null'); } catch (e) {}
    if (!mem || mem.v !== 2) { mem = seed(); save(false); }
    return mem;
  }
  function save(notify = true) {
    try { localStorage.setItem(DB_KEY, JSON.stringify(mem)); } catch (e) {}
    if (notify) listeners.forEach(f => f());
  }
  // סנכרון בין לשוניות באותו דפדפן (הדגמה ל"זמן אמת")
  addEventListener('storage', e => { if (e.key === DB_KEY) { mem = null; listeners.forEach(f => f()); } });
  const ok = (x = {}) => Promise.resolve({ ok: true, ...x });
  const no = reason => Promise.resolve({ ok: false, reason });
  const busyOf = (d, from, to) => [
    ...d.appointments.filter(a => (a.status === 'pending' || a.status === 'completed')).map(a => ({ s: +new Date(a.start_at), e: +new Date(a.end_at), kind: 'busy' })),
    ...d.time_blocks.map(b => ({ s: +new Date(b.start_at), e: +new Date(b.end_at), kind: b.kind }))
  ].filter(b => b.e > from && b.s < to);

  const demo = {
    async publicLoad() {
      const d = db(), from = Date.now() - 864e5, to = from + ((d.settings.daysAhead || 14) + 2) * 864e5;
      return { ok: true, settings: d.settings, services: d.services.filter(s => s.active).sort((a, b) => a.sort - b.sort), busy: busyOf(d, from, to) };
    },
    async book(p) {
      const d = db(), s = d.services.find(x => x.id === p.service && x.active), ph = normPhone(p.phone);
      if (!s || !/^05\d{8}$/.test(ph) || !String(p.name || '').trim()) return no('bad');
      const start = new Date(p.start), k = dkey(start), t = start.getHours() * 60 + start.getMinutes();
      const ctx = { settings: d.settings, busy: busyOf(d, start - 864e5, +start + 864e5) };
      if (!availability(k, s.dur, ctx).includes(hhmm(t))) return no('taken');
      let c = d.clients.find(x => x.phone === ph);
      if (!c) { c = { id: uid(), phone: ph, name: String(p.name).trim().slice(0, 40), notes: '', formula: '', blocked: false, marketing: !!p.marketing, created_at: new Date().toISOString() }; d.clients.push(c); }
      else if (p.marketing) c.marketing = true;
      if (c.blocked) return no('blocked');
      if (!c.birthday && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(p.birthday || '')) c.birthday = p.birthday;
      if (d.appointments.filter(a => a.client_id === c.id && a.status === 'pending' && new Date(a.start_at) > new Date()).length >= 2) return no('limit');
      const cfg = d.settings, hasDone = d.appointments.some(a => a.client_id === c.id && a.status === 'completed');
      let price = s.price; const adds = [];
      (cfg.addons || []).forEach(a => { if ((p.addons || []).includes(a.id)) { price += a.price; adds.push(a.name); } });
      let disc = 0; void hasDone;
      if (!s.deal && p.perk === 'first') {
        if (d.appointments.some(a => a.client_id === c.id && a.status !== 'cancelled')) return no('perk_first');
        disc = Math.round(s.price * (cfg.firstVisitPct || 0) / 100);
      } else if (!s.deal && p.perk === 'bday') {
        const used = d.appointments.some(a => a.client_id === c.id && a.perk === 'bday' && a.status !== 'cancelled' && new Date(a.start_at) > new Date(+start - 300 * 864e5));
        if (bdayDiff(start, c.birthday) > 3 || used) return no('perk_bday');
        disc = Math.round(s.price * (cfg.birthdayPct || 0) / 100);
      }
      price -= disc;
      const end = new Date(+start + Math.max(s.dur, cfg.slotStep || 30) * 6e4);
      const a = { id: uid(), client_id: c.id, service_id: s.id, service_name: s.name, start_at: start.toISOString(), end_at: end.toISOString(), price, status: 'pending', source: 'online', note: String(p.note || '').slice(0, 200), perk: disc ? p.perk : '', addons: adds.join(', '), cancel_token: uid(), cancelled_by: null, created_at: new Date().toISOString() };
      d.appointments.push(a); save();
      return ok({ id: a.id, token: a.cancel_token, price, visits: d.appointments.filter(x => x.client_id === c.id && x.status === 'completed').length, end: a.end_at });
    },
    async cancel(id, token) {
      const d = db(), a = d.appointments.find(x => x.id === id && x.cancel_token === token && x.status === 'pending');
      if (!a) return no('notfound');
      if (new Date(a.start_at) - Date.now() < (d.settings.cancelHours ?? 3) * 36e5) return no('late');
      a.status = 'cancelled'; a.cancelled_by = 'client'; save(); return ok();
    },
    /* ---- ניהול ---- */
    async session() { try { return localStorage.getItem(AUTH_KEY) ? { email: 'demo@eliasaf' } : null; } catch (e) { return null; } },
    async signIn() { try { localStorage.setItem(AUTH_KEY, '1'); } catch (e) {} return ok(); },
    async signOut() { try { localStorage.removeItem(AUTH_KEY); } catch (e) {} return ok(); },
    async loadAll() { const d = db(); return { ok: true, ...JSON.parse(JSON.stringify(d)) }; },
    async saveSettings(data) { db().settings = data; save(); return ok(); },
    async saveService(s) { const d = db(), i = d.services.findIndex(x => x.id === s.id); i >= 0 ? (d.services[i] = s) : d.services.push(s); save(); return ok(); },
    async deleteService(id) { const d = db(); d.services = d.services.filter(x => x.id !== id); save(); return ok(); },
    async addBlock(b) { db().time_blocks.push({ id: uid(), note: '', ...b }); save(); return ok(); },
    async deleteBlock(id) { const d = db(); d.time_blocks = d.time_blocks.filter(x => x.id !== id); save(); return ok(); },
    async createAppointment(p) {
      const d = db(), s = d.services.find(x => x.id === p.service), ph = normPhone(p.phone);
      if (!s) return no('bad');
      const start = new Date(p.start), end = new Date(+start + Math.max(s.dur, d.settings.slotStep || 30) * 6e4);
      if (d.appointments.some(a => (a.status === 'pending' || a.status === 'completed') && new Date(a.start_at) < end && new Date(a.end_at) > start)) return no('taken');
      let c = ph ? d.clients.find(x => x.phone === ph) : null;
      if (!c && ph) { c = { id: uid(), phone: ph, name: p.name || 'לקוח', notes: '', formula: '', blocked: false, marketing: false, created_at: new Date().toISOString() }; d.clients.push(c); }
      d.appointments.push({ id: uid(), client_id: c ? c.id : null, service_id: s.id, service_name: s.name, start_at: start.toISOString(), end_at: end.toISOString(), price: p.price ?? s.price, status: 'pending', source: 'admin', note: p.note || '', perk: '', addons: '', cancel_token: uid(), cancelled_by: null, created_at: new Date().toISOString() });
      save(); return ok();
    },
    async updateAppointment(id, patch) {
      const d = db(), a = d.appointments.find(x => x.id === id); if (!a) return no('notfound');
      const next = { ...a, ...patch };
      if ((next.status === 'pending' || next.status === 'completed') && d.appointments.some(x => x.id !== id && (x.status === 'pending' || x.status === 'completed') && new Date(x.start_at) < new Date(next.end_at) && new Date(x.end_at) > new Date(next.start_at))) return no('taken');
      Object.assign(a, patch);
      if (patch.status && patch.status !== 'completed') d.transactions = d.transactions.filter(t => t.appointment_id !== id);
      save(); return ok();
    },
    async completeAppointment(id, o) {
      const d = db(), a = d.appointments.find(x => x.id === id); if (!a) return no('notfound');
      a.status = 'completed';
      const put = (category, amount, note) => { const t = d.transactions.find(x => x.appointment_id === id && x.category === category); const row = { kind: 'income', category, amount, method: o.method, at: a.start_at, appointment_id: id, note }; t ? Object.assign(t, row) : d.transactions.push({ id: uid(), ...row }); };
      put('שירות', a.price, a.service_name);
      if (o.tip > 0) put('טיפ', o.tip, '');
      if (o.productId) { const it = d.inventory.find(x => x.id === o.productId); if (it) { const q = Math.max(1, o.qty || 1); it.qty = Math.max(0, it.qty - q); put('מוצר', it.sell_price * q, it.name); } }
      save(); return ok();
    },
    async saveClient(c) { const d = db(), i = d.clients.findIndex(x => x.id === c.id); if (i >= 0) d.clients[i] = { ...d.clients[i], ...c }; else d.clients.push({ id: uid(), created_at: new Date().toISOString(), notes: '', formula: '', blocked: false, marketing: false, ...c, phone: normPhone(c.phone) }); save(); return ok(); },
    async addTx(t) { db().transactions.push({ id: uid(), appointment_id: null, note: '', method: '', ...t }); save(); return ok(); },
    async deleteTx(id) { const d = db(); d.transactions = d.transactions.filter(x => x.id !== id); save(); return ok(); },
    async saveItem(it) { const d = db(), i = d.inventory.findIndex(x => x.id === it.id); i >= 0 ? (d.inventory[i] = it) : d.inventory.push({ ...it, id: uid() }); save(); return ok(); },
    async deleteItem(id) { const d = db(); d.inventory = d.inventory.filter(x => x.id !== id); save(); return ok(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    resetDemo() { try { localStorage.removeItem(DB_KEY); } catch (e) {} mem = null; db(); listeners.forEach(f => f()); }
  };

  /* =========================================================
     ענן – Supabase
     ========================================================= */
  let sbP = null;
  function sb() {
    if (sbP) return sbP;
    sbP = new Promise((res, rej) => {
      const go = () => res(window.supabase.createClient(S.supabaseUrl, S.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true } }));
      if (window.supabase) return go();
      const el = document.createElement('script'); el.src = SB_CDN; el.onload = go; el.onerror = () => rej(new Error('supabase load failed'));
      document.head.append(el);
    });
    return sbP;
  }
  const R = async q => { const { data, error } = await q; if (error) { console.error(error); return { ok: false, reason: error.code === '23P01' ? 'taken' : 'err', error }; } return { ok: true, data }; };
  const cloud = {
    async publicLoad() {
      const c = await sb(), from = new Date(Date.now() - 864e5);
      const [st, sv] = await Promise.all([c.from('settings').select('data').eq('id', 1).single(), c.from('services').select('*').eq('active', true).order('sort')]);
      const days = ((st.data && st.data.data.daysAhead) || 14) + 2;
      const bz = await c.rpc('get_busy', { p_from: from.toISOString(), p_to: new Date(+from + days * 864e5).toISOString() });
      if (st.error || sv.error || bz.error) return { ok: false, reason: 'net' };
      return { ok: true, settings: { ...defaultSettings(), ...st.data.data }, services: sv.data, busy: bz.data.map(b => ({ s: +new Date(b.s), e: +new Date(b.e), kind: b.kind })) };
    },
    async book(p) {
      const c = await sb();
      const r = await c.rpc('book_appointment', { p_service: p.service, p_start: new Date(p.start).toISOString(), p_name: p.name, p_phone: p.phone, p_note: p.note || '', p_perk: p.perk || '', p_addons: p.addons || [], p_marketing: !!p.marketing, p_birthday: p.birthday || '' });
      return r.error ? { ok: false, reason: 'net' } : r.data;
    },
    async cancel(id, token) { const c = await sb(); const r = await c.rpc('cancel_appointment', { p_id: id, p_token: token }); return r.error ? { ok: false, reason: 'net' } : r.data; },
    async session() { const c = await sb(); const { data } = await c.auth.getSession(); return data.session ? { email: data.session.user.email } : null; },
    async signIn(email, password) { const c = await sb(); const { error } = await c.auth.signInWithPassword({ email, password }); return error ? { ok: false, reason: 'auth' } : { ok: true }; },
    async signOut() { const c = await sb(); await c.auth.signOut(); return { ok: true }; },
    async loadAll() {
      const c = await sb(), since = new Date(Date.now() - 400 * 864e5).toISOString();
      const all = async (q) => { const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } };
      try {
        const [st, services, clients, appointments, transactions, time_blocks, inventory] = await Promise.all([
          c.from('settings').select('data').eq('id', 1).single(),
          all(() => c.from('services').select('*').order('sort')),
          all(() => c.from('clients').select('*')),
          all(() => c.from('appointments').select('*').gte('start_at', since).order('start_at')),
          all(() => c.from('transactions').select('*').gte('at', since).order('at')),
          all(() => c.from('time_blocks').select('*').gte('end_at', since)),
          all(() => c.from('inventory').select('*').order('name'))
        ]);
        return { ok: true, settings: { ...defaultSettings(), ...(st.data ? st.data.data : {}) }, services, clients, appointments, transactions, time_blocks, inventory };
      } catch (e) { console.error(e); return { ok: false, reason: 'err' }; }
    },
    async saveSettings(data) { const c = await sb(); return R(c.from('settings').upsert({ id: 1, data, updated_at: new Date().toISOString() })); },
    async saveService(s) { const c = await sb(); return R(c.from('services').upsert(s)); },
    async deleteService(id) { const c = await sb(); return R(c.from('services').update({ active: false }).eq('id', id)); },
    async addBlock(b) { const c = await sb(); return R(c.from('time_blocks').insert(b)); },
    async deleteBlock(id) { const c = await sb(); return R(c.from('time_blocks').delete().eq('id', id)); },
    async createAppointment(p) {
      const c = await sb(), d = await this._svc(p.service); if (!d) return { ok: false, reason: 'bad' };
      const ph = normPhone(p.phone); let client_id = null;
      if (ph) {
        const up = await c.from('clients').upsert({ phone: ph, name: p.name || 'לקוח' }, { onConflict: 'phone', ignoreDuplicates: true }).select();
        const got = await c.from('clients').select('id').eq('phone', ph).single(); client_id = got.data ? got.data.id : null; void up;
      }
      const cfg = (await c.from('settings').select('data').eq('id', 1).single()).data.data;
      const start = new Date(p.start), end = new Date(+start + Math.max(d.dur, cfg.slotStep || 30) * 6e4);
      return R(c.from('appointments').insert({ client_id, service_id: d.id, service_name: d.name, start_at: start.toISOString(), end_at: end.toISOString(), price: p.price ?? d.price, source: 'admin', note: p.note || '' }));
    },
    async _svc(id) { const c = await sb(); const r = await c.from('services').select('*').eq('id', id).single(); return r.data; },
    async updateAppointment(id, patch) {
      const c = await sb(); const r = await R(c.from('appointments').update(patch).eq('id', id));
      if (r.ok && patch.status && patch.status !== 'completed') await c.from('transactions').delete().eq('appointment_id', id);
      return r;
    },
    async completeAppointment(id, o) { const c = await sb(); const r = await c.rpc('complete_appointment', { p_id: id, p_tip: o.tip || 0, p_method: o.method || 'מזומן', p_product: o.productId || null, p_qty: o.qty || 1 }); return r.error ? { ok: false } : r.data; },
    async saveClient(cl) { const c = await sb(); const row = { ...cl }; if (row.phone) row.phone = normPhone(row.phone); return R(row.id ? c.from('clients').update(row).eq('id', row.id) : c.from('clients').insert(row)); },
    async addTx(t) { const c = await sb(); return R(c.from('transactions').insert(t)); },
    async deleteTx(id) { const c = await sb(); return R(c.from('transactions').delete().eq('id', id)); },
    async saveItem(it) { const c = await sb(); return R(it.id ? c.from('inventory').update(it).eq('id', it.id) : c.from('inventory').insert(it)); },
    async deleteItem(id) { const c = await sb(); return R(c.from('inventory').delete().eq('id', id)); },
    subscribe(fn) {
      let ch = null, t = null; const fire = () => { clearTimeout(t); t = setTimeout(fn, 400); };
      sb().then(c => { ch = c.channel('admin-sync').on('postgres_changes', { event: '*', schema: 'public' }, fire).subscribe(); });
      return () => { if (ch) sb().then(c => c.removeChannel(ch)); };
    },
    resetDemo() {}
  };

  const impl = CLOUD ? cloud : demo;
  const guard = fn => async (...a) => { try { return await fn.apply(impl, a); } catch (e) { console.error(e); return { ok: false, reason: 'net' }; } };
  const api = {};
  Object.keys(impl).forEach(k => { api[k] = typeof impl[k] === 'function' && k !== 'subscribe' && k !== 'resetDemo' ? guard(impl[k]) : impl[k]; });
  window.REPO = Object.assign(api, {
    mode: CLOUD ? 'cloud' : 'demo',
    util: { dkey, hm, hhmm, fromKey, at, normPhone, windows, openMinutes, availability, bdayDiff }
  });
})();
