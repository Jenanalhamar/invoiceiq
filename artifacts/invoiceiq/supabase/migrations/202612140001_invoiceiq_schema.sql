-- InvoiceIQ data model for Supabase. Run this in the SQL editor or with the
-- Supabase CLI after creating a Supabase project.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  preferred_language text not null default 'en' check (preferred_language in ('en', 'ar')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  default_currency char(3) not null default 'KWD',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  email text,
  phone text,
  company_name text,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  invoice_number text not null,
  invoice_date date not null,
  due_date date,
  subtotal numeric(14, 3) not null default 0 check (subtotal >= 0),
  tax numeric(14, 3) not null default 0 check (tax >= 0),
  total numeric(14, 3) not null check (total >= 0),
  currency char(3) not null default 'KWD',
  description text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'paid', 'unpaid', 'overdue')),
  document_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, invoice_number)
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity numeric(14, 3) not null default 1 check (quantity > 0),
  unit_price numeric(14, 3) not null default 0 check (unit_price >= 0),
  amount numeric(14, 3) not null default 0 check (amount >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(14, 3) not null check (amount > 0),
  payment_date date not null default current_date,
  method text not null default 'other'
    check (method in ('bank_transfer', 'cash', 'card', 'other')),
  reference text,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  amount numeric(14, 3) not null check (amount >= 0),
  currency char(3) not null default 'KWD',
  category text not null default 'other'
    check (category in ('salaries', 'rent', 'marketing', 'transportation', 'software', 'utilities', 'other')),
  description text not null default '',
  expense_date date not null default current_date,
  receipt_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  body text not null,
  language text not null default 'en' check (language in ('en', 'ar')),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists businesses_owner_idx on public.businesses(owner_id);
create index if not exists customers_business_name_idx on public.customers(business_id, name);
create index if not exists invoices_business_due_idx on public.invoices(business_id, due_date);
create index if not exists invoices_business_status_idx on public.invoices(business_id, status);
create index if not exists invoices_customer_idx on public.invoices(customer_id);
create index if not exists invoice_items_invoice_idx on public.invoice_items(invoice_id);
create index if not exists payments_business_date_idx on public.payments(business_id, payment_date desc);
create index if not exists payments_invoice_idx on public.payments(invoice_id);
create index if not exists expenses_business_date_idx on public.expenses(business_id, expense_date desc);
create index if not exists reminders_invoice_idx on public.reminders(invoice_id, created_at desc);

create or replace function public.sync_invoice_payment_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected_invoice_id uuid;
  paid_total numeric(14, 3);
begin
  if tg_op = 'DELETE' then
    affected_invoice_id := old.invoice_id;
  else
    affected_invoice_id := new.invoice_id;
  end if;

  select coalesce(sum(p.amount), 0)
    into paid_total
    from public.payments p
    where p.invoice_id = affected_invoice_id;

  update public.invoices i
    set status = case
      when i.total > 0 and paid_total >= i.total then 'paid'
      when i.status = 'draft' then 'draft'
      when i.due_date is not null and i.due_date < current_date then 'overdue'
      else 'sent'
    end,
    updated_at = now()
    where i.id = affected_invoice_id;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.sync_invoice_payment_status() from public;
drop trigger if exists payments_sync_invoice_status on public.payments;
create trigger payments_sync_invoice_status
  after insert or update or delete on public.payments
  for each row execute function public.sync_invoice_payment_status();

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.reminders enable row level security;

drop policy if exists "profiles_read_self" on public.profiles;
create policy "profiles_read_self" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "businesses_manage_owned" on public.businesses;
create policy "businesses_manage_owned" on public.businesses
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "customers_manage_owned_business" on public.customers;
create policy "customers_manage_owned_business" on public.customers
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = customers.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.businesses b
      where b.id = customers.business_id and b.owner_id = (select auth.uid())
    )
  );

drop policy if exists "invoices_manage_owned_business" on public.invoices;
create policy "invoices_manage_owned_business" on public.invoices
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = invoices.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.businesses b
      where b.id = invoices.business_id and b.owner_id = (select auth.uid())
    )
    and (
      invoices.customer_id is null
      or exists (
        select 1 from public.customers c
        where c.id = invoices.customer_id and c.business_id = invoices.business_id
      )
    )
  );

drop policy if exists "invoice_items_manage_owned_business" on public.invoice_items;
create policy "invoice_items_manage_owned_business" on public.invoice_items
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = invoice_items.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_items.invoice_id and i.business_id = invoice_items.business_id
    )
    and exists (
      select 1 from public.businesses b
      where b.id = invoice_items.business_id and b.owner_id = (select auth.uid())
    )
  );

drop policy if exists "payments_manage_owned_business" on public.payments;
create policy "payments_manage_owned_business" on public.payments
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = payments.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.invoices i
      where i.id = payments.invoice_id and i.business_id = payments.business_id
    )
    and exists (
      select 1 from public.businesses b
      where b.id = payments.business_id and b.owner_id = (select auth.uid())
    )
  );

drop policy if exists "expenses_manage_owned_business" on public.expenses;
create policy "expenses_manage_owned_business" on public.expenses
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = expenses.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.businesses b
      where b.id = expenses.business_id and b.owner_id = (select auth.uid())
    )
  );

drop policy if exists "reminders_manage_owned_business" on public.reminders;
create policy "reminders_manage_owned_business" on public.reminders
  for all to authenticated using (
    exists (
      select 1 from public.businesses b
      where b.id = reminders.business_id and b.owner_id = (select auth.uid())
    )
  ) with check (
    exists (
      select 1 from public.invoices i
      where i.id = reminders.invoice_id and i.business_id = reminders.business_id
    )
    and exists (
      select 1 from public.businesses b
      where b.id = reminders.business_id and b.owner_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.invoices to authenticated;
grant select, insert, update, delete on public.invoice_items to authenticated;
grant select, insert, update, delete on public.payments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.reminders to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoice-documents',
  'invoice-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "invoiceiq_documents_read_owned" on storage.objects;
create policy "invoiceiq_documents_read_owned" on storage.objects
  for select to authenticated using (
    bucket_id = 'invoice-documents'
    and exists (
      select 1 from public.businesses b
      where b.id::text = (storage.foldername(name))[1]
        and b.owner_id = (select auth.uid())
    )
  );
drop policy if exists "invoiceiq_documents_insert_owned" on storage.objects;
create policy "invoiceiq_documents_insert_owned" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'invoice-documents'
    and exists (
      select 1 from public.businesses b
      where b.id::text = (storage.foldername(name))[1]
        and b.owner_id = (select auth.uid())
    )
  );
drop policy if exists "invoiceiq_documents_update_owned" on storage.objects;
create policy "invoiceiq_documents_update_owned" on storage.objects
  for update to authenticated using (
    bucket_id = 'invoice-documents'
    and exists (
      select 1 from public.businesses b
      where b.id::text = (storage.foldername(name))[1]
        and b.owner_id = (select auth.uid())
    )
  ) with check (
    bucket_id = 'invoice-documents'
    and exists (
      select 1 from public.businesses b
      where b.id::text = (storage.foldername(name))[1]
        and b.owner_id = (select auth.uid())
    )
  );
drop policy if exists "invoiceiq_documents_delete_owned" on storage.objects;
create policy "invoiceiq_documents_delete_owned" on storage.objects
  for delete to authenticated using (
    bucket_id = 'invoice-documents'
    and exists (
      select 1 from public.businesses b
      where b.id::text = (storage.foldername(name))[1]
        and b.owner_id = (select auth.uid())
    )
  );
