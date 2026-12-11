-- Row Level Security: users only see companies they belong to, and only the modules their role allows.
-- Role matrix mirrors packages/core/src/roles.ts.

insert into public.roles (name, description, permissions) values
('owner', 'Everything', '{"dashboard":["view","create","edit","cancel"],"sales":["view","create","edit","cancel"],"purchases":["view","create","edit","cancel"],"expenses":["view","create","edit","cancel"],"payments":["view","create","edit","cancel"],"cash_bank":["view","create","edit","cancel"],"stock":["view","create","edit","cancel"],"accounts":["view","create","edit","cancel"],"tax":["view","create","edit","cancel"],"reports":["view","create","edit","cancel"],"masters":["view","create","edit","cancel"],"settings":["view","create","edit","cancel"],"users":["view","create","edit","cancel"],"costs":["view","create","edit","cancel"]}'),
('accountant', 'All except users & company deletion', '{"dashboard":["view","create","edit","cancel"],"sales":["view","create","edit","cancel"],"purchases":["view","create","edit","cancel"],"expenses":["view","create","edit","cancel"],"payments":["view","create","edit","cancel"],"cash_bank":["view","create","edit","cancel"],"stock":["view","create","edit","cancel"],"accounts":["view","create","edit","cancel"],"tax":["view","create","edit","cancel"],"reports":["view","create","edit","cancel"],"masters":["view","create","edit","cancel"],"settings":["view","create","edit","cancel"],"users":[],"costs":["view","create","edit","cancel"]}'),
('salesman', 'Sales, payment in, view stock – no costs/profit', '{"dashboard":["view"],"sales":["view","create","edit"],"payments":["view","create"],"stock":["view"],"masters":["view","create"],"reports":["view"]}'),
('warehouse', 'Stock, transfers, challans – no prices', '{"dashboard":["view"],"stock":["view","create","edit"],"sales":["view","create"],"purchases":["view","create"],"masters":["view"]}')
on conflict (name) do update set permissions = excluded.permissions, description = excluded.description;

create or replace function public.my_role(p_company uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from company_users where company_id = p_company and user_id = auth.uid() and active and deleted_at is null limit 1;
$$;

create or replace function public.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from company_users where company_id = p_company and user_id = auth.uid() and active and deleted_at is null);
$$;

create or replace function public.has_perm(p_company uuid, p_module text, p_perm text default 'view') returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (r.permissions -> p_module) ? p_perm
                     from company_users cu join roles r on r.name = cu.role
                    where cu.company_id = p_company and cu.user_id = auth.uid() and cu.active and cu.deleted_at is null
                    limit 1), false);
$$;

-- Which module governs a document type
create or replace function public.doc_module(p_type text) returns text language sql immutable as $$
  select case when p_type in ('estimate','proforma','sale_order','delivery_challan','sale_invoice','sale_return') then 'sales'
              when p_type in ('purchase_order','grn','purchase_bill','purchase_return') then 'purchases'
              when p_type = 'expense' then 'expenses' else 'accounts' end;
$$;

-- Warehouse users may only see documents without prices that matter to them.
create or replace function public.can_see_doc(p_company uuid, p_type text) returns boolean language sql stable security definer set search_path = public as $$
  select case when public.my_role(p_company) = 'warehouse' then p_type in ('delivery_challan','grn','sale_order','purchase_order')
              else public.has_perm(p_company, public.doc_module(p_type), 'view') end;
$$;

alter table public.roles enable row level security;
create policy roles_read on public.roles for select to authenticated using (true);

-- Companies
alter table public.companies enable row level security;
create policy companies_select on public.companies for select to authenticated using (public.is_member(id) or created_by = auth.uid());
create policy companies_insert on public.companies for insert to authenticated with check (created_by = auth.uid());
create policy companies_update on public.companies for update to authenticated using (public.has_perm(id, 'settings', 'edit'));
create policy companies_delete on public.companies for delete to authenticated using (public.my_role(id) = 'owner');

-- When a user creates a company they become its owner.
create or replace function public.tg_company_owner() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into company_users (company_id, user_id, email, role, display_name)
  values (new.id, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), 'owner'), 'owner', 'Owner')
  on conflict do nothing;
  insert into settings (company_id, data) values (new.id, '{}') on conflict do nothing;
  return new;
end $$;
create trigger company_owner after insert on public.companies for each row when (auth.uid() is not null) execute function public.tg_company_owner();

-- Company users: everyone sees colleagues; only owners manage users.
alter table public.company_users enable row level security;
create policy cu_select on public.company_users for select to authenticated using (public.is_member(company_id) or user_id = auth.uid());
create policy cu_write on public.company_users for all to authenticated using (public.has_perm(company_id, 'users', 'edit')) with check (public.has_perm(company_id, 'users', 'edit'));

-- Generic policies per module
do $$
declare
  r record;
