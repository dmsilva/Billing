import { describe, expect, it, vi } from 'vitest'
import { curto, lerEscalaPortal, linhaDoPortal, resumoDoDia, turnoDe, validarPeriodo } from '../src/lib/escala.js'
import { obterEscala } from '../netlify/functions/escala.mjs'
import { escala } from '../src/lib/perguntas.js'

const portal = [
  { data: '2026-12-14', pessoa: 'Fábio', folga: false, motivo: null, entrada: '23:00:00', saida: '07:00:00', turno: 'Receção noite' },
  { data: '2026-12-14', pessoa: 'Alex', folga: false, motivo: null, entrada: '07:00:00', saida: '15:00:00', turno: 'Receção manhã' },
  { data: '2026-12-14', pessoa: 'Joelma', folga: false, motivo: null, entrada: '09:00:00', saida: '17:30:00', turno: 'Limpeza 9h00' },
  { data: '2026-12-14', pessoa: 'René', folga: false, motivo: null, entrada: '15:00:00', saida: '23:00:00', turno: null },
  { data: '2026-12-14', pessoa: 'Galia', folga: true, motivo: 'ferias', entrada: null, saida: null, turno: null },
  { data: '2026-12-14', pessoa: 'Uma', folga: true, motivo: null, entrada: null, saida: null, turno: null },
  { data: '2026-12-15', pessoa: 'Alex', folga: true, motivo: 'baixa', entrada: null, saida: null, turno: null },
]

const resposta = (status, body) => ({ ok: status < 300, status, json: async () => body })

describe('escala', () => {
  it('classifica o turno pela hora de entrada', () => {
    expect(turnoDe('07:00:00')).toBe('manha')
    expect(turnoDe('12:00')).toBe('tarde')
    expect(turnoDe('23:00:00')).toBe('noite')
    expect(turnoDe('00:30')).toBe('noite')
    expect(turnoDe(null)).toBe(null)
  })

  it('converte as linhas do portal', () => {
    expect(linhaDoPortal(portal[0])).toEqual({ data: '2026-12-14', pessoa: 'Fábio', estado: 'trabalho', entrada: '23:00', saida: '07:00', turno: 'noite', nome_turno: 'Receção noite' })
    expect(linhaDoPortal(portal[4]).estado).toBe('ferias')
    expect(linhaDoPortal(portal[5]).estado).toBe('folga')
    expect(linhaDoPortal(portal[6]).estado).toBe('baixa')
    expect(linhaDoPortal({ data: 'x', pessoa: 'A' })).toBe(null)
  })

  it('resume um dia por turno, com ausentes e quem fechou a caixa', () => {
    const linhas = portal.map(linhaDoPortal)
    const caixas = [{ data: '2026-12-14', turno: '15h', fechado_por: 'Alex' }, { data: '2026-12-14', turno: '7h', fechado_por: 'João' }]
    const r = resumoDoDia(linhas, '2026-12-14', caixas)
    expect(r.turnos.map(t => t.pessoas.map(p => p.pessoa))).toEqual([['Alex', 'Joelma'], ['René'], ['Fábio']])
    expect(r.turnos[0].fechouCaixa).toEqual(['Alex'])
    expect(r.turnos[2].fechouCaixa).toEqual(['João'])
    expect(r.ausentes).toEqual([{ estado: 'ferias', nome: 'Férias', pessoas: ['Galia'] }, { estado: 'folga', nome: 'Folga', pessoas: ['Uma'] }])
    expect(r.total).toBe(4)
    expect(curto(linhas[1])).toBe('07–15')
    expect(curto(linhas[2])).toBe('09–17:30')
    expect(curto(linhas[4])).toBe('Férias')
  })

  it('valida o período', () => {
    expect(validarPeriodo('2026-12-14', '2026-12-20')).toBe(null)
    expect(validarPeriodo('2026-12-20', '2026-12-14')).toBe('Datas inválidas.')
    expect(validarPeriodo('2026-01-01', '2026-12-31')).toMatch(/demasiado grande/)
  })

  it('lê do portal pela função escala_faturaclaro com a chave', async () => {
    const fetchImpl = vi.fn(async () => resposta(200, portal))
    const r = await lerEscalaPortal({ de: '2026-12-14', ate: '2026-12-15', anonKey: 'anon', chave: 'segredo', fetchImpl })
    expect(r.linhas).toHaveLength(7)
    const [url, opts] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://zxgpnxrrywbfkokhpisa.supabase.co/rest/v1/rpc/escala_faturaclaro')
    expect(JSON.parse(opts.body)).toEqual({ p_chave: 'segredo', p_inicio: '2026-12-14', p_fim: '2026-12-15' })
    expect(opts.headers.apikey).toBe('anon')
  })

  it('explica o que falta configurar', async () => {
    expect((await lerEscalaPortal({ de: '2026-12-14', ate: '2026-12-14' })).configurar).toBe(true)
    const semFuncao = await lerEscalaPortal({ de: '2026-12-14', ate: '2026-12-14', anonKey: 'a', chave: 'b', fetchImpl: async () => resposta(404, { code: 'PGRST202' }) })
    expect(semFuncao.erro).toMatch(/escala_faturaclaro/)
    const chaveErrada = await lerEscalaPortal({ de: '2026-12-14', ate: '2026-12-14', anonKey: 'a', chave: 'b', fetchImpl: async () => resposta(400, { message: 'Chave inválida' }) })
    expect(chaveErrada.erro).toMatch(/recusou a chave/)
  })

  it('a função do Netlify só serve a administradora', async () => {
    const supabase = role => ({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) }),
    })
    const fetchImpl = async () => resposta(200, portal)
    const p = { anonKey: 'a', chave: 'b' }
    expect((await obterEscala({ supabase: supabase('admin'), token: '', de: '2026-12-14', ate: '2026-12-14', portal: p, fetchImpl })).status).toBe(401)
    expect((await obterEscala({ supabase: supabase('rececao'), token: 't', de: '2026-12-14', ate: '2026-12-14', portal: p, fetchImpl })).status).toBe(403)
    const ok = await obterEscala({ supabase: supabase('admin'), token: 't', de: '2026-12-14', ate: '2026-12-14', portal: p, fetchImpl })
    expect(ok.status).toBe(200)
    expect((await ok.json()).linhas).toHaveLength(7)
  })

  it('a ferramenta do Perguntar filtra por pessoa e por quem trabalha', async () => {
    const lerEscala = async () => ({ linhas: portal.map(linhaDoPortal) })
    expect((await escala({ de: '2026-12-14', ate: '2026-12-15', pessoa: 'alex' }, lerEscala)).total).toBe(2)
    const r = await escala({ de: '2026-12-14', ate: '2026-12-14', so_quem_trabalha: true }, lerEscala)
    expect(r.linhas.map(l => l.pessoa)).toEqual(['Fábio', 'Alex', 'Joelma', 'René'])
    expect((await escala({ de: 'x', ate: 'y' }, async () => ({ erro: 'Datas inválidas.' }))).erro).toBe('Datas inválidas.')
  })
})

