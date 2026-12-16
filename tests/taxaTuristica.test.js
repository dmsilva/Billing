import { describe, expect, it, vi } from 'vitest'
import { camposDoFormulario, colunasDocumentos, listaAvisos, mesAnterior, mesValido, pedirTaxaACaixa, rotuloDaChave, valorAEntregar } from '../src/lib/taxaTuristica.js'
import { obterTaxa } from '../netlify/functions/taxa-turistica.mjs'

const campos = { '1_total_dormidas': 412, '5_dormidas_para_taxa': 380, '6_valor_bruto': 760, '14_valor_a_entregar_sem_juros': 760, '2_dormidas_isentas': 0 }
const resposta = (status, body) => ({ ok: status < 300, status, json: async () => body })

describe('taxa turística', () => {
  it('valida e escolhe o mês', () => {
    expect(mesValido('2026-11')).toBe(true)
    expect(mesValido('2026-13')).toBe(false)
    expect(mesValido('2026-1')).toBe(false)
    expect(mesAnterior('2026-12-16')).toBe('2026-11')
    expect(mesAnterior('2027-01-05')).toBe('2026-12')
  })

  it('põe os campos 1 a 14 pela ordem do formulário', () => {
    const r = camposDoFormulario(campos)
    expect(r).toHaveLength(14)
    expect(r.map(c => c.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
    expect(r[0]).toMatchObject({ rotulo: 'Total dormidas', valor: 412, dinheiro: false })
    expect(r[2]).toMatchObject({ rotulo: 'Campo 3', valor: null })
    expect(r[5]).toMatchObject({ rotulo: 'Valor bruto', valor: 760, dinheiro: true })
    expect(r[13]).toMatchObject({ rotulo: 'Valor a entregar sem juros', valor: 760, dinheiro: true })
    expect(valorAEntregar(campos)).toBe(760)
    expect(valorAEntregar({})).toBe(null)
    expect(rotuloDaChave('5_dormidas_para_taxa')).toBe('Dormidas para taxa')
  })

  it('lê avisos em texto, objeto ou agrupados', () => {
    expect(listaAvisos(['Há 2 rascunhos'])).toEqual(['Há 2 rascunhos'])
    expect(listaAvisos([{ mensagem: 'Anulada com taxa', documento: 'FR 2026/12' }])).toEqual(['Anulada com taxa · Documento: FR 2026/12'])
    expect(listaAvisos({ rascunhos: ['FT 1'], anulados_com_taxa: [] })).toEqual(['Rascunhos: FT 1'])
    expect(listaAvisos(null)).toEqual([])
  })

  it('escolhe as colunas simples dos documentos', () => {
    expect(colunasDocumentos([{ numero: 'FR 1', data: '2026-11-02', linhas: [], taxa: 4 }])).toEqual(['numero', 'data', 'taxa'])
  })

  it('pede à caixa com o cabeçalho x-taxa-key e trata os erros', async () => {
    const fetchImpl = vi.fn(async () => resposta(200, { campos }))
    const ok = await pedirTaxaACaixa({ mes: '2026-11', url: 'https://caixa.test/', chave: ' segredo ', fetchImpl })
    expect(ok.dados.campos).toEqual(campos)
    expect(fetchImpl).toHaveBeenCalledWith('https://caixa.test/api/taxa-turistica?month=2026-11', expect.objectContaining({ headers: expect.objectContaining({ 'x-taxa-key': 'segredo' }) }))
    expect((await pedirTaxaACaixa({ mes: 'x', chave: 'k', fetchImpl })).status).toBe(400)
    expect((await pedirTaxaACaixa({ mes: '2026-11', chave: '', fetchImpl })).configurar).toBe(true)
    const r401 = await pedirTaxaACaixa({ mes: '2026-11', chave: 'k', fetchImpl: async () => resposta(401, {}) })
    expect(r401).toMatchObject({ status: 502, configurar: true })
    expect((await pedirTaxaACaixa({ mes: '2026-11', chave: 'k', fetchImpl: async () => resposta(400, {}) })).status).toBe(400)
    expect((await pedirTaxaACaixa({ mes: '2026-11', chave: 'k', fetchImpl: async () => { throw new Error('x') } })).status).toBe(502)
  })

  it('só a administradora pode pedir, e a chave nunca vai na resposta', async () => {
    const cliente = role => ({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) }),
    })
    const fetchImpl = vi.fn(async () => resposta(200, { campos, avisos: [] }))
    expect((await obterTaxa({ supabase: cliente('admin'), token: '', mes: '2026-11', caixa: { chave: 'k' }, fetchImpl })).status).toBe(401)
    expect((await obterTaxa({ supabase: cliente('rececao'), token: 't', mes: '2026-11', caixa: { chave: 'k' }, fetchImpl })).status).toBe(403)
    expect(fetchImpl).not.toHaveBeenCalled()
    const res = await obterTaxa({ supabase: cliente('admin'), token: 't', mes: '2026-11', caixa: { chave: 'segredo-123' }, fetchImpl })
    expect(res.status).toBe(200)
    const texto = await res.text()
    expect(texto).not.toContain('segredo-123')
    expect(JSON.parse(texto).campos).toEqual(campos)
  })
})
