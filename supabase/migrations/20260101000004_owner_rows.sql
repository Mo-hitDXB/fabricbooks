-- The app creates a company offline together with its owner membership and settings rows.
-- The server trigger (tg_company_owner) also creates them so that RLS lets the rest of the upload through.
-- When the app's own rows arrive they replace the trigger's rows instead of failing on the unique indexes.

create or replace function public.tg_replace_settings_dupe() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from settings where company_id = new.company_id and id <> new.id;
  return new;
end $$;
create trigger settings_replace_dupe before insert on public.settings for each row execute function public.tg_replace_settings_dupe();

create or replace function public.tg_replace_owner_dupe() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null then
    delete from company_users where company_id = new.company_id and user_id = new.user_id and id <> new.id;
  end if;
  return new;
end $$;
create trigger company_users_replace_dupe before insert on public.company_users for each row execute function public.tg_replace_owner_dupe();
