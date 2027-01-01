// Escala: quem trabalha em cada dia. Vem do horário feito na app (tabela horarios, página Fazer o horário),
// que é também o que se envia para o Portal do Colaborador. Lógica pura + leitura da tabela.

export const TURNOS = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' }
export const ORDEM_TURNOS = ['manha', 'tarde', 'noite']
export const ESTADOS = { ferias: 'Férias', baixa: 'Baixa', feriado: 'Feriado', falta: 'Falta', folga: 'Folga', indisponivel: 'Indisponível' }
export const MAX_DIAS = 62

const ISO = /^\d{4}-\d{2}-\d{2}$/
const iso = d => d.toISOString().slice(0, 10)

export function maisDiasIso(data, n) {
  return iso(new Date(Date.parse(`${data}T00:00:00Z`) + n * 86400000))
}
export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)

// "07:00:00" → "07:00"
export const hhmm = t => (typeof t === 'string' && /^\d{1,2}:\d{2}/.test(t) ? t.slice(0, 5).padStart(5, '0') : null)

// Turno pela hora de entrada: noite das 21h às 5h, manhã até ao meio-dia, tarde depois.
export function turnoDe(entrada) {
  const h = hhmm(entrada)
  if (!h) return null
  const hora = Number(h.slice(0, 2)) + Number(h.slice(3, 5)) / 60
  if (hora >= 21 || hora < 5) return 'noite'
  return hora < 12 ? 'manha' : 'tarde'
}

// Nome do turno como aparece na página: "Receção manhã", "Receção 12h–20h", "Limpeza 7h00".
const horaCurta = t => `${Number(t.slice(0, 2))}h${t.slice(3, 5) === '00' ? '' : t.slice(3, 5)}`
export function nomeDoTurno(area, entrada, saida) {
  if (area === 'limpeza') return `Limpeza ${Number(entrada.slice(0, 2))}h${entrada.slice(3, 5)}`
  const fixo = { '07:00|15:00': 'manhã', '15:00|23:00': 'tarde', '23:00|07:00': 'noite' }[`${entrada}|${saida}`]
  return `Receção ${fixo || `${horaCurta(entrada)}–${horaCurta(saida)}`}`
}

