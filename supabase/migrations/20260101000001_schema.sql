-- FabricBooks schema. Money = numeric(18,2), quantities = numeric(18,3), costs = numeric(18,4).
-- Every synced table carries: id, company_id, created_by, created_at, updated_at, deleted_at, device_id, version
-- (added by the loop at the bottom of this file).
-- Documents/journals keep their lines as jsonb (atomic sync unit); triggers in 0003 explode them into
-- document_lines / document_charges / document_links / journal_lines / payment_allocations for SQL reporting.

create extension if not exists pgcrypto;

-- ---------- companies & users ----------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid generated always as (id) stored,
  name text not null,
  legal_name text,
  trn text,
  address text,
  emirate text not null default 'DXB',
  phone text,
  email text,
  logo_url text,
  signature_url text,
  bank_details text,
  invoice_terms text,
  base_currency text not null default 'AED',
  fy_start_month int not null default 1 check (fy_start_month between 1 and 12)
);

create table public.roles (
  name text primary key,
  description text,
  permissions jsonb not null -- { "sales": ["view","create",...], ... }
);

create table public.company_users (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  role text not null references public.roles(name),
  active boolean not null default true,
  unique (company_id, email)
);

-- ---------- masters ----------
create table public.locations (id uuid primary key default gen_random_uuid(), name text not null, kind text not null default 'shop' check (kind in ('shop','warehouse','other')), address text);
create table public.party_groups (id uuid primary key default gen_random_uuid(), name text not null);
create table public.parties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'customer' check (kind in ('customer','supplier','both')),
  trn text, phone text, whatsapp text, email text, address text, emirate text,
  group_id uuid references public.party_groups(id),
  credit_limit numeric(18,2) default 0,
  credit_days int default 0,
  opening_balance numeric(18,2) default 0,
  opening_date date,
  currency text default 'AED',
  notes text,
  flagged boolean not null default false,
  is_walk_in boolean not null default false,
  custom jsonb not null default '{}'
);
create table public.item_categories (id uuid primary key default gen_random_uuid(), name text not null);
create table public.units (id uuid primary key default gen_random_uuid(), name text not null, symbol text);
create table public.unit_conversions (id uuid primary key default gen_random_uuid(), from_unit text not null, to_unit text not null, factor numeric(18,6) not null);
create table public.item_custom_fields (id uuid primary key default gen_random_uuid(), key text not null, label text not null, field_type text not null default 'text');
create table public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid references public.item_categories(id),
  fabric_type text, design_no text, colour text,
  unit text not null default 'yard',
  alt_unit text, alt_factor numeric(18,6),
  hsn_code text,
  purchase_price numeric(18,4) default 0,
  sale_price numeric(18,2) default 0,
  wholesale_price numeric(18,2) default 0,
  vat_rate numeric(5,2) not null default 5,
  vat_category text not null default 'standard',
  low_stock_level numeric(18,3) default 0,
  image_url text, barcode text,
  custom jsonb not null default '{}',
  is_service boolean not null default false
);
create table public.tax_rates (id uuid primary key default gen_random_uuid(), name text not null, rate numeric(5,2) not null, category text not null default 'standard');
create table public.currencies (id uuid primary key default gen_random_uuid(), code text not null, name text, symbol text);
create table public.exchange_rates (id uuid primary key default gen_random_uuid(), currency text not null, rate numeric(18,6) not null, rate_date date not null);
create table public.expense_categories (id uuid primary key default gen_random_uuid(), name text not null, account_code text not null, deductible_pct numeric(5,2) not null default 100);
create table public.payment_methods (id uuid primary key default gen_random_uuid(), name text not null, mode text not null check (mode in ('cash','bank','cheque','card')));
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null, bank_name text, account_no text, iban text,
  account_code text not null,
  opening_balance numeric(18,2) not null default 0,
  opening_date date
);
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null, name text not null,
  type text not null check (type in ('asset','liability','equity','income','cogs','expense')),
  parent_code text, is_system boolean not null default false,
  bank_account_id uuid references public.bank_accounts(id)
);

