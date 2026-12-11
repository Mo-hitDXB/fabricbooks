-- Server-side rules: timestamps, audit log, posted-document protection, final numbering,
-- journal balance check, normalisation of jsonb lines, and shared balance/stock/ageing views.

-- ---------- updated_at (server clock is the sync cursor) ----------
create or replace function public.tg_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.version := coalesce(old.version, 0) + 1; end if;
  return new;
end $$;

-- ---------- audit log ----------
create or replace function public.tg_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid; rid uuid; act text;
begin
  if tg_op = 'DELETE' then cid := old.company_id; rid := old.id; act := 'delete';
  else
    cid := new.company_id; rid := new.id;
    act := case when tg_op = 'INSERT' then 'create'
                when new.deleted_at is not null and old.deleted_at is null then 'delete'
                when to_jsonb(new) ? 'status' and (to_jsonb(new)->>'status') = 'cancelled' and (to_jsonb(old)->>'status') <> 'cancelled' then 'cancel'
                else 'edit' end;
  end if;
  insert into public.audit_log (company_id, table_name, record_id, action, old_data, new_data, user_id, device_id)
  values (cid, tg_table_name, rid, act,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end,
          auth.uid(),
          case when tg_op <> 'DELETE' then new.device_id end);
  return coalesce(new, old);
end $$;

-- ---------- number series ----------
create or replace function public.next_number(p_company uuid, p_series text, p_date date) returns text
language plpgsql security definer set search_path = public as $$
declare yr int := extract(year from p_date); pad int; v_prefix text; n int;
begin
  if auth.uid() is not null and not public.is_member(p_company) then raise exception 'not a member of this company'; end if;
  v_prefix := coalesce(
    (select data->'transaction'->'prefixes'->>p_series from settings where company_id = p_company),
    case p_series when 'estimate' then 'EST' when 'proforma' then 'PRO' when 'sale_order' then 'SO' when 'delivery_challan' then 'DO'
      when 'sale_invoice' then 'INV' when 'sale_return' then 'CN' when 'purchase_order' then 'PO' when 'grn' then 'GRN'
      when 'purchase_bill' then 'PB' when 'purchase_return' then 'DN' when 'expense' then 'EXP' when 'payment_in' then 'RCPT'
      when 'payment_out' then 'PAY' when 'journal' then 'JV' when 'transfer' then 'TRF' when 'stock_transfer' then 'STR'
      when 'stock_count' then 'ADJ' else upper(p_series) end);
  insert into number_series (company_id, series, year, prefix, next_no) values (p_company, p_series, yr, v_prefix, 1)
  on conflict (company_id, series, year) do nothing;
  -- row lock serialises concurrent devices; numbers never clash
  update number_series ns set next_no = ns.next_no + 1, prefix = v_prefix
   where ns.company_id = p_company and ns.series = p_series and ns.year = yr
   returning ns.next_no - 1, ns.padding into n, pad;
  return v_prefix || '-' || yr || '-' || lpad(n::text, coalesce(pad, 4), '0');
end $$;

-- Documents: the server assigns the final number when an offline document syncs.
create or replace function public.tg_documents_before() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'posted' then
    -- posted documents are immutable; allowed: cancel, supersede, number assignment, paid/balance updates, soft delete flag
    if new.lines is distinct from old.lines or new.charges is distinct from old.charges or new.grand_total is distinct from old.grand_total
       or new.party_id is distinct from old.party_id or new.date is distinct from old.date then
      raise exception 'Posted document % cannot be edited. Create a revision instead.', coalesce(old.number, old.temp_number);
    end if;
  end if;
  if new.number is null and new.status <> 'draft' then
    new.number := public.next_number(new.company_id, new.doc_type, new.date);
  end if;
  return new;
end $$;

create or replace function public.tg_payments_before() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'posted' and (new.amount is distinct from old.amount or new.splits is distinct from old.splits or new.party_id is distinct from old.party_id) then
    raise exception 'Posted payment cannot be edited. Cancel it and record a new one.';
  end if;
  if new.number is null then new.number := public.next_number(new.company_id, case when new.direction = 'in' then 'payment_in' else 'payment_out' end, new.date); end if;
  return new;
end $$;

-- ---------- journals: must balance ----------
create or replace function public.tg_journal_before() returns trigger language plpgsql as $$
declare d numeric(18,2); c numeric(18,2);
begin
  select coalesce(sum((l->>'debit')::numeric), 0), coalesce(sum((l->>'credit')::numeric), 0) into d, c from jsonb_array_elements(new.lines) l;
  if d <> c then raise exception 'Unbalanced journal %: debit % <> credit %', new.id, d, c; end if;
  if tg_op = 'UPDATE' and old.lines is distinct from new.lines and old.deleted_at is null and not old.is_manual then
    raise exception 'Automatic journals cannot be edited; they are reversed.';
  end if;
  return new;
end $$;

create or replace function public.tg_journal_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from journal_lines where entry_id = new.id;
  if new.deleted_at is null then
    insert into journal_lines (company_id, entry_id, date, account_code, party_id, debit, credit, memo, device_id)
    select new.company_id, new.id, new.date, l->>'account_code', nullif(l->>'party_id','')::uuid,
           coalesce((l->>'debit')::numeric, 0), coalesce((l->>'credit')::numeric, 0), l->>'memo', new.device_id
      from jsonb_array_elements(new.lines) l;
  end if;
  return null;
end $$;

