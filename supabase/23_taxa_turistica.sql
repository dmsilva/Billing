-- =====================================================================
-- Fatura Chalet — 23 Taxa turística (declaração mensal ao Município de Lisboa)
-- Executar depois do 01 e 02 (pode ser executado mais do que uma vez).
--
-- Os cálculos são feitos pela app de caixa (caixa-chaletdavila), que lê as faturas no InvoiceXpress.
-- A Fatura Chalet só vai buscar o resultado (função do Netlify taxa-turistica) e guarda aqui,
-- por mês: os campos da declaração submetida, o PDF da declaração, o comprovativo de pagamento
-- e o estado ("por entregar" ou "pago"). Os ficheiros ficam no bucket privado "faturas",
-- na pasta taxa-turistica/AAAA-MM/. Só a administração vê.
-- =====================================================================

create table if not exists public.taxa_turistica_meses (
  mes text primary key check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),             -- AAAA-MM
  estado text not null default 'por_entregar' check (estado in ('por_entregar', 'pago')),
  campos jsonb not null default '{}'::jsonb,                                  -- campos 1 a 14 como vieram da caixa
  valor_a_entregar numeric(12,2),                                             -- campo 14 (sem juros)
  submetida_em date,
  pago_em date,
  declaracao_path text,
  declaracao_nome text,
  comprovativo_path text,
  comprovativo_nome text,
  notas text,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.taxa_turistica_meses enable row level security;
drop policy if exists "admin_all" on public.taxa_turistica_meses;
create policy "admin_all" on public.taxa_turistica_meses for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.taxa_turistica_meses to authenticated;