-- ---------- documents ----------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('estimate','proforma','sale_order','delivery_challan','sale_invoice','sale_return','purchase_order','grn','purchase_bill','purchase_return','expense')),
  number text,
  temp_number text,
  date date not null,
  due_date date,
  party_id uuid references public.parties(id),
  party_name text, party_trn text, party_address text,
  place_of_supply text,
  location_id uuid references public.locations(id),
  status text not null default 'open' check (status in ('draft','open','converted','posted','cancelled','superseded')),
  currency text not null default 'AED',
  fx_rate numeric(18,6) not null default 1,
  tax_inclusive boolean not null default false,
  simplified boolean not null default false,
  lines jsonb not null default '[]',
  charges jsonb not null default '[]',
  bill_discount_type text not null default 'amt',
  bill_discount_value numeric(18,2) not null default 0,
  round_off_enabled boolean not null default true,
  subtotal numeric(18,2) not null default 0,
  vat_total numeric(18,2) not null default 0,
  round_off numeric(18,2) not null default 0,
  grand_total numeric(18,2) not null default 0,
  paid numeric(18,2) not null default 0,
  balance numeric(18,2) not null default 0,
  notes text, terms text,
  expense_category_id uuid references public.expense_categories(id),
  source_ids uuid[] not null default '{}',
  revision_of uuid references public.documents(id),
  cancel_reason text,
  reference_no text,
  import_costing_id uuid,
  reverse_charge boolean not null default false
);
create table public.document_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  line_no int not null,
  item_id uuid references public.items(id),
  description text, qty numeric(18,3), unit text, rate numeric(18,4),
  discount_type text, discount_value numeric(18,2), vat_rate numeric(5,2), vat_category text,
  taxable numeric(18,2), vat numeric(18,2), total numeric(18,2), cost numeric(18,2),
  location_id uuid, account_code text
);
create table public.document_charges (id uuid primary key default gen_random_uuid(), document_id uuid not null references public.documents(id) on delete cascade, name text, amount numeric(18,2), vat_rate numeric(5,2));
create table public.document_links (id uuid primary key default gen_random_uuid(), from_document_id uuid not null references public.documents(id) on delete cascade, to_document_id uuid not null references public.documents(id) on delete cascade);
create table public.attachments (id uuid primary key default gen_random_uuid(), owner_type text not null, owner_id uuid not null, path text not null, file_name text, mime text, size_bytes bigint);
create table public.import_costings (
  id uuid primary key default gen_random_uuid(),
  number text, date date not null,
  purchase_bill_id uuid references public.documents(id),
  currency text not null, fx_rate numeric(18,6) not null,
  customs_duty numeric(18,2) not null default 0, freight numeric(18,2) not null default 0,
  clearing numeric(18,2) not null default 0, other numeric(18,2) not null default 0,
  basis text not null default 'value',
  lines jsonb not null default '[]', result jsonb, notes text, status text not null default 'posted',
  charges_credit_account text, charges_party_id uuid
);

-- ---------- money ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in','out')),
  number text, temp_number text,
  date date not null,
  party_id uuid references public.parties(id),
  amount numeric(18,2) not null,
  splits jsonb not null default '[]',
  allocations jsonb not null default '[]',
  notes text,
  status text not null default 'posted' check (status in ('posted','cancelled')),
  cancel_reason text
);
create table public.payment_allocations (id uuid primary key default gen_random_uuid(), payment_id uuid not null references public.payments(id) on delete cascade, document_id uuid not null references public.documents(id), amount numeric(18,2) not null);
create table public.cheques (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('received','issued')),
  party_id uuid references public.parties(id),
  cheque_no text not null, bank_name text,
  amount numeric(18,2) not null,
  cheque_date date not null,
  status text not null default 'pending' check (status in ('pending','deposited','cleared','bounced','cancelled')),
  payment_id uuid references public.payments(id),
  account_id uuid references public.bank_accounts(id),
  status_date date, notes text
);
create table public.cash_transfers (id uuid primary key default gen_random_uuid(), number text, date date not null, from_code text not null, to_code text not null, amount numeric(18,2) not null, charges numeric(18,2) not null default 0, notes text);
create table public.loans (id uuid primary key default gen_random_uuid(), name text not null, lender_party_id uuid references public.parties(id), principal numeric(18,2) not null default 0, interest_rate numeric(6,3), start_date date, account_code text not null default '2300', status text not null default 'open', notes text);
create table public.loan_transactions (id uuid primary key default gen_random_uuid(), loan_id uuid not null references public.loans(id) on delete cascade, date date not null, kind text not null check (kind in ('received','repayment','interest','charge')), principal numeric(18,2) not null default 0, interest numeric(18,2) not null default 0, cash_account_code text not null, notes text);

