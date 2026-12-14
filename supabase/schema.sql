-- ════════════════════════════════════════════════════════════════════
--  scorentia. — esquema de base de datos para Supabase (PostgreSQL)
--  Ejecuta este archivo completo en Supabase → SQL Editor → New query.
--  Es idempotente: puedes volver a ejecutarlo sin perder datos.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ───────────── Ajustes (una fila por usuario, JSON flexible) ─────────────
create table if not exists public.settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade unique,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Contactos (clientes y proveedores) ─────────────
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'client' check (kind in ('client','supplier','both')),
  name text not null,
  legal_name text,
  tax_id text,
  vat_number text,
  country text not null default 'ES',
  is_company boolean not null default true,
  address text,
  city text,
  postal_code text,
  province text,
  email text,
  phone text,
  website text,
  contact_person text,
  currency text not null default 'EUR',
  language text not null default 'es',
  payment_days integer,
  iban text,
  tax_regime text not null default 'auto',
  default_irpf numeric(5,2),
  notes text,
  tags text[] not null default '{}',
  active boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Flujo de trabajo (plantillas comunes) ─────────────
-- Estados generales (columnas del tablero), comunes a todos los proyectos.
create table if not exists public.stages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  color text not null default 'neutral',
  position double precision not null default 0,
  is_done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Plantillas de flujo (p. ej. "Cues audiovisual", "Álbum para publisher").
create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  description text,
  item_label text not null default 'Cue',
  item_label_plural text not null default 'Cues',
  is_default boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Estados detallados de cada plantilla; cada uno pertenece a un estado general.
create table if not exists public.workflow_statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  stage_id uuid not null references public.stages(id) on delete cascade,
  name text not null,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Proyectos y cues / canciones ─────────────
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  client_id uuid references public.contacts(id) on delete set null,
  workflow_id uuid references public.workflows(id) on delete set null,
  type text,
  stage_override uuid references public.stages(id) on delete set null,
  archived boolean not null default false,
  budget numeric(14,2),
  currency text not null default 'EUR',
  start_date date,
  due_date date,
  description text,
  color text,
  tags text[] not null default '{}',
  position double precision not null default 0,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  status_id uuid references public.workflow_statuses(id) on delete set null,
  title text not null,
  number integer,
  position double precision not null default 0,
  due_date date,
  duration text,
  bpm integer,
  musical_key text,
  fee numeric(14,2),
  notes text,
  isrc text,
  iswc text,
  tags text[] not null default '{}',
  completed_at timestamptz,
  feedback jsonb not null default '[]'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Archivos (briefs, versiones de audio, justificantes…) ─────────────
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  project_id uuid references public.projects(id) on delete cascade,
  kind text not null default 'other',
  name text not null,
  path text not null,
  mime text,
  size bigint,
  version integer,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  item_id uuid references public.items(id) on delete cascade,
  entity_type text,
  entity_id uuid,
  message text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Ventas: facturas, rectificativas, presupuestos, proformas, liquidaciones ─────────────