const mesesEntre = (de, ate) => {
  const r = []
  let [a, m] = de.slice(0, 7).split('-').map(Number)
  const [a2, m2] = ate.slice(0, 7).split('-').map(Number)
  while (a < a2 || (a === a2 && m <= m2)) { r.push(`${a}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; a++ } }
  return r
}
const mesDepois = mes => { const [a, m] = mes.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}` }
// Meses da tabela horarios precisos para um período (o mês seguinte também, porque começa na segunda antes do dia 1).
export const mesesParaPeriodo = (de, ate) => { const l = mesesEntre(de, ate); return [...l, mesDepois(l[l.length - 1])] }

// Horário da app (registos { mes, dados } da tabela horarios) → linhas da escala de um período.
// Cada dia vem do registo do próprio mês; os últimos dias de um mês sem registo próprio vêm do mês seguinte.
// semHorario = dias sem horário registado na app (não quer dizer que ninguém trabalhou).
export function linhasDoHorario(registos, de, ate) {
  const porMes = Object.fromEntries((registos || []).filter(r => r?.dados?.celulas).map(r => [r.mes, r.dados]))
  const linhas = [], semHorario = []
  for (let d = de; d <= ate; d = maisDiasIso(d, 1)) {
    let h = porMes[d.slice(0, 7)]
    if (!h || (h.inicio && d < h.inicio) || (h.fim && d > h.fim)) h = Object.values(porMes).find(x => x.inicio <= d && d <= x.fim)
    if (!h) { semHorario.push(d); continue }
    const area = Object.fromEntries((h.equipa || []).map(p => [p.nome, p.area]))
    for (const [pessoa, dias] of Object.entries(h.celulas)) {
      const c = dias?.[d]
      if (!c) continue
      if (c.estado === 'trabalho' && hhmm(c.entrada) && hhmm(c.saida)) {
        const entrada = hhmm(c.entrada), saida = hhmm(c.saida)
        linhas.push({ data: d, pessoa, estado: 'trabalho', entrada, saida, turno: turnoDe(entrada), nome_turno: nomeDoTurno(area[pessoa], entrada, saida) })
      } else if (ESTADOS[c.estado]) linhas.push({ data: d, pessoa, estado: c.estado, entrada: null, saida: null, turno: null, nome_turno: null })
    }
  }
  return { linhas, semHorario }
}

export function validarPeriodo(de, ate) {
  if (!ISO.test(de || '') || !ISO.test(ate || '') || ate < de) return 'Datas inválidas.'
  if (diasEntre(de, ate) > MAX_DIAS) return `Período demasiado grande (máx. ${MAX_DIAS} dias).`
  return null
}

// Lê a escala de um período da tabela horarios (com o cliente Supabase de quem pede: só a administração vê).
// Devolve { linhas, semHorario } ou { erro }.
export async function lerEscalaDaApp(supabase, { de, ate }) {
  const invalido = validarPeriodo(de, ate)
  if (invalido) return { erro: invalido }
  const { data, error } = await supabase.from('horarios').select('mes,dados').in('mes', mesesParaPeriodo(de, ate))
  if (error) return { erro: `Não consegui ler o horário: ${error.message}` }
  return linhasDoHorario(data, de, ate)
}

// Turnos da app de caixa: "7h" fecha a noite, "15h" a manhã e "23h" a tarde.
export const TURNO_DA_CAIXA = { '15h': 'manha', '23h': 'tarde', '7h': 'noite' }

// Um dia da escala: quem trabalha por turno (pela hora de entrada) e quem está ausente.
export function resumoDoDia(linhas, data, caixas = []) {
  const doDia = linhas.filter(l => l.data === data)
  const turnos = ORDEM_TURNOS.map(turno => ({
    turno,
    nome: TURNOS[turno],
    pessoas: doDia.filter(l => l.estado === 'trabalho' && l.turno === turno)
      .sort((a, b) => (a.entrada || '').localeCompare(b.entrada || '') || a.pessoa.localeCompare(b.pessoa)),
    fechouCaixa: [...new Set(caixas.filter(c => c.data === data && TURNO_DA_CAIXA[c.turno] === turno && c.fechado_por).map(c => c.fechado_por))],
  }))
  const ausentes = Object.keys(ESTADOS).map(estado => ({
    estado, nome: ESTADOS[estado], pessoas: doDia.filter(l => l.estado === estado).map(l => l.pessoa).sort((a, b) => a.localeCompare(b)),
  })).filter(a => a.pessoas.length)
  return { data, temEscala: doDia.length > 0, turnos, ausentes, total: doDia.filter(l => l.estado === 'trabalho').length }
}

// Texto curto de uma célula da grelha: "07–15", "Férias", "Folga".
export function curto(l) {
  if (!l) return ''
  if (l.estado !== 'trabalho') return ESTADOS[l.estado] || ''
  const h = t => (t || '').replace(/:00$/, '')
  return `${h(l.entrada)}–${h(l.saida)}`
}

// Área pela designação do turno ("Receção manhã", "Limpeza 7h00"); sem designação fica "Outros".
export const AREAS = { rececao: 'Receção', limpeza: 'Limpeza', outros: 'Outros' }
export function areaDe(nomeTurno) {
  const t = String(nomeTurno || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (t.includes('rece')) return 'rececao'
  if (t.includes('limp')) return 'limpeza'
  return 'outros'
}
// Pessoas de um turno por área (só as áreas com gente, pela ordem Receção, Limpeza, Outros).
export function porArea(pessoas) {
  return Object.keys(AREAS).map(area => ({ area, nome: AREAS[area], pessoas: pessoas.filter(p => areaDe(p.nome_turno) === area) }))
    .filter(g => g.pessoas.length)
}

// Grelha da semana por área: cada pessoa fica na área onde mais trabalha nesses dias
// (Receção, Limpeza, Outros); dentro da área, pelo primeiro turno (manhã, tarde, noite) e pelo nome.
export function pessoasPorArea(linhas) {
  const ordem = { manha: 0, tarde: 1, noite: 2 }
  const info = new Map()
  for (const l of linhas) {
    if (l.estado !== 'trabalho') continue
    const i = info.get(l.pessoa) || { turno: ordem[l.turno] ?? 3, contas: {} }
    const a = areaDe(l.nome_turno)
    i.contas[a] = (i.contas[a] || 0) + 1
    info.set(l.pessoa, i)
  }
  const area = c => Object.keys(AREAS).reduce((m, k) => ((c[k] || 0) > (c[m] || 0) ? k : m), 'outros')
  return Object.keys(AREAS).map(k => ({
    area: k,
    nome: AREAS[k],
    pessoas: [...info.entries()].filter(([, i]) => area(i.contas) === k)
      .sort(([a, x], [b, y]) => x.turno - y.turno || a.localeCompare(b)).map(([p]) => p),
  })).filter(g => g.pessoas.length)
}

// Aviso da manhã: com só 1 rececionista no turno das 7h, a Patrícia ou o Joel vão das 8h às 12h.
// A app só assinala esses dias (não guarda quem vai).
export const REFORCO_HORAS = '8h–12h'

// Rececionistas que entram de manhã cedo (antes das 9h) nesse dia.
export function rececionistasDaManha(linhas, data) {
  return linhas.filter(l => l.data === data && l.estado === 'trabalho' && l.turno === 'manha'
    && areaDe(l.nome_turno) === 'rececao' && (l.entrada || '') < '09:00')
}

// Precisa de reforço quando há escala nesse dia e no máximo 1 rececionista de manhã.
export function precisaReforco(linhas, data) {
  return linhas.some(l => l.data === data) && rececionistasDaManha(linhas, data).length <= 1
}

// Para o Perguntar: dias com só 1 rececionista de manhã.
export function diasComReforco(linhas) {
  const dias = [...new Set(linhas.map(l => l.data))].sort()
  return dias.filter(d => precisaReforco(linhas, d)).map(d => ({
    data: d,
    rececionistas_de_manha: rececionistasDaManha(linhas, d).map(l => l.pessoa),
  }))
}
