import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useData } from '../data/DataProvider'
import { supabase } from '../supabase'
import { ACCEPTED, uploadInvoiceFile, validateFile } from '../data/files'
import { readInvoiceFiles, saveReadLines } from '../data/invoiceReading'
import { scanInvoiceQr } from '../data/qrScan'
import { EMPRESA_NIFS, buildDraft, clienteEmpresa, draftToInvoice, findInvoiceDuplicates, sameInvoice } from '../lib/invoiceDrop'
import { NUMERARIO_SEM_EXTRATO, supplierKey } from '../lib/autoInvoices'
import { fileType } from '../lib/invoiceReading'
import { formatDate, todayIso } from '../lib/dates'
import { euro, parseMoney } from '../lib/money'
import { Modal, useToast } from './ui'

const INVOICE_SELECT = '*, invoice_files(id, nome_ficheiro, mime, storage_path, tamanho, created_at)'
export const OPEN_EVENT = 'fatura-chalet:arrastar-faturas'
export const EMAIL_SAVED_EVENT = 'fatura-chalet:email-fatura-gravada'
const FONTE = { qr: 'QR', ia: 'lido', historico: 'já conhecido', regra: 'regra' }
const FONTE_TITLE = { qr: 'Tirado do código QR da fatura (o mais fiável)', ia: 'Lido da imagem pela leitura automática: confirma', historico: 'Nome usado nas faturas anteriores com o mesmo NIF', regra: 'Definido para este fornecedor em Editar categorias' }

// Abre a janela de revisão com ficheiros escolhidos noutro sítio (ex.: botão na página Faturas).
export const openDroppedInvoices = files => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: [...files] }))


const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')

