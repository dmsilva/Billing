// Envio do horário (tabela horarios) para o Portal do Colaborador, função receber_escala.
// Lógica pura: que dias mandar, comparar com o último envio e ler a resposta do portal.
// A chamada ao portal só acontece no servidor (netlify/functions/enviar-horario.mjs).

export const PORTAL_URL = 'https://zxgpnxrrywbfkokhpisa.supabase.co' // Portal do Colaborador (Supabase)
export const MES_MINIMO = '2027-01' // não se enviam meses anteriores (Daniel, 01/01/2027)
export const MAX_POR_PEDIDO = 1000
export const DIAS_ATRAS = 62
export const DIAS_FRENTE = 400
export const ESTADOS_PORTAL = ['trabalho', 'folga', 'ferias', 'feriado', 'baixa', 'falta', 'indisponivel']
export const FORA_DO_CONTRATO = 'fora do contrato'

const ISO = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^\d{2}:\d{2}$/
const maisDias = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

export const mesValido = mes => /^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '') && mes >= MES_MINIMO

// Nome no horário → { colaborador_id, nome_portal } (tabela horario_portal_pessoas). Sem adivinhar.
export const mapaPessoas = linhas => Object.fromEntries((linhas || []).map(r => [r.nome, r]))

// Célula do horário → dia para o portal (sem colaborador_id). null = não se envia.
export function diaDaCelula(data, c) {
  if (!c || !ESTADOS_PORTAL.includes(c.estado)) return null
  if (c.estado === 'trabalho') {
    if (!HORA.test(c.entrada || '') || !HORA.test(c.saida || '')) return null
    return { data, estado: 'trabalho', entrada: c.entrada, saida: c.saida }
  }
  return { data, estado: c.estado }
}

// Os dias do horário de um mês que vão para o portal. Só os do próprio mês (os dias do mês anterior que
// aparecem no início da grelha vão com o registo desse mês) e nunca antes de janeiro de 2027.
// Os dias "8–12 ✓" da gerência (h.gerencia) não são de ninguém da equipa e não vão.
export function diasParaPortal(h, pessoas) {
  const dias = [], semId = []
  if (!h?.celulas || !mesValido(h.mes)) return { dias, semId }
  const nomes = new Set([...(h.equipa || []).map(p => p.nome), ...Object.keys(h.celulas)])
  for (const nome of nomes) {
    const lista = Object.entries(h.celulas[nome] || {})
      .filter(([d]) => ISO.test(d) && d.slice(0, 7) === h.mes && d >= `${MES_MINIMO}-01`)
      .map(([d, c]) => diaDaCelula(d, c)).filter(Boolean)
    if (!lista.length) continue
    const id = pessoas[nome]?.colaborador_id
    if (!id) { semId.push({ nome, dias: lista.length }); continue }
    for (const d of lista) dias.push({ colaborador_id: id, ...d })
  }
  dias.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.colaborador_id < b.colaborador_id ? -1 : 1))
  return { dias, semId }
}

const chave = d => `${d.colaborador_id}|${d.data}`
const igual = (a, b) => a.estado === b.estado && (a.entrada || null) === (b.entrada || null) && (a.saida || null) === (b.saida || null)

// Dias alterados ou apagados desde o último envio com sucesso (enviados = linhas de horario_portal_enviado do mês).
// Os que deram "fora do contrato" ficam registados e só voltam se a célula mudar.
export function diferencas(dias, enviados) {
  const antes = new Map((enviados || []).map(e => [chave(e), e]))
  const agora = new Set()
  const r = []
  for (const d of dias) {
    agora.add(chave(d))
    const e = antes.get(chave(d))
    if (!e || !igual(d, e)) r.push(d)
  }
  for (const e of enviados || []) if (!agora.has(chave(e))) r.push({ colaborador_id: e.colaborador_id, data: e.data, estado: 'apagado' })
  return r
}

// O portal só aceita datas de 62 dias atrás a 400 dias à frente: os outros ficam de fora (e avisa-se).
export function dentroDasDatas(dias, hoje) {
  const de = maisDias(hoje, -DIAS_ATRAS), ate = maisDias(hoje, DIAS_FRENTE)
  return { ok: dias.filter(d => d.data >= de && d.data <= ate), fora: dias.filter(d => d.data < de || d.data > ate) }
}

export function emBlocos(lista, n = MAX_POR_PEDIDO) {
  const r = []
  for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n))
  return r
}

// Resposta do portal a um bloco → dias gravados sem erro, "fora do contrato" (não se repetem) e erros.
export function lerResposta(bloco, resposta) {
  const erros = Array.isArray(resposta?.erros) ? resposta.erros : []
  const porIndice = new Map()
  for (const e of erros) if (Number.isInteger(e?.indice)) porIndice.set(e.indice, e)
  const ok = [], fora = [], falhas = []
  bloco.forEach((d, i) => {
    const e = porIndice.get(i)
    if (!e) ok.push(d)
    else if (String(e.erro || '').toLowerCase().includes(FORA_DO_CONTRATO)) fora.push({ ...d, erro: e.erro })
    else falhas.push({ ...d, erro: String(e.erro || 'erro sem descrição') })
  })
  // Erros sem índice (não se sabe qual dia): nenhum dia do bloco fica dado como enviado.
  const semIndice = erros.filter(e => !Number.isInteger(e?.indice))
  if (semIndice.length) return { ok: [], fora: [], falhas: bloco.map(d => ({ ...d, erro: String(semIndice[0].erro || 'erro sem descrição') })) }
  return { ok, fora, falhas }
}
