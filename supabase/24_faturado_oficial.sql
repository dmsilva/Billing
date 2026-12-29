-- =====================================================================
-- FaturaClaro — 24 Faturado oficial do mês (InvoiceXpress)
-- Executar depois do 01 e 02 (pode ser executado mais do que uma vez).
--
-- Quando a caixa diária de um mês está incompleta (ex.: setembro e outubro de 2026, o Excel
-- parou a 17/09), o faturado da página Resultados fica errado. Aqui guarda-se o faturado
-- oficial do mês, copiado do InvoiceXpress (Total, Total sem IVA, IVA). Havendo valor, o
-- faturado desse mês passa a ser este total e a caixa diária e as entradas do banco desse mês
-- ficam só para conferência (não se somam, para não contar o mesmo dinheiro duas vezes).
-- =====================================================================

create table if not exists public.faturado_oficial (
  id bigint generated always as identity primary key,
  mes text not null unique check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- AAAA-MM
  total numeric(14,2) not null check (total >= 0),                     -- com IVA
  sem_iva numeric(14,2),
  iva numeric(14,2),
  taxa_turistica numeric(14,2),                                        -- incluída no total (informativo)
  origem text not null default 'InvoiceXpress',
  notas text,
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists faturado_oficial_touch on public.faturado_oficial;
create trigger faturado_oficial_touch before update on public.faturado_oficial
  for each row execute function public.touch_updated_at();

alter table public.faturado_oficial enable row level security;
drop policy if exists "admin_all" on public.faturado_oficial;
create policy "admin_all" on public.faturado_oficial for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Setembro e outubro de 2026 (prints do InvoiceXpress enviados pelo Daniel a 29/12/2026).
-- Outubro vem do mapa "Faturação por Item" (em setembro este mapa dava mais 766,37 € do que o
-- resumo oficial): corrigir na página Resultados se o resumo der outro total.
insert into public.faturado_oficial (mes, total, sem_iva, iva, taxa_turistica, notas) values
  ('2026-09', 136733.36, 129501.15, 7232.21, 8784.00, 'InvoiceXpress (resumo), enviado pelo Daniel a 29/12/2026'),
  ('2026-10', 121550.08, 115163.21, 6386.87, 8652.00, 'InvoiceXpress (Faturação por Item, provisório), enviado pelo Daniel a 29/12/2026')
on conflict (mes) do nothing;
