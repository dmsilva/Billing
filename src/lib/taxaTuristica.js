// Taxa turística (declaração mensal ao Município de Lisboa).
// Os cálculos vêm da app de caixa (GET /api/taxa-turistica?month=AAAA-MM com o cabeçalho x-taxa-key).
// Este ficheiro é usado no servidor (netlify/functions/taxa-turistica.mjs) e no navegador (página).

export const CAIXA_URL_PADRAO = 'https://caixa-chaletdavila.netlify.app'
export const TABELA_TAXA = 'taxa_turistica_meses'
export const TOTAL_CAMPOS = 14
export const ESTADOS_TAXA = { por_entregar: 'Por entregar', pago: 'Pago' }

const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/
export const mesValido = mes => MES_RE.test(String(mes || ''))

// Mês anterior ao de uma data AAAA-MM-DD (a declaração é sempre do mês que acabou).
export function mesAnterior(hojeIso) {
  const [a, m] = hojeIso.slice(0, 7).split('-').map(Number)
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
}

// "5_dormidas_para_taxa" → "Dormidas para taxa"
export function rotuloDaChave(chave) {
  const texto = String(chave).replace(/^\d+_/, '').replace(/_/g, ' ').trim()
  return texto ? texto[0].toUpperCase() + texto.slice(1) : ''
}

const eValor = chave => /valor|juros|montante|euro|comiss/i.test(chave)

// Lista dos campos 1 a 14 pela ordem do formulário, a partir do objeto que a caixa devolve.
// Campos em falta aparecem com valor null (a página mostra "—").
export function camposDoFormulario(campos) {
  const porNumero = new Map()
  for (const [chave, valor] of Object.entries(campos || {})) {
    const m = /^(\d+)_/.exec(chave)
    if (m) porNumero.set(Number(m[1]), { chave, valor })
  }
  const maximo = Math.max(TOTAL_CAMPOS, ...porNumero.keys())
  return Array.from({ length: maximo }, (_, i) => {
    const n = i + 1
    const c = porNumero.get(n)
    const valor = c == null || c.valor === '' || c.valor == null ? null : Number(c.valor)
    return {
      numero: n,
      chave: c?.chave || null,
      rotulo: c ? rotuloDaChave(c.chave) : `Campo ${n}`,
      valor: Number.isFinite(valor) ? valor : null,
      dinheiro: c ? eValor(c.chave) : false,
    }
  })
}

// Valor a entregar (campo 14, sem juros).
export function valorAEntregar(campos) {
  const c = camposDoFormulario(campos).find(x => x.numero === 14)
  return c?.valor ?? null
}

// Avisos podem vir como texto ou como objeto ({ tipo, mensagem, documento, ... }).
export function textoAviso(aviso) {
  if (aviso == null) return ''
  if (typeof aviso !== 'object') return String(aviso)
  const principal = aviso.mensagem || aviso.message || aviso.descricao || aviso.texto || aviso.motivo || ''
  const resto = Object.entries(aviso)
    .filter(([k, v]) => !['mensagem', 'message', 'descricao', 'texto', 'motivo'].includes(k) && v != null && typeof v !== 'object')
    .map(([k, v]) => `${rotuloDaChave(k)}: ${v}`)
  return [principal, ...resto].filter(Boolean).join(' · ')
}

export function listaAvisos(avisos) {
  if (!avisos) return []
  if (Array.isArray(avisos)) return avisos.map(textoAviso).filter(Boolean)
  if (typeof avisos === 'object') {
    // Ex.: { rascunhos: [...], anulados_com_taxa: [...] }
    return Object.entries(avisos).flatMap(([grupo, v]) => {
      const itens = Array.isArray(v) ? v : [v]
      return itens.map(textoAviso).filter(Boolean).map(t => `${rotuloDaChave(grupo)}: ${t}`)
    })
  }
  return [String(avisos)]
}

// Colunas a mostrar na tabela de documentos (as chaves simples do primeiro documento).
export function colunasDocumentos(documentos, maximo = 8) {
  const vistos = []
  for (const d of documentos || []) {
    for (const [k, v] of Object.entries(d || {})) {
      if (v !== null && typeof v === 'object') continue
      if (!vistos.includes(k)) vistos.push(k)
    }
    if (vistos.length >= maximo) break
  }
  return vistos.slice(0, maximo)
}

// Pedido à app de caixa — só no servidor (a chave nunca chega ao navegador).
// Devolve { dados } ou { status, erro }.
export async function pedirTaxaACaixa({ mes, url, chave, fetchImpl = fetch }) {
  if (!mesValido(mes)) return { status: 400, erro: 'Mês inválido. Usa o formato AAAA-MM.' }
  if (!chave) return { status: 503, erro: 'Falta a variável TAXA_KEY no Netlify da Fatura Chalet.', configurar: true }
  const base = String(url || CAIXA_URL_PADRAO).replace(/\/+$/, '')
  let res
  try {
    res = await fetchImpl(`${base}/api/taxa-turistica?month=${mes}`, { headers: { 'x-taxa-key': String(chave).trim(), accept: 'application/json' } })
  } catch {
    return { status: 502, erro: 'Não foi possível falar com a app de caixa. Tenta outra vez.' }
  }
  if (res.status === 401 || res.status === 403) return { status: 502, erro: 'A app de caixa recusou o acesso: a TAXA_KEY tem de ser igual nos dois sites e a caixa tem de estar publicada depois de a criar.', configurar: true }
  if (res.status === 400) return { status: 400, erro: 'A app de caixa diz que o mês é inválido.' }
  if (res.status === 404) return { status: 502, erro: 'A app de caixa ainda não tem a taxa turística publicada.' }
  const corpo = await res.json().catch(() => null)
  if (!res.ok || !corpo || typeof corpo !== 'object') return { status: 502, erro: `A app de caixa respondeu com erro ${res.status}.` }
  return { dados: corpo }
}
