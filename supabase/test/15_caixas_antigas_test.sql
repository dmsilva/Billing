-- Testes do SQL 22 (caixas da app antes de 06/11/2026). Executado por scripts/test-sql.sh depois de 22_caixas_antigas.sql.
\set ON_ERROR_STOP on

-- Fechos já existentes: um do Excel com valores (fica) e um a zeros (é preenchido).
insert into public.cash_closes (data, turno, dinheiro, cv, mb, city_mb, origem) values
  ('2026-09-10', '7h', 50, 0, 100, 0, 'excel'),
  ('2026-10-01', '7h', 0, 0, 0, 0, 'excel')
on conflict (data, turno) do update set dinheiro = excluded.dinheiro, cv = excluded.cv, mb = excluded.mb, city_mb = excluded.city_mb, origem = excluded.origem;
delete from public.cash_closes where data = '2026-10-01' and turno = '15h';

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
declare
  r jsonb;
  c public.cash_closes;
  dias jsonb := $j$[
    {"data": "2026-08-31", "diaFechado": true, "turnos": [{"turno": "7h", "fechado": true, "totais": {"numerario": 1}}], "totais": {}, "documentos": []},
    {"data": "2026-09-10", "diaFechado": true, "turnos": [{"turno": "7h", "fechado": true, "totais": {"numerario": 999}}], "totais": {}, "documentos": []},
    {"data": "2026-10-01", "diaFechado": true, "turnos": [
       {"turno": "7h", "fechado": true, "totais": {"numerario": 20, "cvVirtual": 30, "multibanco": 40, "cartao": 5}},
       {"turno": "15h", "fechado": true, "totais": {"numerario": 0, "cvVirtual": 100, "multibanco": 0}}], "totais": {}, "documentos": []}
  ]$j$;
begin
  r := public.importar_caixas_app(dias);
  if (r->>'ignorados')::int <> 1 then raise exception 'FALHOU: devia ignorar 31/08 (%)', r; end if;
  if exists (select 1 from public.caixa_app_dias where data = '2026-08-31') then raise exception 'FALHOU: guardou 31/08'; end if;
  select * into c from public.cash_closes where data = '2026-09-10' and turno = '7h';
  if c.dinheiro <> 50 or c.mb <> 100 or c.origem <> 'excel' then raise exception 'FALHOU: trocou valores do Excel'; end if;
  select * into c from public.cash_closes where data = '2026-10-01' and turno = '7h';
  if c.dinheiro <> 20 or c.cv <> 30 or c.mb <> 45 or c.origem <> 'app' then raise exception 'FALHOU: fecho a zeros não preenchido'; end if;
  if (select cv from public.cash_closes where data = '2026-10-01' and turno = '15h') <> 100 then raise exception 'FALHOU: fecho em falta não criado'; end if;
  if (r->>'fechos')::int <> 2 then raise exception 'FALHOU: fechos = %', r->>'fechos'; end if;
  -- Repetir não muda nada.
  r := public.importar_caixas_app(dias);
  if (r->>'fechos')::int <> 0 then raise exception 'FALHOU: repetição criou fechos'; end if;
end $$;
reset role;

delete from public.cash_closes where data in ('2026-09-10', '2026-10-01');
delete from public.caixa_app_dias;
select 'caixas antigas: ok' as resultado;
