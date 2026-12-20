-- =====================================================================
-- אליסף אמיר – מסד הנתונים (Supabase / Postgres)
-- הרצה: Supabase ← SQL Editor ← New query ← להדביק את כל הקובץ ← Run.
-- בטוח להריץ שוב (לא מוחק נתונים קיימים).
-- =====================================================================

create extension if not exists btree_gist;

-- ---------- טבלאות ----------
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists admins (email text primary key);

create table if not exists services (
  id text primary key,
  name text not null,
  price numeric not null default 0,
  dur int not null default 30,
  descr text not null default '',
  popular boolean not null default false,
  deal boolean not null default false,
  active boolean not null default true,
  sort int not null default 0
);

create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  name text not null,
  notes text not null default '',
  formula text not null default '',
  blocked boolean not null default false,
  marketing boolean not null default false,
  birthday text,                      -- 'MM-DD' (בלי שנה). נקבע פעם אחת מהאתר; משנים רק מהדשבורד
  created_at timestamptz not null default now()
);
alter table clients add column if not exists birthday text;

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references clients(id) on delete set null,
  service_id text,
  service_name text not null default '',
  start_at timestamptz not null,
  end_at timestamptz not null,
  price numeric not null default 0,
  status text not null default 'pending' check (status in ('pending','completed','cancelled','no_show')),
  source text not null default 'online',
  note text not null default '',
  perk text not null default '',
  addons text not null default '',
  cancel_token uuid not null default gen_random_uuid(),
  cancelled_by text,
  created_at timestamptz not null default now(),
  check (end_at > start_at),
  -- אין שני תורים פעילים חופפים – גם אם שני לקוחות לוחצים באותה שנייה
  constraint appointments_no_overlap exclude using gist (tstzrange(start_at, end_at) with &&)
    where (status in ('pending','completed'))
);
create index if not exists appointments_start_idx on appointments(start_at);
create index if not exists appointments_client_idx on appointments(client_id);

-- חסימות (הפסקה / חופש) ופתיחות מיוחדות מחוץ לשעות הרגילות
create table if not exists time_blocks (
  id uuid primary key default gen_random_uuid(),
  start_at timestamptz not null,
  end_at timestamptz not null,
  kind text not null check (kind in ('block','open')),
  note text not null default '',
  check (end_at > start_at)
);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income','expense')),
  category text not null,
  amount numeric not null check (amount >= 0),
  method text not null default '',
  at timestamptz not null default now(),
  appointment_id uuid references appointments(id) on delete cascade,
  note text not null default ''
);
create index if not exists transactions_at_idx on transactions(at);
-- לחיצה כפולה על "הושלם" לא תרשום הכנסה פעמיים
create unique index if not exists transactions_appt_cat on transactions(appointment_id, category) where appointment_id is not null;

create table if not exists inventory (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  qty int not null default 0,
  min_qty int not null default 0,
  unit_cost numeric not null default 0,
  sell_price numeric not null default 0
);

-- ---------- עזרים ----------
create or replace function norm_phone(p text) returns text language sql immutable as $$
  select case when d like '972%' then '0' || substr(d, 4) else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function hm(t text) returns int language sql immutable as $$
  select split_part(t, ':', 1)::int * 60 + split_part(t, ':', 2)::int
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

-- ---------- הרשאות (RLS) ----------
alter table settings enable row level security;
alter table admins enable row level security;
alter table services enable row level security;
alter table clients enable row level security;
alter table appointments enable row level security;
alter table time_blocks enable row level security;
alter table transactions enable row level security;
alter table inventory enable row level security;

do $$
declare t text;
begin
  foreach t in array array['settings','services','clients','appointments','time_blocks','transactions','inventory'] loop
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;

-- הציבור רואה רק שירותים פעילים והגדרות תפעוליות (בלי שום מידע אישי)
drop policy if exists public_read on services;
create policy public_read on services for select to anon, authenticated using (active);
drop policy if exists public_read on settings;
create policy public_read on settings for select to anon, authenticated using (true);

-- גישה מפורשת לטבלאות (פרויקטים חדשים לא פותחים אותה לבד). מי רואה מה נקבע בכללים שלמעלה.
grant usage on schema public to anon, authenticated;
revoke all on settings, admins, services, clients, appointments, time_blocks, transactions, inventory from anon, authenticated;
grant select on settings, services to anon;
grant select, insert, update, delete on settings, services, clients, appointments, time_blocks, transactions, inventory to authenticated;
grant execute on function is_admin() to anon, authenticated;