// Arrastar faturas (PDF ou foto) para qualquer página: lê o QR AT e a fatura, mostra os campos
// para rever e grava como "Por pagar" e "Por validar". Nada é gravado sem carregar em Gravar.
export default function ArrastarFaturas({ dropAnywhere = true }) {
  const { user } = useAuth()
  const { invoices, properties, regras_fornecedor, upsertLocal } = useData()
  const toast = useToast()
  const [items, setItems] = useState([])
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const seq = useRef(0)
  const ctx = useRef({})
  ctx.current = { invoices, rules: regras_fornecedor, properties: properties.filter(p => p.ativo !== false) }

  const patch = (key, p) => setItems(list => list.map(it => (it.key === key ? { ...it, ...(typeof p === 'function' ? p(it) : p) } : it)))

  const process = useCallback(async item => {
    const [qr, read] = await Promise.all([scanInvoiceQr(item.file), readInvoiceFiles([item.file])])
    const draft = buildDraft({ qr, leitura: read.leitura || null, invoices: ctx.current.invoices, properties: ctx.current.properties, rules: ctx.current.rules, today: todayIso() })
    const em = item.file.emailFatura
    if (em) {
      draft.emailDe = em.remetente || 'email'
      // Escolhido na página Faturas do email (ex.: débito direto na CGD para gás, luz e telefone).
      // A regra do fornecedor (ex.: Grão de Trigo por pagar) ganha à escolha geral da página.
      if (em.pagamento && !draft.regraPagamento) {
        draft.pagamento = em.pagamento === 'CGD-cartao' ? 'CGD' : em.pagamento
        // Pingo Doce paga-se com cartão (ou em numerário), nunca por débito direto.
        draft.debitoDireto = em.pagamento === 'CGD' && !NUMERARIO_SEM_EXTRATO.test(supplierKey(draft.fornecedor))
      }
      // Só interessam as faturas passadas à empresa (o Daniel também recebe faturas pessoais).
      draft.clienteEmpresa = clienteEmpresa(draft)
      if (draft.clienteEmpresa === 'nao') draft.avisos.unshift(`Esta fatura não tem o NIF da empresa (${EMPRESA_NIFS[0]})${draft.nifCliente ? `: o cliente é o NIF ${draft.nifCliente}` : ': é de consumidor final'}. Não é despesa da empresa.`)
      if (draft.clienteEmpresa === '?') draft.avisos.push(`Não consegui confirmar se a fatura tem o NIF da empresa (${EMPRESA_NIFS[0]}). Confirma no ficheiro.`)
    }
    if (read.error && !qr) draft.avisos.unshift(read.error.replace(' Preenche os campos à mão.', ''))
    patch(item.key, { status: 'pronto', draft, linhas: read.leitura?.linhas || [] })
  }, [])

  const add = useCallback(list => {
    const arr = [...list]
    const bad = arr.map(validateFile).filter(Boolean)
    if (bad.length) toast(bad.join(' '), 'bad')
    const ok = arr.filter(f => !validateFile(f)).map(file => ({
      key: ++seq.current, file, status: 'a ler',
      url: URL.createObjectURL(file),
      isImage: fileType(file).startsWith('image/') && !/heic|heif/.test(fileType(file)),
    }))
    if (!ok.length) return
    setItems(cur => [...cur, ...ok])
    // Duas de cada vez, para não esgotar o limite de pedidos da leitura automática.
    const queue = [...ok]
    const worker = async () => { for (let it = queue.shift(); it; it = queue.shift()) await process(it) }
    worker(); worker()
  }, [process, toast])

  useEffect(() => {
    const onOpen = e => add(e.detail || [])
    const enter = e => { if (!hasFiles(e)) return; e.preventDefault(); depth.current++; setDragging(true) }
    const over = e => { if (hasFiles(e)) e.preventDefault() }
    const leave = e => { if (!hasFiles(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false) }
    const drop = e => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth.current = 0
      setDragging(false)
      add(e.dataTransfer.files)
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    if (!dropAnywhere) return () => window.removeEventListener(OPEN_EVENT, onOpen)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [add, dropAnywhere])

  // Repetidas: contra as faturas gravadas e contra as outras deste lote que ainda não foram gravadas.
  const dupsByKey = useMemo(() => {
    const out = {}
    for (const it of items) {
      if (it.status !== 'pronto') continue
      const others = items.filter(o => o.key < it.key && o.status === 'pronto').map(o => ({
        id: `lote-${o.key}`, lote: o.file.name, fornecedor: o.draft.fornecedor, documento: o.draft.documento, data: o.draft.data,
        valor: parseMoney(o.draft.valor),
        observacoes: [o.draft.nif && `NIF do fornecedor: ${o.draft.nif}`, o.draft.atcud && `ATCUD: ${o.draft.atcud}`].filter(Boolean).join('\n'),
      }))
      out[it.key] = findInvoiceDuplicates(it.draft, [...invoices, ...others])
    }
    return out
  }, [items, invoices])

  async function save(it) {
    const { row, error } = draftToInvoice(it.draft, { userId: user.id })
    if (error) return patch(it.key, { error })
    patch(it.key, { status: 'a gravar', error: null })
    const { data: inv, error: insErr } = await supabase.from('invoices').insert(row).select('id').single()
    if (insErr) return patch(it.key, { status: 'pronto', error: `Não foi possível gravar: ${insErr.message}` })
    // Artigos lidos (manteiga, leite…): se falhar, a fatura fica por ler em Produtos.
    try { await saveReadLines({ id: inv.id, fornecedor: row.fornecedor, data: row.data }, it.linhas) } catch { /* fica por ler */ }
    // Veio da fila "Faturas do email": fica marcada como tratada e ligada à fatura.
    if (it.file.emailFatura) {
      await supabase.from('email_faturas').update({ estado: 'gravada', invoice_id: inv.id, tratado_em: new Date().toISOString(), tratado_por: user.id }).eq('id', it.file.emailFatura.id)
      window.dispatchEvent(new CustomEvent(EMAIL_SAVED_EVENT, { detail: it.file.emailFatura.id }))
    }
    let fileErr = null
    try { await uploadInvoiceFile({ file: it.file, invoiceId: inv.id, userId: user.id }) } catch (err) { fileErr = err.message }
    const { data: full } = await supabase.from('invoices').select(INVOICE_SELECT).eq('id', inv.id).single()
    if (full) upsertLocal('invoices', full)
    patch(it.key, { status: 'gravada', invoiceId: inv.id, error: fileErr ? `A fatura ficou gravada, mas o ficheiro não foi anexado (${fileErr}). Junta-o na fatura.` : null })
  }

  // Fatura que já estava registada (ex.: foto tirada pela receção): junta-lhe o ficheiro do email,
  // que é melhor, e lê os produtos a partir dele. Não cria uma fatura nova.
  async function juntar(it, target) {
    patch(it.key, { status: 'a gravar', error: null })
    try { await uploadInvoiceFile({ file: it.file, invoiceId: target.id, userId: user.id }) } catch (err) {
      return patch(it.key, { status: 'pronto', error: `Não foi possível juntar o ficheiro: ${err.message}` })
    }
    const now = new Date().toISOString()
    const upd = {}
    if (it.linhas.length) {
      // Os produtos lidos do ficheiro do email substituem os lidos da foto (os escritos à mão ficam).
      const del = await supabase.from('invoice_lines').delete().eq('invoice_id', target.id).eq('lido_auto', true)
      if (!del.error) {
        try { await saveReadLines({ id: target.id, fornecedor: target.fornecedor, data: target.data }, it.linhas); upd.artigos_lidos_em = now } catch { /* fica por ler em Produtos */ }
      }
    }
    // NIF e ATCUD que faltem na fatura, para a reconhecer da próxima vez.
    const obs = String(target.observacoes || '')
    const extra = [
      it.draft.nif && !obs.includes(it.draft.nif) && `NIF do fornecedor: ${it.draft.nif}`,
      it.draft.atcud && !obs.includes(it.draft.atcud) && `ATCUD: ${it.draft.atcud}`,
      `Ficheiro do email junto${it.draft.emailDe ? ` (${it.draft.emailDe})` : ''}.`,
    ].filter(Boolean)
    upd.observacoes = [obs.trim(), ...extra].filter(Boolean).join('\n')
    await supabase.from('invoices').update(upd).eq('id', target.id)
    if (it.file.emailFatura) {
      await supabase.from('email_faturas').update({ estado: 'gravada', invoice_id: target.id, tratado_em: now, tratado_por: user.id }).eq('id', it.file.emailFatura.id)
      window.dispatchEvent(new CustomEvent(EMAIL_SAVED_EVENT, { detail: it.file.emailFatura.id }))
    }
    const { data: full } = await supabase.from('invoices').select(INVOICE_SELECT).eq('id', target.id).single()
    if (full) upsertLocal('invoices', full)
    patch(it.key, { status: 'junta', invoiceId: target.id })
  }

  // Fatura do email que não é da empresa: sai da fila (fica em Ignoradas).
  async function ignorar(it) {
    if (it.file.emailFatura) {
      await supabase.from('email_faturas').update({ estado: 'ignorada', tratado_em: new Date().toISOString(), tratado_por: user.id }).eq('id', it.file.emailFatura.id)
      window.dispatchEvent(new CustomEvent(EMAIL_SAVED_EVENT, { detail: it.file.emailFatura.id }))
    }
    patch(it.key, { status: 'ignorada' })
  }

  // Faturas do email marcadas para gravar sozinhas: assim que estão lidas, completas e sem aviso
  // de repetida, gravam-se; as outras ficam na janela para rever.
  // Sem o NIF da empresa vão para Ignoradas; as que já estavam registadas recebem o ficheiro do email.
  const actions = useRef({})
  actions.current = { save, juntar, ignorar }
  useEffect(() => {
    for (const it of items) {
      if (it.status !== 'pronto' || it.autoTried || !it.file.emailFatura?.gravarSozinha) continue
      const d = it.draft
      const dups = dupsByKey[it.key] || []
      patch(it.key, { autoTried: true })
      if (d.clienteEmpresa === 'nao') { actions.current.ignorar(it); continue }
      if (d.clienteEmpresa === '?') continue
      const target = sameInvoice(dups)
      if (target) { actions.current.juntar(it, target); continue }
      const complete = d.data && d.fornecedor.trim() && d.valor && d.pagamento && !dups.length
      if (complete) actions.current.save(it)
    }
  }, [items, dupsByKey])

  const ready = items.filter(it => it.status === 'pronto')
  // Gravar de uma vez só as completas e sem aviso de repetida; as outras gravam-se uma a uma.
  const safe = ready.filter(it => !(dupsByKey[it.key] || []).length && it.draft.data && it.draft.fornecedor.trim() && it.draft.valor && it.draft.pagamento)
  const pending = items.filter(it => it.status === 'a ler' || it.status === 'a gravar').length
  const done = items.filter(it => ['gravada', 'junta', 'ignorada'].includes(it.status)).length

  function close() {
    if (pending) return toast('Espera que termine a leitura ou a gravação.', 'bad')
    if (ready.length && !window.confirm(`Há ${ready.length} fatura(s) por gravar. Fechar e descartar?`)) return
    items.forEach(it => URL.revokeObjectURL(it.url))
    setItems([])
  }
  async function saveAll() { for (const it of safe) await save(it) }
  // Mesmo pagamento para todas as que estão por gravar (pedido do Daniel, 2026-12-10: em vez de escolher uma a uma).
  function payAll(pagamento) {
    if (!pagamento) return
    setItems(list => list.map(it => it.status !== 'pronto' ? it
      : { ...it, draft: { ...it.draft, pagamento, fonte: { ...it.draft.fonte, pagamento: 'manual' } } }))
  }

  return (
    <>
      {dragging && <div className="drop-overlay"><div>📥 Larga aqui as faturas (PDF ou foto)<small>A aplicação lê cada uma e mostra os dados para confirmares antes de gravar.</small></div></div>}
      {items.length > 0 && (
        <Modal wide title={`Faturas arrastadas (${items.length})`} onClose={close}>
          <div className="small">As faturas ficam <strong>Por pagar</strong> e <strong>Por validar</strong>; as faturas-recibo e talões ficam já pagas e só tens de dizer como. Confirma os campos e carrega em Gravar. Os valores com <span className="src qr">QR</span> vêm do código QR da fatura; os com <span className="src ia">lido</span> foram lidos da imagem e convém confirmar.</div>
          {items.map(it => (
            <DropCard key={it.key} it={it} dups={dupsByKey[it.key] || []} properties={ctx.current.properties}
              onChange={p => patch(it.key, o => ({ draft: { ...o.draft, ...p, fonte: { ...o.draft.fonte, ...Object.fromEntries(Object.keys(p).map(k => [k, 'manual'])) } } }))}
              onSave={() => save(it)}
              onJoin={target => juntar(it, target)}
              onIgnore={() => ignorar(it)}
              onDiscard={() => { URL.revokeObjectURL(it.url); setItems(list => list.filter(o => o.key !== it.key)) }} />
          ))}
          <div className="drop-foot">
            <span className="small">{pending ? `A tratar ${pending} ficheiro(s)…` : `${done} tratada(s) · ${ready.length} por gravar`}</span>
            {ready.length > 1 && (
              <label className="drop-payall">Pagamento para todas
                <select value="" onChange={e => payAll(e.target.value)}>
                  <option value="">Escolher…</option>
                  <option value="Numerário">💶 Numerário</option><option value="CGD">🏦 Cartão / transferência (CGD)</option><option value="Airbnb">🏠 Airbnb</option><option value="Por pagar">🕓 Ainda por pagar</option>
                </select>
              </label>
            )}
            <label className="drop-more secondary">+ Juntar mais<input type="file" accept={ACCEPTED} multiple onChange={e => { add(e.target.files); e.target.value = '' }} /></label>
            <button type="button" className="primary" disabled={!safe.length} onClick={saveAll} title="Grava as que têm fornecedor, data e valor e não parecem repetidas">Gravar as {safe.length} completas</button>
            <button type="button" className="secondary" onClick={close} disabled={!!pending}>Fechar</button>
          </div>
        </Modal>
      )}
    </>
  )
}

function DropCard({ it, dups, properties, onChange, onSave, onDiscard, onJoin, onIgnore }) {
  const d = it.draft
  const tag = k => d?.fonte?.[k] && FONTE[d.fonte[k]] ? <span className={`src ${d.fonte[k]}`} title={FONTE_TITLE[d.fonte[k]]}>{FONTE[d.fonte[k]]}</span> : null
  const field = (k, label, props = {}) => (
    <label><span className="lbl">{label} {tag(k)}</span><input value={d[k]} disabled={it.status !== 'pronto'} onChange={e => onChange({ [k]: e.target.value })} {...props} /></label>
  )
  const sure = dups.some(x => x.certeza === 'certo')
  return (
    <div className={`drop-card ${it.status}`}>
      <a className="drop-thumb" href={it.url} target="_blank" rel="noreferrer" title="Abrir o ficheiro">
        {it.isImage ? <img src={it.url} alt="" /> : <span>{fileType(it.file) === 'application/pdf' ? 'PDF' : '📄'}</span>}
        <small>{it.file.name}</small>
      </a>
      <div className="drop-fields">
        {it.status === 'a ler' && <div className="reading busy">A ler a fatura…</div>}
        {d && <>
          {d.tipo && <div className="small"><strong>{d.tipo}</strong>{d.atcud ? ` · ATCUD ${d.atcud}` : ''}</div>}
          <div className="form-grid drop-grid">
            {field('fornecedor', 'Fornecedor', { placeholder: 'Ex.: Pingo Doce' })}
            {field('nif', 'NIF do fornecedor', { inputMode: 'numeric', maxLength: 9 })}
            {field('data', 'Data', { type: 'date' })}
            {field('documento', 'Nº do documento')}
            {field('valor', 'Valor total', { inputMode: 'decimal', placeholder: '0,00' })}
            {field('iva', 'IVA', { inputMode: 'decimal', placeholder: '0,00' })}
            <label>Imóvel<select value={d.imovel_id} disabled={it.status !== 'pronto'} onChange={e => onChange({ imovel_id: e.target.value })}>
              <option value="">Sem imóvel</option>{properties.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select></label>
            <label className={d.pagaNoAto && !d.pagamento ? 'ask' : ''}><span className="lbl">{d.pagaNoAto ? 'Já paga · como?' : 'Pagamento'} {tag('pagamento')}</span><select value={d.pagamento} disabled={it.status !== 'pronto'} onChange={e => onChange({ pagamento: e.target.value })}>
              {!d.pagamento && <option value="">Escolhe como foi paga…</option>}
              <option value="Numerário">💶 Numerário</option><option value="CGD">🏦 Cartão / transferência (CGD)</option><option value="Airbnb">🏠 Airbnb</option><option value="Por pagar">🕓 Ainda por pagar</option>
            </select></label>
          </div>
          <label className="drop-desc"><span className="lbl">O que foi comprado {tag('descricao')}</span><input value={d.descricao} disabled={it.status !== 'pronto'} onChange={e => onChange({ descricao: e.target.value })} /></label>
          {d.pagaNoAto && !d.pagamento && it.status === 'pronto' && <div className="reading ask">É {d.tipo ? d.tipo.toLowerCase() : 'um documento já pago'}: fica como paga. Escolhe se foi em numerário ou por cartão/transferência (CGD).</div>}
          {d.avisos.map((a, i) => <div key={i} className="reading bad">{a}</div>)}
          {dups.length > 0 && it.status === 'pronto' && (
            <div className={`reading ${sure ? 'dup' : 'bad'}`}>
              {sure ? '⚠ Esta fatura já parece estar registada:' : 'Pode já estar registada:'}
              <ul>{dups.slice(0, 3).map(({ invoice: inv }) => (
                <li key={inv.id}>{inv.lote ? <>Neste lote: {inv.lote}</> : <>
                  <Link to={`/faturas/${inv.id}`} target="_blank">{inv.fornecedor || 'Sem fornecedor'} · {inv.documento || 'sem nº'} · {formatDate(inv.data)} · {inv.valor == null ? 'sem valor' : euro(inv.valor)} · {inv.pagamento}</Link>
                  {' '}<button type="button" className="link-btn" onClick={() => onJoin(inv)} title="Não cria uma fatura nova: junta este ficheiro à fatura já registada e lê os produtos a partir dele">Juntar o ficheiro a esta</button>
                </>}</li>
              ))}</ul>
            </div>
          )}
        </>}
        {it.error && <div className="err">{it.error}</div>}
        <div className="drop-actions">
          {it.status === 'junta' ? <span className="ok">✓ Já estava registada: ficheiro junto à fatura · <Link to={`/faturas/${it.invoiceId}`}>abrir</Link></span>
            : it.status === 'ignorada' ? <span className="muted">Não é da empresa: foi para Ignoradas.</span>
            : it.status === 'gravada'
            ? <span className="ok">✓ Gravada {d.pagamento === 'Por pagar' ? 'como por pagar' : d.pagamento === 'CGD' ? 'como paga por CGD' : d.pagamento === 'Airbnb' ? 'como paga pela Airbnb' : 'como paga em numerário'} · <Link to={`/faturas/${it.invoiceId}`}>abrir</Link></span>
            : <>
              <button type="button" className="primary" disabled={it.status !== 'pronto'} onClick={onSave}>{it.status === 'a gravar' ? 'A gravar…' : dups.length ? 'Gravar mesmo assim' : 'Gravar'}</button>
              <button type="button" className="secondary" disabled={it.status === 'a gravar'} onClick={onDiscard}>{dups.length ? 'Descartar (é repetida)' : 'Descartar'}</button>
              {it.file.emailFatura && <button type="button" className="secondary" disabled={it.status === 'a gravar'} onClick={onIgnore} title="Tira da fila do email (fica em Ignoradas)">Ignorar{d?.clienteEmpresa === 'nao' ? ' (não é da empresa)' : ''}</button>}
            </>}
        </div>
      </div>
    </div>
  )
}
