/* =========================================================
   אליסף אמיר – לוגיקת האתר
   הנתונים כולם מגיעים מ-js/config.js (window.SITE).
   ========================================================= */
(function () {
  'use strict';
  const S = window.SITE || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const dkey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const mins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const hhmm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  const enc = encodeURIComponent;
  const at = (k, t) => { const [y, m, d] = k.split('-').map(Number), [h, mi] = String(t).split(':').map(Number); return new Date(y, m - 1, d, h, mi); };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DAY_FULL = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const DAY_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  let services = S.services || [];
  let addons = S.addons || [];

  /* ---------- קישורים ---------- */
  let waNum, wazeUrl, mapsUrl, telHref, hasWa, hasPhone, toElisaf;
  const waLink = text => 'https://wa.me/' + waNum + (text ? '?text=' + enc(text) : '');
  function contacts() {
    waNum = String(S.whatsapp || '').replace(/\D/g, ''); if (waNum.startsWith('0')) waNum = '972' + waNum.slice(1);
    wazeUrl = S.wazeUrl || (S.address ? 'https://waze.com/ul?q=' + enc(S.address) + '&navigate=yes' : '');
    mapsUrl = S.mapsUrl || (S.address ? 'https://www.google.com/maps/search/?api=1&query=' + enc(S.name + ' ' + S.address) : '');
    telHref = 'tel:' + String(S.phone || '').replace(/[^\d+]/g, '');
    /* מספרי דמה לא מוצגים ולא נשלחים אליהם לקוחות */
    hasWa = waNum.length >= 11 && !/^9725?0{6,}$/.test(waNum);
    hasPhone = /[1-9]/.test(String(S.phone || '').replace(/\D/g, '').slice(3));
    toElisaf = hasWa ? 'כתוב לאליסף בוואטסאפ' : 'פנה לאליסף';
  }

  /* ---------- טקסטים שנערכו בדף הניהול ---------- */
  const BASE = {}, OWN = ['city', 'address', 'phone', 'whatsapp', 'instagram', 'reassure', 'faq'], T = {};
  OWN.forEach(k => { BASE[k] = S[k]; });
  function setTexts(x) {
    x = x || {};
    OWN.forEach(k => { S[k] = x[k] && x[k].length ? x[k] : BASE[k]; });
    (window.TEXTS || []).forEach(g => g.items.forEach(i => { T[i.k] = x[i.k] || i.d; }));
    contacts(); paintTexts();
  }
  function paintTexts() { $$('[data-t]').forEach(e => { const v = T[e.dataset.t]; if (v && e.textContent !== v) { e.textContent = v; const im = e.tagName === 'FIGCAPTION' && e.previousElementSibling; if (im) im.alt = v; } }); }
  try { setTexts(JSON.parse(localStorage.getItem('ea_texts') || '{}')); } catch (e) { setTexts({}); } // בלי הבהוב של הנוסח הישן
  const isDemo = REPO.mode === 'demo';
  const cancelTxt = v => String(v || '').replace('{cancel}', S.cancelHours ?? 3).replace('{wa}', hasWa ? ', או בהודעת וואטסאפ לאליסף' : '');
  const waA = (text, label) => hasWa ? `<a href="${waLink(text)}" target="_blank" rel="noopener">${label}</a>` : label;

  /* ---------- זמנים ---------- */
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const hoursOf = d => ((S.closedDates || []).includes(dkey(d)) ? null : (S.hours || [])[d.getDay()] || null);
  const heDate = d => d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  const relDay = d => { const diff = Math.round((d - today0()) / 864e5); return diff === 0 ? 'היום' : diff === 1 ? 'מחר' : 'יום ' + DAY_FULL[d.getDay()]; };

  /* ---------- זמינות אמיתית (מהשרת / מצב הדגמה) ---------- */
  const ctx = { settings: null, busy: [] };
  let loaded = false, loadErr = false;
  /** שעות התחלה פנויות ביום מסוים לשירות באורך dur */
  function slotsFor(d, dur) { return loaded ? REPO.util.availability(dkey(d), dur, ctx) : []; }
  function nextSlot(dur) {
    for (let i = 0; i <= (S.daysAhead || 14); i++) { const d = addDays(today0(), i), s = slotsFor(d, dur); if (s.length) return { d, t: s[0] }; }
    return null;
  }
  /** טעינת הגדרות, שירותים וזמנים תפוסים */
  async function loadAvail() {
    const r = await REPO.publicLoad();
    if (!r || !r.ok) { loadErr = true; return false; }
    loadErr = false; loaded = true;
    ctx.settings = r.settings; ctx.busy = r.busy;
    const c = r.settings;
    Object.assign(S, { hours: c.hours, closedDates: c.closedDates, slotStep: c.slotStep, leadMinutes: c.leadMinutes, daysAhead: c.daysAhead,
      cancelHours: c.cancelHours, firstVisitPct: c.firstVisitPct, birthdayPct: c.birthdayPct, loyaltyEvery: c.loyaltyEvery, addons: c.addons });
    if (r.services && r.services.length) services = r.services.map(x => ({ ...x, desc: x.descr }));
    addons = c.addons || [];
    setTexts(c.texts); try { localStorage.setItem('ea_texts', JSON.stringify(c.texts || {})); } catch (e) {}
    return true;
  }

  /* ---------- מצב ההזמנה ---------- */
  const st = { svc: null, date: null, time: null, step: 1 };
  const svcById = id => services.find(s => s.id === id);
  const durOf = s => Math.max(s ? s.dur : 30, S.slotStep || 30);

  /* ---------- טוסט ---------- */
  let tT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tT); tT = setTimeout(() => (t.hidden = true), 3200); }

  /* ===================== לקוח מוכר (שמור במכשיר) ===================== */
  const ME_KEY = 'ea_me';
  function getMe() {
    try {
      const m = JSON.parse(localStorage.getItem(ME_KEY) || 'null');
      if (m && m.name) return m;
      const old = localStorage.getItem('ea_name'); /* מעבר מהגרסה הקודמת */
      return old ? { name: old, phone: '', count: 0 } : null;
    } catch (e) { return null; }
  }
  function setMe(m) { try { m ? localStorage.setItem(ME_KEY, JSON.stringify(m)) : (localStorage.removeItem(ME_KEY), localStorage.removeItem('ea_name')); } catch (e) {} }
  const normPhone = v => { let d = String(v).replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d; };
  const validPhone = v => /^05\d{8}$/.test(normPhone(v));
  const fmtPhone = v => { const d = normPhone(v); return d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3) : v; };
  function renderMe() {
    const m = getMe(), box = $('#meCard');
    if (!m) { box.hidden = true; return; }
    const last = m.last && svcById(m.last);
    const every = S.loyaltyEvery || 0, got = every ? (m.count || 0) % every : 0;
    const stamps = every ? `<div class="stamps" aria-label="כרטיסיית נאמנות: ${got} מתוך ${every}">${Array.from({ length: every }, (_, i) => `<i class="${i < got ? 'on' : ''}"></i>`).join('')}</div><small>${got}/${every} בכרטיסייה – ה-${every} עלינו · ההטבה באישור אליסף במספרה</small>` : '';
    const up = myBookings().sort((a, b) => a.start < b.start ? -1 : 1)[0];
    const upTxt = up ? (() => { const d = new Date(up.start); return `<div class="me-next"><span>התור הבא: <b>${esc(relDay(new Date(d.getFullYear(), d.getMonth(), d.getDate())))} ב-${hhmm(d.getHours() * 60 + d.getMinutes())}</b> · ${esc(up.svc)}</span><button type="button" class="link" id="meCancel" data-id="${esc(up.id)}">ביטול</button></div>`; })() : '';
    /* יום הולדת בעוד 0–2 ימים (או עד 3 ימים אחרי) → באנר ברכה עם ההטבה */
    const bd = m.birthday && S.birthdayPct && !myBookings().some(b => b.perk === 'bday') ? REPO.util.bdayDiff(new Date(), m.birthday) : 999;
    const bdTxt = bd <= 3 ? `<div class="me-bday">מזל טוב${bd === 0 ? ' – היום יום ההולדת שלך' : ''}! מחכה לך הטבה של ${S.birthdayPct}% על תספורת. בחר "יום הולדת" בהטבות כשאתה קובע.</div>` : '';
    box.innerHTML = `<div class="me-top"><b>היי ${esc(m.name)}</b><button type="button" class="link" id="meOut">לא אתה?</button></div>${bdTxt}${upTxt}
      ${last ? `<button type="button" class="btn btn-sm" id="meAgain">הרגיל שלך: ${esc(last.name)} · בחר שעה</button>` : ''}${stamps}`;
    box.hidden = false;
  }

  /* ===================== HERO ===================== */
  function renderBadges() {
    const b = [], main = services.find(s => s.popular) || services[0];
    if (S.rating) b.push(`<li><b>★ ${esc(S.rating)}</b> בגוגל${S.reviewsCount ? ` (${esc(S.reviewsCount)} ביקורות)` : ''}</li>`);
    if (main) b.push(`<li>${esc(main.name)} <b>₪${main.price}</b></li>`);
    if (S.firstVisitPct && !(getMe() || {}).count) b.push(`<li><b>${S.firstVisitPct}%</b> הנחה לתור ראשון</li>`);
    $('#badges').innerHTML = b.join('');
  }
  function renderHero() {
    renderBadges();
    renderNext(); renderContact();
    $('#demoBar').hidden = $('#demoNote').hidden = !isDemo;
    renderMe();
    $('#meCard').addEventListener('click', e => {
      if (e.target.id === 'meAgain') { const m = getMe(); if (m && m.last) pickService(m.last, true); }
      if (e.target.id === 'meCancel') { const b = myBookings().find(x => x.id === e.target.dataset.id); if (b) cancelBooking(b, e.target); }
      if (e.target.id === 'meOut') { setMe(null); renderMe(); fillIdentity(true); toast('נותקת מהמכשיר הזה'); }
    });
  }

  /** כפתורי וואטסאפ וניווט, לפי פרטי הקשר */
  function renderContact() {
    $('#heroEyebrow').textContent = (S.tagline || 'מספרה לגברים') + (S.city ? ' · ' + S.city : '');
    $('#heroWa').href = $('#dockWa').href = waLink('היי אליסף, יש לי שאלה 🙂');
    $('#heroWa').hidden = $('#dockWa').hidden = !hasWa;
    $('#dockWaze').hidden = !wazeUrl; if (wazeUrl) $('#dockWaze').href = wazeUrl;
    $('#dockPrices').hidden = hasWa && !!wazeUrl;
  }
  function renderInsta() { $('#instaMore').innerHTML = S.instagram ? `<a class="btn btn-ghost" href="https://instagram.com/${esc(S.instagram)}" target="_blank" rel="noopener">עוד עבודות באינסטגרם <span dir="ltr">@${esc(S.instagram)}</span></a>` : ''; }

  function renderNext() {
    const n = nextSlot(30);
    $('#nextSlot').hidden = !n;
    if (n) $('#nextSlotTxt').textContent = `התור הפנוי הבא: ${relDay(n.d)} ב-${n.t}`;
  }

  /* ===================== אשף ההזמנה ===================== */
  function go(n, scroll) {
    st.step = n;
    $$('[data-panel]').forEach(p => (p.hidden = +p.dataset.panel !== n));
    $$('.progress li').forEach(li => { const k = +li.dataset.step; li.classList.toggle('on', k === Math.min(n, 3)); li.classList.toggle('done', k < n); if (k === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    if (n === 2) renderDays();
    if (n === 3) renderConfirm();
    if (scroll) $('#wizard').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    const focusEl = $(`[data-panel="${n}"] h3`); if (focusEl && scroll) { focusEl.setAttribute('tabindex', '-1'); focusEl.focus({ preventScroll: true }); }
  }

  function renderSvcPick() {
    $('#svcPick').innerHTML = services.map(s => `
      <button type="button" class="svc" role="radio" aria-checked="${st.svc === s.id}" data-id="${esc(s.id)}">
        <span><strong>${esc(s.name)}${s.popular ? '<span class="tag">הכי מבוקש</span>' : ''}${s.deal ? '<span class="tag">מבצע</span>' : ''}</strong>
        <small>${s.dur} דק׳</small></span>
        <span class="pr">₪${s.price}</span>
      </button>`).join('');
  }
  function pickService(id, scroll) {
    if (!svcById(id)) return;
    st.svc = id; st.time = null;
    renderSvcPick(); go(2, scroll);
  }

  function renderDays() {
    const dur = durOf(svcById(st.svc));
    const out = [];
    let firstAvail = null, selValid = false;
    for (let i = 0; i < (S.daysAhead || 14); i++) {
      const d = addDays(today0(), i), k = dkey(d), n = slotsFor(d, dur).length;
      const full = !n && loaded && REPO.util.windows(k, ctx).length > 0;
      if (n && !firstAvail) firstAvail = k;
      if (k === st.date && n) selValid = true;
      const lbl = i === 0 ? 'היום' : i === 1 ? 'מחר' : DAY_SHORT[d.getDay()];
      out.push(`<button type="button" class="day" role="radio" data-k="${k}" ${n ? '' : 'disabled'} aria-label="${esc(heDate(d))}${n ? '' : full ? ' – מלא' : ' – סגור'}">
        <small>${lbl}</small><b>${d.getDate()}</b><em>${n ? (n === 1 ? 'פנויה אחת' : n + ' פנויות') : full ? 'מלא' : 'סגור'}</em></button>`);
    }
    $('#days').innerHTML = out.join('');
    if (!selValid) { st.date = firstAvail; st.time = null; }
    $$('.day').forEach(b => b.setAttribute('aria-checked', b.dataset.k === st.date));
    const sel = $(`.day[data-k="${st.date}"]`); if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    renderSlots();
  }
  function renderSlots() {
    const box = $('#slots');
    if (!st.date) {
      $('#dayTitle').textContent = '';
      box.innerHTML = !loaded && !loadErr ? '<p class="empty">טוען תורים פנויים…</p>'
        : loadErr ? `<p class="empty">לא הצלחנו לטעון את התורים. <button type="button" class="link" id="retryLoad">נסה שוב</button> או ${waA('היי אליסף, רציתי לקבוע תור', 'פנה לאליסף')}</p>`
        : `<p class="empty">כל התורים בימים הקרובים תפוסים. ${waA('היי אליסף, יש סיכוי לתור השבוע?', 'פנה לאליסף')} – אולי יתפנה משהו.</p>`;
      return;
    }
    const [y, m, dd] = st.date.split('-').map(Number), d = new Date(y, m - 1, dd);
    const list = slotsFor(d, durOf(svcById(st.svc)));
    $('#dayTitle').textContent = heDate(d);
    box.innerHTML = list.length
      ? list.map((t, i) => `<button type="button" class="slot" role="radio" style="--i:${i}" aria-checked="${t === st.time}" data-t="${t}">${t}</button>`).join('')
      : '<p class="empty">היום כבר מלא – בחר יום אחר.</p>';
  }

  function calcPrice() {
    const s = svcById(st.svc); if (!s) return { base: 0, add: 0, disc: 0, total: 0 };
    const add = $$('#addonBox input:checked').reduce((a, i) => a + (addons.find(x => x.id === i.value)?.price || 0), 0);
    const pk = perk();
    const disc = pk && !s.deal ? Math.round((s.price * pk.pct) / 100) : 0;
    return { base: s.price, add, disc, total: s.price + add - disc, perk: disc ? pk : null };
  }
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  /** לקוח שכבר היה כאן לא רואה "פעם ראשונה" (וגם השרת חוסם) */
  const isReturning = () => { const m = getMe(); return !!(m && (m.count > 0 || m.booked)) || myBookings().length > 0; };
  const PERKS = () => [
    S.firstVisitPct && !isReturning() ? { id: 'first', label: 'זו הפעם הראשונה שלי אצלך', pct: S.firstVisitPct, msg: 'פעם ראשונה אצלך' } : null,
    S.birthdayPct ? { id: 'bday', label: 'התור סביב יום ההולדת שלי', pct: S.birthdayPct, msg: 'מסתפר ביום ההולדת' } : null
  ].filter(Boolean);
  function perk() { const r = $('#perkBox input:checked'); return r ? PERKS().find(p => p.id === r.value) || null : null; }
  function renderSummary() {
    const s = svcById(st.svc), p = calcPrice();
    const [y, m, dd] = st.date.split('-').map(Number), d = new Date(y, m - 1, dd);
    $('#summary').innerHTML = `
      <div><span>שירות</span><b>${esc(s.name)} · ${s.dur} דק׳</b></div>
      <div><span>מתי</span><b>${esc(heDate(d))}, ${st.time}</b></div>
      ${p.add ? `<div><span>תוספות</span><b>₪${p.add}</b></div>` : ''}
      ${p.disc ? `<div><span>הנחה (${p.perk.pct}%)</span><b style="color:var(--ok)">−₪${p.disc}</b></div>` : ''}
      <div class="total"><span>לתשלום במספרה</span><b>₪${p.total}</b></div>`;
  }
  function renderConfirm() {
    const s = svcById(st.svc);
    if (st.boxesFor !== st.svc) { /* לא מאפסים בחירות כשחוזרים לעריכה */
      st.boxesFor = st.svc;
      $('#addonBox').innerHTML = addons.map(a => `<label class="chk"><input type="checkbox" value="${esc(a.id)}"> <span>${esc(a.name)}</span><span class="pr">+₪${a.price}</span></label>`).join('');
      const pk = PERKS();
      $('#perkBox').innerHTML = s.deal || !pk.length ? '' :
        '<p class="perk-t">מגיעה לך הטבה?</p>' + [{ id: '', label: 'בלי הטבה' }, ...pk].map((x, i) => `<label class="chk"><input type="radio" name="perk" value="${x.id}" ${i === 0 ? 'checked' : ''}> <span>${esc(x.label)}</span>${x.pct ? `<span class="pr">${x.pct}% הנחה</span>` : ''}</label>`).join('');
    }
    $('#reassure').textContent = cancelTxt(S.reassure);
    /* יום הולדת: מוזן פעם אחת; אחר כך שמור */
    const me = getMe();
    if (!$('#fBdD').options.length) {
      $('#fBdD').innerHTML = '<option value="">יום</option>' + Array.from({ length: 31 }, (_, i) => `<option value="${pad(i + 1)}">${i + 1}</option>`).join('');
      $('#fBdM').innerHTML = '<option value="">חודש</option>' + MONTHS.map((m, i) => `<option value="${pad(i + 1)}">${m}</option>`).join('');
    }
    $('#bdayBox').hidden = !!(me && me.birthday); $('#fBdErr').hidden = true;
    $('#moreTxt').innerHTML = (me && me.birthday ? 'הערה לאליסף' : `יום הולדת${S.birthdayPct ? ` (${S.birthdayPct}% הנחה)` : ''} והערה`) + ' <small>לא חובה</small>';
    $('#privacy').innerHTML = 'השם והנייד נשמרים אצל אליסף לניהול התורים. <a href="privacy.html" target="_blank">פרטיות</a>';
    fillIdentity();
    renderSummary(); renderSendBtns();
  }
  /** לקוח מוכר רואה שורה אחת; אחרת שני שדות */
  function fillIdentity(clear) {
    const m = getMe();
    if (clear) { $('#fName').value = ''; $('#fPhone').value = ''; }
    if (m) { if (!$('#fName').value) $('#fName').value = m.name; if (!$('#fPhone').value) $('#fPhone').value = m.phone || ''; }
    const known = !!(m && m.name && validPhone(m.phone || '') && !st.editId);
    $('#known').hidden = !known; $('#idFields').hidden = known;
    if (known) { $('#knownName').textContent = m.name; $('#knownPhone').textContent = fmtPhone(m.phone); }
  }
  function renderSendBtns() {
    $('#sendBtns').innerHTML = '<button type="submit" class="btn btn-lg" id="bookBtn">קבע את התור</button>';
    $('#sendHint').className = 'hint'; $('#sendHint').textContent = 'התור נשמר מיד – בלי לחכות לאישור.';
  }

  /* ---------- בניית ההודעה והקישורים ---------- */
  function details() {
    const s = svcById(st.svc), p = calcPrice();
    const [y, m, dd] = st.date.split('-').map(Number), d = new Date(y, m - 1, dd);
    const adds = $$('#addonBox input:checked').map(i => addons.find(x => x.id === i.value)?.name).filter(Boolean);
    return { s, p, d, adds, name: $('#fName').value.trim(), phone: fmtPhone($('#fPhone').value.trim()), note: $('#fNote').value.trim() };
  }
  const stamp = (d, t) => dkey(d).replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  function calLinks(x) {
    const end = hhmm(mins(st.time) + x.s.dur);
    const title = `תספורת אצל ${S.name}`, loc = S.address || '';
    const desc = `${x.s.name}${x.adds.length ? ' + ' + x.adds.join(', ') : ''} · ₪${x.p.total}${hasWa ? '\nשאלות: ' + waLink('') : ''}`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//eliasaf-amir//booking//HE', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:' + Date.now() + '@eliasaf-amir', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z',
      'DTSTART:' + stamp(x.d, st.time), 'DTEND:' + stamp(x.d, end),
      'SUMMARY:' + title, 'LOCATION:' + loc.replace(/,/g, '\\,'), 'DESCRIPTION:' + desc.replace(/\n/g, '\\n').replace(/,/g, '\\,'),
      'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:' + title, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const blob = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const g = 'https://calendar.google.com/calendar/render?action=TEMPLATE&ctz=Asia/Jerusalem'
      + '&text=' + enc(title) + '&dates=' + stamp(x.d, st.time) + '/' + stamp(x.d, end)
      + '&details=' + enc(desc) + '&location=' + enc(loc);
    return { blob, g };
  }
  /* ---------- התורים שלי (נשמר במכשיר: מזהה + קוד ביטול, בלי פרטים אישיים) ---------- */
  const BK_KEY = 'ea_bookings';
  function myBookings() { try { return (JSON.parse(localStorage.getItem(BK_KEY) || '[]') || []).filter(b => new Date(b.start) > new Date()); } catch (e) { return []; } }
  function setMyBookings(list) { try { localStorage.setItem(BK_KEY, JSON.stringify(list)); } catch (e) {} }

  const FAIL = {
    taken: 'אופס – מישהו תפס את השעה הזו ממש עכשיו. בחר שעה אחרת',
    get limit() { return `יש לך כבר 2 תורים עתידיים. לשינוי – ${toElisaf}.`; },
    get blocked() { return `לקביעת תור ${toElisaf}.`; },
    bad: 'משהו בפרטים לא תקין – בדוק שם ומספר נייד.',
    net: 'בעיית תקשורת – בדוק חיבור ונסה שוב.',
    perk_first: 'הטבת "פעם ראשונה" היא רק לביקור הראשון. בחר "בלי הטבה" וקבע שוב',
    perk_bday: 'הטבת יום הולדת ניתנת פעם בשנה, עד 3 ימים מיום ההולדת שנשמר.'
  };
  const mark = (sel, bad) => {
    const i = $(sel), e = $(sel + 'Err'); e.hidden = !bad;
    if (bad) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', e.id); } else { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); }
  };
  const bdErr = why => { $('#bdayBox').hidden = false; $('#moreBox').open = true; $('#fBdErr').textContent = why; $('#fBdErr').hidden = false; $('#fBdD').focus(); };
  /** קביעת התור בפועל */
  async function submitBooking() {
    if (st.busy) return;
    const x = details();
    const badName = !x.name, badPhone = !validPhone(x.phone);
    if (badName || badPhone) {
      st.editId = true; fillIdentity();
      mark('#fName', badName);
      mark('#fPhone', badPhone);
      (badName ? $('#fName') : $('#fPhone')).focus(); return;
    }
    /* בדיקת זכאות להטבה לפני השליחה (השרת בודק שוב) */
    const pk0 = perk(), me0 = getMe() || {};
    const bday = me0.birthday || ($('#fBdD').value && $('#fBdM').value ? $('#fBdM').value + '-' + $('#fBdD').value : '');
    const bD = +$('#fBdD').value, bM = +$('#fBdM').value;
    if (!me0.birthday && (bD || bM) && (!bD || !bM || bD > new Date(2024, bM, 0).getDate())) { bdErr('בחר יום וחודש של תאריך קיים, או השאר את שניהם ריקים.'); return; }
    if (pk0 && pk0.id === 'bday') {
      const why = !bday ? 'כדי לקבל הטבת יום הולדת – בחר את תאריך יום ההולדת.' : REPO.util.bdayDiff(at(st.date, st.time), bday) > 3 ? 'הטבת יום הולדת חלה רק עד 3 ימים מיום ההולדת שלך.' : '';
      if (why) { bdErr(why); return; }
    }
    const btn = $('#bookBtn'); st.busy = true; btn.disabled = true; btn.textContent = 'קובע את התור…';
    const pk = perk();
    const r = await REPO.book({ service: x.s.id, start: at(st.date, st.time).toISOString(), name: x.name, phone: x.phone, note: x.note,
      perk: pk ? pk.id : '', addons: $$('#addonBox input:checked').map(i => i.value), marketing: $('#fOptIn').checked, birthday: bday });
    st.busy = false; btn.disabled = false; btn.textContent = 'קבע את התור';
    if (!r || !r.ok) {
      const why = (r && r.reason) || 'net';
      $('#sendHint').className = 'err'; $('#sendHint').textContent = FAIL[why] || FAIL.net;
      if (why === 'perk_bday') bdErr(FAIL.perk_bday);
      if (why === 'taken') { toast(FAIL.taken); await loadAvail(); st.time = null; go(2, true); renderNext(); }
      return;
    }
    /* זכירה במכשיר */
    const prev = getMe() || {};
    if ($('#fRemember').checked) setMe({ name: x.name, phone: normPhone(x.phone), last: x.s.id, count: r.visits || 0, booked: true, birthday: prev.birthday || bday || null, since: prev.since || dkey(new Date()) });
    else setMe(null);
    const start = at(st.date, st.time), end = new Date(r.end || +start + durOf(x.s) * 6e4);
    setMyBookings([...myBookings(), { id: r.id, token: r.token, start: start.toISOString(), svc: x.s.name, perk: pk ? pk.id : '' }]);
    ctx.busy.push({ s: +start, e: +end, kind: 'busy' }); /* השעה נעלמת מיד גם כאן */
    st.editId = false; st.lastBooking = { id: r.id, token: r.token };
    x.p.total = r.price ?? x.p.total;
    const c = calLinks(x);
    $('#icsBtn').href = c.blob; $('#gcalBtn').href = c.g;
    $('#cancelHrs').textContent = S.cancelHours ?? 3;
    $('#askWa').href = waLink(`היי אליסף, לגבי התור שלי ב${heDate(x.d)} ב-${st.time}`);
    $('#doneTxt').textContent = `${x.s.name} · ${relDay(x.d)} (${heDate(x.d)}) ב-${st.time} · לתשלום במספרה ₪${x.p.total}.`;
    renderMe(); renderNext();
    go(4, true);
  }
  /** ביטול – לחיצה ראשונה מבקשת אישור, שנייה מבטלת */
  async function cancelBooking(b, btn) {
    if (!btn.dataset.sure) { btn.dataset.sure = '1'; const t = btn.textContent; btn.textContent = 'בטוח? לחץ שוב לביטול'; setTimeout(() => { delete btn.dataset.sure; btn.textContent = t; }, 4000); return false; }
    btn.disabled = true;
    const r = await REPO.cancel(b.id, b.token);
    btn.disabled = false; delete btn.dataset.sure;
    if (r && r.ok) { setMyBookings(myBookings().filter(x => x.id !== b.id)); toast('התור בוטל והשעה שוחררה'); await loadAvail(); renderNext(); renderMe(); return true; }
    if (r && r.reason === 'late') { toast(`אפשר לבטל באתר עד ${S.cancelHours ?? 3} שעות לפני – כתוב לאליסף`); return false; }
    if (r && r.reason === 'notfound') { setMyBookings(myBookings().filter(x => x.id !== b.id)); renderMe(); toast('התור כבר לא פעיל'); return false; }
    toast(FAIL.net); return false;
  }

  function bindWizard() {
    $('#svcPick').addEventListener('click', e => { const b = e.target.closest('.svc'); if (b) pickService(b.dataset.id, true); });
    $('#days').addEventListener('click', e => { const b = e.target.closest('.day'); if (!b || b.disabled) return; st.date = b.dataset.k; st.time = null; $$('.day').forEach(x => x.setAttribute('aria-checked', x === b)); renderSlots(); });
    $('#slots').addEventListener('click', e => { const b = e.target.closest('.slot'); if (!b) return; st.time = b.dataset.t; $$('.slot').forEach(x => x.setAttribute('aria-checked', x === b)); setTimeout(() => go(3, true), reduce ? 0 : 160); });
    $$('[data-back]').forEach(b => b.addEventListener('click', () => go(+b.dataset.back, true)));
    $('#bookForm').addEventListener('change', e => { if (e.target.matches('input[type=checkbox], input[type=radio]')) renderSummary(); if (e.target.value === 'bday' && !$('#bdayBox').hidden) $('#moreBox').open = true; if (e.target.matches('#fBdD, #fBdM')) $('#fBdErr').hidden = true; });
    $('#fName').addEventListener('input', () => mark('#fName', false));
    $('#fPhone').addEventListener('input', () => mark('#fPhone', false));
    $('#knownEdit').addEventListener('click', () => { st.editId = true; fillIdentity(); $('#fName').focus(); });
    $('#bookForm').addEventListener('submit', e => { e.preventDefault(); submitBooking(); });
    $('#cancelBtn').addEventListener('click', async e => { const b = myBookings().find(x => st.lastBooking && x.id === st.lastBooking.id); if (!b) { toast('התור כבר לא פעיל'); return; } if (await cancelBooking(b, e.currentTarget)) go(1, true); });
    $('#slots').addEventListener('click', e => { if (e.target.id === 'retryLoad') loadAvail().then(() => { renderDays(); renderNext(); }); });
    $('#again').addEventListener('click', () => {
      st.svc = null; st.time = null;
      $('#bookForm').reset(); st.boxesFor = null; st.editId = false; mark('#fName', false); mark('#fPhone', false); $('#moreBox').open = false;
      renderSvcPick(); go(1, true);
    });
    /* מקלדת: חיצים בתוך קבוצות הבחירה */
    ['#svcPick', '#days', '#slots'].forEach(sel => $(sel).addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const items = $$('button:not(:disabled)', $(sel)), i = items.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault(); const dir = (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? 1 : -1;
      items[(i + dir + items.length) % items.length].focus();
    }));
  }

  /* ===================== מחירון ===================== */
  function renderPrices(again) {
    $('#priceGrid').innerHTML = services.map(s => `
      <button type="button" class="prow" data-svc="${esc(s.id)}"><b>${esc(s.name)}</b><i aria-hidden="true"></i><span class="pr">₪${s.price}</span><small>${esc(s.desc || '')} ${s.dur}&nbsp;דקות.</small></button>`).join('');
    const perks = [];
    if (S.firstVisitPct) perks.push(`<li><b>${S.firstVisitPct}% הנחה</b> בביקור הראשון</li>`);
    if (S.birthdayPct) perks.push(`<li><b>${S.birthdayPct}% הנחה</b> סביב יום ההולדת, עד 3 ימים לפני או אחרי</li>`);
    if (S.loyaltyEvery) perks.push(`<li><b>כל תספורת ${S.loyaltyEvery} חינם</b> בכרטיסיית הנאמנות</li>`);
    $('#perks').innerHTML = perks.join('');
    if (!again) $('#priceGrid').addEventListener('click', e => { const b = e.target.closest('[data-svc]'); if (b) pickService(b.dataset.svc, true); });
  }

  /* ===================== עבודות ===================== */
  function renderWorks() {
    const R = [1, 2, 3, 4, 5, 6, 7, 8];
    $('#reels').innerHTML = R.map(i => `<figure><video muted loop playsinline preload="none" data-poster="media/r${i}.jpg" ${reduce ? 'controls' : ''} aria-label="סרטון עבודה ${i}"><source src="media/r${i}.mp4" type="video/mp4"></video></figure>`).join('');
    const P = [1, 2, 3, 4, 5];
    $('#photos').innerHTML = P.map(n => [n, esc(T['pic' + n])]).map(([n, c]) => `<figure><img src="media/w${n}.jpg" alt="${c}" loading="lazy" width="720" height="900"><figcaption data-t="pic${n}">${c}</figcaption></figure>`).join('');
    renderInsta();
    /* תמונות הפתיחה של הסרטונים נטענות רק כשמתקרבים אליהן */
    const setPoster = v => { v.poster = v.dataset.poster; };
    if (!('IntersectionObserver' in window)) { $$('#reels video').forEach(setPoster); return; }
    const pio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { setPoster(e.target); pio.unobserve(e.target); } }), { rootMargin: '600px' });
    $$('#reels video').forEach(v => pio.observe(v));
    const mb = $('#motionBtn');
    if (reduce) { mb.hidden = true; return; }
    let still = false;
    mb.addEventListener('click', () => {
      still = !still; document.documentElement.classList.toggle('still', still);
      mb.textContent = still ? 'הפעלת התנועה' : 'עצירת התנועה';
      $$('#reels video').forEach(v => still ? v.pause() : v.dataset.in && v.play().catch(() => {}));
    });
    const io = new IntersectionObserver(es => es.forEach(e => {
      const v = e.target;
      if (e.isIntersecting && e.intersectionRatio > 0.6) { v.dataset.in = '1'; if (!still) v.play().catch(() => {}); } else { delete v.dataset.in; v.pause(); }
    }), { threshold: [0, 0.6, 1] });
    $$('#reels video').forEach(v => io.observe(v));
  }

  /* ===================== ביקורות ===================== */
  function renderReviews() {
    const list = S.reviews || [];
    /* ביקורות לדוגמה לא מוצגות ללקוחות */
    if (!list.length || S.reviewsAreSamples) { $('#reviews').hidden = $('#navRev').hidden = true; return; }
    $('#revGrid').innerHTML = list.map(r => `<figure class="rev"><div class="stars" aria-label="5 כוכבים">★★★★★</div><blockquote>${esc(r.text)}</blockquote><figcaption>— ${esc(r.name)}</figcaption></figure>`).join('');
    if (S.googleReviewsUrl) $('#revNote').insertAdjacentHTML('afterend', `<p><a class="btn btn-ghost" href="${esc(S.googleReviewsUrl)}" target="_blank" rel="noopener">לכל הביקורות בגוגל</a></p>`);
  }

  /* ===================== מיקום ושעות ===================== */
  function rangeTxt(h) { if (!h) return 'סגור'; return h.break ? `${h.open}–${h.break[0]}, ${h.break[1]}–${h.close}` : `${h.open}–${h.close}`; }
  function liveStatus() {
    const now = new Date(), t = now.getHours() * 60 + now.getMinutes(), h = hoursOf(now);
    if (h) {
      const o = mins(h.open), c = mins(h.close), inBreak = h.break && t >= mins(h.break[0]) && t < mins(h.break[1]);
      if (t >= o && t < c && !inBreak) return { open: true, txt: 'פתוח עכשיו · עד ' + (h.break && t < mins(h.break[0]) ? h.break[0] : h.close) };
      if (inBreak) return { open: false, txt: 'בהפסקה · חוזר ב-' + h.break[1] };
      if (t < o) return { open: false, txt: 'סגור · נפתח היום ב-' + h.open };
    }
    for (let i = 1; i <= 7; i++) { const d = addDays(today0(), i), hh = hoursOf(d); if (hh) return { open: false, txt: `סגור · נפתח ${i === 1 ? 'מחר' : 'ביום ' + DAY_FULL[d.getDay()]} ב-${hh.open}` }; }
    return { open: false, txt: 'סגור' };
  }
  function renderInfo() {
    $('#addr').textContent = S.address ? S.address : 'הכתובת המדויקת תתעדכן כאן בקרוב.';
    $('#wazeBtn').hidden = !wazeUrl; if (wazeUrl) $('#wazeBtn').href = wazeUrl;
    $('#mapsBtn').hidden = !mapsUrl; if (mapsUrl) $('#mapsBtn').href = mapsUrl;
    const c = [];
    if (hasPhone) c.push(`טלפון: <a href="${telHref}">${esc(S.phone)}</a>`);
    if (S.instagram) c.push(`אינסטגרם: <a href="https://instagram.com/${esc(S.instagram)}" target="_blank" rel="noopener" dir="ltr">@${esc(S.instagram)}</a>`);
    $('#contact').innerHTML = c.join('<br>');
    renderHoursOnly();
    renderFaq();
    if (hasPhone) { $('#callLink').href = telHref; $('#callLink').textContent = S.phone; }
    $('#askWa').hidden = !hasWa; $('#askLine').hidden = !hasWa && !hasPhone;
    $('#year').textContent = new Date().getFullYear();
    const fl = [];
    if (S.instagram) fl.push(`<a href="https://instagram.com/${esc(S.instagram)}" target="_blank" rel="noopener">אינסטגרם</a>`);
    if (hasPhone) fl.push(`<a href="${telHref}">${esc(S.phone)}</a>`);
    $('#footLinks').innerHTML = fl.map(x => ' · ' + x).join('');
  }
  function renderFaq() { $('#faq').innerHTML = (S.faq || []).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(cancelTxt(f.a))}</p></details>`).join(''); }

  function renderHoursOnly() {
    const td = new Date().getDay();
    $('#hours').innerHTML = (S.hours || []).map((h, i) => `<tr class="${i === td ? 'today' : ''}"><th scope="row">${DAY_FULL[i]}${i === td ? ' (היום)' : ''}</th><td class="${h ? '' : 'off'}">${rangeTxt(h)}</td></tr>`).join('');
    const ls = liveStatus(), el = $('#liveStatus'); el.textContent = ls.txt; el.className = 'live ' + (ls.open ? 'open' : 'closed');
  }

  /* ===================== הדמיית גלילה ===================== */
  function initSim() {
    const track = $('.sim-track'), cv = $('#simCv'), cx = cv.getContext('2d'), bar = $('#simBar'), steps = $$('#simSteps li');
    let frames = [], cur = 0, target = 0, raf = 0, loaded = false;
    function size() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    function paint(img, a, z) { const W = cv.width, H = cv.height, k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * z, w = img.naturalWidth * k, h = img.naturalHeight * k; cx.globalAlpha = a; cx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
    function draw() { if (!frames.length) return; const n = frames.length - 1, x = Math.max(0, Math.min(n, cur * n)), i = Math.floor(x), f = x - i, z = reduce ? 1 : 1.06 - 0.06 * cur; cx.clearRect(0, 0, cv.width, cv.height); paint(frames[i], 1, z); if (f > 0.001 && frames[i + 1]) paint(frames[i + 1], f, z); cx.globalAlpha = 1; }
    function loop() { const d = target - cur; cur = reduce || Math.abs(d) < 0.0008 ? target : cur + d * 0.16; draw(); raf = Math.abs(target - cur) > 0.0008 ? requestAnimationFrame(loop) : 0; }
    function load() {
      if (loaded) return; loaded = true;
      const ims = [1, 2, 3, 4, 5].map(i => { const m = new Image(); m.src = `media/sim${i}.jpg`; return m; });
      Promise.all(ims.map(m => (m.decode ? m.decode().catch(() => {}) : Promise.resolve()))).then(() => { frames = ims.filter(m => m.naturalWidth); size(); upd(); draw(); });
    }
    function upd() {
      const r = track.getBoundingClientRect(), tot = r.height - innerHeight, p = Math.min(1, Math.max(0, -r.top / (tot || 1)));
      bar.style.width = (p * 100).toFixed(1) + '%';
      const idx = Math.min(4, Math.floor(p * 5)); steps.forEach((li, i) => li.classList.toggle('on', i === idx));
      target = p; if (frames.length && !raf) raf = requestAnimationFrame(loop);
    }
    if ('IntersectionObserver' in window) new IntersectionObserver(es => es.some(e => e.isIntersecting) && load(), { rootMargin: '800px 0px' }).observe(track); else load();
    let tick = false;
    addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(() => { tick = false; upd(); }); } }, { passive: true });
    addEventListener('resize', () => { if (frames.length) { size(); draw(); } upd(); });
    steps[0].classList.add('on'); /* בלי מדידת פריסה בזמן הטעינה */
  }

  /* ===================== פס תחתון + חשיפה ===================== */
  /* שורות נגללות: בלי פס גלילה. בטלפון מחליקים, במחשב יש חצים */
  function initScrollers() {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    ['#reels', '#photos', '#days'].forEach(sel => {
      const el = $(sel);
      const box = document.createElement('div');
      box.className = 'scroller';
      el.before(box); box.append(el);
      const btn = (cls, label, d) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'arr ' + cls; b.setAttribute('aria-label', label);
        b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
        return b;
      };
      const prev = btn('prev', 'הקודמים', 'M9 5l7 7-7 7'), next = btn('next', 'הבאים', 'M15 5l-7 7 7 7');
      el.before(prev); el.after(next);
      const go = k => el.scrollBy({ left: k * el.clientWidth * .8, behavior: calm ? 'auto' : 'smooth' });
      prev.onclick = () => go(1);
      next.onclick = () => go(-1); /* ימין לשמאל: קדימה = שמאלה */
      const upd = () => {
        const max = el.scrollWidth - el.clientWidth, x = Math.abs(el.scrollLeft);
        box.classList.toggle('fits', max < 4);
        prev.disabled = x < 4; next.disabled = x > max - 4;
      };
      el.addEventListener('scroll', upd, { passive: true });
      new ResizeObserver(upd).observe(el);
      new MutationObserver(upd).observe(el, { childList: true });
      upd();
    });
  }

  function initDockAndReveal() {
    initScrollers();
    if (!('IntersectionObserver' in window)) { $$('.reveal').forEach(e => e.classList.add('in')); return; }
    const dock = $('#dock');
    new IntersectionObserver(es => es.forEach(e => dock.classList.toggle('hide', e.isIntersecting)), { threshold: 0.25 }).observe($('#wizard'));
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach(e => io.observe(e));
  }

  /* ===================== SEO: נתונים מובנים ===================== */
  function jsonLd() {
    $$('script[type="application/ld+json"]').forEach(x => x.remove());
    const map = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const spec = [];
    (S.hours || []).forEach((h, i) => { if (!h) return; if (h.break) spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: map[i], opens: h.open, closes: h.break[0] }, { '@type': 'OpeningHoursSpecification', dayOfWeek: map[i], opens: h.break[1], closes: h.close }); else spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: map[i], opens: h.open, closes: h.close }); });
    const ld = { '@context': 'https://schema.org', '@type': 'HairSalon', name: S.name + ' – ' + (S.tagline || ''), image: new URL('media/w2.jpg', location.href).href, url: location.origin + location.pathname, telephone: hasPhone ? S.phone : undefined, sameAs: S.instagram ? ['https://instagram.com/' + S.instagram] : undefined, priceRange: '₪₪', openingHoursSpecification: spec };
    if (S.address) ld.address = { '@type': 'PostalAddress', streetAddress: S.address, addressLocality: S.city || undefined, addressCountry: 'IL' };
    if (S.rating && S.reviewsCount) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: S.rating, reviewCount: S.reviewsCount };
    const s = document.createElement('script'); s.type = 'application/ld+json'; s.textContent = JSON.stringify(ld); document.head.append(s);
  }

  /* ===================== אתחול ===================== */
  renderHero(); renderSvcPick(); bindWizard(); renderPrices(); renderWorks(); renderReviews(); renderInfo(); initSim(); initDockAndReveal(); jsonLd();
  /* טעינת התורים האמיתיים ועדכון כל מה שתלוי בהם */
  const sig = () => JSON.stringify([dkey(new Date()), services, ctx.settings && ctx.settings.texts, st.svc, Array.from({ length: S.daysAhead || 14 }, (_, i) => slotsFor(addDays(today0(), i), durOf(svcById(st.svc))))]);
  let lastSig = '', lastTx = '';
  const afterLoad = first => {
    lastSig = sig();
    renderSvcPick(); renderNext(); renderHoursOnly();
    const tx = JSON.stringify([ctx.settings && ctx.settings.texts, services, S.hours, S.firstVisitPct, S.birthdayPct, S.loyaltyEvery]);
    if (first || tx !== lastTx) { lastTx = tx; renderPrices(true); renderInfo(); renderBadges(); renderContact(); renderInsta(); jsonLd(); }
    if (st.step === 2) renderDays();
  };
  loadAvail().then(() => afterLoad(true));
  const refresh = () => loadAvail().then(() => { if (sig() !== lastSig) afterLoad(false); });
  setInterval(() => { const ls = liveStatus(), el = $('#liveStatus'); el.textContent = ls.txt; el.className = 'live ' + (ls.open ? 'open' : 'closed'); refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
