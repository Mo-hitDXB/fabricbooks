-- Admin / Staff. "owner" is shown as Admin in the app. Staff get a fixed base set of permissions, and the Admin's
-- switches in settings.data -> 'staffAccess' add more. Mirrors staffModules() in packages/core/src/roles.ts.

insert into public.roles (name, description, permissions) values
('staff', 'Billing, payments in, stock – extras chosen by the Admin',
 '{"dashboard":["view"],"sales":["view","create","edit"],"payments":["view","create"],"stock":["view","create"],"masters":["view","create"]}')
on conflict (name) do update set permissions = excluded.permissions, description = excluded.description;

create or replace function public.staff_perms(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  a jsonb := coalesce((select data -> 'staffAccess' from settings where company_id = p_company limit 1), '{}');
  p jsonb := (select permissions from roles where name = 'staff');
begin
  if coalesce((a ->> 'cancel')::boolean, false) then
    p := p || '{"sales":["view","create","edit","cancel"],"payments":["view","create","edit","cancel"]}';
  end if;
  if coalesce((a ->> 'salesReports')::boolean, false) then p := p || '{"reports":["view"]}'; end if;
  if coalesce((a ->> 'bank')::boolean, false) then p := p || '{"cash_bank":["view","create"]}'; end if;
  if coalesce((a ->> 'purchases')::boolean, false) then p := p || '{"purchases":["view","create","edit"]}'; end if;
  if coalesce((a ->> 'expenses')::boolean, false) then p := p || '{"expenses":["view","create"]}'; end if;
  if coalesce((a ->> 'profit')::boolean, false) then p := p || '{"costs":["view"]}'; end if;
  return p;
end $$;

create or replace function public.has_perm(p_company uuid, p_module text, p_perm text default 'view') returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (case when cu.role = 'staff' then public.staff_perms(p_company) else r.permissions end -> p_module) ? p_perm
                     from company_users cu join roles r on r.name = cu.role
                    where cu.company_id = p_company and cu.user_id = auth.uid() and cu.active and cu.deleted_at is null
                    limit 1), false);
$$;

-- Staff may write the stock movements and automatic journals of the bills they save.
drop policy if exists stock_movements_doc_insert on public.stock_movements;
create policy stock_movements_doc_insert on public.stock_movements for insert to authenticated
  with check (public.is_member(company_id) and public.my_role(company_id) in ('owner','accountant','salesman','warehouse','staff'));
