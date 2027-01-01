-- =====================================================================
-- FaturaClaro — 28 Envio do horário para o Portal do Colaborador
-- Executar depois do 25 (pode ser executado mais do que uma vez).
--
-- O horário é feito na página Fazer o horário (tabela horarios) e enviado, pela função do
-- Netlify "enviar-horario" (no servidor, com a PORTAL_ENVIO_CHAVE), para a função
-- receber_escala do portal. Aqui ficam:
--   horario_portal_pessoas  — nome no horário → id do colaborador no portal (sem adivinhar);
--   horario_portal_enviado  — o que o portal tem de cada pessoa e dia (último envio com sucesso),
--                             para mandar só os dias alterados ou apagados;
--   horario_portal_envios   — registo de cada envio (testes incluídos), com os erros;
--   horario_portal_config   — interruptor do envio automático ao guardar (começa DESLIGADO).
-- Só a administração vê e altera.
-- =====================================================================

create table if not exists public.horario_portal_pessoas (
  nome text primary key,
  colaborador_id uuid not null unique,
  nome_portal text,
  updated_at timestamptz not null default now()
);

create table if not exists public.horario_portal_enviado (
  colaborador_id uuid not null,
  data date not null,
  mes text not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  estado text not null,
  entrada text,
  saida text,
  resultado text not null default 'ok', -- ok | fora do contrato
  enviado_em timestamptz not null default now(),
  primary key (colaborador_id, data)
);
create index if not exists horario_portal_enviado_mes on public.horario_portal_enviado (mes);

create table if not exists public.horario_portal_envios (
  id bigint generated always as identity primary key,
  mes text not null,
  tipo text not null, -- teste | dia | mes | auto
  teste boolean not null default false,
  dias int not null default 0,
  gravados int not null default 0,
  apagados int not null default 0,
  erros jsonb not null default '[]'::jsonb,
  falhou text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.horario_portal_config (
  id int primary key default 1 check (id = 1),
  envio_automatico boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.horario_portal_config (id, envio_automatico) values (1, false) on conflict (id) do nothing;

alter table public.horario_portal_pessoas enable row level security;
alter table public.horario_portal_enviado enable row level security;
alter table public.horario_portal_envios enable row level security;
alter table public.horario_portal_config enable row level security;
drop policy if exists "admin_all" on public.horario_portal_pessoas;
create policy "admin_all" on public.horario_portal_pessoas for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all" on public.horario_portal_enviado;
create policy "admin_all" on public.horario_portal_enviado for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all" on public.horario_portal_envios;
create policy "admin_all" on public.horario_portal_envios for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin_all" on public.horario_portal_config;
create policy "admin_all" on public.horario_portal_config for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- A correspondência (nome → id) NÃO fica neste ficheiro (o repositório é público): é inserida à parte no Supabase.