describe('áreas', async () => {
  const { areaDe, porArea } = await import('../src/lib/escala.js')
  it('separa receção e limpeza pelo nome do turno', () => {
    expect(areaDe('Receção manhã')).toBe('rececao')
    expect(areaDe('Limpeza 7h00')).toBe('limpeza')
    expect(areaDe(null)).toBe('outros')
    const g = porArea([{ pessoa: 'Joelma', nome_turno: 'Limpeza 7h00' }, { pessoa: 'Alex', nome_turno: 'Receção manhã' }, { pessoa: 'Felipe', nome_turno: null }])
    expect(g.map(x => [x.nome, x.pessoas.map(p => p.pessoa)])).toEqual([['Receção', ['Alex']], ['Limpeza', ['Joelma']], ['Outros', ['Felipe']]])
  })
})

describe('grelha por área', async () => {
  const { pessoasPorArea } = await import('../src/lib/escala.js')
  it('põe cada pessoa na área onde mais trabalha', () => {
    const t = (pessoa, turno, nome_turno) => ({ pessoa, estado: 'trabalho', turno, nome_turno })
    const g = pessoasPorArea([t('René', 'tarde', 'Receção tarde'), t('Alex', 'manha', 'Receção manhã'), t('Joelma', 'manha', 'Limpeza 7h00'),
      t('Felipe', 'manha', null), t('Galia', 'manha', 'Limpeza 7h00'), t('Galia', 'manha', 'Limpeza 7h00'), t('Galia', 'tarde', 'Receção tarde'), { pessoa: 'Uma', estado: 'folga' }])
    expect(g.map(x => [x.nome, x.pessoas])).toEqual([['Receção', ['Alex', 'René']], ['Limpeza', ['Galia', 'Joelma']], ['Outros', ['Felipe']]])
  })
})

describe('reforço da manhã', async () => {
  const { precisaReforco, diasComReforco } = await import('../src/lib/escala.js')
  const t = (data, pessoa, entrada, turno, nome_turno) => ({ data, pessoa, estado: 'trabalho', entrada, turno, nome_turno })
  const linhas = [
    t('2026-12-14', 'Alex', '07:00', 'manha', 'Receção manhã'), t('2026-12-14', 'Luiz', '07:00', 'manha', 'Receção manhã'), t('2026-12-14', 'Joelma', '07:00', 'manha', 'Limpeza 7h00'),
    t('2026-12-15', 'René', '07:00', 'manha', 'Receção manhã'), t('2026-12-15', 'Joelma', '07:00', 'manha', 'Limpeza 7h00'), t('2026-12-15', 'Alex', '15:00', 'tarde', 'Receção tarde'),
  ]
  it('assinala os dias com só 1 rececionista de manhã', () => {
    expect(precisaReforco(linhas, '2026-12-14')).toBe(false)
    expect(precisaReforco(linhas, '2026-12-15')).toBe(true)
    expect(precisaReforco(linhas, '2026-12-20')).toBe(false) // sem escala
    expect(diasComReforco(linhas, { '2026-12-15': 'Joel' })).toEqual([{ data: '2026-12-15', rececionistas_de_manha: ['René'], quem_vai_8h_12h: 'Joel' }])
  })
})
