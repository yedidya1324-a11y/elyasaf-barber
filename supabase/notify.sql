-- הודעת וואטסאפ לאליסף על תור חדש מהאתר ועל ביטול של לקוח, דרך CallMeBot.
-- בתור חדש ההודעה כוללת קישור שמוסיף את התור ליומן Google בלחיצה.
-- המפתח נשמר ב-Vault בשם callmebot_api_key. בלי מפתח לא נשלח כלום, והתור נקבע כרגיל.
create extension if not exists pg_net;
create extension if not exists supabase_vault;
create or replace function url_enc(t text) returns text language sql immutable as $$
  select coalesce(string_agg(case when (b between 48 and 57) or (b between 65 and 90) or (b between 97 and 122) or b in (45, 46, 95, 126)
    then chr(b) else '%' || upper(lpad(to_hex(b), 2, '0')) end, '' order by i), '')
  from (select i, get_byte(convert_to(coalesce(t, ''), 'UTF8'), i) as b from generate_series(0, octet_length(convert_to(coalesce(t, ''), 'UTF8')) - 1) i) s
$$;
create or replace function notify_barber() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare k text; ph text; c clients; loc timestamp; d text; w text; isnew boolean; nm text; msg text; cal text;
begin
  isnew := tg_op = 'INSERT';
  if isnew and new.source <> 'online' then return new; end if;
  if not isnew and not (old.status = 'pending' and new.status = 'cancelled' and new.cancelled_by = 'client') then return new; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'callmebot_api_key' limit 1;
  if coalesce(trim(k), '') = '' then return new; end if;
  select regexp_replace(coalesce(nullif(data -> 'texts' ->> 'whatsapp', ''), '0524344642'), '\D', '', 'g') into ph from settings where id = 1;
  ph := '+972' || substr(coalesce(ph, '0524344642'), 2);
  select * into c from clients where id = new.client_id;
  nm := regexp_replace(coalesce(c.name, 'לקוח'), '\s+', ' ', 'g');
  loc := new.start_at at time zone 'Asia/Jerusalem';
  d := (array['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'])[extract(dow from loc)::int + 1];
  w := 'יום ' || d || ' ' || to_char(loc, 'DD.MM') || ' בשעה ' || to_char(loc, 'HH24:MI');
  cal := 'https://calendar.google.com/calendar/render?action=TEMPLATE'
    || '&text=' || url_enc(new.service_name || ' - ' || nm)
    || '&dates=' || to_char(new.start_at at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"') || '/' || to_char(new.end_at at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"')
    || '&details=' || url_enc(nm || ', ' || coalesce(c.phone, '') || case when new.note <> '' then E'\nהערה: ' || new.note else '' end)
    || '&ctz=Asia/Jerusalem';
  msg := case when isnew then '✂️ *תור חדש*' else '❌ *לקוח ביטל תור*' end || E'\n' || w
    || E'\n' || nm || ', ' || coalesce(c.phone, '')
    || E'\n' || new.service_name || case when new.addons <> '' then ' + ' || new.addons else '' end || ', ' || round(new.price)::text || ' ₪'
    || case new.perk when 'first' then E'\nכולל הנחת ביקור ראשון' when 'bday' then E'\nכולל הנחת יום הולדת' else '' end
    || case when new.note <> '' then E'\nהערה: ' || regexp_replace(new.note, '\s+', ' ', 'g') else '' end
    || case when isnew then E'\n\nהוספה ליומן: ' || cal else E'\nהשעה התפנתה וחזרה לאתר. אם הוספת את התור ליומן, כדאי למחוק אותו משם.' end
    || E'\n\nוואטסאפ ללקוח: https://wa.me/972' || substr(coalesce(c.phone, ''), 2)
    || E'\nהיומן באתר: https://yedidya1324-a11y.github.io/elyasaf-barber/admin/';
  perform net.http_get(
    url := 'https://api.callmebot.com/whatsapp.php',
    params := jsonb_build_object('phone', ph, 'text', msg, 'apikey', trim(k)));
  return new;
exception when others then
  raise warning 'notify_barber: %', sqlerrm;
  return new;
end $$;
revoke all on function notify_barber() from public, anon, authenticated;
drop trigger if exists appointments_notify on appointments;
create trigger appointments_notify after insert or update of status on appointments for each row execute function notify_barber();
drop function if exists html_esc(text);
alter table admins drop column if exists notify;
