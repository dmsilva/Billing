// Horário dos colaboradores (receção e limpeza): importar o horário do Google Sheets (Excel),
// preencher o que falta respeitando o que já está marcado (férias aprovadas, folgas pedidas,
// turnos já feitos) e avisar dos problemas (turno sem ninguém, menos de 11h de descanso…).
// Lógica pura: sem React nem Supabase.
import { feriados, hora, MESES, norm, pascoa } from './ordenados.js'

export const ESTADOS = {
  trabalho: 'Trabalho', folga: 'Folga', ferias: 'Férias', feriado: 'Feriado', falta: 'Falta', baixa: 'Baixa médica', indisponivel: 'Indisponível',
}
// Estados em que a pessoa não está disponível (não contam como folga da semana).
const AUSENCIAS = ['ferias', 'feriado', 'falta', 'baixa', 'indisponivel']
export const AREAS = { rececao: 'Receção', limpeza: 'Limpeza' }

// Turnos da receção: manhã, tarde, noite e o turno do meio (12h–20h), usado quando sobra gente.
export const TURNOS_RECECAO = {
  M: { nome: 'Manhã', entrada: '07:00', saida: '15:00' },
  T: { nome: 'Tarde', entrada: '15:00', saida: '23:00' },
  N: { nome: 'Noite', entrada: '23:00', saida: '07:00' },
  R: { nome: 'Meio', entrada: '12:00', saida: '20:00' },
}
export const HORARIOS_LIMPEZA = [['07:00', '15:30'], ['07:30', '16:00'], ['08:00', '16:30'], ['09:00', '17:30']]

export const REGRAS_BASE = {
  mesesAlta: [6, 7, 8, 9], // verão: 2 de manhã e 2 à tarde todos os dias
  rececao: { normal: { M: 1, T: 1, N: 1 }, alta: { M: 2, T: 2, N: 1 } }, // alta = verão, fins de semana e feriados
  // abertura: quantas entram às 7h (pequenos-almoços); oitoSeMaisDe: só entra alguém às 8h com mais do que este número no dia.
  limpeza: { semana: 4, fds: 4, abertura: 2, oitoSeMaisDe: 4 },
  descansoMin: 11,
  maxSeguidos: 6,
  diasSemGerencia: [3], // dias da semana (0 = domingo) em que a gerência não pode fazer o reforço das 8h (Daniel: quartas)
}
export const REFORCO = { entrada: '08:00', saida: '12:00' }
// Horas de entrada da limpeza (Daniel, 29/12): a Galia entra sempre às 7h e tem folga à sexta; às 7h entra
// mais uma (Anilta, Joelma ou Dakshina) para os pequenos-almoços; as outras às 9h; uma às 8h só com mais de 4 no dia.
export const LIMPEZA_HORAS = { 7: { entrada: '07:00', saida: '15:30' }, 8: { entrada: '08:00', saida: '16:30' }, 9: { entrada: '09:00', saida: '17:30' } }
export const LIMPEZA_INICIAL = {
  galia: { abre: 'sempre', folgaFixa: [5] }, galina: { abre: 'sempre', folgaFixa: [5] },
  anilta: { abre: 'pode' }, joelma: { abre: 'pode' }, dakshina: { abre: 'pode' },
}
const chaveNome = nome => norm(nome).split(' ')[0]
// 'sempre' | 'pode' | 'nao' (o que está na equipa; senão, o que o Daniel disse para essa pessoa).
export const abreAs7 = p => (p.area !== 'limpeza' ? 'nao' : p.abre ?? LIMPEZA_INICIAL[chaveNome(p.nome)]?.abre ?? 'nao')
export const folgasFixas = p => p.folgaFixa ?? LIMPEZA_INICIAL[chaveNome(p.nome)]?.folgaFixa ?? []
export const regrasLimpeza = h => ({ ...REGRAS_BASE.limpeza, ...(h.regras?.limpeza || {}) })

const DIAS_ABREV = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const DIAS_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const dataDe = d => new Date(`${d}T00:00:00Z`)
const isoDe = d => d.toISOString().slice(0, 10)
export const maisDias = (d, n) => isoDe(new Date(dataDe(d).getTime() + n * 86400000))
export const diaSemana = d => DIAS_ABREV[dataDe(d).getUTCDay()]
export const ehFds = d => [0, 6].includes(dataDe(d).getUTCDay())
export const diaDoMes = d => dataDe(d).getUTCDate()
const diaIdx = d => Math.round(dataDe(d).getTime() / 86400000)

export function datasEntre(inicio, fim) {
  const r = []
  for (let d = inicio; d <= fim; d = maisDias(d, 1)) r.push(d)
  return r
}

const feriadosCache = {}
export function ehFeriado(d) {
  const ano = Number(d.slice(0, 4))
  feriadosCache[ano] ??= feriados(ano)
  return feriadosCache[ano].has(d)
}

