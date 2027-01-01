import { describe, expect, it, vi } from 'vitest'
import { dentroDasDatas, diasParaPortal, diferencas, emBlocos, lerResposta, mapaPessoas } from '../src/lib/horarioPortal.js'
import { enviarHorario, sha256, diagnosticoChave } from '../netlify/functions/enviar-horario.mjs'

const ID_A = '11111111-1111-1111-1111-111111111111'
const ID_B = '22222222-2222-2222-2222-222222222222'
const pessoas = mapaPessoas([{ nome: 'Ana', colaborador_id: ID_A, nome_portal: 'Ana Silva' }, { nome: 'Rui', colaborador_id: ID_B, nome_portal: 'Rui Sá' }])
const horario = () => ({
  mes: '2027-01', inicio: '2026-12-28', fim: '2027-01-31',
  equipa: [{ nome: 'Ana', area: 'rececao' }, { nome: 'Rui', area: 'limpeza' }, { nome: 'Juan', area: 'rececao' }],
  gerencia: { '2027-01-04': true },
  celulas: {
    Ana: {
      '2026-12-31': { estado: 'trabalho', entrada: '07:00', saida: '15:00', fixo: true },
      '2027-01-02': { estado: 'trabalho', entrada: '23:00', saida: '07:00', fixo: true },
      '2027-01-03': { estado: 'folga', pedida: true, fixo: true },
      '2027-01-05': { estado: 'indisponivel', fixo: true },
    },
    Rui: { '2027-01-02': { estado: 'ferias', fixo: true }, '2027-01-03': { estado: 'falta', fixo: true } },
    Juan: { '2027-01-06': { estado: 'trabalho', entrada: '08:00', saida: '12:00', fixo: true } },
  },
})

describe('horário → portal', () => {
  it('manda só os dias do próprio mês, por id, e avisa quem não tem correspondência', () => {
    const { dias, semId } = diasParaPortal(horario(), pessoas)
    expect(dias).toEqual([
      { colaborador_id: ID_A, data: '2027-01-02', estado: 'trabalho', entrada: '23:00', saida: '07:00' },
      { colaborador_id: ID_B, data: '2027-01-02', estado: 'ferias' },
      { colaborador_id: ID_A, data: '2027-01-03', estado: 'folga' },
      { colaborador_id: ID_B, data: '2027-01-03', estado: 'falta' },
      { colaborador_id: ID_A, data: '2027-01-05', estado: 'indisponivel' },
    ])
    expect(semId).toEqual([{ nome: 'Juan', dias: 1 }])
    expect(JSON.stringify(dias)).not.toMatch(/2027-01-04|2026-12/)
  })

  it('não manda meses antes de janeiro de 2027', () => {
    expect(diasParaPortal({ ...horario(), mes: '2026-12' }, pessoas).dias).toEqual([])
  })

  it('só os dias alterados ou apagados desde o último envio', () => {
    const { dias } = diasParaPortal(horario(), pessoas)
    const enviados = [
      { colaborador_id: ID_A, data: '2027-01-02', estado: 'trabalho', entrada: '23:00', saida: '07:00' },
      { colaborador_id: ID_B, data: '2027-01-02', estado: 'folga', entrada: null, saida: null },
      { colaborador_id: ID_A, data: '2027-01-09', estado: 'folga' },
    ]
    const r = diferencas(dias, enviados)
    expect(r).toContainEqual({ colaborador_id: ID_B, data: '2027-01-02', estado: 'ferias' })
    expect(r).toContainEqual({ colaborador_id: ID_A, data: '2027-01-09', estado: 'apagado' })
    expect(r.some(d => d.colaborador_id === ID_A && d.data === '2027-01-02')).toBe(false)
    expect(r).toHaveLength(5)
  })

  it('datas aceites e blocos de 1000', () => {
    const d = [{ data: '2026-10-01' }, { data: '2027-01-10' }, { data: '2028-03-01' }]
    expect(dentroDasDatas(d, '2027-01-01').ok).toEqual([{ data: '2027-01-10' }])
    expect(emBlocos(Array.from({ length: 2001 }, (_, i) => i)).map(b => b.length)).toEqual([1000, 1000, 1])
  })

  it('lê a resposta: erros por índice, fora do contrato não se repete', () => {
    const bloco = [{ data: 'a' }, { data: 'b' }, { data: 'c' }]
    const r = lerResposta(bloco, { gravados: 1, erros: [{ indice: 1, erro: 'Fora do contrato' }, { indice: 2, erro: 'hora inválida' }] })
    expect(r.ok).toEqual([{ data: 'a' }])
    expect(r.fora).toHaveLength(1)
    expect(r.falhas).toEqual([{ data: 'c', erro: 'hora inválida' }])
    expect(lerResposta(bloco, { erros: [{ erro: 'geral' }] }).ok).toEqual([])
  })
})

