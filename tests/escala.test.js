import { describe, expect, it } from 'vitest'
import { curto, lerEscalaDaApp, linhasDoHorario, mesesParaPeriodo, nomeDoTurno, resumoDoDia, turnoDe, validarPeriodo } from '../src/lib/escala.js'
import { escala } from '../src/lib/perguntas.js'

const T = (entrada, saida) => ({ estado: 'trabalho', entrada, saida, fixo: true })
// Horário da app: dezembro de 2026 com os dias de 14 e 15 (começa na segunda antes do dia 1).
const dezembro = {
  mes: '2026-12',
  dados: {
    mes: '2026-12', inicio: '2026-11-30', fim: '2026-12-31',
    equipa: [{ nome: 'Fábio', area: 'rececao' }, { nome: 'Alex', area: 'rececao' }, { nome: 'Joelma', area: 'limpeza' }, { nome: 'René', area: 'rececao' }, { nome: 'Galia', area: 'limpeza' }, { nome: 'Uma', area: 'limpeza' }],
    celulas: {
      Fábio: { '2026-12-14': T('23:00', '07:00') },
      Alex: { '2026-12-14': T('07:00', '15:00'), '2026-12-15': { estado: 'baixa' } },
      Joelma: { '2026-12-14': T('09:00', '17:30') },
      René: { '2026-12-14': T('15:00', '23:00') },
      Galia: { '2026-12-14': { estado: 'ferias' } },
      Uma: { '2026-12-14': { estado: 'folga', pedida: true } },
    },
    gerencia: { '2026-12-15': true },
  },
}

