-- Testes do reforço da manhã. Executado por scripts/test-sql.sh.
\set ON_ERROR_STOP on

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
begin
  insert into public.reforco_manha (data, pessoa) values ('2026-12-15', 'Daniel');
  insert into public.reforco_manha (data, pessoa) values ('2026-12-15', 'Joel') on conflict (data) do update set pessoa = excluded.pessoa;
  if (select pessoa from public.reforco_manha where data = '2026-12-15') <> 'Joel' then raise exception 'FALHOU: trocar quem vai'; end if;
  begin
    insert into public.reforco_manha (data, pessoa) values ('2026-12-16', 'Alex');
    raise exception 'FALHOU: pessoa fora de Daniel/Joel aceite';
  exception when check_violation then null;
  end;
end $$;

-- A receção não vê nem grava.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$
begin
  if exists (select 1 from public.reforco_manha) then raise exception 'FALHOU: receção vê o reforço'; end if;
  begin
    insert into public.reforco_manha (data, pessoa) values ('2026-12-17', 'Daniel');
    raise exception 'FALHOU: receção gravou';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
delete from public.reforco_manha;