begin
  for r in select * from (values
    ('locations','masters'),('party_groups','masters'),('parties','masters'),('item_categories','masters'),('units','masters'),
    ('unit_conversions','masters'),('item_custom_fields','masters'),('items','masters'),('tax_rates','settings'),('currencies','settings'),
    ('exchange_rates','settings'),('expense_categories','expenses'),('payment_methods','masters'),('bank_accounts','cash_bank'),
    ('accounts','accounts'),('import_costings','purchases'),('payments','payments'),('payment_allocations','payments'),
    ('cheques','payments'),('cash_transfers','cash_bank'),('loans','cash_bank'),('loan_transactions','cash_bank'),
    ('stock_movements','stock'),('stock_transfers','stock'),('stock_counts','stock'),('journal_entries','accounts'),('journal_lines','accounts'),
    ('fiscal_years','accounts'),('number_series','dashboard'),('settings','dashboard'),('reminders','dashboard'),
    ('recurring_expenses','expenses'),('excel_exports','reports'),('attachments','dashboard')
  ) as t(tbl, module)
  loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_perm(company_id, %L, ''view''))', r.tbl || '_select', r.tbl, r.module);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.has_perm(company_id, %L, ''create''))', r.tbl || '_insert', r.tbl, r.module);
    execute format('create policy %I on public.%I for update to authenticated using (public.has_perm(company_id, %L, ''edit'') or public.has_perm(company_id, %L, ''create'')) with check (public.is_member(company_id))', r.tbl || '_update', r.tbl, r.module, r.module);
    -- no hard deletes from the app: soft delete via deleted_at. Owners may purge.
    execute format('create policy %I on public.%I for delete to authenticated using (public.my_role(company_id) = ''owner'')', r.tbl || '_delete', r.tbl);
  end loop;
end $$;

-- Posting side effects: any member who may create a sale must also be able to write its stock movements and journals.
create policy stock_movements_doc_insert on public.stock_movements for insert to authenticated with check (public.is_member(company_id) and public.my_role(company_id) in ('owner','accountant','salesman','warehouse'));
create policy journal_doc_insert on public.journal_entries for insert to authenticated with check (public.is_member(company_id) and not is_manual);
create policy settings_member_read on public.settings for select to authenticated using (public.is_member(company_id));
create policy settings_write on public.settings for update to authenticated using (public.has_perm(company_id, 'settings', 'edit'));
create policy accounts_member_read on public.accounts for select to authenticated using (public.is_member(company_id));
create policy bank_member_read on public.bank_accounts for select to authenticated using (public.is_member(company_id));
create policy expcat_member_read on public.expense_categories for select to authenticated using (public.is_member(company_id));
create policy parties_member_read on public.parties for select to authenticated using (public.is_member(company_id));
create policy items_member_read on public.items for select to authenticated using (public.is_member(company_id));
create policy locations_member_read on public.locations for select to authenticated using (public.is_member(company_id));

-- Documents (+ lines/charges/links) use the per-type rule.
alter table public.documents enable row level security;
create policy documents_select on public.documents for select to authenticated using (public.can_see_doc(company_id, doc_type));
create policy documents_insert on public.documents for insert to authenticated with check (public.has_perm(company_id, public.doc_module(doc_type), 'create'));
create policy documents_update on public.documents for update to authenticated using (public.has_perm(company_id, public.doc_module(doc_type), 'create')) with check (public.is_member(company_id));
create policy documents_delete on public.documents for delete to authenticated using (public.my_role(company_id) = 'owner');
-- Payment In by a salesman must update paid/balance on invoices
create policy documents_payment_update on public.documents for update to authenticated using (public.has_perm(company_id, 'payments', 'create')) with check (public.is_member(company_id));

do $$
declare t text;
begin
  foreach t in array array['document_lines','document_charges'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.documents d where d.id = document_id and public.can_see_doc(d.company_id, d.doc_type)))', t || '_select', t);
  end loop;
end $$;
alter table public.document_links enable row level security;
create policy document_links_select on public.document_links for select to authenticated using (public.is_member(company_id));

-- Audit log: owners and accountants can read; nobody can change it.
alter table public.audit_log enable row level security;
create policy audit_select on public.audit_log for select to authenticated using (public.my_role(company_id) in ('owner','accountant'));

-- ---------- Storage buckets: files live under <company_id>/... ----------
insert into storage.buckets (id, name, public) values ('attachments', 'attachments', false), ('excel', 'excel', false), ('backups', 'backups', false), ('branding', 'branding', false)
on conflict (id) do nothing;

create policy storage_company_read on storage.objects for select to authenticated
  using (bucket_id in ('attachments','excel','backups','branding') and public.is_member(((storage.foldername(name))[1])::uuid));
create policy storage_company_write on storage.objects for insert to authenticated
  with check (bucket_id in ('attachments','excel','backups','branding') and public.is_member(((storage.foldername(name))[1])::uuid));
create policy storage_company_update on storage.objects for update to authenticated
  using (bucket_id in ('attachments','excel','backups','branding') and public.is_member(((storage.foldername(name))[1])::uuid));
create policy storage_company_delete on storage.objects for delete to authenticated
  using (bucket_id in ('attachments','excel','backups','branding') and public.my_role(((storage.foldername(name))[1])::uuid) = 'owner');