// Terça de Carnaval (47 dias antes da Páscoa): não é feriado nos ordenados, mas tem mais entradas.
export const ehCarnaval = d => { const p = pascoa(Number(d.slice(0, 4))); return isoDe(new Date(p.getTime() - 47 * 86400000)) === d }
// Quanto o dia costuma ter de movimento (para decidir onde falta o turno das 12h às 20h quando não há gente):
// sextas, feriados e Carnaval primeiro, depois as vésperas, quintas, segundas; terças e quartas por último.
export function pesoDoDia(d) {
  const especial = x => ehFeriado(x) || ehCarnaval(x)
  const dow = dataDe(d).getUTCDay()
  if (especial(d) || dow === 5) return 4
  if (especial(maisDias(d, 1))) return 3
  if (dow === 4) return 2
  if (dow === 1) return 1
  return 0
}
export const nomeDoMes = mes => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1][0].toUpperCase()}${MESES[m - 1].slice(1)} ${a}` }
export function periodoDoMes(mes) {
  const [a, m] = mes.split('-').map(Number)
  // Como no horário em papel: começa na segunda-feira da semana do último dia do mês anterior
  // (esses dias vêm do mês anterior e servem para as folgas, noites e descanso).
  const ultimoAnterior = maisDias(`${mes}-01`, -1)
  const dow = dataDe(ultimoAnterior).getUTCDay()
  const inicio = maisDias(ultimoAnterior, -((dow + 6) % 7))
  return { inicio, fim: isoDe(new Date(Date.UTC(a, m, 0))) }
}

// 7 → "07:00"; 7.5 → "07:30"
export function hhmm(h) {
  if (h === null || h === undefined || !Number.isFinite(h)) return null
  const min = Math.round(h * 60) % (24 * 60)
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}
const horas = t => (t ? Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60 : null)
// "07:00" → "7"; "07:30" → "7h30"
export const curtaHora = t => { if (!t) return ''; const [h, m] = t.split(':'); return m === '00' ? String(Number(h)) : `${Number(h)}h${m}` }
export const excelHora = t => { const [h, m] = t.split(':'); return `${Number(h)}h${m}` }

export function textoCelula(c) {
  if (!c) return ''
  if (c.estado === 'trabalho') return `${curtaHora(c.entrada)}–${curtaHora(c.saida)}`
  return c.estado === 'folga' ? (folgaPedida(c) ? 'Folga pedida' : 'Folga') : ESTADOS[c.estado] || ''
}
// Folga pedida pelo colaborador (no horário em papel, a verde com asterisco): tenta-se não mexer.
// As outras folgas (a verde, sem asterisco) são as normais, postas por quem faz o horário ou pela app.
export const folgaPedida = c => c?.estado === 'folga' && !!(c.pedida || c.pedido)

// O que se escreve numa célula da grelha → célula ("7-15", "7h30 16h", "*" folga pedida, "folga", "férias", "feriado", "falta", "baixa", "x").
export function celulaDeTexto(texto) {
  const t = norm(texto)
  if (!t) return null
  if (t === '*' || t.startsWith('folga pedida')) return { estado: 'folga', pedida: true }
  if (t.startsWith('folga') || t === 'fo' || t === 'f') return { estado: 'folga' }
  if (t.startsWith('feriado')) return { estado: 'feriado' }
  if (t.startsWith('fer') || t === 'fe') return { estado: 'ferias' }
  if (t.startsWith('falta')) return { estado: 'falta' }
  if (t.startsWith('baixa') || t === 'bm') return { estado: 'baixa' }
  if (t === 'x' || t.startsWith('indisp') || t.startsWith('nao pode')) return { estado: 'indisponivel' }
  const m = t.match(/^(\d{1,2})(?:[h:.](\d{2})?)?\s*(?:-|–|a|as|\s)\s*(\d{1,2})(?:[h:.](\d{2})?)?$/)
  if (!m) return undefined
  const a = Number(m[1]) + Number(m[2] || 0) / 60, b = Number(m[3]) + Number(m[4] || 0) / 60
  if (a > 24 || b > 24) return undefined
  return { estado: 'trabalho', entrada: hhmm(a), saida: hhmm(b % 24) }
}

// Início e fim de um turno em horas absolutas (o turno da noite acaba no dia seguinte).
export function intervalo(d, c) {
  if (c?.estado !== 'trabalho' || !c.entrada || !c.saida) return null
  const ini = diaIdx(d) * 24 + horas(c.entrada)
  let fim = diaIdx(d) * 24 + horas(c.saida)
  if (fim <= ini) fim += 24
  return [ini, fim]
}

// Tipo do turno da receção pela hora de entrada.
export function tipoTurno(c) {
  if (c?.estado !== 'trabalho') return null
  const h = horas(c.entrada)
  if (h >= 21 || h < 5) return 'N'
  if (h < 11) return 'M'
  if (h >= 14) return 'T'
  return 'R'
}

const cel = (h, p, d) => h.celulas[p]?.[d]
const trabalha = c => c?.estado === 'trabalho'
const ativos = (h, area) => h.equipa.filter(p => p.ativo !== false && (!area || p.area === area))
// Para contar quem está a trabalhar entram todos (também quem está fora da proposta).
const todos = (h, area) => h.equipa.filter(p => !area || p.area === area)
export const ehAlta = (h, d) => ehFds(d) || (h.regras.mesesAlta || []).includes(Number(d.slice(5, 7)))

// Quantas pessoas da receção estão a trabalhar às 7h30 (manhã), às 22h (tarde) e às 3h da noite que começa nesse dia.
export function coberturaRececao(h, d) {
  const base = diaIdx(d) * 24
  const pontos = { M: base + 7.5, T: base + 22, N: base + 27 }
  const conta = { M: 0, T: 0, N: 0 }
  for (const p of todos(h, 'rececao')) {
    for (const dia of [maisDias(d, -1), d]) {
      const i = intervalo(dia, cel(h, p.nome, dia))
      if (!i) continue
      for (const k of Object.keys(pontos)) if (i[0] <= pontos[k] && pontos[k] < i[1]) conta[k]++
    }
  }
  conta.R = todos(h, 'rececao').filter(p => tipoTurno(cel(h, p.nome, d)) === 'R').length
  return conta
}
// Quem entra entre as 7h30 e as 10h na receção (reforço da manhã, ex.: Juan 8h–12h).
export function quemReforca(h, d) {
  return todos(h, 'rececao').filter(p => { const c = cel(h, p.nome, d); const e = trabalha(c) ? horas(c.entrada) : null; return e !== null && e > 7.5 && e <= 10 }).map(p => p.nome)
}
// Dias em que a gerência (Patrícia ou Joel) foi marcada à mão para vir das 8h às 12h (h.gerencia = { 'AAAA-MM-DD': true }).
export const gerenciaVem = (h, d) => !!h?.gerencia?.[d]
export function marcarGerencia(h, d, vem) {
  const gerencia = { ...(h.gerencia || {}) }
  if (vem) gerencia[d] = true
  else delete gerencia[d]
  return { ...h, gerencia }
}
export const limpezaNoDia = (h, d) => todos(h, 'limpeza').filter(p => trabalha(cel(h, p.nome, d))).length
// R = turno do meio (12h–20h): nos dias de semana há sempre um (7h–15h, 8h–12h gerência/Juan, 12h–20h, 15h–23h, noite);
// ao fim de semana só quando não dá para ter 2 de manhã e 2 à tarde (Daniel, 30/12).
export const precisaRececao = (h, d) => (ehAlta(h, d) ? { R: 0, ...h.regras.rececao.alta } : { R: 1, ...h.regras.rececao.normal })
export const precisaLimpeza = (h, d) => (ehFds(d) ? h.regras.limpeza.fds : h.regras.limpeza.semana)

// Horas de descanso entre dois turnos (null se um deles não for trabalho).
export function descanso(dA, cA, dB, cB) {
  const a = intervalo(dA, cA), b = intervalo(dB, cB)
  return a && b ? b[0] - a[1] : null
}

const H = n => `${Math.round(n * 10) / 10}`.replace('.', ',')

// Avisos do horário: graves (turno sem ninguém, menos de 11h de descanso, demasiados dias seguidos) e outros.
export function avisos(h) {
  const r = []
  const dias = datasEntre(h.inicio, h.fim)
  const doMes = d => d.slice(0, 7) === h.mes
  for (const d of dias) {
    if (!doMes(d)) continue
    const temRececao = todos(h, 'rececao').some(p => cel(h, p.nome, d))
    if (temRececao) {
      const c = coberturaRececao(h, d), q = precisaRececao(h, d)
      for (const [k, nome] of [['M', 'manhã (7h)'], ['T', 'tarde (até às 23h)'], ['N', 'noite']]) {
        if (c[k] === 0) r.push({ grave: true, tipo: 'vazio', data: d, area: 'rececao', texto: `Receção sem ninguém de ${nome}.` })
        else if (c[k] < q[k]) r.push({ grave: false, tipo: 'falta-gente', data: d, area: 'rececao', texto: `Receção com ${c[k]} de ${nome}; num dia ${ehFds(d) ? 'de fim de semana' : ehFeriado(d) ? 'feriado' : 'de verão'} são precisos ${q[k]}.` })
      }
      if (gerenciaVem(h, d)) r.push({ grave: false, tipo: 'reforco-feito', data: d, area: 'rececao', texto: 'Reforço da manhã: gerência (Patrícia ou Joel), das 8h às 12h.' })
      else if (q.R > 0 && c.R < q.R) r.push({ grave: false, tipo: 'falta-gente', data: d, area: 'rececao', texto: 'Receção sem ninguém das 12h às 20h.' })
      if (c.M === 1 && !gerenciaVem(h, d)) {
        const quem = quemReforca(h, d)
        if (quem.length) r.push({ grave: false, tipo: 'reforco-feito', data: d, area: 'rececao', texto: `Reforço da manhã: ${quem.join(', ')}.` })
        else if ((h.regras.diasSemGerencia || []).includes(dataDe(d).getUTCDay())) r.push({ grave: true, tipo: 'reforco', data: d, area: 'rececao', texto: 'Só 1 rececionista de manhã e a gerência não pode vir às 8h neste dia da semana: falta o reforço das 8h às 12h (Juan ou outra pessoa).' })
        else r.push({ grave: false, tipo: 'reforco', data: d, area: 'rececao', texto: ehAlta(h, d) ? 'Só 1 rececionista de manhã: reforço das 8h às 12h pela gerência (não havia alternativa).' : 'Só 1 rececionista de manhã: reforço das 8h às 12h pela gerência.' })
      }
    }
    const temLimpeza = todos(h, 'limpeza').some(p => trabalha(cel(h, p.nome, d)))
    if (temLimpeza) {
      const n = limpezaNoDia(h, d), q = precisaLimpeza(h, d)
      if (n < q) r.push({ grave: false, tipo: 'falta-gente', data: d, area: 'limpeza', texto: `Limpeza com ${n} ${n === 1 ? 'pessoa' : 'pessoas'} (mínimo ${q}).` })
      const as7 = todos(h, 'limpeza').filter(p => trabalha(cel(h, p.nome, d)) && cel(h, p.nome, d).entrada <= '07:30').length
      const L = regrasLimpeza(h)
      if (as7 < L.abertura) r.push({ grave: false, tipo: 'abertura', data: d, area: 'limpeza', texto: `Limpeza: ${as7 ? `só ${as7}` : 'ninguém'} às 7h para os pequenos-almoços (são precisas ${L.abertura}).` })
    }
    for (const p of ativos(h, 'limpeza')) {
      const c = cel(h, p.nome, d)
      if (trabalha(c) && folgasFixas(p).includes(dataDe(d).getUTCDay())) r.push({ grave: false, tipo: 'folga-fixa', data: d, pessoa: p.nome, area: 'limpeza', texto: `${p.nome} trabalha neste dia (tem folga fixa à ${DIAS_NOME[dataDe(d).getUTCDay()]}).` })
    }
  }
  for (const x of Object.values(folgasSemana(h))) {
    const s = x.semana, fim = s[s.length - 1]
    if (!x.completa || fim.slice(0, 7) !== h.mes) continue
    const periodo = `semana de ${diaDoMes(s[0])}/${s[0].slice(5, 7)} a ${diaDoMes(fim)}/${fim.slice(5, 7)}`
    if (x.excesso > 0) {
      r.push({ grave: true, tipo: 'folgas', data: fim, pessoa: x.pessoa, area: x.area, texto: `${x.pessoa}: ${x.trabalho} dias de trabalho na ${periodo} (devia ter ${x.alvo}${x.divida ? `, já a compensar ${x.divida} folga da semana anterior` : ''}); falta${x.excesso > 1 ? 'm' : ''} ${x.excesso} folga${x.excesso > 1 ? 's' : ''}, a dar na semana seguinte.` })
    } else if (x.divida > 0 && !x.vazios) {
      r.push({ grave: false, tipo: 'folga-compensada', data: fim, pessoa: x.pessoa, area: x.area, texto: `${x.pessoa}: ${x.divida === 1 ? 'a folga que faltou' : `as ${x.divida} folgas que faltaram`} na semana anterior ${x.divida === 1 ? 'foi dada' : 'foram dadas'} na ${periodo}.` })
    }
  }
  for (const p of ativos(h)) {
    let seguidos = 0
    for (let i = 0; i < dias.length; i++) {
      const d = dias[i], c = cel(h, p.nome, d)
      seguidos = trabalha(c) ? seguidos + 1 : 0
      if (seguidos === h.regras.maxSeguidos + 1) r.push({ grave: true, tipo: 'seguidos', data: d, pessoa: p.nome, area: p.area, texto: `${p.nome}: ${seguidos} dias seguidos sem folga.` })
      if (i === 0 || !trabalha(c)) continue
      const ant = dias[i - 1], ca = cel(h, p.nome, ant)
      const desc = descanso(ant, ca, d, c)
      if (desc !== null && desc < h.regras.descansoMin) {
        r.push({ grave: true, tipo: 'descanso', data: d, pessoa: p.nome, area: p.area, texto: `${p.nome}: só ${H(desc)}h de descanso entre ${textoCelula(ca)} (dia ${diaDoMes(ant)}) e ${textoCelula(c)} (dia ${diaDoMes(d)}); a lei pede ${h.regras.descansoMin}h.` })
      }
    }
    const vazios = dias.filter(d => doMes(d) && !cel(h, p.nome, d)).length
    if (vazios) r.push({ grave: false, tipo: 'vazio-pessoa', pessoa: p.nome, area: p.area, texto: `${p.nome}: ${vazios} ${vazios === 1 ? 'dia' : 'dias'} por preencher.` })
  }
  return r.sort((a, b) => (b.grave - a.grave) || (a.data || '9').localeCompare(b.data || '9'))
}

// Semanas (segunda a domingo) do período.
export function semanas(h) {
  const r = []
  let atual = []
  for (const d of datasEntre(h.inicio, h.fim)) {
    if (dataDe(d).getUTCDay() === 1 && atual.length) { r.push(atual); atual = [] }
    atual.push(d)
  }
  if (atual.length) r.push(atual)
  return r
}

// Dias de trabalho que cabem à pessoa numa semana (proporcional aos dias em que está disponível).
export function diasDaSemana(h, p, semana) {
  // Quem faz o reforço tem sempre os mesmos dias por semana (os dias indisponíveis só limitam a escolha).
  const aus = semana.filter(d => AUSENCIAS.includes(cel(h, p.nome, d)?.estado) && !(p.reforco && cel(h, p.nome, d)?.estado === 'indisponivel')).length
  return Math.round((Number(p.diasSemana) || 5) * (semana.length - aus) / 7)
}

// Duas folgas por semana, obrigatórias (Daniel, 29/12): cada semana (segunda a domingo) tem um alvo de dias de
// trabalho (5 para quem faz 5 dias = 2 folgas). Quando não deu e alguém trabalhou a mais, a folga em falta passa
// para a semana seguinte (o alvo dessa semana baixa), também do mês anterior para este (dividaFolgas).
export function folgasSemana(h) {
  const r = {}
  for (const p of ativos(h)) {
    if (p.extra || p.reforco) continue
    let divida = Number(h.dividaFolgas?.[p.nome]) || 0
    for (const s of semanas(h)) {
      // O mínimo obrigatório são 2 folgas (no máximo 5 dias de trabalho, menos nas semanas com férias); quem faz
      // menos dias (part-time) tem o seu número de dias, mas a folga em falta só conta face às 2 obrigatórias.
      const base = diasDaSemana(h, { ...p, diasSemana: 5 }, s)
      const alvo = Math.max(0, base - divida)
      const trabalho = s.filter(d => trabalha(cel(h, p.nome, d))).length
      const completa = s.length === 7
      const excesso = Math.max(0, trabalho - alvo)
      const vazios = s.filter(d => !cel(h, p.nome, d)).length
      r[`${p.nome}|${s[0]}`] = { pessoa: p.nome, area: p.area, semana: s, base, divida, alvo, trabalho, excesso, completa, vazios }
      divida = completa ? excesso : 0
    }
  }
  return r
}

// Folgas em falta no fim do mês anterior que passam para a primeira semana deste (semana antes do início).
export function dividaDoAnterior(h, anterior) {
  if (!anterior?.celulas || !anterior.equipa) return {}
  const fs = folgasSemana(anterior)
  const seg = maisDias(h.inicio, -7)
  const r = {}
  for (const x of Object.values(fs)) if (x.semana[0] === seg && x.completa && x.excesso > 0) r[x.pessoa] = x.excesso
  return r
}

// Capacidade da equipa por semana: turnos precisos vs dias de trabalho da equipa (ajuda a decidir o tamanho da equipa).
export function capacidade(h) {
  return semanas(h).filter(s => s.some(d => d.slice(0, 7) === h.mes)).map(s => {
    const porArea = {}
    for (const area of Object.keys(AREAS)) {
      const precisos = s.reduce((t, d) => {
        if (area === 'limpeza') return t + precisaLimpeza(h, d)
        const q = precisaRececao(h, d)
        return t + q.M + q.T + q.N + (q.R || 0)
      }, 0)
      const equipa = ativos(h, area).filter(p => !p.extra).reduce((t, p) => t + diasDaSemana(h, p, s), 0)
      const extra = ativos(h, area).filter(p => p.extra).reduce((t, p) => t + diasDaSemana(h, p, s), 0)
      porArea[area] = { precisos, equipa, extra }
    }
    return { inicio: s[0], fim: s[s.length - 1], ...porArea }
  })
}

// Tira o que a app preencheu (fica só o que estava marcado ou foi mudado à mão).
export function limparAutomatico(h) {
  const celulas = {}
  for (const [p, dias] of Object.entries(h.celulas)) {
    celulas[p] = Object.fromEntries(Object.entries(dias).filter(([, c]) => c.fixo !== false))
  }
  return { ...h, celulas }
}

function horarioLimpeza(p, d) {
  const fds = ehFds(d)
  const hab = (fds && p.habitualFds?.entrada ? p.habitualFds : p.habitual) || { entrada: '07:00', saida: '15:30' }
  return { entrada: hab.entrada, saida: hab.saida }
}

// Preenche os dias vazios das pessoas ativas. Nunca muda o que já está marcado.
export function preencher(h0) {
  const h = limparAutomatico(h0)
  for (const p of h.equipa) h.celulas[p.nome] = { ...(h.celulas[p.nome] || {}) }
  const R = h.regras
  const dias = datasEntre(h.inicio, h.fim)
  const semanaDe = {}
  for (const s of semanas(h)) for (const d of s) semanaDe[d] = s
  const pessoas = ativos(h)
  const L = regrasLimpeza(h)
  // Folgas fixas (ex.: Galia à sexta): nos dias vazios do mês ficam já de folga.
  for (const p of pessoas) {
    const fixas = folgasFixas(p)
    if (!fixas.length) continue
    for (const d of dias) if (d.slice(0, 7) === h.mes && !h.celulas[p.nome][d] && fixas.includes(dataDe(d).getUTCDay())) h.celulas[p.nome][d] = { estado: 'folga', fixo: false }
  }

  const quota = {} // por pessoa e semana: dias de trabalho que ainda faltam
  const chave = (p, s) => `${p.nome}|${s[0]}`
  const fs = folgasSemana(h)
  const seguinte = {}
  semanas(h).forEach((s, i, todas) => { if (todas[i + 1]) seguinte[s[0]] = todas[i + 1] })
  for (const s of semanas(h)) {
    for (const p of pessoas) {
      const feitos = s.filter(d => trabalha(cel(h, p.nome, d))).length
      const alvo = Math.min(diasDaSemana(h, p, s), fs[chave(p, s)]?.alvo ?? 7)
      quota[chave(p, s)] = Math.max(0, alvo - feitos)
    }
  }
  // Folgas planeadas por semana: cada pessoa tem de ter (dias livres − dias de trabalho) folgas; põem-se
  // nos dias com mais gente disponível face ao que é preciso (assim o fim de semana não fica a descoberto),
  // de preferência junto a outra folga.
  const folgaPlaneada = new Set()
  const fk = (p, d) => `${p.nome}|${d}`
  const regulares = pessoas.filter(p => !p.extra && !p.reforco)
  for (const s of semanas(h)) {
    for (const area of Object.keys(AREAS)) {
      const gente = regulares.filter(p => p.area === area)
      const livres = Object.fromEntries(gente.map(p => [p.nome, s.filter(d => d.slice(0, 7) === h.mes && !cel(h, p.nome, d))]))
      const falta = Object.fromEntries(gente.map(p => [p.nome, Math.max(0, livres[p.nome].length - quota[chave(p, s)])]))
      const disp = Object.fromEntries(s.map(d => [d, gente.filter(p => livres[p.nome].includes(d)).length]))
      const precisa = Object.fromEntries(s.map(d => {
        if (area === 'limpeza') return [d, Math.max(0, precisaLimpeza(h, d) - limpezaNoDia(h, d))]
        const q = precisaRececao(h, d), c = coberturaRececao(h, d)
        return [d, Math.max(0, q.M - c.M) + Math.max(0, q.T - c.T) + Math.max(0, q.N - c.N) + Math.max(0, (q.R || 0) - (c.R || 0))]
      }))
      const fixa = new Set()
      // Limpeza: quem pode abrir às 7h e ainda está disponível em cada dia (não pôr folga a duas no mesmo dia
      // se isso deixar menos do que as precisas às 7h para os pequenos-almoços).
      const abre = p => area === 'limpeza' && abreAs7(p) !== 'nao'
      const abrDisp = Object.fromEntries(s.map(d => [d, gente.filter(p => abre(p) && (livres[p.nome].includes(d) || trabalha(cel(h, p.nome, d)))).length]))
      const faltaAbrir = (p, d) => abre(p) && abrDisp[d] - 1 < L.abertura
      const ehFolga = (p, d) => folgaPlaneada.has(fk(p, d)) || ['folga', ...AUSENCIAS].includes(cel(h, p.nome, d)?.estado)
      // Dia a dia: o dia com mais gente a sobrar recebe uma folga de quem tem mais folgas por pôr face aos dias que lhe restam.
      for (;;) {
        let melhor = null
        for (const d of s) {
          const cands = gente.filter(p => falta[p.nome] > 0 && livres[p.nome].includes(d) && !folgaPlaneada.has(fk(p, d)))
          if (!cands.length) continue
          const sobra = disp[d] - precisa[d]
          for (const p of cands) {
            const opcoes = livres[p.nome].filter(x => !folgaPlaneada.has(fk(p, x))).length
            const junto = ehFolga(p, maisDias(d, -1)) || ehFolga(p, maisDias(d, 1))
            const v = sobra * 10 + (falta[p.nome] / opcoes) * 5 + (junto ? 2 : 0) - (faltaAbrir(p, d) ? 100 : 0)
            if (!melhor || v > melhor.v) melhor = { p, d, v }
          }
        }
        if (!melhor) break
        folgaPlaneada.add(fk(melhor.p, melhor.d))
        falta[melhor.p.nome]--
        disp[melhor.d]--
        if (abre(melhor.p)) abrDisp[melhor.d]--
      }
      // Acerto: mudar uma folga de um dia com pouca gente para um dia com gente a mais (ex.: domingo com 6).
      for (let volta = 0; volta < 200; volta++) {
        let mov = null
        for (const p of gente) {
          for (const a of livres[p.nome]) {
            if (!folgaPlaneada.has(fk(p, a)) || fixa.has(fk(p, a))) continue
            for (const b of livres[p.nome]) {
              if (folgaPlaneada.has(fk(p, b))) continue
              const ganho = (disp[b] - precisa[b]) - (disp[a] - precisa[a])
              if (faltaAbrir(p, b) && !(abre(p) && abrDisp[a] < L.abertura)) continue
              if (ganho >= 2 && (!mov || ganho > mov.ganho)) mov = { p, a, b, ganho }
            }
          }
        }
        if (!mov) break
        folgaPlaneada.delete(fk(mov.p, mov.a)); folgaPlaneada.add(fk(mov.p, mov.b))
        disp[mov.a]++; disp[mov.b]--
        if (abre(mov.p)) { abrDisp[mov.a]++; abrDisp[mov.b]-- }
      }
      // Ninguém passa dos dias seguidos permitidos (conta com a semana anterior): se for preciso, uma folga
      // muda para dentro dessa janela, no dia com mais gente a sobrar.
      const sobra = d => disp[d] - precisa[d]
      for (const p of gente) {
        for (let volta = 0; volta < 7; volta++) {
          let seguidos = 0, excede = null
          for (let x = maisDias(s[0], -1); trabalha(h.celulas[p.nome][x]); x = maisDias(x, -1)) seguidos++
          for (const d of s) {
            const c = cel(h, p.nome, d)
            const livre = !c && livres[p.nome].includes(d) && !folgaPlaneada.has(fk(p, d))
            if (trabalha(c) || livre) {
              if (livre && seguidos + 1 > R.maxSeguidos) { excede = d; break }
              seguidos++
            } else seguidos = 0
          }
          if (!excede) break
          const janela = livres[p.nome].filter(x => x <= excede && x >= maisDias(excede, -R.maxSeguidos) && !folgaPlaneada.has(fk(p, x)))
          const w = janela.sort((x, y) => faltaAbrir(p, x) - faltaAbrir(p, y) || sobra(y) - sobra(x) || y.localeCompare(x))[0]
          folgaPlaneada.add(fk(p, w)); fixa.add(fk(p, w)); disp[w]--
          if (abre(p)) abrDisp[w]--
          const tirar = livres[p.nome].filter(x => x > excede && folgaPlaneada.has(fk(p, x)) && !fixa.has(fk(p, x))).sort((x, y) => sobra(x) - sobra(y))[0]
          if (tirar) { folgaPlaneada.delete(fk(p, tirar)); disp[tirar]++; if (abre(p)) abrDisp[tirar]++ }
        }
      }
    }
  }

  const livresNaSemana = (p, d) => semanaDe[d].filter(x => x >= d && x.slice(0, 7) === h.mes && !h.celulas[p.nome][x]).length
  const urgencia = (p, d) => { const l = livresNaSemana(p, d); return l ? quota[chave(p, semanaDe[d])] / l : 0 }
  const seguidosAntes = (p, d) => { let n = 0; for (let x = maisDias(d, -1); trabalha(h.celulas[p.nome][x]); x = maisDias(x, -1)) n++; return n }
  const seguidosDepois = (p, d) => { let n = 0; for (let x = maisDias(d, 1); trabalha(h.celulas[p.nome][x]); x = maisDias(x, 1)) n++; return n }

  let semQuota = false
  function pode(p, d, t) {
    if (h.celulas[p.nome][d]) return false
    if (quota[chave(p, semanaDe[d])] <= 0 && !semQuota) return false
    const c = { estado: 'trabalho', ...t }
    // O turno do meio (12h–20h) pode ser feito por quem faz manhãs ou tardes.
    const tt = tipoTurno(c)
    if (p.area === 'rececao' && p.turnos?.length && !p.turnos.includes(tt) && !(tt === 'R' && (p.turnos.includes('M') || p.turnos.includes('T')))) return false
    const ant = maisDias(d, -1), seg = maisDias(d, 1)
    const d1 = descanso(ant, h.celulas[p.nome][ant], d, c)
    const d2 = descanso(d, c, seg, h.celulas[p.nome][seg])
    if ((d1 !== null && d1 < R.descansoMin) || (d2 !== null && d2 < R.descansoMin)) return false
    return seguidosAntes(p, d) + 1 + seguidosDepois(p, d) <= R.maxSeguidos
  }
  function pontos(p, d, t) {
    const c = { estado: 'trabalho', ...t }
    const ant = h.celulas[p.nome][maisDias(d, -1)], ant2 = h.celulas[p.nome][maisDias(d, -2)]
    let s = urgencia(p, d) * 10
    if (p.area === 'rececao' && tipoTurno(ant) === tipoTurno(c)) s += 3
    if (tipoTurno(ant) === 'N' && tipoTurno(c) === 'N') s += 5
    if (tipoTurno(c) === 'N') {
      // Noites: primeiro o rececionista noturno; nas folgas dele, repartidas pelos de dia (menos noites no mês, primeiro).
      if (p.noturno) s += 30
      else s -= 2 * noitesNoMes(p)
    }
    if (p.turnos?.length === 1) s += 4
    if (p.area === 'limpeza' && abreAs7(p) !== 'nao' && abremNoDia(d) < L.abertura) s += abreAs7(p) === 'sempre' ? 8 : 6
    const pref = preferencias[`${p.nome}|${d}`]
    if (pref) s += pref === tipoTurno(c) ? 8 : -8
    if (ant?.estado === 'folga' && trabalha(ant2) && urgencia(p, d) < 1) s -= 2 // folgas juntas
    if (seguidosAntes(p, d) >= 5) s -= 4
    if (p.extra) s -= 30
    if (folgaPlaneada.has(fk(p, d))) s -= 20
    // Na véspera de um dia com 2 de manhã, guardar para a manhã quem a pode fazer (a tarde impede as 7h).
    if (p.area === 'rececao' && tipoTurno(c) === 'T' && ehAlta(h, maisDias(d, 1)) && (!p.turnos?.length || p.turnos.includes('M'))) s -= 3
    return s
  }
  const preferencias = {}
  for (const ped of h.pedidos || []) if (['M', 'T', 'N'].includes(ped.tipo)) for (const d of datasEntre(ped.de, ped.ate || ped.de)) preferencias[`${ped.pessoa}|${d}`] = ped.tipo
  // Quantas da limpeza entram (ou podem entrar) às 7h neste dia: as marcadas às 7h e as que abrem e foram postas pela app.
  const abremNoDia = d => todos(h, 'limpeza').filter(p => {
    const c = h.celulas[p.nome]?.[d]
    return trabalha(c) && (c.fixo === false ? abreAs7(p) !== 'nao' : c.entrada <= '07:30')
  }).length
  const noitesNoMes = p => Object.entries(h.celulas[p.nome]).filter(([d, c]) => d.slice(0, 7) === h.mes && tipoTurno(c) === 'N').length
  const marcar = (p, d, t) => {
    h.celulas[p.nome][d] = { estado: 'trabalho', entrada: t.entrada, saida: t.saida, fixo: false }
    const k = chave(p, semanaDe[d])
    if (quota[k] > 0) quota[k]--
    else {
      // Só quando um turno ficava sem ninguém: a folga que se perde passa para a semana seguinte.
      const prox = seguinte[semanaDe[d][0]]
      if (prox) quota[chave(p, prox)] = Math.max(0, quota[chave(p, prox)] - 1)
    }
  }
  function escolher(area, d, t, { soRegulares = false, semReforco = false } = {}) {
    const cands = pessoas.filter(p => p.area === area && (!soRegulares || !p.extra) && !(semReforco && p.reforco))
      .map(p => ({ p, t: typeof t === 'function' ? t(p) : t }))
      .filter(({ p, t }) => pode(p, d, t))
      .sort((a, b) => pontos(b.p, d, b.t) - pontos(a.p, d, a.t) || a.p.nome.localeCompare(b.p.nome))
    if (!cands.length) return false
    marcar(cands[0].p, d, cands[0].t)
    return true
  }

  // Receção, primeiro em todos os dias do mês: 1 de noite, 1 de manhã e 1 à tarde (o mínimo para a receção não ficar
  // vazia). Depois, ao fim de semana, a 2.ª pessoa de manhã (assim a gerência não tem de vir); só então o resto, dia a dia.
  const doMes = dias.filter(d => semanaDe[d] && d.slice(0, 7) === h.mes)
  for (const d of doMes) {
    for (const k of ['N', 'M', 'T']) {
      if (coberturaRececao(h, d)[k] === 0) escolher('rececao', d, TURNOS_RECECAO[k], { semReforco: true })
      if (coberturaRececao(h, d)[k] === 0) {
        semQuota = true
        escolher('rececao', d, TURNOS_RECECAO[k], { soRegulares: true, semReforco: true })
        semQuota = false
      }
    }
  }
  for (const d of doMes.filter(x => ehAlta(h, x))) {
    const q = precisaRececao(h, d)
    while (coberturaRececao(h, d).M < q.M && escolher('rececao', d, TURNOS_RECECAO.M, { semReforco: true })) { /* continua */ }
  }
  // Turno do meio (12h–20h) nos dias de semana: primeiro nos dias com mais movimento (sextas, feriados, Carnaval,
  // vésperas); se faltar gente, a falha fica numa segunda, terça ou quarta mais calma (Daniel, 30/12).
  for (const d of doMes.filter(x => !ehAlta(h, x)).sort((a, b) => pesoDoDia(b) - pesoDoDia(a) || a.localeCompare(b))) {
    const q = precisaRececao(h, d)
    if (q.R > 0 && coberturaRececao(h, d).R < q.R) escolher('rececao', d, TURNOS_RECECAO.R, { semReforco: true })
  }
  for (const d of dias) {
    if (!semanaDe[d] || d.slice(0, 7) !== h.mes) continue // o fim do mês anterior só serve de contexto
    // Receção: noite, manhã e tarde até ao mínimo; depois os dias a mais; por fim quem tem mesmo de trabalhar.
    const q = precisaRececao(h, d)
    for (const k of ['N', 'M', 'T']) {
      // Quem faz o reforço (Juan) só entra num turno se, sem ele, o turno ficasse sem ninguém.
      while (coberturaRececao(h, d)[k] < q[k] && escolher('rececao', d, TURNOS_RECECAO[k], { semReforco: coberturaRececao(h, d)[k] > 0 })) { /* continua */ }
      // Se o turno ficava mesmo sem ninguém, vem alguém que já tem os dias da semana feitos (a folga passa para a semana seguinte).
      if (coberturaRececao(h, d)[k] === 0) {
        semQuota = true
        escolher('rececao', d, TURNOS_RECECAO[k], { soRegulares: true, semReforco: true })
        semQuota = false
      }
    }
    // Turno do meio (12h–20h): nos dias de semana sempre; ao fim de semana quando não deu para 2 de manhã e 2 à tarde.
    const cob = coberturaRececao(h, d)
    const precisaMeio = q.R > 0 || (ehAlta(h, d) && (cob.M < q.M || cob.T < q.T))
    if (precisaMeio && cob.R === 0) escolher('rececao', d, TURNOS_RECECAO.R, { semReforco: true })
    // Turno a mais na receção: 2.º de manhã nos dias de semana (dispensa o reforço das 8h–12h), senão 12h–20h.
    const extraTurnos = () => {
      const c = coberturaRececao(h, d), q2 = precisaRececao(h, d)
      if (ehAlta(h, d)) return [...(c.M < q2.M ? ['M'] : []), ...(c.T < q2.T ? ['T'] : []), ...(c.R < 1 ? ['R'] : []), 'M', 'T']
      return c.R < 1 ? ['R', 'M', 'T'] : c.M < 2 ? ['M', 'R', 'T'] : ['R', 'T', 'M']
    }
    // Limpeza: mínimo do dia com o horário habitual de cada pessoa.
    let faltam = precisaLimpeza(h, d) - limpezaNoDia(h, d)
    while (faltam-- > 0 && escolher('limpeza', d, p => horarioLimpeza(p, d))) { /* continua */ }
    // Quem não tem folga planeada hoje (ou já não tem dias livres que cheguem na semana) trabalha.
    for (const p of pessoas) {
      if (p.extra || p.reforco || h.celulas[p.nome][d]) continue
      if (folgaPlaneada.has(fk(p, d)) && urgencia(p, d) < 1) continue
      if (quota[chave(p, semanaDe[d])] <= 0) continue
      // Noite a mais só se ainda faltar alguém à noite (senão, quem vem de uma noite fica de folga).
      const extraN = coberturaRececao(h, d).N < precisaRececao(h, d).N ? ['N'] : []
      const opcoes = p.area === 'limpeza' ? [horarioLimpeza(p, d)] : extraTurnos().concat(extraN).map(k => TURNOS_RECECAO[k])
      const t = opcoes.find(o => pode(p, d, o))
      if (t) marcar(p, d, t)
    }
    for (const p of pessoas) if (!h.celulas[p.nome][d]) h.celulas[p.nome][d] = { estado: 'folga', fixo: false }
  }
  // Reforço da manhã (8h–12h) nos dias de semana com só 1 rececionista de manhã: primeiro nos dias em que
  // a gerência não pode vir, depois nos outros, até aos dias por semana da pessoa.
  for (const p of pessoas.filter(x => x.reforco)) {
    for (const s of semanas(h)) {
      let falta = diasDaSemana(h, p, s) - s.filter(d => trabalha(h.celulas[p.nome][d])).length
      const semGer = d => (R.diasSemGerencia || []).includes(dataDe(d).getUTCDay())
      const cands = s.filter(d => {
        if (d.slice(0, 7) !== h.mes) return false
        const c = h.celulas[p.nome][d]
        if (c && !(c.fixo === false && c.estado === 'folga')) return false
        return coberturaRececao(h, d).M === 1 && !quemReforca(h, d).length
      }).sort((a, b) => semGer(b) - semGer(a) || ehFds(b) - ehFds(a) || a.localeCompare(b))
      for (const d of cands) {
        if (falta <= 0) break
        const t = { entrada: p.habitual?.entrada || REFORCO.entrada, saida: p.habitual?.saida || REFORCO.saida }
        const ant = maisDias(d, -1), seg = maisDias(d, 1), c = { estado: 'trabalho', ...t }
        const d1 = descanso(ant, h.celulas[p.nome][ant], d, c), d2 = descanso(d, c, seg, h.celulas[p.nome][seg])
        if ((d1 !== null && d1 < R.descansoMin) || (d2 !== null && d2 < R.descansoMin)) continue
        h.celulas[p.nome][d] = { ...c, fixo: false }
        falta--
      }
    }
  }
  horasLimpeza(h, dias.filter(d => d.slice(0, 7) === h.mes))
  return h
}

// Horas de entrada da limpeza nos dias que a app preencheu (o que está marcado à mão não muda):
// quem entra sempre às 7h, depois as que podem abrir até haver as precisas às 7h (a que abriu menos vezes
// no mês primeiro); com mais do que o mínimo no dia, uma entra às 8h; as outras às 9h.
function horasLimpeza(h, dias) {
  const L = regrasLimpeza(h)
  const gente = todos(h, 'limpeza')
  const vezes7 = {}
  for (const d of dias) {
    const hoje = gente.filter(p => trabalha(h.celulas[p.nome]?.[d]))
    const auto = hoje.filter(p => h.celulas[p.nome][d].fixo === false)
    const fixas = hoje.filter(p => h.celulas[p.nome][d].fixo !== false)
    const pos = (p, k) => { h.celulas[p.nome][d] = { ...h.celulas[p.nome][d], ...LIMPEZA_HORAS[k] }; if (k === 7) vezes7[p.nome] = (vezes7[p.nome] || 0) + 1 }
    let as7 = fixas.filter(p => h.celulas[p.nome][d].entrada <= '07:30').length
    let as8 = fixas.filter(p => h.celulas[p.nome][d].entrada === '08:00').length
    const resto = []
    for (const p of auto) if (abreAs7(p) === 'sempre') { pos(p, 7); as7++ } else resto.push(p)
    const podem = resto.filter(p => abreAs7(p) === 'pode').sort((a, b) => (vezes7[a.nome] || 0) - (vezes7[b.nome] || 0) || a.nome.localeCompare(b.nome))
    for (const p of podem) { if (as7 >= L.abertura) break; pos(p, 7); as7++; resto.splice(resto.indexOf(p), 1) }
    // Às 8h: de preferência quem costuma entrar às 8h e não abre.
    resto.sort((a, b) => (abreAs7(a) !== 'nao') - (abreAs7(b) !== 'nao') || (b.habitual?.entrada === '08:00') - (a.habitual?.entrada === '08:00') || a.nome.localeCompare(b.nome))
    for (const p of resto) {
      if (hoje.length > L.oitoSeMaisDe && as8 === 0) { pos(p, 8); as8++ } else pos(p, 9)
    }
  }
}

// Resumo por pessoa no mês: dias de trabalho, folgas, noites, férias.
export function resumoPessoa(h, nome) {
  const r = { trabalho: 0, folga: 0, noites: 0, ferias: 0, fds: 0 }
  for (const d of datasEntre(h.inicio, h.fim)) {
    if (d.slice(0, 7) !== h.mes) continue
    const c = cel(h, nome, d)
    if (!c) continue
    if (c.estado === 'trabalho') { r.trabalho++; if (tipoTurno(c) === 'N') r.noites++; if (ehFds(d)) r.fds++ } else if (c.estado === 'folga') r.folga++
    else if (c.estado === 'ferias') r.ferias++
  }
  return r
}

// ---------- Importar do Excel (horário do Google Sheets descarregado em .xlsx) ----------

function valor(cell) {
  const v = cell?.value
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('')
    if ('result' in v) return v.result
    if ('text' in v) return v.text
  }
  return v
}
function rgb(cell) {
  const c = cell?.isMerged && cell.master ? cell.master : cell
  const argb = c?.fill?.type === 'pattern' ? c.fill.fgColor?.argb : null
  if (!argb || argb.length < 6) return null
  const hex = argb.slice(-6)
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
}
// Cor da célula → estado (azul férias, vermelho falta, verde folga, cinzento indisponível, laranja feriado).
export function corParaEstado(c) {
  if (!c) return null
  const [r, g, b] = c
  if (b >= 180 && r < 90 && g < 110) return 'ferias'
  if (r >= 190 && g < 100 && b < 100) return 'falta'
  if (g >= 140 && g - r >= 35 && g - b >= 35) return 'folga'
  if (r >= 220 && g >= 120 && g <= 190 && b < 110) return 'feriado'
  if (Math.abs(r - g) < 14 && Math.abs(g - b) < 14 && r >= 110 && r <= 243) return 'indisponivel'
  return null
}
const dateParaHora = v => (v instanceof Date ? v.getUTCHours() + v.getUTCMinutes() / 60 : hora(v))

export function lerCelulaExcel(cE, cS) {
  const vE = valor(cE), vS = valor(cS)
  const txt = norm(`${vE instanceof Date ? '' : vE ?? ''} ${vS instanceof Date ? '' : vS ?? ''}`)
  const corE = corParaEstado(rgb(cE))
  if (/\bferias\b/.test(txt) || corE === 'ferias') return { estado: 'ferias' }
  if (/\bbaixa\b/.test(txt)) return { estado: 'baixa' }
  if (txt.includes('falta') || corE === 'falta') return { estado: 'falta' }
  if (txt.includes('feriado')) return { estado: 'feriado' }
  const hi = vE === null || vE === undefined || vE === '' ? null : dateParaHora(vE)
  const hf = vS === null || vS === undefined || vS === '' ? null : dateParaHora(vS)
  if (hi !== null && hf !== null && hi >= 0 && hi < 24 && hf >= 0 && hf <= 24) return { estado: 'trabalho', entrada: hhmm(hi), saida: hhmm(hf % 24) }
  if (txt.includes('*')) return { estado: 'folga', pedida: true }
  if (corE === 'folga') return { estado: 'folga' }
  if (corE === 'indisponivel') return { estado: 'indisponivel' }
  if (corE === 'feriado') return { estado: 'feriado' }
  return null
}

const maisFrequente = lista => {
  const m = new Map()
  for (const x of lista) m.set(x, (m.get(x) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

// Combinado com o Daniel (29/12/2026): o Juan (part-time) só vem quando faltar alguém;
// a Silvia passa a part-time em janeiro (dias por semana a confirmar).
// Depois (29/12): o Juan faz o reforço das 8h às 12h pelo menos 2 vezes por semana, sempre à quarta
// (a gerência não pode vir às 8h às quartas); a Silvia 3 dias por semana (no máximo 4).
// O Fábio é o rececionista noturno; as noites das folgas dele repartem-se pelos rececionistas de dia.
export const EQUIPA_INICIAL = { juan: { reforco: true, extra: true, diasSemana: 2 }, silvia: { diasSemana: 3 }, fabio: { noturno: true, turnos: ['N'] } }

// Configuração de uma pessoa deduzida dos turnos que já tem (área, turnos, horário habitual).
export function pessoaDosTurnos(nome, area, dias, anterior) {
  const trab = Object.entries(dias).filter(([, c]) => c.estado === 'trabalho')
  const tipos = [...new Set(trab.map(([, c]) => tipoTurno(c)).filter(t => t !== 'R'))]
  const hab = lista => { const k = maisFrequente(lista.map(([, c]) => `${c.entrada}-${c.saida}`)); return k ? { entrada: k.slice(0, 5), saida: k.slice(6) } : null }
  const base = {
    nome, area, ativo: true, diasSemana: 5, extra: false,
    turnos: area === 'rececao' ? (tipos.length && trab.length >= 8 ? ['M', 'T', 'N'].filter(t => tipos.includes(t)) : ['M', 'T', 'N']) : undefined,
    habitual: area === 'limpeza' ? hab(trab.filter(([d]) => !ehFds(d))) || { entrada: '07:00', saida: '15:30' } : undefined,
    habitualFds: area === 'limpeza' ? hab(trab.filter(([d]) => ehFds(d))) : undefined,
  }
  // O que se configurou nos meses anteriores (dias por semana, extra, turnos) mantém-se.
  const inicial = { ...(EQUIPA_INICIAL[norm(nome).split(' ')[0]] || {}) }
  if (inicial.reforco) inicial.habitual = { ...REFORCO }
  return anterior ? { ...base, ...anterior, nome, area: anterior.area || area, ativo: true } : { ...base, ...inicial }
}

export function folhaDoMes(wb, mes) {
  const [ano, m] = mes.split('-').map(Number)
  return wb.worksheets.find(w => { const t = norm(w.name); return t.startsWith(norm(MESES[m - 1])) && t.includes(String(ano)) })
}

// Lê a folha do mês ("Janeiro 2027"): dois blocos (limpeza | receção), cada um com a sua coluna DIA.
export function importarFolha(ws, mes, equipaAnterior = []) {
  const [ano, m] = mes.split('-').map(Number)
  const linha1 = ws.getRow(1)
  const blocos = [] // { diaCol, pessoas: [{ col, nome }] }
  const ignorados = []
  linha1.eachCell((cell, col) => {
    if (cell.isMerged && cell.master !== cell) return
    const v = valor(cell)
    const t = norm(v)
    if (!t) return
    if (t === 'dia') { blocos.push({ diaCol: col + 1, pessoas: [] }); return }
    if (!blocos.length || typeof v !== 'string') return
    // Coluna "?" = pessoa ainda por definir (ex.: quem vai substituir o Fábio).
    const nome = /[a-z]/.test(t) ? String(v).trim() : `Por definir${ignorados.length ? ` ${ignorados.length + 1}` : ''}`
    if (!/[a-z]/.test(t)) ignorados.push(nome)
    blocos[blocos.length - 1].pessoas.push({ col, nome })
  })
  if (!blocos.length) throw new Error(`A folha "${ws.name}" não tem a coluna "DIA" na primeira linha.`)
  const diaCol = blocos[0].diaCol
  const linhas = []
  for (let r = 3; r <= ws.rowCount; r++) {
    const d = valor(ws.getCell(r, diaCol))
    if (typeof d === 'number' && d >= 1 && d <= 31) linhas.push({ r, dia: d })
  }
  if (!linhas.length) throw new Error(`A folha "${ws.name}" não tem dias.`)
  // A folha começa no fim do mês anterior (ex.: 28, 29, 30, 31, 1, 2…).
  const primeiro = linhas[0].dia === 1 ? `${mes}-01` : isoDe(new Date(Date.UTC(ano, m - 2, linhas[0].dia)))
  const datas = linhas.map((l, i) => ({ ...l, data: maisDias(primeiro, i) }))
  const celulas = {}
  const equipa = []
  for (const bloco of blocos) {
    const lidas = bloco.pessoas.map(({ col, nome }) => {
      const dias = {}
      for (const { r, data } of datas) {
        const c = lerCelulaExcel(ws.getCell(r, col), ws.getCell(r, col + 1))
        if (c) dias[data] = { ...c, fixo: true }
      }
      return { nome, dias }
    })
    // Área do bloco: receção se alguém faz noites ou tardes até às 23h.
    const todas = lidas.flatMap(l => Object.values(l.dias))
    const area = todas.some(c => ['N', 'T'].includes(tipoTurno(c)) && c.saida !== '15:30') ? 'rececao' : 'limpeza'
    for (const { nome, dias } of lidas) {
      const ant = equipaAnterior.find(p => norm(p.nome) === norm(nome))
      celulas[nome] = dias
      equipa.push(pessoaDosTurnos(nome, area, dias, ant))
    }
  }
  // Quem só aparece nos primeiros dias e depois deixa de ter turnos (ex.: saiu) fica fora da proposta.
  const fimMes = datas[datas.length - 1].data
  const corte = `${mes}-08`
  for (const p of equipa) {
    const marcados = Object.keys(celulas[p.nome]).filter(d => d.slice(0, 7) === mes)
    const ultimo = Object.keys(celulas[p.nome]).sort().pop()
    const outrosDepois = equipa.some(o => o !== p && o.area === p.area && Object.entries(celulas[o.nome]).some(([d, c]) => d >= corte && c.estado === 'trabalho'))
    if (ultimo && ultimo < corte && outrosDepois && marcados.length < 8) p.ativo = false
  }
  return {
    versao: 1, mes, inicio: datas[0].data, fim: fimMes < periodoDoMes(mes).fim ? periodoDoMes(mes).fim : fimMes,
    equipa, celulas, regras: { ...REGRAS_BASE }, ignorados,
  }
}

export async function importarExcel(bytes, mes, equipaAnterior) {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(bytes)
  const ws = folhaDoMes(wb, mes)
  if (!ws) throw new Error(`Não encontrei a folha "${nomeDoMes(mes)}" no Excel.`)
  return importarFolha(ws, mes, equipaAnterior)
}

// Mês novo sem Excel: equipa do mês anterior e os dias que já estavam feitos (fim do mês anterior).
export function novoMes(mes, anterior) {
  const { inicio, fim } = periodoDoMes(mes)
  const equipa = (anterior?.equipa || []).map(p => ({ ...p }))
  const celulas = {}
  for (const p of equipa) {
    celulas[p.nome] = {}
    for (const d of datasEntre(inicio, fim)) {
      const c = anterior?.celulas?.[p.nome]?.[d]
      if (c) celulas[p.nome][d] = { ...c, fixo: true }
    }
  }
  const h = { versao: 1, mes, inicio, fim, equipa, celulas, regras: { ...REGRAS_BASE, ...(anterior?.regras || {}) } }
  return { ...h, dividaFolgas: dividaDoAnterior(h, anterior) }
}

// Os últimos dias do mês anterior (antes do dia 1) vêm sempre do horário desse mês, tal como está agora.
export function comContexto(h, anterior) {
  if (!h || !anterior?.celulas) return h
  const fimAnt = maisDias(`${h.mes}-01`, -1)
  const celulas = { ...h.celulas }
  const dividaFolgas = dividaDoAnterior(h, anterior)
  for (const p of h.equipa) {
    const dias = { ...(celulas[p.nome] || {}) }
    for (const d of datasEntre(h.inicio, fimAnt)) {
      const c = anterior.celulas[p.nome]?.[d]
      if (c) dias[d] = { ...c, fixo: true }; else delete dias[d]
    }
    celulas[p.nome] = dias
  }
  return { ...h, celulas, dividaFolgas }
}

// Pessoa nova acrescentada à mão na página.
export function novaPessoa(nome, area) {
  return area === 'rececao'
    ? { nome, area, ativo: true, diasSemana: 5, extra: false, turnos: ['M', 'T', 'N'] }
    : { nome, area, ativo: true, diasSemana: 5, extra: false, habitual: { entrada: '07:00', saida: '15:30' }, habitualFds: null }
}

// Marca um intervalo de dias (ex.: férias aprovadas) para uma pessoa; fica fixo.
export function marcarIntervalo(h, nome, de, ate, estado) {
  const dias = { ...(h.celulas[nome] || {}) }
  for (const d of datasEntre(de, ate)) if (d >= h.inicio && d <= h.fim) dias[d] = { estado, fixo: true }
  return { ...h, celulas: { ...h.celulas, [nome]: dias } }
}

// ---------- Pedidos dos colaboradores ----------
// { id, pessoa, tipo, de, ate, nota }: folga, férias e "não pode" entram na grelha como fixos;
// preferência de turno (manhã/tarde/noite) é tida em conta ao sugerir, mas pode não dar.
export const TIPOS_PEDIDO = {
  folga: 'Folga', ferias: 'Férias', indisponivel: 'Não pode', M: 'Prefere manhã', T: 'Prefere tarde', N: 'Prefere noite',
}
const ehMarcacao = tipo => ['folga', 'ferias', 'indisponivel'].includes(tipo)

export function aplicarPedidos(h) {
  const celulas = { ...h.celulas }
  for (const ped of h.pedidos || []) {
    if (!ehMarcacao(ped.tipo) || !celulas[ped.pessoa] && !h.equipa.some(p => p.nome === ped.pessoa)) continue
    const dias = { ...(celulas[ped.pessoa] || {}) }
    for (const d of datasEntre(ped.de, ped.ate || ped.de)) {
      if (d < h.inicio || d > h.fim || d.slice(0, 7) !== h.mes) continue
      const c = dias[d]
      if (c?.fixo !== false && c && !c.pedido) continue // já estava marcado à mão: não se muda (fica como conflito)
      dias[d] = { estado: ped.tipo, fixo: true, pedido: ped.id }
    }
    celulas[ped.pessoa] = dias
  }
  return { ...h, celulas }
}

// Sugere o horário do mês: põe os pedidos na grelha e preenche o resto.
export const sugerir = h => preencher(aplicarPedidos(h))

// Como ficou cada pedido: cumprido, cumprido com problemas (ex.: turno sem ninguém nesse dia) ou não deu.
export function estadoPedidos(h) {
  const lista = avisos(h).filter(a => a.grave)
  return (h.pedidos || []).map(ped => {
    const area = h.equipa.find(p => p.nome === ped.pessoa)?.area
    const dias = datasEntre(ped.de, ped.ate || ped.de).filter(d => d.slice(0, 7) === h.mes)
    const falhas = [], problemas = []
    for (const d of dias) {
      const c = h.celulas[ped.pessoa]?.[d]
      if (ehMarcacao(ped.tipo)) {
        if (c?.estado !== ped.tipo) falhas.push(`${diaDoMes(d)}: já estava ${c ? textoCelula(c) : 'vazio'}`)
      } else if (c?.estado === 'trabalho' && tipoTurno(c) !== ped.tipo) falhas.push(`${diaDoMes(d)}: ficou ${textoCelula(c)}`)
      for (const a of lista) if (a.data === d && (a.area === area || a.pessoa === ped.pessoa)) problemas.push(`${diaDoMes(d)}: ${a.texto}`)
    }
    const estado = falhas.length ? 'falhou' : problemas.length ? 'problema' : 'ok'
    return { ...ped, estado, falhas, problemas: [...new Set(problemas)] }
  })
}

// ---------- Exportar para Excel (mesmo formato do horário: dá para os Ordenados e para o Google Sheets) ----------

const CORES = { folga: 'FF5ABB5A', ferias: 'FF0000FF', falta: 'FFFF0000', baixa: 'FFFF0000', feriado: 'FFF6A54B', indisponivel: 'FFBFBFBF', fds: 'FFF8CBAD' }
export async function exportarExcel(h) {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(nomeDoMes(h.mes))
  const dias = datasEntre(h.inicio, h.fim)
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
  const borda = { top: { style: 'thin', color: { argb: 'FFBBBBBB' } }, bottom: { style: 'thin', color: { argb: 'FFBBBBBB' } }, left: { style: 'thin', color: { argb: 'FFBBBBBB' } }, right: { style: 'thin', color: { argb: 'FFBBBBBB' } } }
  let col = 1
  for (const [i, area] of ['limpeza', 'rececao'].entries()) {
    const gente = h.equipa.filter(p => p.area === area && (p.ativo !== false || Object.keys(h.celulas[p.nome] || {}).length))
    if (!gente.length) continue
    if (i > 0 && col > 1) { ws.getColumn(col).width = 3; for (let r = 1; r <= dias.length + 2; r++) ws.getCell(r, col).fill = fill('FF000000'); col++ }
    ws.mergeCells(1, col, 2, col + 1)
    ws.getCell(1, col).value = 'DIA'
    ws.getColumn(col).width = 5; ws.getColumn(col + 1).width = 4
    dias.forEach((d, j) => {
      ws.getCell(j + 3, col).value = diaSemana(d)
      ws.getCell(j + 3, col + 1).value = diaDoMes(d)
      if (ehFds(d)) { ws.getCell(j + 3, col).fill = fill(CORES.fds); ws.getCell(j + 3, col + 1).fill = fill(CORES.fds) }
    })
    col += 2
    for (const p of gente) {
      ws.mergeCells(1, col, 1, col + 1)
      ws.getCell(1, col).value = p.nome
      ws.getCell(1, col).font = { bold: true }
      ws.getCell(2, col).value = 'Entrada'; ws.getCell(2, col + 1).value = 'Saída'
      ws.getColumn(col).width = 8; ws.getColumn(col + 1).width = 8
      dias.forEach((d, j) => {
        const r = j + 3, c = h.celulas[p.nome]?.[d]
        const e = ws.getCell(r, col), s = ws.getCell(r, col + 1)
        e.border = borda; s.border = borda
        if (c?.estado === 'trabalho') {
          e.value = excelHora(c.entrada); s.value = excelHora(c.saida)
          if (ehFds(d)) { e.fill = fill(CORES.fds); s.fill = fill(CORES.fds) }
          return
        }
        if (!c) { if (ehFds(d)) { e.fill = fill(CORES.fds); s.fill = fill(CORES.fds) } return }
        ws.mergeCells(r, col, r, col + 1)
        e.value = c.estado === 'folga' ? (folgaPedida(c) ? '*' : '') : c.estado === 'baixa' ? 'Baixa Médica' : c.estado === 'indisponivel' ? '' : ESTADOS[c.estado].toLowerCase() === 'férias' ? 'Férias' : ESTADOS[c.estado].toLowerCase()
        e.fill = fill(CORES[c.estado])
        e.alignment = { horizontal: 'center' }
        if (c.estado === 'ferias') e.font = { color: { argb: 'FFFFFFFF' } }
      })
      col += 2
    }
  }
  return wb.xlsx.writeBuffer()
}

// Grelha no formato que a página Ordenados conta (para usar o horário da app sem descarregar o Excel).
export function grelhaParaOrdenados(h) {
  const dias = datasEntre(h.inicio, h.fim)
  return {
    folha: `${nomeDoMes(h.mes)} (horário da app)`,
    dias: dias.map(d => ({ dia: diaDoMes(d), feriado: false })),
    funcionarios: h.equipa.filter(p => Object.keys(h.celulas[p.nome] || {}).length).map(p => ({
      nome: p.nome,
      celulas: dias.map(d => {
        const c = h.celulas[p.nome]?.[d]
        if (!c) return { entrada: null, saida: null, texto: '', cor: '' }
        if (c.estado === 'trabalho') return { entrada: c.entrada, saida: c.saida, texto: '', cor: '' }
        return { entrada: null, saida: null, texto: c.estado === 'baixa' ? 'baixa medica' : c.estado === 'ferias' ? 'ferias' : c.estado === 'falta' ? 'falta' : c.estado === 'feriado' ? 'feriado' : '', cor: c.estado === 'ferias' ? 'azul' : '' }
      }),
    })),
  }
}