// Supabase simulado: tabelas em memória, filtros eq simples.
function fakeSupabase({ role = 'admin', h = horario(), enviados = [], automatico = false } = {}) {
  const t = {
    profiles: [{ id: 'u1', role }],
    horario_portal_pessoas: [{ nome: 'Ana', colaborador_id: ID_A, nome_portal: 'Ana Silva' }, { nome: 'Rui', colaborador_id: ID_B, nome_portal: 'Rui Sá' }],
    horarios: h ? [{ mes: h.mes, dados: h }] : [],
    horario_portal_enviado: enviados.map(e => ({ mes: '2027-01', ...e })),
    horario_portal_config: [{ id: 1, envio_automatico: automatico }],
    horario_portal_envios: [],
  }
  const q = (nome) => {
    let linhas = () => t[nome]
    const filtros = []
    const filtrar = () => linhas().filter(r => filtros.every(([c, v]) => String(r[c]) === String(v)))
    const api = {
      select: () => api, order: () => api, limit: () => api,
      eq: (c, v) => { filtros.push([c, v]); return api },
      maybeSingle: async () => ({ data: filtrar()[0] || null, error: null }),
      then: (res, rej) => Promise.resolve({ data: filtrar(), error: null }).then(res, rej),
      insert: async row => { t[nome].push(row); return { error: null } },
      upsert: async rows => {
        for (const row of [].concat(rows)) {
          const i = t[nome].findIndex(r => (nome === 'horario_portal_config' ? r.id === row.id : r.colaborador_id === row.colaborador_id && r.data === row.data))
          if (i >= 0) t[nome][i] = { ...t[nome][i], ...row }; else t[nome].push(row)
        }
        return { error: null }
      },
      delete: () => { const d = { eq: (c, v) => { filtros.push([c, v]); return d }, then: (res) => { const fora = filtrar(); t[nome] = t[nome].filter(r => !fora.includes(r)); return Promise.resolve({ error: null }).then(res) } }; return d },
    }
    return api
  }
  return { t, auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: q }
}
const portal = { url: 'https://portal.example', anonKey: 'sb_publishable_x', chave: 'segredo-de-teste' }
const resp = (status, body) => ({ ok: status < 300, status, json: async () => body })

