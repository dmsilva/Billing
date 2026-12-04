import { describe, expect, it } from 'vitest'
import { decidir, elegivel, prepararRascunho } from '../src/lib/tratarEmail.js'
import { tratarFila, tokenInterno } from '../netlify/functions/tratar-email-background.mjs'

// Supabase em memória, só com o que a função usa.
function fakeDb(tables) {
  const db = { tables, uploads: [] }
  const ids = {}
  const nextId = t => (ids[t] = (ids[t] ?? Math.max(0, ...(tables[t] || []).map(r => r.id || 0))) + 1)
  function query(t) {
    const st = { op: 'select', filters: [], limit: null }
    const rows = () => (tables[t] ||= [])
    const match = r => st.filters.every(f => f(r))
    const run = () => {
      if (st.op === 'insert') {
        const added = st.payload.map(p => ({ id: nextId(t), ...p }))
        rows().push(...added)
        return { data: st.single ? added[0] : added, error: null }
      }
      if (st.op === 'update') { rows().filter(match).forEach(r => Object.assign(r, st.payload)); return { data: null, error: null } }
      if (st.op === 'delete') { tables[t] = rows().filter(r => !match(r)); return { data: null, error: null } }
      let out = rows().filter(match)
      if (st.range) out = out.slice(st.range[0], st.range[1] + 1)
      if (st.limit != null) out = out.slice(0, st.limit)
      return { data: st.single ? out[0] ?? null : out.map(r => ({ ...r })), error: null }
    }
    const q = {
      select() { return q }, order() { return q },
      eq(c, v) { st.filters.push(r => r[c] === v); return q },
      is(c, v) { st.filters.push(r => (r[c] ?? null) === v); return q },
      limit(n) { st.limit = n; return q }, range(a, b) { st.range = [a, b]; return q },
      single() { st.single = true; return q },
      insert(p) { st.op = 'insert'; st.payload = Array.isArray(p) ? p : [p]; st.single = !Array.isArray(p); return q },
      update(p) { st.op = 'update'; st.payload = p; return q },
      delete() { st.op = 'delete'; return q },
      then(res, rej) { return Promise.resolve(run()).then(res, rej) },
    }
    return q
  }
  db.from = query
  db.rpc = async () => ({ data: [], error: null })
  db.storage = { from: () => ({ upload: async (path) => { db.uploads.push(path); return { error: null } } }) }
  return db
}

const leitura = o => ({ fornecedor: 'CUR Gás Natural', nif: '503222222', data: '2026-11-20', documento: 'FT 2026/55', valor_total: 61.2, iva: 3.4, nif_cliente: '513102914', tipo_documento: 'fatura', linhas: [], ...o })
const fila = (id, o = {}) => ({ id, estado: 'pendente', nome_ficheiro: `f${id}.pdf`, mime: 'application/pdf', conteudo_b64: 'JVBERi0x', remetente: 'CUR Gás Natural <no-reply@fe.curgasnatural.pt>', assunto: 'Fatura', recebido_em: `2026-11-2${id}T10:00:00Z`, auto_tentado_em: null, ...o })

describe('tratar a fila do email sem clique', () => {
  it('decide: grava, junta, ignora ou deixa para rever', () => {
    const row = fila(1)
    const d = prepararRascunho({ row, leitura: leitura(), today: '2026-12-04' })
    expect(d).toMatchObject({ pagamento: 'CGD', debitoDireto: true, clienteEmpresa: 'sim' })
    expect(decidir(d, []).acao).toBe('gravar')
    expect(decidir(prepararRascunho({ row, leitura: leitura({ nif_cliente: '123456789' }) }), []).acao).toBe('ignorar')
    expect(decidir(prepararRascunho({ row, leitura: leitura({ nif_cliente: null }) }), []).acao).toBe('rever')
    const existente = { id: 9, fornecedor: 'CUR Gás Natural', documento: 'FT 2026/55', data: '2026-11-20', valor: 61.2, estado: 'Validada', observacoes: '' }
    expect(decidir(d, [existente])).toMatchObject({ acao: 'juntar', alvo: { id: 9 } })
    // Sem pagamento conhecido nem dito na fatura: fica para rever.
    const outro = prepararRascunho({ row: fila(2, { remetente: 'Makro <x@makro.pt>' }), leitura: leitura({ fornecedor: 'Makro', tipo_documento: 'fatura_recibo' }) })
    expect(decidir(outro, [])).toMatchObject({ acao: 'rever', motivo: expect.stringMatching(/pagamento/) })
  })
  it('não volta a ler o que já tentou nem os recibos de vencimento', () => {
    expect(elegivel(fila(1))).toBe(true)
    expect(elegivel(fila(1, { auto_tentado_em: 'x' }))).toBe(false)
    expect(elegivel(fila(1, { nome_ficheiro: 'Lst_20261130_1.pdf' }))).toBe(false)
  })
  it('grava a da CUR validada, com PDF e marca a fila', async () => {
    const db = fakeDb({
      email_faturas: [fila(1), fila(2, { nome_ficheiro: 'Lst_20261130_1.pdf' }), fila(3, { remetente: 'Loja <x@loja.pt>' })],
      invoices: [], profiles: [{ id: 'adm', role: 'admin' }], properties: [{ id: 1, nome: "Chalet D'Ávila" }], regras_fornecedor: [], invoice_files: [], invoice_lines: [],
    })
    const lidos = { 1: leitura(), 3: leitura({ fornecedor: 'Loja', nif_cliente: '999888777' }) }
    const res = await tratarFila({ admin: db, today: '2026-12-04', now: 'T', ler: async blocks => { expect(blocks[0].type).toBe('document'); return { leitura: lidos[db.tables.email_faturas.find(r => r.auto_tentado_em === null && !r.nome_ficheiro.startsWith('Lst')).id] } } })
    expect(res).toMatchObject({ tratadas: 2, gravadas: 1, ignoradas: 1 })
    const inv = db.tables.invoices[0]
    expect(inv).toMatchObject({ fornecedor: 'CUR Gás Natural', valor: 61.2, pagamento: 'CGD', estado: 'Validada', validated_by: 'adm', submitted_by: 'adm' })
    expect(inv.observacoes).toMatch(/Paga por débito direto/)
    expect(db.tables.invoice_files).toHaveLength(1)
    expect(db.uploads[0]).toMatch(/^adm\/1\//)
    const [a, b, c] = db.tables.email_faturas
    expect(a).toMatchObject({ estado: 'gravada', invoice_id: inv.id, auto_tentado_em: 'T' })
    expect(b).toMatchObject({ estado: 'pendente', auto_tentado_em: null })
    expect(c).toMatchObject({ estado: 'ignorada', auto_nota: expect.stringMatching(/NIF/) })
  })
  it('sem saldo na Anthropic não marca nada (tenta outra vez mais tarde)', async () => {
    const db = fakeDb({ email_faturas: [fila(1)], invoices: [], profiles: [], properties: [], regras_fornecedor: [] })
    const res = await tratarFila({ admin: db, today: '2026-12-04', now: 'T', ler: async () => ({ status: 502, error: 'sem saldo' }) })
    expect(res.erro).toBe('sem saldo')
    expect(db.tables.email_faturas[0].auto_tentado_em).toBeNull()
  })
  it('senha interna depende da chave do servidor', () => {
    expect(tokenInterno('a')).not.toBe(tokenInterno('b'))
    expect(tokenInterno('a')).toHaveLength(64)
  })
})
