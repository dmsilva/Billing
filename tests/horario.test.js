import { describe, expect, it } from 'vitest'
import { workbookJaneiro } from './fixtures/horarioJaneiro2027.js'
import {
  avisos, comContexto, celulaDeTexto, corParaEstado, datasEntre, ehFds, exportarExcel, grelhaParaOrdenados, importarFolha, limparAutomatico,
  limpezaNoDia, novoMes, preencher, coberturaRececao, periodoDoMes, folgasSemana, dividaDoAnterior, folgaPedida, textoCelula, gerenciaVem, marcarGerencia,
} from '../src/lib/horario.js'
import { contarHorario, lerHorario } from '../src/lib/ordenados.js'
import { lerPedidosTexto } from '../src/lib/pedidosTexto.js'

const janeiro = async () => importarFolha((await workbookJaneiro()).worksheets[0], '2027-01')

describe('horário dos colaboradores', () => {
  it('lê o que se escreve numa célula', () => {
    expect(celulaDeTexto('7-15')).toEqual({ estado: 'trabalho', entrada: '07:00', saida: '15:00' })
    expect(celulaDeTexto('7h30 16h')).toEqual({ estado: 'trabalho', entrada: '07:30', saida: '16:00' })
    expect(celulaDeTexto('23-7')).toEqual({ estado: 'trabalho', entrada: '23:00', saida: '07:00' })
    expect(celulaDeTexto('*')).toEqual({ estado: 'folga', pedida: true })
    expect(celulaDeTexto('folga')).toEqual({ estado: 'folga' })
    expect(folgaPedida({ estado: 'folga' })).toBe(false)
    expect(textoCelula({ estado: 'folga', pedido: 'p1' })).toBe('Folga pedida')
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
    expect(graves.map(a => [a.data, a.tipo, a.pessoa])).toEqual([
      ['2027-01-03', 'folgas', 'Nádia'], // 6 dias na semana de 28/12 a 3/01: só 1 folga
      ['2027-01-08', 'vazio', undefined],
      ['2027-01-09', 'descanso', 'Luiz'],
      ['2027-01-10', 'folgas', 'Luiz'],
      ['2027-01-20', 'reforco', undefined],
    ])
    expect(graves[2].texto).toContain('Luiz: só 8h de descanso')
    expect(graves[0].texto).toContain('falta 1 folga, a dar na semana seguinte')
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

  it('limpeza: Galia sempre às 7h e de folga à sexta, mais uma às 7h, as outras às 9h, 8h só com mais de 4', async () => {
    const jan = preencher(await janeiro())
    const f = novoMes('2027-02', jan)
    const p = preencher(f)
    const limpeza = p.equipa.filter(x => x.area === 'limpeza')
    for (const d of datasEntre('2027-02-01', '2027-02-28')) {
      const g = p.celulas['Galia'][d]
      if (new Date(`${d}T00:00:00Z`).getUTCDay() === 5) expect(g.estado, d).toBe('folga')
      else if (g.estado === 'trabalho') expect(g.entrada, d).toBe('07:00')
      const hoje = limpeza.map(x => ({ x, c: p.celulas[x.nome][d] })).filter(({ c }) => c?.estado === 'trabalho')
      const as7 = hoje.filter(({ c }) => c.entrada === '07:00')
      expect(as7.every(({ x }) => ['Galia', 'Anilta', 'Joelma', 'Dakshina'].includes(x.nome)), d).toBe(true)
      expect(as7.length, d).toBeLessThanOrEqual(2)
      const as8 = hoje.filter(({ c }) => c.entrada === '08:00').length
      expect(as8, d).toBe(hoje.length > 4 ? 1 : 0)
      expect(hoje.every(({ c }) => ['07:00', '08:00', '09:00'].includes(c.entrada)), d).toBe(true)
    }
    const abertura = avisos(p).filter(a => a.tipo === 'abertura' && a.data >= '2027-02-01')
    expect(abertura).toEqual([])
  })

  it('lê os pedidos escritos à mão', async () => {
    const f = novoMes('2027-02', preencher(await janeiro()))
    const r = lerPedidosTexto('Nadia folga a 19, Galina férias de 7 a 13\nRené não pode 3 e 4. Erik prefere manhãs de 1 a 15; Joelma e Silvia folga às sextas\nJuan pode vir às 8h dia 10\nO Guilherme gostava de ir ao médico', f)
    const so = (pessoa, tipo) => r.pedidos.filter(x => x.pessoa === pessoa && x.tipo === tipo).map(x => [x.de, x.ate])
    expect(so('Nádia', 'folga')).toEqual([['2027-02-19', '2027-02-19']])
    expect(so('Galia', 'ferias')).toEqual([['2027-02-07', '2027-02-13']])
    expect(so('René', 'indisponivel')).toEqual([['2027-02-03', '2027-02-04']])
    expect(so('Erik', 'M')).toEqual([['2027-02-01', '2027-02-15']])
    expect(so('Joelma', 'folga').map(x => x[0])).toEqual(['2027-02-05', '2027-02-12', '2027-02-19', '2027-02-26'])
    expect(so('Silvia', 'folga')).toHaveLength(4)
    expect(r.naoPercebi.map(x => x.texto)).toEqual(['Juan pode vir às 8h dia 10', 'Guilherme gostava de ir ao médico'])
  })

  it('duas folgas por semana: a que faltou passa para a semana seguinte, também de um mês para o outro', async () => {
    const h = await janeiro()
    // Nádia trabalhou 6 dias na semana de 28/12 a 3/01: na semana seguinte só pode trabalhar 4.
    const p = preencher(h)
    const fs = folgasSemana(p)
    expect(fs['Nádia|2026-12-28']).toMatchObject({ trabalho: 6, alvo: 5, excesso: 1 })
    expect(fs['Nádia|2027-01-04']).toMatchObject({ divida: 1, alvo: 4, excesso: 0 })
    expect(avisos(p).find(a => a.tipo === 'folga-compensada' && a.pessoa === 'Nádia').data).toBe('2027-01-10')
    // Quem a app preenche fica sempre com 2 folgas (5 dias no máximo) em todas as semanas de janeiro.
    for (const x of Object.values(fs)) if (x.semana[0] >= '2027-01-11' && x.completa) expect(x.trabalho, `${x.pessoa} ${x.semana[0]}`).toBeLessThanOrEqual(x.alvo)
    // Do fim de janeiro para fevereiro: folga em falta na última semana passa para a primeira semana de fevereiro.
    const j2 = { ...p, celulas: { ...p.celulas, Erik: { ...p.celulas.Erik } } }
    for (const d of datasEntre('2027-01-18', '2027-01-24')) j2.celulas.Erik[d] = { estado: 'trabalho', entrada: '07:00', saida: '15:00', fixo: true }
    const f = novoMes('2027-02', j2)
    expect(dividaDoAnterior(f, j2)).toMatchObject({ Erik: 2 })
    expect(f.dividaFolgas).toMatchObject({ Erik: 2 })
    expect(folgasSemana(f)['Erik|2027-01-25'].alvo).toBe(3)
  })

  it('receção nos dias de semana: 7h–15h, 12h–20h, 15h–23h e noite; ao fim de semana primeiro 2 de manhã', async () => {
    const jan = preencher(await janeiro())
    const f = novoMes('2027-02', jan)
    f.equipa.find(p => p.nome === 'Fábio').ativo = false
    Object.assign(f.equipa.find(p => p.nome === 'Manuel'), { noturno: true, turnos: ['N'] })
    const p = preencher(f) // equipa completa (sem as férias do René)
    const semMeio = []
    for (const d of datasEntre('2027-02-01', '2027-02-28')) {
      const c = coberturaRececao(p, d)
      if (!ehFds(d) && c.R < 1) semMeio.push(d)
      expect(c.M * c.T * c.N, d).toBeGreaterThan(0)
    }
    expect(semMeio.length, semMeio.join(' ')).toBeLessThanOrEqual(2)
    expect(avisos(p).filter(a => a.texto.includes('12h às 20h')).map(a => a.data)).toEqual(semMeio)
    // Se faltar o 12h–20h, nunca é numa sexta nem no Carnaval (9/02).
    expect(semMeio.filter(d => new Date(`${d}T00:00:00Z`).getUTCDay() === 5 || d === '2027-02-09')).toEqual([])
    const fdsCom2 = datasEntre('2027-02-01', '2027-02-28').filter(d => ehFds(d) && coberturaRececao(p, d).M >= 2)
    expect(fdsCom2.length).toBeGreaterThanOrEqual(4)
    expect(avisos(p).filter(a => a.grave)).toEqual([])
  })

  it('marca à mão os dias em que a gerência vem das 8h às 12h', async () => {
    const h = await janeiro()
    const quarta = '2027-01-20'
    expect(avisos(h).some(a => a.data === quarta && a.tipo === 'reforco' && a.grave)).toBe(true)
    const m = marcarGerencia(h, quarta, true)
    expect(gerenciaVem(m, quarta)).toBe(true)
    expect(avisos(m).some(a => a.data === quarta && a.tipo === 'reforco')).toBe(false)
    expect(avisos(m).some(a => a.data === quarta && a.tipo === 'reforco-feito' && a.texto.includes('gerência'))).toBe(true)
    expect(gerenciaVem(preencher(m), quarta)).toBe(true)
    expect(gerenciaVem(marcarGerencia(m, quarta, false), quarta)).toBe(false)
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