-- ---------- documents: explode lines / charges / links ----------
create or replace function public.tg_documents_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from document_lines where document_id = new.id;
  delete from document_charges where document_id = new.id;
  delete from document_links where to_document_id = new.id;
  insert into document_lines (company_id, document_id, line_no, item_id, description, qty, unit, rate, discount_type, discount_value, vat_rate, vat_category, taxable, vat, total, cost, location_id, account_code)
  select new.company_id, new.id, ord::int, nullif(l->>'item_id','')::uuid, l->>'description', (l->>'qty')::numeric, l->>'unit', (l->>'rate')::numeric,
         l->>'discount_type', nullif(l->>'discount_value','')::numeric, nullif(l->>'vat_rate','')::numeric, l->>'vat_category',
         nullif(l->>'taxable','')::numeric, nullif(l->>'vat','')::numeric, nullif(l->>'total','')::numeric, nullif(l->>'cost','')::numeric,
         nullif(l->>'location_id','')::uuid, l->>'account_code'
    from jsonb_array_elements(new.lines) with ordinality as x(l, ord);
  insert into document_charges (company_id, document_id, name, amount, vat_rate)
  select new.company_id, new.id, c->>'name', (c->>'amount')::numeric, (c->>'vat_rate')::numeric from jsonb_array_elements(new.charges) c;
  insert into document_links (company_id, from_document_id, to_document_id)
  select new.company_id, s, new.id from unnest(new.source_ids) s where exists (select 1 from documents where id = s);
  return null;
end $$;

create or replace function public.tg_payments_after() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from payment_allocations where payment_id = new.id;
  if new.status = 'posted' and new.deleted_at is null then
    insert into payment_allocations (company_id, payment_id, document_id, amount)
    select new.company_id, new.id, (a->>'document_id')::uuid, (a->>'amount')::numeric
      from jsonb_array_elements(new.allocations) a where exists (select 1 from documents where id = (a->>'document_id')::uuid);
  end if;
  return null;
end $$;

-- ---------- attach triggers ----------
do $$
declare t text;
begin
  foreach t in array array[
    'companies','company_users','locations','party_groups','parties','item_categories','units','unit_conversions','item_custom_fields','items',
    'tax_rates','currencies','exchange_rates','expense_categories','payment_methods','bank_accounts','accounts','documents','document_lines',
    'document_charges','document_links','attachments','import_costings','payments','payment_allocations','cheques','cash_transfers','loans',
    'loan_transactions','stock_movements','stock_transfers','stock_counts','journal_entries','journal_lines','fiscal_years','number_series',
    'settings','reminders','recurring_expenses','excel_exports']
  loop
    execute format('create trigger touch before insert or update on public.%I for each row execute function public.tg_touch()', t);
  end loop;
  foreach t in array array['companies','company_users','parties','items','documents','payments','cheques','cash_transfers','loans','loan_transactions',
    'stock_transfers','stock_counts','journal_entries','bank_accounts','accounts','settings','import_costings','expense_categories']
  loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
  end loop;
end $$;

create trigger documents_before before insert or update on public.documents for each row execute function public.tg_documents_before();
create trigger documents_after after insert or update on public.documents for each row execute function public.tg_documents_after();
create trigger payments_before before insert or update on public.payments for each row execute function public.tg_payments_before();
create trigger payments_after after insert or update on public.payments for each row execute function public.tg_payments_after();
create trigger journal_before before insert or update on public.journal_entries for each row execute function public.tg_journal_before();
create trigger journal_after after insert or update on public.journal_entries for each row execute function public.tg_journal_after();

-- ---------- shared views (all devices compute the same numbers) ----------
create or replace view public.v_stock_on_hand with (security_invoker = true) as
select company_id, item_id, location_id, sum(qty) as qty, sum(value) as value
  from public.stock_movements where deleted_at is null
 group by company_id, item_id, location_id;

create or replace view public.v_account_balances with (security_invoker = true) as
select company_id, account_code, sum(debit) as debit, sum(credit) as credit, sum(debit) - sum(credit) as balance
  from public.journal_lines group by company_id, account_code;

create or replace view public.v_party_balances with (security_invoker = true) as
select company_id, party_id, sum(debit) - sum(credit) as balance -- positive = to receive, negative = to pay
  from public.journal_lines where party_id is not null and account_code in ('1200','2100','2160','2300')
 group by company_id, party_id;

create or replace view public.v_open_bills with (security_invoker = true) as
select d.company_id, d.id, d.doc_type, d.number, d.date, d.due_date, d.party_id, d.grand_total,
       coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id
                  where a.document_id = d.id and p.status = 'posted' and p.deleted_at is null), 0) as received,
       d.grand_total - coalesce((select sum(a.amount) from public.payment_allocations a join public.payments p on p.id = a.payment_id
                  where a.document_id = d.id and p.status = 'posted' and p.deleted_at is null), 0) as balance,
       (current_date - d.date) as age_days,
       case when current_date - d.date <= 30 then '0-30' when current_date - d.date <= 60 then '31-60'
            when current_date - d.date <= 90 then '61-90' else '90+' end as bucket
  from public.documents d
 where d.deleted_at is null and d.status = 'posted' and d.doc_type in ('sale_invoice','purchase_bill','expense');

create or replace view public.v_trial_balance with (security_invoker = true) as
select b.company_id, b.account_code, a.name, a.type, b.debit, b.credit, b.balance
  from public.v_account_balances b left join public.accounts a on a.company_id = b.company_id and a.code = b.account_code and a.deleted_at is null;

-- Books check: total debits must equal total credits for every company.
create or replace function public.check_books_balanced(p_company uuid) returns table (total_debit numeric, total_credit numeric, balanced boolean)
language sql stable security invoker as $$
  select coalesce(sum(debit),0), coalesce(sum(credit),0), coalesce(sum(debit),0) = coalesce(sum(credit),0)
    from public.journal_lines where company_id = p_company;
$$;
