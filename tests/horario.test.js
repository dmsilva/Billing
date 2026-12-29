import { describe, expect, it } from 'vitest'
import { workbookJaneiro } from './fixtures/horarioJaneiro2027.js'
import {
  avisos, comContexto, celulaDeTexto, corParaEstado, datasEntre, ehFds, exportarExcel, grelhaParaOrdenados, importarFolha, limparAutomatico,
  limpezaNoDia, novoMes, preencher, coberturaRececao, periodoDoMes,
} from '../src/lib/horario.js'
import { contarHorario, lerHorario } from '../src/lib/ordenados.js'

const janeiro = async () => importarFolha((await workbookJaneiro()).worksheets[0], '2027-01')

describe('horário dos colaboradores', () => {
  it('lê o que se escreve numa célula', () => {
    expect(celulaDeTexto('7-15')).toEqual({ estado: 'trabalho', entrada: '07:00', saida: '15:00' })
    expect(celulaDeTexto('7h30 16h')).toEqual({ estado: 'trabalho', entrada: '07:30', saida: '16:00' })
    expect(celulaDeTexto('23-7')).toEqual({ estado: 'trabalho', entrada: '23:00', saida: '07:00' })
    expect(celulaDeTexto('*').estado).toBe('folga')
    expect(celulaDeTexto('Férias').estado).toBe('ferias')
    expect(celulaDeTexto('feriado').estado).toBe('feriado')
    expect(celulaDeTexto('x').estado).toBe('indisponivel')
    expect(celulaDeTexto('')).toBe(null)
    expect(celulaDeTexto('abc')).toBe(undefined)
  })

  it('classifica as cores do Google Sheets', () => {
    expect(corParaEstado([0, 0, 255])).toBe('ferias')
    expect(corParaEstado([106, 168, 79])).toBe('folga')
    expect(corParaEstado([255, 0, 0])).toBe('falta')
    expect(corParaEstado([183, 183, 183])).toBe('indisponivel')
    expect(corParaEstado([248, 203, 173])).toBe(null) // fim de semana vazio
    expect(corParaEstado([255, 255, 255])).toBe(null)
  })

  it('importa a folha do mês com os dois blocos (limpeza e receção)', async () => {
    const h = await janeiro()
    expect(h.inicio).toBe('2026-12-28')
    expect(h.fim).toBe('2027-01-31')
    const p = n => h.equipa.find(x => x.nome === n)
    expect(p('Galia').area).toBe('limpeza')
    expect(p('Fábio').area).toBe('rececao')
    expect(p('Juan')).toMatchObject({ reforco: true, extra: true, diasSemana: 2 })
    expect(p('Silvia').diasSemana).toBe(3)
    expect(p('Felipe').ativo).toBe(false) // só aparece até 3/01
    expect(p('Fábio')).toMatchObject({ noturno: true, turnos: ['N'] })
    expect(p('Anilta').ativo).toBe(true)
    expect(h.celulas['Erik']['2027-01-07']).toEqual({ estado: 'ferias', fixo: true })
    expect(h.celulas['Luiz']['2027-01-08']).toEqual({ estado: 'trabalho', entrada: '15:00', saida: '23:00', fixo: true })
    expect(h.celulas['Juan']['2027-01-08'].estado).toBe('indisponivel')
    expect(h.celulas['Galia']['2027-01-09'].estado).toBe('folga')
    expect(h.celulas['Dakshina']['2027-01-05']).toBeUndefined()
  })

  it('avisa do turno sem ninguém, do descanso curto e da quarta sem reforço', async () => {
    const graves = avisos(await janeiro()).filter(a => a.grave)
    expect(graves.map(a => [a.data, a.tipo])).toEqual([
      ['2027-01-08', 'vazio'],
      ['2027-01-09', 'descanso'],
      ['2027-01-20', 'reforco'],
    ])
    expect(graves[1].texto).toContain('Luiz: só 8h de descanso')
  })

  it('preenche só o que está vazio e não mexe no que está marcado', async () => {
    const h = await janeiro()
    const p = preencher(h)
    for (const [nome, dias] of Object.entries(h.celulas)) {
      for (const [d, c] of Object.entries(dias)) expect(p.celulas[nome][d]).toEqual(c)
    }
    // A limpeza fica com pelo menos 4 pessoas em quase todos os dias e ninguém passa de 6 dias seguidos.
    const diasJan = datasEntre('2027-01-04', '2027-01-31')
    const poucos = diasJan.filter(d => limpezaNoDia(p, d) < 4)
    expect(poucos.length).toBeLessThanOrEqual(3)
    expect(avisos(p).filter(a => a.grave && a.tipo === 'seguidos')).toEqual([])
    expect(avisos(p).filter(a => a.grave && a.tipo === 'descanso').length).toBe(1) // o do Luiz, que já estava marcado
    // A Silvia trabalha 3 dias por semana.
    const silvia = datasEntre('2027-01-04', '2027-01-10').filter(d => p.celulas['Silvia'][d].estado === 'trabalho')
    expect(silvia.length).toBe(3)
    // Tirar a proposta volta ao que estava.
    expect(limparAutomatico(p).celulas).toEqual(Object.fromEntries(Object.entries(h.celulas).map(([k, v]) => [k, v])))
  })

  it('em fevereiro (sem o Fábio, Manuel noturno, René de férias) cobre todos os turnos; noites das folgas repartidas; Juan só quando é preciso', async () => {
    const jan = preencher(await janeiro())
    const f = novoMes('2027-02', jan)
    expect(periodoDoMes('2027-02')).toEqual({ inicio: '2027-01-25', fim: '2027-02-28' })
    expect(periodoDoMes('2027-01')).toEqual({ inicio: '2026-12-28', fim: '2027-01-31' })
    for (const d of datasEntre('2027-02-01', '2027-02-28')) f.celulas['René'][d] = { estado: ehFds(d) ? 'folga' : 'ferias', fixo: true }
    f.equipa.find(p => p.nome === 'Fábio').ativo = false
    Object.assign(f.equipa.find(p => p.nome === 'Manuel'), { noturno: true, turnos: ['N'] }) // substitui o Fábio
    const p = preencher(f)
    // Os dias de janeiro na grelha de fevereiro vêm sempre do horário de janeiro.
    expect(p.celulas['Galia']['2027-01-25']).toEqual({ ...jan.celulas['Galia']['2027-01-25'], fixo: true })
    const vazio = { ...f, celulas: { ...f.celulas, Galia: {} } }
    expect(comContexto(vazio, jan).celulas['Galia']['2027-01-26']).toMatchObject({ estado: jan.celulas['Galia']['2027-01-26'].estado, fixo: true })
    // O noturno faz 5 noites por semana; as outras repartem-se pelos de dia.
    const noites = n => Object.entries(p.celulas[n]).filter(([d]) => d.startsWith('2027-02')).map(([, c]) => c).filter(c => c.estado === 'trabalho' && c.entrada === '23:00').length
    expect(noites('Manuel')).toBe(20)
    const dia = ['Erik', 'Guilherme', 'João', 'Luiz'].filter(n => p.equipa.find(x => x.nome === n).turnos.includes('N')).map(noites)
    expect(dia.reduce((a, b) => a + b, 0)).toBe(8)
    expect(Math.max(...dia) - Math.min(...dia)).toBeLessThanOrEqual(2)
    for (const d of datasEntre('2027-02-01', '2027-02-28')) {
      const c = coberturaRececao(p, d)
      expect(c.M * c.T * c.N, d).toBeGreaterThan(0)
    }
    const juan = Object.entries(p.celulas['Juan']).filter(([d, c]) => d.startsWith('2027-02') && c.estado === 'trabalho')
    // Nos dias de semana só vem para o reforço das 8h–12h; ao fim de semana só se a manhã ficasse sem ninguém.
    expect(juan.filter(([d]) => !ehFds(d)).every(([, c]) => c.entrada === '08:00' && c.saida === '12:00')).toBe(true)
    expect(juan.filter(([d]) => !ehFds(d)).length).toBeGreaterThanOrEqual(3)
    expect(avisos(p).filter(a => a.grave)).toEqual([])
  })

  it('descarrega no formato do horário, que a página Ordenados lê', async () => {
    const h = preencher(await janeiro())
    const { default: ExcelJS } = await import('exceljs')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await exportarExcel(h))
    // Volta a importar igual.
    const de = importarFolha(wb.worksheets[0], '2027-01')
    expect(de.celulas['Luiz']['2027-01-08']).toMatchObject({ estado: 'trabalho', entrada: '15:00', saida: '23:00' })
    expect(de.celulas['Erik']['2027-01-07'].estado).toBe('ferias')
    expect(de.celulas['Galia']['2027-01-09'].estado).toBe('folga')
    // Ordenados: noites e férias de janeiro.
    const ord = lerHorario(wb, 2027, 1)
    const fabio = ord.funcionarios.find(f => f.nome === 'Fábio')
    expect(fabio.ferias).toEqual([30, 31])
    expect(fabio.noites).toBe(15)
    const direto = contarHorario(grelhaParaOrdenados(h), 2027, 1)
    expect(direto.funcionarios.find(f => f.nome === 'Fábio')).toEqual(fabio)
  })
})