-- ---------- פונקציות לאתר הציבורי ----------

-- זמנים תפוסים בטווח – רק התחלה/סוף, בלי שמות ובלי טלפונים
create or replace function get_busy(p_from timestamptz, p_to timestamptz)
returns table (s timestamptz, e timestamptz, kind text)
language sql stable security definer set search_path = public, pg_temp as $$
  select start_at, end_at, 'busy' from appointments
   where status in ('pending','completed') and end_at > p_from and start_at < p_to
  union all
  select start_at, end_at, kind from time_blocks
   where end_at > p_from and start_at < p_to
$$;

-- קביעת תור: בודק שעות פעילות, חסימות, חפיפה, מגבלת תורים לטלפון, זכאות להטבה ומחשב מחיר בשרת
drop function if exists book_appointment(text, timestamptz, text, text, text, text, text[], boolean);
create or replace function book_appointment(
  p_service text, p_start timestamptz, p_name text, p_phone text,
  p_note text default '', p_perk text default '', p_addons text[] default '{}', p_marketing boolean default false,
  p_birthday text default ''
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s services; cfg jsonb; c clients; ph text; v_end timestamptz; loc timestamp;
  h jsonb; m0 int; m1 int; okwin boolean := false; v_price numeric; disc numeric := 0;
  ad jsonb; ah text := ''; nid uuid; tok uuid; visits int; lead int; step int; bd date; diff int;
begin
  ph := norm_phone(p_phone);
  if ph !~ '^05[0-9]{8}$' or coalesce(trim(p_name), '') = '' or length(p_name) > 40 then
    return jsonb_build_object('ok', false, 'reason', 'bad');
  end if;
  select * into s from services where id = p_service and active;
  if not found then return jsonb_build_object('ok', false, 'reason', 'bad'); end if;
  select data into cfg from settings where id = 1;
  lead := coalesce((cfg ->> 'leadMinutes')::int, 30);
  step := coalesce((cfg ->> 'slotStep')::int, 30);
  if p_start < now() + make_interval(mins => lead) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  v_end := p_start + make_interval(mins => greatest(s.dur, step));

  -- בתוך שעות הפעילות?
  loc := p_start at time zone 'Asia/Jerusalem';
  m0 := extract(hour from loc)::int * 60 + extract(minute from loc)::int;
  m1 := m0 + (extract(epoch from (v_end - p_start)) / 60)::int;
  h := cfg -> 'hours' -> extract(dow from loc)::int;
  if h is not null and jsonb_typeof(h) = 'object'
     and not coalesce(cfg -> 'closedDates', '[]'::jsonb) ? to_char(loc, 'YYYY-MM-DD') then
    okwin := m0 >= hm(h ->> 'open') and m1 <= hm(h ->> 'close');
    if okwin and jsonb_typeof(h -> 'break') = 'array' then
      if m0 < hm(h -> 'break' ->> 1) and m1 > hm(h -> 'break' ->> 0) then okwin := false; end if;
    end if;
  end if;
  if not okwin then
    okwin := exists (select 1 from time_blocks where kind = 'open' and start_at <= p_start and end_at >= v_end);
  end if;
  if not okwin or exists (select 1 from time_blocks where kind = 'block' and tstzrange(start_at, end_at) && tstzrange(p_start, v_end)) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;

  -- לקוח (לא דורסים הערות / נוסחת תספורת קיימות)
  insert into clients (phone, name, marketing) values (ph, left(trim(p_name), 40), coalesce(p_marketing, false))
  on conflict (phone) do update set marketing = clients.marketing or excluded.marketing
  returning * into c;
  if c.blocked then return jsonb_build_object('ok', false, 'reason', 'blocked'); end if;
  -- יום הולדת נשמר פעם אחת בלבד (שינוי – רק מהדשבורד)
  if c.birthday is null and p_birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then
    update clients set birthday = p_birthday where id = c.id returning * into c;
  end if;
  if (select count(*) from appointments where client_id = c.id and status = 'pending' and start_at > now()) >= 2 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;

  -- מחיר מחושב בשרת
  v_price := s.price;
  for ad in select * from jsonb_array_elements(coalesce(cfg -> 'addons', '[]'::jsonb)) loop
    if (ad ->> 'id') = any (coalesce(p_addons, '{}')) then
      v_price := v_price + coalesce((ad ->> 'price')::numeric, 0);
      ah := ah || case when ah = '' then '' else ', ' end || (ad ->> 'name');
    end if;
  end loop;
  -- הטבת ביקור ראשון: רק למי שאין לו אף תור קודם (חוץ מתורים שבוטלו)
  if p_perk = 'first' and not s.deal then
    if exists (select 1 from appointments where client_id = c.id and status <> 'cancelled') then
      return jsonb_build_object('ok', false, 'reason', 'perk_first');
    end if;
    disc := round(s.price * coalesce((cfg ->> 'firstVisitPct')::numeric, 0) / 100);
  -- הטבת יום הולדת: יום הולדת שמור, התור עד 3 ימים ממנו, ופעם אחת בשנה
  elsif p_perk = 'bday' and not s.deal then
    if c.birthday is null then return jsonb_build_object('ok', false, 'reason', 'perk_bday'); end if;
    bd := make_date(extract(year from loc)::int, split_part(c.birthday, '-', 1)::int, 1) + (split_part(c.birthday, '-', 2)::int - 1);
    diff := least(abs(loc::date - bd), abs(loc::date - (bd + interval '1 year')::date), abs(loc::date - (bd - interval '1 year')::date));
    if diff > 3 or exists (select 1 from appointments where client_id = c.id and perk = 'bday' and status <> 'cancelled'
                            and start_at > p_start - interval '300 days') then
      return jsonb_build_object('ok', false, 'reason', 'perk_bday');
    end if;
    disc := round(s.price * coalesce((cfg ->> 'birthdayPct')::numeric, 0) / 100);
  end if;
  v_price := v_price - disc;

  begin
    insert into appointments (client_id, service_id, service_name, start_at, end_at, price, note, perk, addons, source)
    values (c.id, s.id, s.name, p_start, v_end, v_price, left(coalesce(p_note, ''), 200),
            case when disc > 0 then p_perk else '' end, ah, 'online')
    returning id, cancel_token into nid, tok;
  exception when exclusion_violation then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end;

  select count(*) into visits from appointments where client_id = c.id and status = 'completed';
  return jsonb_build_object('ok', true, 'id', nid, 'token', tok, 'price', v_price, 'visits', visits, 'end', v_end);
end $$;

-- ביטול ע"י הלקוח: מזהה + קוד ביטול, ועד cancelHours שעות לפני
create or replace function cancel_appointment(p_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare x uuid; hrs int;
begin
  select coalesce((data ->> 'cancelHours')::int, 3) into hrs from settings where id = 1;
  update appointments set status = 'cancelled', cancelled_by = 'client'
   where id = p_id and cancel_token = p_token and status = 'pending'
     and start_at - now() >= make_interval(hours => coalesce(hrs, 3))
  returning id into x;
  if x is not null then return jsonb_build_object('ok', true); end if;
  if exists (select 1 from appointments where id = p_id and cancel_token = p_token and status = 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'late');
  end if;
  return jsonb_build_object('ok', false, 'reason', 'notfound');
end $$;

-- ---------- פונקציות ניהול ----------

-- "הושלם": סטטוס + הכנסה + טיפ + מוצר (והורדת מלאי) – בפעולה אחת
create or replace function complete_appointment(
  p_id uuid, p_tip numeric default 0, p_method text default 'מזומן', p_product uuid default null, p_qty int default 1
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare a appointments; it inventory;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  update appointments set status = 'completed' where id = p_id returning * into a;
  if a.id is null then return jsonb_build_object('ok', false); end if;
  insert into transactions (kind, category, amount, method, at, appointment_id, note)
  values ('income', 'שירות', a.price, p_method, a.start_at, a.id, a.service_name)
  on conflict (appointment_id, category) where appointment_id is not null
  do update set amount = excluded.amount, method = excluded.method;
  if coalesce(p_tip, 0) > 0 then
    insert into transactions (kind, category, amount, method, at, appointment_id, note)
    values ('income', 'טיפ', p_tip, p_method, a.start_at, a.id, '')
    on conflict (appointment_id, category) where appointment_id is not null
    do update set amount = excluded.amount, method = excluded.method;
  end if;
  if p_product is not null then
    update inventory set qty = greatest(0, qty - greatest(1, p_qty)) where id = p_product returning * into it;
    if it.id is not null then
      insert into transactions (kind, category, amount, method, at, appointment_id, note)
      values ('income', 'מוצר', it.sell_price * greatest(1, p_qty), p_method, a.start_at, a.id, it.name)
      on conflict (appointment_id, category) where appointment_id is not null
      do update set amount = excluded.amount, method = excluded.method, note = excluded.note;
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- הרשאות הרצה: רק מה שצריך
revoke all on function get_busy(timestamptz, timestamptz) from public;
revoke all on function book_appointment(text, timestamptz, text, text, text, text, text[], boolean, text) from public;
revoke all on function cancel_appointment(uuid, uuid) from public;
revoke all on function complete_appointment(uuid, numeric, text, uuid, int) from public;
grant execute on function get_busy(timestamptz, timestamptz) to anon, authenticated;
grant execute on function book_appointment(text, timestamptz, text, text, text, text, text[], boolean, text) to anon, authenticated;
grant execute on function cancel_appointment(uuid, uuid) to anon, authenticated;
grant execute on function complete_appointment(uuid, numeric, text, uuid, int) to authenticated;

-- ---------- סנכרון בזמן אמת לדשבורד ----------
do $$
declare t text;
begin
  foreach t in array array['appointments','transactions','clients','time_blocks','inventory','services','settings'] loop
    begin
      execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- נתוני פתיחה (רק אם עדיין ריק) ----------
insert into settings (id, data) values (1, '{
  "hours": [
    {"open":"10:00","close":"20:00","break":["14:00","15:00"]},
    {"open":"10:00","close":"20:00","break":["14:00","15:00"]},
    {"open":"10:00","close":"20:00","break":["14:00","15:00"]},
    {"open":"10:00","close":"20:00","break":["14:00","15:00"]},
    {"open":"10:00","close":"21:00"},
    {"open":"09:00","close":"14:00"},
    null
  ],
  "closedDates": [], "slotStep": 30, "leadMinutes": 30, "daysAhead": 14, "cancelHours": 3,
  "addons": [{"id":"wax","name":"שעווה (אף / אוזניים)","price":15}],
  "firstVisitPct": 10, "birthdayPct": 20, "loyaltyEvery": 10, "dailyGoal": 900,
  "templates": {
    "confirm": "היי {name}, מאשר את התור שלך ל{date} ב-{time} ✂️ נתראה! – אליסף",
    "reminder": "היי {name}, תזכורת: מחר ב-{time} יש לך תור אצל אליסף ✂️",
    "missYou": "היי {name}! עבר זמן מאז התספורת האחרונה 🙂 רוצה שאשמור לך מקום השבוע? – אליסף",
    "gap": "✂️ התפנה תור ל{date} ב-{time}! הראשון שתופס – שלו. לקביעה: {link}",
    "birthday": "מזל טוב {name}! 🎉 לכבוד יום ההולדת מחכה לך אצלי הטבה של {pct}% על תספורת (עד 3 ימים מיום ההולדת). לקביעת תור: {link} – אליסף"
  }
}'::jsonb) on conflict (id) do nothing;

insert into services (id, name, price, dur, descr, popular, deal, sort) values
  ('cut',   'תספורת גבר',   70, 30, 'מכונה ומספריים, לפי מה שסיכמנו.', true,  false, 1),
  ('combo', 'תספורת + זקן', 90, 45, 'תספורת ועיצוב זקן באותו תור.',   false, false, 2),
  ('beard', 'עיצוב זקן',    40, 20, 'קיצור, קווי לחיים וצוואר.',               false, false, 3),
  ('kid',   'תספורת ילד',   50, 30, 'עד גיל 12.', false, false, 4),
  ('trio',  'מבצע 3 גברים', 180, 90, 'שלוש תספורות ברצף, לאבא ובנים או לחברים.',         false, true,  5)
on conflict (id) do nothing;

-- ⚠️ שורה אחרונה: להחליף לאימייל של אליסף (אותו אימייל שנפתח ב-Authentication ← Users)
insert into admins (email) values ('ELISAF_EMAIL@example.com') on conflict do nothing;
