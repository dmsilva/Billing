import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, Empty, Panel, useToast } from '../components/ui'
import { euro, numberPt } from '../lib/money'
import { formatDate, monthLabel, todayIso } from '../lib/dates'
import { supabase } from '../supabase'
import { ACCEPTED, signedUrl, validateFile } from '../data/files'
import { apagarFicheiroTaxa, guardarFicheiroTaxa, lerTaxaTuristica } from '../data/taxaTuristica'
import { camposDoFormulario, colunasDocumentos, ESTADOS_TAXA, listaAvisos, mesAnterior, rotuloDaChave, TABELA_TAXA, valorAEntregar } from '../lib/taxaTuristica'

const VAZIO = { estado: 'por_entregar', submetida_em: '', pago_em: '', notas: '' }
const mostra = c => (c.valor == null ? '—' : c.dinheiro ? euro(c.valor) : numberPt(c.valor, Number.isInteger(c.valor) ? 0 : 2))
const celula = v => (v == null ? '' : typeof v === 'number' ? numberPt(v, Number.isInteger(v) ? 0 : 2) : typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v))

async function abrir(path, toast) {
  try { window.open(await signedUrl(path), '_blank', 'noopener') } catch (e) { toast(e.message, 'bad') }
}

export default function TaxaTuristica() {
  const toast = useToast()
  const [mes, setMes] = useState(() => mesAnterior(todayIso()))
  const [resposta, setResposta] = useState(null)
  const [erro, setErro] = useState(null)
  const [aCarregar, setACarregar] = useState(false)
  const [meses, setMeses] = useState(null)
  const [falta, setFalta] = useState(false)
  const [form, setForm] = useState(VAZIO)
  const [declaracao, setDeclaracao] = useState(null)
  const [comprovativo, setComprovativo] = useState(null)
  const [busy, setBusy] = useState(false)

  const carregarMeses = useCallback(async () => {
    const { data, error } = await supabase.from(TABELA_TAXA).select('*').order('mes', { ascending: false }).limit(240)
    if (error) { setFalta(true); setMeses([]); return }
    setFalta(false)
    setMeses(data)
  }, [])
  useEffect(() => { carregarMeses() }, [carregarMeses])

  const buscar = useCallback(async () => {
    if (!mes) return
    setACarregar(true)
    setErro(null)
    const r = await lerTaxaTuristica(mes)
    setACarregar(false)
    if (r.error) { setErro(r); setResposta(null) } else setResposta(r.dados)
  }, [mes])
  useEffect(() => { buscar() }, [buscar])

  const guardado = useMemo(() => (meses || []).find(m => m.mes === mes) || null, [meses, mes])
  useEffect(() => {
    setForm(guardado ? { estado: guardado.estado, submetida_em: guardado.submetida_em || '', pago_em: guardado.pago_em || '', notas: guardado.notas || '' } : VAZIO)
    setDeclaracao(null)
    setComprovativo(null)
  }, [guardado])

  // Mostra os valores da caixa; se ainda não chegaram, os que ficaram guardados com a declaração.
  const camposOrigem = resposta?.campos || guardado?.campos || null
  const campos = useMemo(() => camposDoFormulario(camposOrigem || {}), [camposOrigem])
  const avisos = useMemo(() => listaAvisos(resposta?.avisos), [resposta])
  const documentos = Array.isArray(resposta?.documentos) ? resposta.documentos : []
  const colunas = useMemo(() => colunasDocumentos(documentos), [documentos])
  const resumo = resposta?.resumo && typeof resposta.resumo === 'object' ? Object.entries(resposta.resumo).filter(([, v]) => v == null || typeof v !== 'object') : []
  const mudouDesdeGuardado = guardado && resposta?.campos && valorAEntregar(resposta.campos) !== (guardado.valor_a_entregar == null ? null : Number(guardado.valor_a_entregar))

  const set = alteracao => setForm(f => ({ ...f, ...alteracao }))
  function escolher(tipo, file) {
    if (!file) return
    const problema = validateFile(file)
    if (problema) return toast(problema, 'bad')
    if (tipo === 'declaracao') {
      setDeclaracao(file)
      if (!form.submetida_em) set({ submetida_em: todayIso() })
    } else {
      setComprovativo(file)
      set({ estado: 'pago', pago_em: form.pago_em || todayIso() })
    }
  }

  async function gravar(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const linha = {
        mes,
        estado: form.estado,
        submetida_em: form.submetida_em || null,
        pago_em: form.estado === 'pago' ? form.pago_em || todayIso() : null,
        notas: form.notas.trim() || null,
        updated_at: new Date().toISOString(),
      }
      // Os campos guardados são os da declaração: os que a caixa deu agora (ou os que já estavam).
      if (camposOrigem) {
        linha.campos = camposOrigem
        linha.valor_a_entregar = valorAEntregar(camposOrigem)
      }
      if (declaracao) {
        linha.declaracao_path = await guardarFicheiroTaxa(mes, 'declaracao', declaracao)
        linha.declaracao_nome = declaracao.name
      }
      if (comprovativo) {
        linha.comprovativo_path = await guardarFicheiroTaxa(mes, 'comprovativo', comprovativo)
        linha.comprovativo_nome = comprovativo.name
      }
      const { error } = await supabase.from(TABELA_TAXA).upsert(linha, { onConflict: 'mes' })
      if (error) throw error
      // Ficheiro substituído: apaga o anterior.
      if (declaracao && guardado?.declaracao_path) await apagarFicheiroTaxa(guardado.declaracao_path)
      if (comprovativo && guardado?.comprovativo_path) await apagarFicheiroTaxa(guardado.comprovativo_path)
      toast(`Taxa turística de ${monthLabel(mes)} guardada.`)
      carregarMeses()
    } catch (err) {
      toast(err.message || String(err), 'bad')
    } finally {
      setBusy(false)
    }
  }

  async function tirarFicheiro(tipo) {
    const path = guardado?.[`${tipo}_path`]
    if (!path) return
    const { error } = await supabase.from(TABELA_TAXA).update({ [`${tipo}_path`]: null, [`${tipo}_nome`]: null }).eq('mes', mes)
    if (error) return toast(error.message, 'bad')
    await apagarFicheiroTaxa(path)
    carregarMeses()
  }

  if (falta) {
    return <Panel title="Taxa turística"><div className="notice warn">Para usar esta página, executa uma vez o ficheiro supabase/23_taxa_turistica.sql no Supabase.</div></Panel>
  }

  return (
    <>
      <Panel title="Mês da declaração" hint="Os valores são calculados pela app de caixa a partir das faturas do InvoiceXpress.">
        <div className="actions" style={{ alignItems: 'center' }}>
          <input type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} aria-label="Mês" />
          <button className="secondary" onClick={buscar} disabled={aCarregar}>{aCarregar ? 'A ir buscar…' : 'Atualizar da caixa'}</button>
          {guardado && <Badge tone={guardado.estado === 'pago' ? 'ok' : 'pending'}>{ESTADOS_TAXA[guardado.estado]}</Badge>}
        </div>
        {erro && <div className={`notice ${erro.configurar ? 'warn' : 'bad'}`}>{erro.error}{guardado?.campos && Object.keys(guardado.campos).length ? ' Abaixo estão os valores guardados com a declaração.' : ''}</div>}
        {mudouDesdeGuardado && <div className="notice warn">O valor a entregar calculado agora ({euro(valorAEntregar(resposta.campos))}) é diferente do que ficou guardado ({euro(guardado.valor_a_entregar)}). Confirma se houve faturas alteradas depois da declaração.</div>}
      </Panel>

      <Panel title={`Declaração de ${monthLabel(mes)}`} hint="Pela ordem do formulário do Município de Lisboa. Copia cada valor para o campo com o mesmo número.">
        <div className="tablewrap"><table className="mini-table">
          <thead><tr><th style={{ width: '3em' }}>Nº</th><th>Campo</th><th className="money">Valor</th></tr></thead>
          <tbody>{aCarregar && !camposOrigem ? <Empty colSpan={3}>A carregar…</Empty> : campos.map(c => (
            <tr key={c.numero} className={c.numero === 14 ? 'total' : ''}>
              <td>{c.numero}</td>
              <td>{c.numero === 14 ? <strong>{c.rotulo}</strong> : c.rotulo}</td>
              <td className="money">{c.numero === 14 ? <strong>{mostra(c)}</strong> : mostra(c)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Panel>

      {(avisos.length > 0 || resumo.length > 0) && (
        <Panel title="Avisos e resumo" hint="Rascunhos e documentos anulados com taxa não entram nas contas: confirma-os no InvoiceXpress antes de submeter.">
          {avisos.length > 0 ? (
            <div className="notice warn"><ul style={{ margin: 0, paddingLeft: '1.2em' }}>{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
          ) : resposta && <div className="notice">Sem avisos para este mês.</div>}
          {resumo.length > 0 && (
            <div className="tablewrap"><table className="mini-table">
              <tbody>{resumo.map(([k, v]) => <tr key={k}><td>{rotuloDaChave(k)}</td><td className="money">{celula(v)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>
      )}

      {documentos.length > 0 && (
        <Panel title={`Faturas usadas (${documentos.length})`} hint="Documentos do InvoiceXpress que a caixa usou para as contas.">
          <details>
            <summary>Ver as faturas</summary>
            <div className="tablewrap"><table className="mini-table">
              <thead><tr>{colunas.map(k => <th key={k}>{rotuloDaChave(k)}</th>)}</tr></thead>
              <tbody>{documentos.map((d, i) => <tr key={i}>{colunas.map(k => <td key={k}>{celula(d?.[k])}</td>)}</tr>)}</tbody>
            </table></div>
          </details>
        </Panel>
      )}

      <Panel title="Declaração submetida e pagamento" hint="Guarda o PDF da declaração entregue no portal do Município e o comprovativo do pagamento.">
        <form onSubmit={gravar}>
          <div className="form-grid">
            <label>Estado
              <select value={form.estado} onChange={e => set({ estado: e.target.value })}>
                {Object.entries(ESTADOS_TAXA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Declaração submetida em
              <input type="date" value={form.submetida_em} onChange={e => set({ submetida_em: e.target.value })} />
            </label>
            {form.estado === 'pago' && (
              <label>Pago em
                <input type="date" value={form.pago_em} onChange={e => set({ pago_em: e.target.value })} />
              </label>
            )}
            <label>Declaração (PDF ou foto)
              {guardado?.declaracao_path && !declaracao && (
                <small><button type="button" className="link-btn" onClick={() => abrir(guardado.declaracao_path, toast)}>{guardado.declaracao_nome || 'Abrir'}</button>{' · '}
                  <button type="button" className="link-btn" onClick={() => tirarFicheiro('declaracao')}>Tirar</button></small>
              )}
              <input type="file" accept={ACCEPTED} onChange={e => escolher('declaracao', e.target.files?.[0])} />
            </label>
            <label>Comprovativo de pagamento
              {guardado?.comprovativo_path && !comprovativo && (
                <small><button type="button" className="link-btn" onClick={() => abrir(guardado.comprovativo_path, toast)}>{guardado.comprovativo_nome || 'Abrir'}</button>{' · '}
                  <button type="button" className="link-btn" onClick={() => tirarFicheiro('comprovativo')}>Tirar</button></small>
              )}
              <input type="file" accept={ACCEPTED} onChange={e => escolher('comprovativo', e.target.files?.[0])} />
            </label>
            <label className="span2">Notas
              <input value={form.notas} onChange={e => set({ notas: e.target.value })} placeholder="Ex.: referência de pagamento" />
            </label>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy}>{busy ? 'A guardar…' : `Guardar ${monthLabel(mes)}`}</button>
          </div>
        </form>
      </Panel>

      <Panel title="Meses guardados" hint="Clica num mês para o abrir.">
        <div className="tablewrap"><table className="mini-table">
          <thead><tr><th>Mês</th><th>Estado</th><th className="money">Valor a entregar</th><th>Submetida</th><th>Paga</th><th>Ficheiros</th></tr></thead>
          <tbody>{meses === null ? <Empty colSpan={6}>A carregar…</Empty> : meses.length ? meses.map(m => (
            <tr key={m.mes} className="clickable" onClick={() => setMes(m.mes)}>
              <td><strong>{monthLabel(m.mes)}</strong></td>
              <td><Badge tone={m.estado === 'pago' ? 'ok' : 'pending'}>{ESTADOS_TAXA[m.estado]}</Badge></td>
              <td className="money">{m.valor_a_entregar == null ? '—' : euro(m.valor_a_entregar)}</td>
              <td>{m.submetida_em ? formatDate(m.submetida_em) : ''}</td>
              <td>{m.pago_em ? formatDate(m.pago_em) : ''}</td>
              <td onClick={e => e.stopPropagation()}>
                {m.declaracao_path && <button className="link-btn" onClick={() => abrir(m.declaracao_path, toast)}>Declaração</button>}{' '}
                {m.comprovativo_path && <button className="link-btn" onClick={() => abrir(m.comprovativo_path, toast)}>Comprovativo</button>}
              </td>
            </tr>
          )) : <Empty colSpan={6}>Ainda não há meses guardados.</Empty>}</tbody>
        </table></div>
      </Panel>
    </>
  )
}
