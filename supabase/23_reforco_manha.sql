-- =====================================================================
-- Fatura Chalet — 23 Reforço da manhã na receção
-- Executar depois do 01 e 02 (pode ser executado mais do que uma vez).
--
-- Quando a escala do Portal do Colaborador só tem 1 rececionista às 7h, o Daniel ou o Joel
-- vão das 8h às 12h. A escala vem do portal (só leitura); quem vai fica guardado aqui,
-- uma linha por dia. Só a administração vê e altera.
-- =====================================================================

create table if not exists public.reforco_manha (
  data date primary key,
  pessoa text not null check (pessoa in ('Daniel', 'Joel')),
  atualizado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now()
);

alter table public.reforco_manha enable row level security;
drop policy if exists "admin_all" on public.reforco_manha;
create policy "admin_all" on public.reforco_manha for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.reforco_manha to authenticated;