-- ---------- stock ----------
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  item_id uuid not null references public.items(id),
  location_id uuid not null references public.locations(id),
  qty numeric(18,3) not null,
  unit_cost numeric(18,4) not null default 0,
  value numeric(18,2) not null default 0,
  source_type text not null,
  source_id text not null, -- document/transfer/count uuid, or 'opening-<item id>'
  reason text
);
create table public.stock_transfers (id uuid primary key default gen_random_uuid(), number text, date date not null, from_location_id uuid not null references public.locations(id), to_location_id uuid not null references public.locations(id), lines jsonb not null default '[]', notes text, status text not null default 'posted');
create table public.stock_counts (id uuid primary key default gen_random_uuid(), number text, date date not null, location_id uuid not null references public.locations(id), lines jsonb not null default '[]', reason text, status text not null default 'posted');

-- ---------- accounting ----------
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  number text,
  source_type text not null,
  source_id text,
  narration text,
  lines jsonb not null default '[]',
  reversal_of uuid references public.journal_entries(id),
  is_manual boolean not null default false,
  is_closing boolean not null default false
);
create table public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.journal_entries(id) on delete cascade,
  date date not null,
  account_code text not null,
  party_id uuid,
  debit numeric(18,2) not null default 0,
  credit numeric(18,2) not null default 0,
  memo text
);
create table public.fiscal_years (id uuid primary key default gen_random_uuid(), label int not null, start_date date not null, end_date date not null, closed boolean not null default false, closed_at timestamptz);

-- ---------- settings, numbering, misc ----------
create table public.number_series (id uuid primary key default gen_random_uuid(), series text not null, year int not null, prefix text not null, next_no int not null default 1, padding int not null default 4);
create table public.settings (id uuid primary key default gen_random_uuid(), data jsonb not null default '{}');
create table public.reminders (id uuid primary key default gen_random_uuid(), kind text not null, ref_id uuid, due_date date, message text, status text not null default 'open');
create table public.recurring_expenses (id uuid primary key default gen_random_uuid(), name text not null, template jsonb not null, frequency text not null default 'monthly', next_date date not null, active boolean not null default true);
create table public.excel_exports (id uuid primary key default gen_random_uuid(), book text not null, year int not null, month int, storage_path text, generated_at timestamptz not null default now());
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  table_name text not null, record_id uuid, action text not null,
  old_data jsonb, new_data jsonb, user_id uuid, at timestamptz not null default now()
);

-- ---------- common sync columns on every company table ----------
do $$
declare t text;
begin
  foreach t in array array[
    'companies','company_users','locations','party_groups','parties','item_categories','units','unit_conversions','item_custom_fields','items',
    'tax_rates','currencies','exchange_rates','expense_categories','payment_methods','bank_accounts','accounts','documents','document_lines',
    'document_charges','document_links','attachments','import_costings','payments','payment_allocations','cheques','cash_transfers','loans',
    'loan_transactions','stock_movements','stock_transfers','stock_counts','journal_entries','journal_lines','fiscal_years','number_series',
    'settings','reminders','recurring_expenses','excel_exports','audit_log']
  loop
    if t <> 'companies' then
      execute format('alter table public.%I add column if not exists company_id uuid not null references public.companies(id) on delete cascade', t);
    end if;
    execute format('alter table public.%I add column if not exists created_by uuid default auth.uid()', t);
    execute format('alter table public.%I add column if not exists created_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    execute format('alter table public.%I add column if not exists device_id text', t);
    execute format('alter table public.%I add column if not exists version int not null default 1', t);
    execute format('create index if not exists %I on public.%I (company_id, updated_at, id)', t || '_sync_idx', t);
  end loop;
end $$;

create unique index documents_number_uq on public.documents (company_id, doc_type, number) where number is not null;
create unique index payments_number_uq on public.payments (company_id, direction, number) where number is not null;
create unique index accounts_code_uq on public.accounts (company_id, code) where deleted_at is null;
create unique index settings_company_uq on public.settings (company_id);
create unique index number_series_uq on public.number_series (company_id, series, year);
create index stock_movements_item_idx on public.stock_movements (company_id, item_id, location_id, date);
create index journal_lines_acct_idx on public.journal_lines (company_id, account_code, date);
create index journal_lines_party_idx on public.journal_lines (company_id, party_id) where party_id is not null;
create index documents_party_idx on public.documents (company_id, party_id, date);
create index documents_type_date_idx on public.documents (company_id, doc_type, date);
create unique index company_users_user_uq on public.company_users (company_id, user_id) where user_id is not null;
