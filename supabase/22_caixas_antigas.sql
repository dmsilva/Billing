-- =====================================================================
-- 22 · Caixas da app da receção antes de 06/11/2026
-- O Excel das caixas deixou de ser preenchido a meio de setembro de 2026 (a receção passou para a
-- app de caixa), por isso de 18/09 a 05/11 não havia caixa diária e o lucro desses meses saía errado.
-- Este SQL deixa importar da app os dias desde 01/09/2026:
--   - caixa_app_dias passa a aceitar dias desde 01/09/2026;
--   - nos dias antes de 06/11/2026 a importação só preenche fechos que faltam ou estão a zeros
--     (nunca substitui valores que vieram do Excel ou do legado).
-- Pode ser corrido mais de uma vez.
-- =====================================================================

create or replace function public.caixas_app_inicio()
returns date language sql immutable as $$ select date '2026-09-01' $$;

alter table public.caixa_app_dias drop constraint if exists caixa_app_dias_data_check;
alter table public.caixa_app_dias add constraint caixa_app_dias_data_check check (data >= date '2026-09-01');

create or replace function public.importar_caixas_app(p_dias jsonb, p_gerado_em timestamptz default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  d jsonb;
  t jsonb;
  doc jsonb;
  m text;
  v_data date;
  v_dias int := 0;
  v_ignorados int := 0;
  v_turnos int := 0;
  v_docs int := 0;
  v_closes jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_import bigint;
  r jsonb;
  cur public.cash_closes;
  v_valor numeric;
  v_chaves text[];
  n int;
begin
  if not public.is_admin() then raise exception 'Apenas a administradora pode importar as caixas.'; end if;
  if jsonb_typeof(p_dias) <> 'array' then raise exception 'Formato inválido: falta a lista de dias.'; end if;

  for d in select * from jsonb_array_elements(p_dias) loop
    v_data := (d->>'data')::date;
    if v_data is null or v_data < public.caixas_app_inicio() or v_data > current_date + 1 then
      v_ignorados := v_ignorados + 1;
      continue;
    end if;
    v_dias := v_dias + 1;
    insert into public.caixa_app_dias (data, dia_fechado, totais, documentos, gerado_em, importado_em)
    values (v_data, coalesce((d->>'diaFechado')::boolean, false), coalesce(d->'totais', '{}'::jsonb),
            coalesce(d->'documentos', '[]'::jsonb), p_gerado_em, now())
    on conflict (data) do update set dia_fechado = excluded.dia_fechado, totais = excluded.totais,
      documentos = excluded.documentos, gerado_em = excluded.gerado_em, importado_em = now();

    for t in select * from jsonb_array_elements(coalesce(d->'turnos', '[]'::jsonb)) loop
      if t->>'turno' not in ('7h', '15h', '23h') then continue; end if;
      v_turnos := v_turnos + 1;
      insert into public.caixa_app_turnos (data, turno, fechado, fechado_em, fechado_por, fundo_inicial, numerario_esperado,
        numerario_contado, diferenca, envelope, fundo_segue, observacao, totais, importado_em)
      values (v_data, t->>'turno', coalesce((t->>'fechado')::boolean, false), nullif(t->>'fechadoEm', '')::timestamptz,
        nullif(t->>'fechadoPor', ''), public.caixa_app_num(t->'fundoInicial'), public.caixa_app_num(t->'numerarioEsperado'),
        public.caixa_app_num(t->'numerarioContado'), public.caixa_app_num(t->'diferenca'), public.caixa_app_num(t->'envelope'),
        public.caixa_app_num(t->'fundoSegue'), nullif(btrim(t->>'observacao'), ''), coalesce(t->'totais', '{}'::jsonb), now())
      on conflict (data, turno) do update set fechado = excluded.fechado, fechado_em = excluded.fechado_em,
        fechado_por = excluded.fechado_por, fundo_inicial = excluded.fundo_inicial, numerario_esperado = excluded.numerario_esperado,
        numerario_contado = excluded.numerario_contado, diferenca = excluded.diferenca, envelope = excluded.envelope,
        fundo_segue = excluded.fundo_segue, observacao = excluded.observacao, totais = excluded.totais, importado_em = now();

      -- Turno fechado → fecho da Caixa diária.
      if coalesce((t->>'fechado')::boolean, false) then
        select count(*) into n from jsonb_array_elements(coalesce(d->'documentos', '[]'::jsonb)) x
          where x->>'turno' = t->>'turno' and not coalesce((x->>'anulada')::boolean, false);
        v_closes := v_closes || jsonb_build_object('data', v_data, 'turno', t->>'turno',
          'dinheiro', coalesce(public.caixa_app_num(t->'totais'->'numerario'), 0),
          'cv', coalesce(public.caixa_app_num(t->'totais'->'cvVirtual'), 0),
          'mb', coalesce(public.caixa_app_num(t->'totais'->'multibanco'), 0) + coalesce(public.caixa_app_num(t->'totais'->'cartao'), 0),
          'city_mb', 0, 'registos', n);
      end if;
    end loop;

    -- Pendentes das plataformas (um por documento e forma de pagamento).
    v_chaves := array[]::text[];
    for doc in select * from jsonb_array_elements(coalesce(d->'documentos', '[]'::jsonb)) loop
      if coalesce(doc->>'numero', '') = '' or coalesce((doc->>'anulada')::boolean, false) then continue; end if;
      foreach m in array array['cvVirtual', 'expedia', 'airbnb'] loop
        v_valor := public.caixa_app_num(doc->'pagamentos'->m);
        if v_valor is null or v_valor = 0 then continue; end if;
        -- Notas de crédito vêm com valor negativo; os pagamentos podem vir positivos.
        if doc->>'tipo' = 'nota_credito' and v_valor > 0 then v_valor := -v_valor; end if;
        v_chaves := v_chaves || (doc->>'numero' || '|' || m);
        v_docs := v_docs + 1;
        insert into public.caixa_app_pendentes (data, numero, metodo, tipo, valor, cliente, reserva, quarto, turno, anulada)
        values (v_data, doc->>'numero', m, doc->>'tipo', v_valor, nullif(doc->>'cliente', ''), nullif(doc->>'reserva', ''),
                nullif(doc->>'quarto', ''), nullif(doc->>'turno', ''), false)
        on conflict (numero, metodo) do update set data = excluded.data, tipo = excluded.tipo, valor = excluded.valor,
          cliente = excluded.cliente, reserva = excluded.reserva, quarto = excluded.quarto, turno = excluded.turno, anulada = false;
      end loop;
    end loop;
    -- Documentos que deixaram de ter estes pagamentos (anulados na app): sai da lista se ainda
    -- não estava confirmado; se já estava, fica marcado como anulado.
    delete from public.caixa_app_pendentes p
      where p.data = v_data and p.confirmado_em is null and not ((p.numero || '|' || p.metodo) = any (v_chaves));
    update public.caixa_app_pendentes p set anulada = true
      where p.data = v_data and p.confirmado_em is not null and not ((p.numero || '|' || p.metodo) = any (v_chaves));
  end loop;

  -- Só os fechos novos ou que mudaram passam pela importação da Caixa diária (fica no histórico e pode ser anulada).
  for r in select * from jsonb_array_elements(v_closes) loop
    select * into cur from public.cash_closes where data = (r->>'data')::date and turno = r->>'turno';
    -- Dias antes de 06/11/2026: só preenche fechos que faltam (ou a zeros); nunca troca valores do Excel/legado.
    if found and (r->>'data')::date < date '2026-11-06' and cur.origem <> 'app'
       and (coalesce(cur.dinheiro, 0) <> 0 or coalesce(cur.cv, 0) <> 0 or coalesce(cur.mb, 0) <> 0 or coalesce(cur.city_mb, 0) <> 0) then
      continue;
    end if;
    if not found or cur.dinheiro is distinct from (r->>'dinheiro')::numeric or cur.cv is distinct from (r->>'cv')::numeric
       or cur.mb is distinct from (r->>'mb')::numeric or cur.city_mb is distinct from 0 then
      v_rows := v_rows || r;
    end if;
  end loop;
  if jsonb_array_length(v_rows) > 0 then
    v_import := public.import_cash_closes(v_rows, 'App de caixa da receção', 'app');
  end if;

  return jsonb_build_object('dias', v_dias, 'turnos', v_turnos, 'pendentes', v_docs, 'ignorados', v_ignorados,
                            'fechos', jsonb_array_length(v_rows), 'importacao', v_import);
end $$;
grant execute on function public.importar_caixas_app(jsonb, timestamptz) to authenticated;