describe('escala (do horário feito na app)', () => {
  it('classifica o turno pela hora de entrada', () => {
    expect(turnoDe('07:00:00')).toBe('manha')
    expect(turnoDe('12:00')).toBe('tarde')
    expect(turnoDe('23:00:00')).toBe('noite')
    expect(turnoDe('00:30')).toBe('noite')
    expect(turnoDe(null)).toBe(null)
  })

  it('dá nome aos turnos', () => {
    expect(nomeDoTurno('rececao', '23:00', '07:00')).toBe('Receção noite')
    expect(nomeDoTurno('rececao', '12:00', '20:00')).toBe('Receção 12h–20h')
    expect(nomeDoTurno('rececao', '08:00', '12:00')).toBe('Receção 8h–12h')
    expect(nomeDoTurno('limpeza', '07:00', '15:30')).toBe('Limpeza 7h00')
  })

  it('converte o horário em linhas da escala', () => {
    const { linhas, semHorario } = linhasDoHorario([dezembro], '2026-12-14', '2026-12-15')
    expect(semHorario).toEqual([])
    expect(linhas).toContainEqual({ data: '2026-12-14', pessoa: 'Fábio', estado: 'trabalho', entrada: '23:00', saida: '07:00', turno: 'noite', nome_turno: 'Receção noite' })
    expect(linhas).toContainEqual({ data: '2026-12-14', pessoa: 'Joelma', estado: 'trabalho', entrada: '09:00', saida: '17:30', turno: 'manha', nome_turno: 'Limpeza 9h00' })
    expect(linhas.find(l => l.pessoa === 'Galia').estado).toBe('ferias')
    expect(linhas.find(l => l.pessoa === 'Uma').estado).toBe('folga')
    expect(linhas.find(l => l.data === '2026-12-15').estado).toBe('baixa')
    expect(linhas).toHaveLength(7)
  })

  it('cada dia vem do registo do próprio mês; os dias sem registo ficam em semHorario', () => {
    const janeiro = { mes: '2027-01', dados: { mes: '2027-01', inicio: '2026-12-28', fim: '2027-01-31', equipa: [{ nome: 'Ana', area: 'rececao' }], celulas: { Ana: { '2026-12-31': T('07:00', '15:00'), '2027-01-01': T('15:00', '23:00') } } } }
    const dezSemDia31 = { ...dezembro, dados: { ...dezembro.dados, celulas: { Alex: { '2026-12-31': { estado: 'folga' } } } } }
    // Com dezembro registado, o dia 31 vem de dezembro (não do início de janeiro).
    expect(linhasDoHorario([dezSemDia31, janeiro], '2026-12-31', '2026-12-31').linhas.map(l => l.pessoa)).toEqual(['Alex'])
    // Sem dezembro, os últimos dias vêm do registo de janeiro; antes disso não há horário.
    const r = linhasDoHorario([janeiro], '2026-12-26', '2027-01-01')
    expect(r.semHorario).toEqual(['2026-12-26', '2026-12-27'])
    expect(r.linhas.map(l => `${l.data} ${l.pessoa}`)).toEqual(['2026-12-31 Ana', '2027-01-01 Ana'])
    expect(mesesParaPeriodo('2026-12-26', '2027-01-03')).toEqual(['2026-12', '2027-01', '2027-02'])
  })

  it('lê a tabela horarios com o cliente de quem pede', async () => {
    let pedido
    const supabase = { from: t => ({ select: () => ({ in: async (c, v) => { pedido = [t, c, v]; return { data: [dezembro], error: null } } }) }) }
    const r = await lerEscalaDaApp(supabase, { de: '2026-12-14', ate: '2026-12-15' })
    expect(pedido).toEqual(['horarios', 'mes', ['2026-12', '2027-01']])
    expect(r.linhas).toHaveLength(7)
    expect((await lerEscalaDaApp(supabase, { de: 'x', ate: 'y' })).erro).toBe('Datas inválidas.')
  })

  it('resume um dia por turno, com ausentes e quem fechou a caixa', () => {
    const { linhas } = linhasDoHorario([dezembro], '2026-12-14', '2026-12-15')
    const caixas = [{ data: '2026-12-14', turno: '15h', fechado_por: 'Alex' }, { data: '2026-12-14', turno: '7h', fechado_por: 'João' }]
    const r = resumoDoDia(linhas, '2026-12-14', caixas)
    expect(r.turnos.map(t => t.pessoas.map(p => p.pessoa))).toEqual([['Alex', 'Joelma'], ['René'], ['Fábio']])
    expect(r.turnos[0].fechouCaixa).toEqual(['Alex'])
    expect(r.turnos[2].fechouCaixa).toEqual(['João'])
    expect(r.ausentes).toEqual([{ estado: 'ferias', nome: 'Férias', pessoas: ['Galia'] }, { estado: 'folga', nome: 'Folga', pessoas: ['Uma'] }])
    expect(r.total).toBe(4)
    const alex = linhas.find(l => l.pessoa === 'Alex' && l.data === '2026-12-14')
    expect(curto(alex)).toBe('07–15')
    expect(curto(linhas.find(l => l.pessoa === 'Joelma'))).toBe('09–17:30')
    expect(curto(linhas.find(l => l.pessoa === 'Galia'))).toBe('Férias')
  })

  it('valida o período', () => {
    expect(validarPeriodo('2026-12-14', '2026-12-20')).toBe(null)
    expect(validarPeriodo('2026-12-20', '2026-12-14')).toBe('Datas inválidas.')
    expect(validarPeriodo('2026-01-01', '2026-12-31')).toMatch(/demasiado grande/)
  })

  it('a ferramenta do Perguntar filtra por pessoa e por quem trabalha, e diz os dias sem horário', async () => {
    const lerEscala = async ({ de, ate }) => linhasDoHorario([dezembro], de, ate)
    expect((await escala({ de: '2026-12-14', ate: '2026-12-15', pessoa: 'alex' }, lerEscala)).total).toBe(2)
    const r = await escala({ de: '2026-12-14', ate: '2026-12-14', so_quem_trabalha: true }, lerEscala)
    expect(r.linhas.map(l => l.pessoa).sort()).toEqual(['Alex', 'Fábio', 'Joelma', 'René'])
    expect((await escala({ de: '2027-03-01', ate: '2027-03-02' }, lerEscala)).sem_horario).toEqual(['2027-03-01', '2027-03-02'])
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
    expect(diasComReforco(linhas)).toEqual([{ data: '2026-12-15', rececionistas_de_manha: ['René'] }])
  })
})
