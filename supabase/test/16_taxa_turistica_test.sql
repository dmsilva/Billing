-- Testes da taxa turística (declaração mensal). Executado por scripts/test-sql.sh.
\set ON_ERROR_STOP on

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
begin
  insert into public.taxa_turistica_meses (mes, campos, valor_a_entregar) values ('2026-11', '{"1_total_dormidas": 412, "14_valor_a_entregar_sem_juros": 760}', 760);
  insert into public.taxa_turistica_meses (mes, estado, campos, valor_a_entregar, pago_em) values ('2026-11', 'pago', '{}', 760, '2026-12-10')
    on conflict (mes) do update set estado = excluded.estado, pago_em = excluded.pago_em;
  if (select estado from public.taxa_turistica_meses where mes = '2026-11') <> 'pago' then raise exception 'FALHOU: atualizar estado'; end if;
  if (select (campos->>'1_total_dormidas')::int from public.taxa_turistica_meses where mes = '2026-11') <> 412 then raise exception 'FALHOU: campos guardados'; end if;
  begin
    insert into public.taxa_turistica_meses (mes) values ('2026-13');
    raise exception 'FALHOU: mês inválido aceite';
  exception when check_violation then null;
  end;
  begin
    insert into public.taxa_turistica_meses (mes, estado) values ('2026-10', 'entregue');
    raise exception 'FALHOU: estado inválido aceite';
  exception when check_violation then null;
  end;
end $$;

-- A receção não vê nem grava.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$
begin
  if exists (select 1 from public.taxa_turistica_meses) then raise exception 'FALHOU: receção vê a taxa turística'; end if;
  begin
    insert into public.taxa_turistica_meses (mes) values ('2026-10');
    raise exception 'FALHOU: receção gravou a taxa turística';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
delete from public.taxa_turistica_meses;
\echo 'OK taxa turística'
