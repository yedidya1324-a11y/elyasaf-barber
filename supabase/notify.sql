create extension if not exists pg_net;
create extension if not exists supabase_vault;
alter table admins add column if not exists notify boolean not null default true;
create or replace function html_esc(t text) returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;
create or replace function notify_barber() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare k text; c clients; loc timestamp; d text; w text; isnew boolean; subj text; rows text; html text; r record;
begin
  isnew := tg_op = 'INSERT';
  if isnew and new.source <> 'online' then return new; end if;
  if not isnew and not (old.status = 'pending' and new.status = 'cancelled' and new.cancelled_by = 'client') then return new; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if coalesce(trim(k), '') = '' then return new; end if;
  select * into c from clients where id = new.client_id;
  loc := new.start_at at time zone 'Asia/Jerusalem';
  d := (array['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'])[extract(dow from loc)::int + 1];
  w := 'יום ' || d || ' ' || to_char(loc, 'DD.MM') || ' בשעה ' || to_char(loc, 'HH24:MI');
  subj := case when isnew then 'תור חדש: ' else 'תור בוטל: ' end || regexp_replace(coalesce(c.name, 'לקוח'), '\s+', ' ', 'g') || ', ' || w;
  rows := '<p style="font-size:20px;margin:0 0 12px"><b>' || w || '</b></p><p style="margin:0 0 6px">' || html_esc(c.name) || ', <span dir="ltr">' || html_esc(c.phone) || '</span></p><p style="margin:0 0 6px">'
    || html_esc(new.service_name) || case when new.addons <> '' then ' + ' || html_esc(new.addons) else '' end || ', ' || round(new.price)::text || ' ₪</p>'
    || case new.perk when 'first' then '<p style="margin:0 0 6px">כולל הנחת ביקור ראשון</p>' when 'bday' then '<p style="margin:0 0 6px">כולל הנחת יום הולדת</p>' else '' end
    || case when new.note <> '' then '<p style="margin:0 0 6px">הערה: ' || html_esc(new.note) || '</p>' else '' end;
  html := '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16130b;max-width:480px;text-align:right"><h2 style="margin:0 0 12px">'
    || case when isnew then 'נקבע תור חדש' else 'לקוח ביטל תור' end || '</h2>' || rows
    || case when isnew then '' else '<p style="margin:0 0 6px">השעה התפנתה וחזרה לאתר.</p>' end
    || '<p style="margin:18px 0"><a href="https://wa.me/972' || substr(coalesce(c.phone, ''), 2) || '" style="background:#C8A24A;color:#16130b;padding:12px 18px;text-decoration:none;font-weight:bold">וואטסאפ ללקוח</a></p>'
    || '<p><a href="https://yedidya1324-a11y.github.io/elyasaf-barber/admin/" style="color:#7a5c14">פתיחת היומן</a></p></div>';
  for r in select email from admins where notify loop
    perform net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || trim(k)),
      body := jsonb_build_object('from', 'המספרה <onboarding@resend.dev>', 'to', jsonb_build_array(r.email), 'subject', subj, 'html', html));
  end loop;
  return new;
exception when others then
  raise warning 'notify_barber: %', sqlerrm;
  return new;
end $$;
revoke all on function notify_barber() from public, anon, authenticated;
drop trigger if exists appointments_notify on appointments;
create trigger appointments_notify after insert or update of status on appointments for each row execute function notify_barber();
