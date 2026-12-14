-- =====================================================================
-- Portal do Colaborador (projeto Supabase "Portal colaboradores", zxgpnxrrywbfkokhpisa)
-- Leitura da escala pela Fatura Chalet — SÓ LEITURA.
-- Executar NO PROJETO DO PORTAL (não no da Fatura Chalet). Pode ser executado mais do que uma vez.
--
-- A Fatura Chalet chama esta função a partir do servidor do Netlify com uma chave
-- (PORTAL_ESCALA_CHAVE). Aqui só fica o "hash" (impressão digital) da chave, nunca a chave.
-- Devolve, para cada pessoa e dia: data, nome, folga, motivo, entrada, saída e nome do turno.
-- Não altera nada no portal.
-- =====================================================================

create or replace function public.escala_faturaclaro(p_chave text, p_inicio date, p_fim date)
returns table (data date, pessoa text, folga boolean, motivo text, entrada time, saida time, turno text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if p_chave is null or encode(sha256(convert_to(p_chave, 'UTF8')), 'hex')
     <> 'e7742a4c20810ef63bc13224f32296132420c07dabacd6fc0a7940f815d72260' then
    raise exception 'Chave inválida' using errcode = '28000';
  end if;
  if p_inicio is null or p_fim is null or p_fim < p_inicio or p_fim - p_inicio > 62 then
    raise exception 'Período inválido';
  end if;
  return query
    select e.data, c.nome::text, e.folga, e.motivo::text, e.entrada, e.saida, t.nome::text
    from public.escala e
    join public.colaboradores c on c.id = e.colaborador_id
    left join public.turnos t on t.id = e.turno_id
    where e.data between p_inicio and p_fim
    order by e.data, e.entrada nulls last, c.nome;
end $$;

revoke all on function public.escala_faturaclaro(text, date, date) from public;
grant execute on function public.escala_faturaclaro(text, date, date) to anon, authenticated;