create table if not exists public.sales_docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  doc_type text not null check (doc_type in ('invoice','credit_note','quote','proforma','royalty')),
  series text,
  number integer,
  code text,
  contact_id uuid references public.contacts(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  issue_date date not null default current_date,
  due_date date,
  status text not null default 'draft',
  currency text not null default 'EUR',
  exchange_rate numeric(14,6) not null default 1,
  language text not null default 'es',
  tax_regime text not null default 'national',
  category text,
  lines jsonb not null default '[]'::jsonb,
  notes text,
  footer text,
  rectifies_id uuid references public.sales_docs(id) on delete set null,
  converted_from_id uuid references public.sales_docs(id) on delete set null,
  foreign_withholding numeric(14,2) not null default 0,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Gastos ─────────────
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  date date not null default current_date,
  due_date date,
  number text,
  concept text not null,
  category text not null default 'otros',
  base numeric(14,2) not null default 0,
  vat_rate numeric(5,2) not null default 21,
  irpf_rate numeric(5,2) not null default 0,
  tax_regime text not null default 'national',
  deductible_pct numeric(5,2) not null default 100,
  vat_deductible boolean not null default true,
  currency text not null default 'EUR',
  exchange_rate numeric(14,6) not null default 1,
  is_asset boolean not null default false,
  asset_type text,
  asset_rate numeric(5,2),
  notes text,
  tags text[] not null default '{}',
  recurrence jsonb,
  template_id uuid references public.expenses(id) on delete set null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Nóminas (trabajo por cuenta ajena, para la renta) ─────────────
create table if not exists public.payrolls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  employer_id uuid references public.contacts(id) on delete set null,
  employer_name text,
  employer_tax_id text,
  kind text not null default 'payslip' check (kind in ('payslip','extra','settlement','certificate')),
  date date not null default current_date,
  period_start date,
  period_end date,
  gross numeric(14,2) not null default 0,
  in_kind numeric(14,2) not null default 0,
  exempt numeric(14,2) not null default 0,
  ss_employee numeric(14,2) not null default 0,
  irpf_withheld numeric(14,2) not null default 0,
  irpf_rate numeric(5,2),
  net numeric(14,2) not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Tesorería ─────────────
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'bank',
  iban text,
  currency text not null default 'EUR',
  initial_balance numeric(14,2) not null default 0,
  initial_date date not null default current_date,
  color text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  date date not null default current_date,
  amount numeric(14,2) not null,
  concept text not null default '',
  invoice_id uuid references public.sales_docs(id) on delete cascade,
  expense_id uuid references public.expenses(id) on delete cascade,
  doc_amount numeric(14,2),
  kind text not null default 'manual',
  transfer_id uuid,
  payroll_id uuid references public.payrolls(id) on delete cascade,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────── Columnas añadidas en versiones posteriores ─────────────
-- (si ya tenías la base de datos creada, esto las añade sin tocar tus datos)
alter table public.expenses add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.movements add column if not exists payroll_id uuid references public.payrolls(id) on delete cascade;
alter table public.items add column if not exists feedback jsonb not null default '[]'::jsonb;
-- Contratos, placements, enlaces de escucha y formularios 1042-S
alter table public.projects add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.items add column if not exists meta jsonb not null default '{}'::jsonb;
alter table public.contacts add column if not exists meta jsonb not null default '{}'::jsonb;

-- ───────────── Índices ─────────────
create index if not exists items_project_idx on public.items(project_id);
create index if not exists statuses_workflow_idx on public.workflow_statuses(workflow_id);
create index if not exists files_entity_idx on public.files(entity_type, entity_id);
create index if not exists files_project_idx on public.files(project_id);
create index if not exists activity_project_idx on public.activity(project_id);
create index if not exists sales_docs_user_date_idx on public.sales_docs(user_id, issue_date);
create index if not exists expenses_user_date_idx on public.expenses(user_id, date);
create index if not exists movements_invoice_idx on public.movements(invoice_id);
create index if not exists movements_expense_idx on public.movements(expense_id);
create index if not exists movements_payroll_idx on public.movements(payroll_id);
create index if not exists payrolls_user_date_idx on public.payrolls(user_id, date);

-- ───────────── Permisos, updated_at automático y seguridad por filas (RLS) ─────────────
-- Supabase ya no da acceso automático a las tablas nuevas: hay que concederlo
-- de forma explícita al rol «authenticated» (usuario con sesión iniciada).
-- Sin estos GRANT aparece «permission denied for table …». Las políticas RLS
-- siguen limitando cada fila a su dueño; el rol «anon» no tiene acceso.
grant usage on schema public to authenticated;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['settings','contacts','stages','workflows','workflow_statuses','projects','items',
                           'files','activity','sales_docs','expenses','accounts','movements','payrolls']
  loop
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own_rows" on public.%I', t);
    execute format(
      'create policy "own_rows" on public.%I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('drop trigger if exists touch_%I on public.%I', t, t);
    execute format(
      'create trigger touch_%I before update on public.%I for each row execute function public.touch_updated_at()', t, t);
    execute format('create index if not exists %I on public.%I(user_id)', t || '_user_idx', t);
  end loop;
end $$;

-- ───────────── Almacenamiento de archivos (bucket privado) ─────────────
-- Límite de 50 MB por archivo (máximo del plan gratuito). Cada usuario solo
-- accede a su carpeta: <user_id>/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "files_select_own" on storage.objects;
drop policy if exists "files_insert_own" on storage.objects;
drop policy if exists "files_update_own" on storage.objects;
drop policy if exists "files_delete_own" on storage.objects;

create policy "files_select_own" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
