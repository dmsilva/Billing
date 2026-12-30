-- Testes do entrar com código (SQL 27). Executado por scripts/test-sql.sh.
\set ON_ERROR_STOP on

-- A administradora define o código.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
begin
  begin
    perform public.definir_codigo_acesso('00000000-0000-0000-0000-00000000000b', '12a4');
    raise exception 'FALHOU: código com letras aceite';
  exception when raise_exception then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  perform public.definir_codigo_acesso('00000000-0000-0000-0000-00000000000b', '4321');
  if (select count(*) from public.estado_codigos_acesso()) <> 1 then raise exception 'FALHOU: estado dos códigos'; end if;
  begin
    perform 1 from public.codigos_acesso;
    raise exception 'FALHOU: tabela dos códigos legível';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.verificar_codigo_acesso('00000000-0000-0000-0000-00000000000b', '4321');
    raise exception 'FALHOU: utilizador pode verificar códigos';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A receção não define nem vê códigos.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$
begin
  begin
    perform public.definir_codigo_acesso('00000000-0000-0000-0000-00000000000b', '1111');
    raise exception 'FALHOU: receção define códigos';
  exception when raise_exception then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  begin
    perform public.estado_codigos_acesso();
    raise exception 'FALHOU: receção vê códigos';
  exception when raise_exception then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
end $$;

-- Verificação (como a função do Netlify): certo, errado, bloqueio e apagar ao fim de 15.
reset role;
do $$
declare u uuid := '00000000-0000-0000-0000-00000000000b'; r text; i int;
begin
  if public.verificar_codigo_acesso(u, '4321') <> 'ok' then raise exception 'FALHOU: código certo'; end if;
  if (select ultimo_uso from public.codigos_acesso where user_id = u) is null then raise exception 'FALHOU: último uso'; end if;
  for i in 1..4 loop
    if public.verificar_codigo_acesso(u, '0000') <> 'errado' then raise exception 'FALHOU: código errado %', i; end if;
  end loop;
  if public.verificar_codigo_acesso(u, '0000') <> 'bloqueado' then raise exception 'FALHOU: 5.º errado bloqueia'; end if;
  if public.verificar_codigo_acesso(u, '4321') <> 'bloqueado' then raise exception 'FALHOU: bloqueado aceita o certo'; end if;
  -- Passa o bloqueio: as falhas continuam a contar até o código certo entrar.
  update public.codigos_acesso set bloqueado_ate = now() - interval '1 minute' where user_id = u;
  if public.verificar_codigo_acesso(u, '4321') <> 'ok' then raise exception 'FALHOU: certo depois do bloqueio'; end if;
  if (select falhas from public.codigos_acesso where user_id = u) <> 0 then raise exception 'FALHOU: falhas a zero'; end if;
  for i in 1..14 loop
    update public.codigos_acesso set bloqueado_ate = null where user_id = u;
    r := public.verificar_codigo_acesso(u, '9999');
  end loop;
  update public.codigos_acesso set bloqueado_ate = null where user_id = u;
  if public.verificar_codigo_acesso(u, '9999') <> 'sem_codigo' then raise exception 'FALHOU: 15 errados apagam'; end if;
  if exists (select 1 from public.codigos_acesso where user_id = u) then raise exception 'FALHOU: código não apagado'; end if;
  if public.verificar_codigo_acesso(u, '4321') <> 'sem_codigo' then raise exception 'FALHOU: sem código'; end if;
end $$;

-- Tirar o código.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
begin
  perform public.definir_codigo_acesso('00000000-0000-0000-0000-00000000000b', '5555');
  perform public.remover_codigo_acesso('00000000-0000-0000-0000-00000000000b');
  if exists (select 1 from public.estado_codigos_acesso()) then raise exception 'FALHOU: tirar código'; end if;
end $$;
reset role;
\echo 'Códigos de acesso: OK'
