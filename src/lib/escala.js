// Escala: quem trabalha em cada dia. A escala vive no Portal do Colaborador (outro projeto Supabase);
// a Fatura Chalet lê-a só em leitura pela função escala_faturaclaro (ver docs/portal-escala.sql),
// protegida por uma chave que só existe no servidor do Netlify. Lógica pura + leitura no servidor.

export const TURNOS = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' }
export const ORDEM_TURNOS = ['manha', 'tarde', 'noite']
export const ESTADOS = { ferias: 'Férias', baixa: 'Baixa', feriado: 'Feriado', folga: 'Folga' }
export const MAX_DIAS = 62
export const PORTAL_URL = 'https://zxgpnxrrywbfkokhpisa.supabase.co'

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

// Linha do portal ({ data, pessoa, folga, motivo, entrada, saida, turno }) → linha da escala da app.
export function linhaDoPortal(r) {
  const data = String(r?.data || '').slice(0, 10)
  const pessoa = String(r?.pessoa || '').trim()
  if (!ISO.test(data) || !pessoa) return null
  if (r.folga || !hhmm(r.entrada)) {
    const estado = ESTADOS[r.motivo] ? r.motivo : 'folga'
    return { data, pessoa, estado, entrada: null, saida: null, turno: null, nome_turno: null }
  }
  return { data, pessoa, estado: 'trabalho', entrada: hhmm(r.entrada), saida: hhmm(r.saida), turno: turnoDe(r.entrada), nome_turno: r.turno || null }
}

export function validarPeriodo(de, ate) {
  if (!ISO.test(de || '') || !ISO.test(ate || '') || ate < de) return 'Datas inválidas.'
  if (diasEntre(de, ate) > MAX_DIAS) return `Período demasiado grande (máx. ${MAX_DIAS} dias).`
  return null
}

// Lê a escala do portal (só no servidor: precisa da chave). Devolve { linhas } ou { erro }.
export async function lerEscalaPortal({ de, ate, url = PORTAL_URL, anonKey, chave, fetchImpl = fetch }) {
  const invalido = validarPeriodo(de, ate)
  if (invalido) return { erro: invalido }
  if (!anonKey || !chave) return { erro: 'A ligação à escala do Portal do Colaborador ainda não está configurada (faltam PORTAL_SUPABASE_ANON_KEY e PORTAL_ESCALA_CHAVE no Netlify).', configurar: true }
  let res
  try {
    res = await fetchImpl(`${url.replace(/\/+$/, '')}/rest/v1/rpc/escala_faturaclaro`, {
      method: 'POST',
      // A chave antiga (anon, um JWT) também vai em Authorization; a nova (sb_publishable_…) só em apikey.
      headers: { apikey: anonKey, ...(anonKey.startsWith('eyJ') ? { authorization: `Bearer ${anonKey}` } : {}), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ p_chave: chave, p_inicio: de, p_fim: ate }),
    })
  } catch {
    return { erro: 'Não foi possível ligar ao Portal do Colaborador. Tenta outra vez.' }
  }
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}))
    if (res.status === 404 || corpo?.code === 'PGRST202') return { erro: 'Falta criar a função escala_faturaclaro no Portal do Colaborador.', configurar: true }
    if (/chave/i.test(corpo?.message || '')) return { erro: 'O Portal do Colaborador recusou a chave: a PORTAL_ESCALA_CHAVE não corresponde à da função escala_faturaclaro.', configurar: true }
    return { erro: `O Portal do Colaborador respondeu com erro ${res.status}.` }
  }
  const rows = await res.json().catch(() => null)
  if (!Array.isArray(rows)) return { erro: 'O Portal do Colaborador devolveu uma resposta inválida.' }
  return { linhas: rows.map(linhaDoPortal).filter(Boolean) }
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

// Área pela designação do turno no portal ("Receção manhã", "Limpeza 7h00"); sem designação fica "Outros".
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

// Reforço da manhã: com só 1 rececionista no turno das 7h, o Daniel ou o Joel vão das 8h às 12h.
// Quem vai fica na tabela reforco_manha (supabase/23_reforco_manha.sql).
export const TABELA_REFORCO = 'reforco_manha'
export const REFORCO_PESSOAS = ['Daniel', 'Joel']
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

// Para o Perguntar: dias com reforço necessário e quem vai ({ data: pessoa }).
export function diasComReforco(linhas, quemVai = {}) {
  const dias = [...new Set(linhas.map(l => l.data))].sort()
  return dias.filter(d => precisaReforco(linhas, d)).map(d => ({
    data: d,
    rececionistas_de_manha: rececionistasDaManha(linhas, d).map(l => l.pessoa),
    quem_vai_8h_12h: quemVai[d] || null,
  }))
}
