// Trata sozinha a fila "Faturas do email" (chamada de 15 em 15 minutos por tratar-email.mjs).
// Função "background" do Netlify: pode correr até 15 minutos, porque cada leitura demora uns segundos.
// Usa a SUPABASE_SERVICE_ROLE_KEY (só no servidor) porque não há ninguém com sessão iniciada.
import { createHash } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { contentBlocks, lerComClaude } from './ler-fatura.mjs'
import { draftToInvoice } from '../../src/lib/invoiceDrop.js'
import { linesToRows } from '../../src/lib/invoiceReading.js'
import { LIMITE_POR_VEZ, decidir, elegivel, observacoesJuntar, prepararRascunho } from '../../src/lib/tratarEmail.js'

const BUCKET = 'faturas'
const INVOICE_COLS = 'id, fornecedor, documento, data, valor, observacoes, estado, imovel_id, categoria_id, origem'
const MAX_PDF_B64 = 4_700_000 // ~3,5 MB, como no navegador

// Senha entre as duas funções, tirada da chave do servidor (não é preciso configurar nada novo).
export const tokenInterno = key => createHash('sha256').update(`tratar-email:${key || ''}`).digest('hex')

async function todas(admin, tabela, cols) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from(tabela).select(cols).order('id').range(from, from + 999)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < 1000) return out
  }
}

const safeName = name => String(name || 'fatura').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').slice(-80) || 'fatura'

async function anexar(admin, { row, invoiceId, userId }) {
  const bytes = Buffer.from(row.conteudo_b64, 'base64')
  const path = `${userId}/${invoiceId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName(row.nome_ficheiro)}`
  const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: row.mime || 'application/pdf', upsert: false })
  if (error) throw error
  const { error: e2 } = await admin.from('invoice_files').insert({ invoice_id: invoiceId, storage_path: path, nome_ficheiro: row.nome_ficheiro, mime: row.mime, tamanho: bytes.length, uploaded_by: userId })
  if (e2) throw e2
}

// Separado do handler para poder ser testado com clientes simulados. Devolve um resumo.
export async function tratarFila({ admin, ler, today, now = new Date().toISOString(), limite = LIMITE_POR_VEZ }) {
  const { data: fila, error } = await admin.from('email_faturas')
    .select('id, nome_ficheiro, mime, tamanho, remetente, assunto, estado, auto_tentado_em')
    .eq('estado', 'pendente').is('auto_tentado_em', null).order('recebido_em').limit(200)
  if (error) return { erro: `Fila: ${error.message}` }
  const escolhidas = (fila || []).filter(elegivel).slice(0, limite)
  if (!escolhidas.length) return { tratadas: 0 }

  const { data: admins } = await admin.from('profiles').select('id').eq('role', 'admin').limit(1)
  const userId = admins?.[0]?.id || null
  const invoices = await todas(admin, 'invoices', INVOICE_COLS)
  const properties = (await admin.from('properties').select('*')).data?.filter(p => p.ativo !== false) || []
  const rules = (await admin.from('regras_fornecedor').select('*')).data || []
  const resumo = { tratadas: 0, gravadas: 0, juntas: 0, ignoradas: 0, rever: 0 }

  for (const meta of escolhidas) {
    const marcar = patch => admin.from('email_faturas').update({ auto_tentado_em: now, ...patch }).eq('id', meta.id)
    const { data: row } = await admin.from('email_faturas').select('id, nome_ficheiro, mime, conteudo_b64, remetente, assunto').eq('id', meta.id).single()
    if (!row) continue
    resumo.tratadas++
    const tipo = /\.pdf$/i.test(row.nome_ficheiro) ? 'application/pdf' : row.mime
    if (tipo === 'application/pdf' && row.conteudo_b64.length > MAX_PDF_B64) { resumo.rever++; await marcar({ auto_nota: 'Ficheiro grande demais para ler sozinho.' }); continue }
    const { blocks, error: bErr } = contentBlocks([{ media_type: tipo, data: row.conteudo_b64 }])
    if (bErr) { resumo.rever++; await marcar({ auto_nota: bErr }); continue }
    const lido = await ler(blocks)
    if (lido.error) {
      // Sem saldo ou serviço em baixo: não marca, tenta outra vez daqui a 15 minutos.
      if (lido.status === 502) return { ...resumo, erro: lido.error }
      resumo.rever++; await marcar({ auto_nota: lido.error }); continue
    }
    const draft = prepararRascunho({ row, leitura: lido.leitura, invoices, properties, rules, today })
    const d = decidir(draft, invoices)
    try {
      if (d.acao === 'ignorar') {
        await marcar({ estado: 'ignorada', tratado_em: now, auto_nota: d.motivo }); resumo.ignoradas++
      } else if (d.acao === 'juntar') {
        await anexar(admin, { row, invoiceId: d.alvo.id, userId })
        const upd = { observacoes: observacoesJuntar(d.alvo, draft) }
        const linhas = linesToRows(lido.leitura?.linhas, d.alvo)
        if (linhas.length) {
          const del = await admin.from('invoice_lines').delete().eq('invoice_id', d.alvo.id).eq('lido_auto', true)
          if (!del.error && !(await admin.from('invoice_lines').insert(linhas)).error) upd.artigos_lidos_em = now
        }
        await admin.from('invoices').update(upd).eq('id', d.alvo.id)
        d.alvo.observacoes = upd.observacoes
        await marcar({ estado: 'gravada', invoice_id: d.alvo.id, tratado_em: now, auto_nota: d.motivo }); resumo.juntas++
      } else if (d.acao === 'gravar') {
        const { row: inv, error: dErr } = draftToInvoice(draft, { userId, now })
        if (dErr) { resumo.rever++; await marcar({ auto_nota: dErr }); continue }
        const { data: novo, error: iErr } = await admin.from('invoices').insert(inv).select(INVOICE_COLS).single()
        if (iErr) { resumo.rever++; await marcar({ auto_nota: `Não gravou: ${iErr.message}` }); continue }
        invoices.push(novo)
        const linhas = linesToRows(lido.leitura?.linhas, novo)
        if (linhas.length && !(await admin.from('invoice_lines').insert(linhas)).error) await admin.from('invoices').update({ artigos_lidos_em: now }).eq('id', novo.id)
        let nota = d.motivo
        try { await anexar(admin, { row, invoiceId: novo.id, userId }) } catch (e) { nota = `Gravada, mas o PDF não ficou anexado (${e.message}).` }
        await marcar({ estado: 'gravada', invoice_id: novo.id, tratado_em: now, auto_nota: nota }); resumo.gravadas++
      } else {
        await marcar({ auto_nota: d.motivo }); resumo.rever++
      }
    } catch (e) {
      console.error('tratar-email', row.id, e?.message)
      resumo.rever++
      await marcar({ auto_nota: `Erro: ${String(e?.message || e).slice(0, 200)}` })
    }
  }
  return resumo
}

export default async req => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || !process.env.ANTHROPIC_API_KEY) { console.error('tratar-email: falta configuração'); return }
  if (req.headers.get('x-tratar-email') !== tokenInterno(key)) return new Response('Sem permissão', { status: 403 })
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const anthropic = new Anthropic()
  const model = process.env.ANTHROPIC_MODEL || undefined
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' })
  const resumo = await tratarFila({ admin, today, ler: blocks => lerComClaude({ supabase: admin, anthropic, blocks, model }) })
  console.log('tratar-email', JSON.stringify(resumo))
}
