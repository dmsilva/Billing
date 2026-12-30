-- =====================================================================
-- FaturaClaro — 27 Entrar com código (link + código de 4 a 6 números)
-- Executar depois do 01 e 02 (pode ser executado mais do que uma vez).
--
-- A administradora define, na página Utilizadores, um código para uma conta que já existe
-- (ex.: o Joel) e envia-lhe o link https://<site>/entrar?u=<id da conta>. A pessoa abre o
-- link e escreve o código; a função do Netlify "entrar-codigo" (chave de serviço) confirma
-- o código aqui e abre a sessão da conta, com o mesmo papel que ela já tem.
--
-- Segurança: o código fica cifrado (bcrypt); a tabela não é legível por ninguém da app.
-- 5 códigos errados seguidos bloqueiam 15 minutos; 15 errados seguidos apagam o código
-- (a administradora tem de definir outro). Cada tentativa tranca a linha (for update),
-- por isso tentativas em paralelo não escapam à contagem.
-- =====================================================================

create extension if not exists pgcrypto;

create table if not exists public.codigos_acesso (
  user_id uuid primary key references auth.users(id) on delete cascade,
  codigo_hash text not null,
  falhas int not null default 0,
  bloqueado_ate timestamptz,
  ultimo_uso timestamptz,
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.codigos_acesso enable row level security;
-- Sem políticas: ninguém lê nem escreve diretamente; só pelas funções abaixo.
revoke all on public.codigos_acesso from anon, authenticated;

-- Administradora: definir ou trocar o código de uma conta.
create or replace function public.definir_codigo_acesso(p_user uuid, p_codigo text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Só uma administradora pode definir códigos.'; end if;
  if p_codigo !~ '^\d{4,6}$' then raise exception 'O código tem de ter 4 a 6 números.'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'Conta não encontrada.'; end if;
  insert into public.codigos_acesso (user_id, codigo_hash, falhas, bloqueado_ate, criado_por, updated_at)
  values (p_user, crypt(p_codigo, gen_salt('bf')), 0, null, auth.uid(), now())
  on conflict (user_id) do update
    set codigo_hash = excluded.codigo_hash, falhas = 0, bloqueado_ate = null,
        criado_por = excluded.criado_por, updated_at = now();
end $$;

-- Administradora: tirar o código (a pessoa deixa de poder entrar com ele).
create or replace function public.remover_codigo_acesso(p_user uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Só uma administradora pode remover códigos.'; end if;
  delete from public.codigos_acesso where user_id = p_user;
end $$;

-- Administradora: quem tem código (sem o código).
create or replace function public.estado_codigos_acesso()
returns table (user_id uuid, bloqueado_ate timestamptz, falhas int, ultimo_uso timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Só uma administradora pode ver os códigos.'; end if;
  return query select c.user_id, c.bloqueado_ate, c.falhas, c.ultimo_uso, c.updated_at from public.codigos_acesso c;
end $$;

-- Só a função do Netlify (service_role): confirma o código e conta as tentativas.
-- Devolve 'ok', 'errado', 'bloqueado' ou 'sem_codigo'.
create or replace function public.verificar_codigo_acesso(p_user uuid, p_codigo text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare c public.codigos_acesso%rowtype;
begin
  select * into c from public.codigos_acesso where user_id = p_user for update;
  if not found then return 'sem_codigo'; end if;
  if c.bloqueado_ate is not null and c.bloqueado_ate > now() then return 'bloqueado'; end if;
  if coalesce(p_codigo, '') ~ '^\d{4,6}$' and c.codigo_hash = crypt(p_codigo, c.codigo_hash) then
    update public.codigos_acesso set falhas = 0, bloqueado_ate = null, ultimo_uso = now() where user_id = p_user;
    return 'ok';
  end if;
  if c.falhas + 1 >= 15 then
    delete from public.codigos_acesso where user_id = p_user;
    return 'sem_codigo';
  end if;
  update public.codigos_acesso
    set falhas = c.falhas + 1,
        bloqueado_ate = case when (c.falhas + 1) % 5 = 0 then now() + interval '15 minutes' else null end
    where user_id = p_user;
  return case when (c.falhas + 1) % 5 = 0 then 'bloqueado' else 'errado' end;
end $$;

revoke all on function public.definir_codigo_acesso(uuid, text) from public, anon;
revoke all on function public.remover_codigo_acesso(uuid) from public, anon;
revoke all on function public.estado_codigos_acesso() from public, anon;
revoke all on function public.verificar_codigo_acesso(uuid, text) from public, anon, authenticated;
grant execute on function public.definir_codigo_acesso(uuid, text) to authenticated;
grant execute on function public.remover_codigo_acesso(uuid) to authenticated;
grant execute on function public.estado_codigos_acesso() to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.verificar_codigo_acesso(uuid, text) to service_role;
  end if;
end $$;