describe('função enviar-horario', () => {
  it('só a administração', async () => {
    const r = await enviarHorario({ supabase: fakeSupabase({ role: 'rececao' }), token: 't', body: { mes: '2027-01', modo: 'ver' }, portal })
    expect(r.status).toBe(403)
  })

  it('teste manda o mês inteiro com p_teste e não marca nada como enviado', async () => {
    const sb = fakeSupabase()
    const fetchImpl = vi.fn(async () => resp(200, { teste: true, gravados: 5, apagados: 0, erros: [] }))
    const r = await (await enviarHorario({ supabase: sb, token: 't', body: { mes: '2027-01', modo: 'teste' }, portal, fetchImpl, hoje: '2027-01-01' })).json()
    const [url, opts] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://portal.example/rest/v1/rpc/receber_escala')
    expect(opts.headers.apikey).toBe('sb_publishable_x')
    const corpo = JSON.parse(opts.body)
    expect(corpo.p_teste).toBe(true)
    expect(corpo.p_dias).toHaveLength(5)
    expect(r.dias).toBe(5)
    expect(sb.t.horario_portal_enviado).toEqual([])
    expect(sb.t.horario_portal_envios[0]).toMatchObject({ tipo: 'teste', teste: true })
    expect(JSON.stringify(r)).not.toContain('segredo-de-teste')
    expect(JSON.stringify(sb.t.horario_portal_envios)).not.toContain('segredo-de-teste')
  })

  it('envio a sério: marca só os dias sem erro e repete os que falharam', async () => {
    const sb = fakeSupabase()
    const fetchImpl = vi.fn(async () => resp(200, { teste: false, gravados: 3, apagados: 0, erros: [{ indice: 0, erro: 'hora inválida' }, { indice: 4, erro: 'fora do contrato' }] }))
    const r = await (await enviarHorario({ supabase: sb, token: 't', body: { mes: '2027-01', modo: 'mes' }, portal, fetchImpl, hoje: '2027-01-01' })).json()
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).p_teste).toBe(false)
    expect(r.falhas).toEqual([expect.objectContaining({ nome: 'Ana', data: '2027-01-02', erro: 'hora inválida' })])
    expect(sb.t.horario_portal_enviado).toHaveLength(4)
    expect(r.pendentes).toBe(1)
    const r2 = await (await enviarHorario({ supabase: sb, token: 't', body: { mes: '2027-01', modo: 'mes' }, portal, fetchImpl: vi.fn(async () => resp(200, { gravados: 1, apagados: 0, erros: [] })), hoje: '2027-01-01' })).json()
    expect(r2.dias).toBe(1)
    expect(r2.pendentes).toBe(0)
  })

  it('apaga no portal o que saiu do horário', async () => {
    const sb = fakeSupabase({ enviados: [{ colaborador_id: ID_A, data: '2027-01-20', estado: 'folga' }] })
    const fetchImpl = vi.fn(async () => resp(200, { gravados: 0, apagados: 1, erros: [] }))
    await enviarHorario({ supabase: sb, token: 't', body: { mes: '2027-01', modo: 'dia', pessoa: 'Ana', data: '2027-01-20' }, portal, fetchImpl, hoje: '2027-01-01' })
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).p_dias).toEqual([{ colaborador_id: ID_A, data: '2027-01-20', estado: 'apagado' }])
    expect(sb.t.horario_portal_enviado).toEqual([])
  })

  it('auto não envia com o interruptor desligado; chave inválida fica como falha', async () => {
    const fetchImpl = vi.fn()
    const r = await (await enviarHorario({ supabase: fakeSupabase(), token: 't', body: { mes: '2027-01', modo: 'auto' }, portal, fetchImpl })).json()
    expect(r.desligado).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
    const sb = fakeSupabase({ automatico: true })
    const r2 = await (await enviarHorario({ supabase: sb, token: 't', body: { mes: '2027-01', modo: 'auto' }, portal, fetchImpl: async () => resp(400, { message: 'Chave inválida' }), hoje: '2027-01-01' })).json()
    expect(r2.falhou).toMatch(/Chave inválida/)
    expect(r2.diagnostico).toEqual({ impressao: sha256('segredo-de-teste'), comprimento: 16 })
    expect(JSON.stringify(r2)).not.toContain('segredo-de-teste')
    expect(sb.t.horario_portal_enviado).toEqual([])
  })

  it('pessoa sem correspondência não é enviada', async () => {
    const r = await enviarHorario({ supabase: fakeSupabase(), token: 't', body: { mes: '2027-01', modo: 'dia', pessoa: 'Juan', data: '2027-01-06' }, portal, fetchImpl: vi.fn() })
    expect(r.status).toBe(400)
  })
})

describe('diagnóstico da chave', () => {
  it('mostra a impressão sem espaços quando a chave os tem', () => {
    const d = diagnosticoChave(' abc\n')
    expect(d.impressaoSemEspacos).toBe(sha256('abc'))
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
