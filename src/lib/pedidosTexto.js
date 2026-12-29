// Pedidos dos colaboradores escritos à mão, de uma vez, numa caixa de texto. Ex.:
//   "Nádia folga a 19
//    Galia férias de 7 a 13, René não pode 3 e 4
//    Erik prefere manhãs de 1 a 15; Joelma folga às sextas"
// Lê sem IA (regras simples): devolve os pedidos que percebeu, para confirmar antes de entrarem,
// e as partes que não percebeu.
import { norm } from './ordenados.js'
import { datasEntre } from './horario.js'

const TIPOS = [
  ['ferias', /\bferias\b/],
  ['indisponivel', /\b(nao pode|nao vem|nao consegue|indisponivel|impedid[oa])\b/],
  ['folga', /\b(folgas?|livre|descanso|de fora)\b/],
  ['N', /\b(noites?|noturno|nocturno)\b/],
  ['T', /\b(tardes?)\b/],
  ['M', /\b(manhas?)\b/],
]
const SEMANA = [['domingo', 0], ['segunda', 1], ['terca', 2], ['quarta', 3], ['quinta', 4], ['sexta', 5], ['sabado', 6]]

// Distância de edição curta, para "Galina" → Galia, "Nadia" → Nádia.
function distancia(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) m[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return m[a.length][b.length]
}

// Pessoa da equipa a que a palavra se refere (nome completo, primeiro nome ou parecido).
function pessoaDe(palavra, equipa) {
  const w = norm(palavra)
  if (w.length < 3) return null
  const exatas = equipa.filter(p => norm(p.nome) === w || norm(p.nome).split(' ')[0] === w)
  if (exatas.length === 1) return exatas[0]
  if (w.length < 4) return null
  const perto = equipa.map(p => ({ p, d: distancia(w, norm(p.nome).split(' ')[0]) })).filter(x => x.d <= (w.length >= 6 ? 2 : 1)).sort((a, b) => a.d - b.d)
  return perto.length && (perto.length === 1 || perto[0].d < perto[1].d) ? perto[0].p : null
}

const pad = n => String(n).padStart(2, '0')

// Dias do mês (AAAA-MM) referidos num pedaço de texto: "19", "19/02", "de 7 a 13", "3, 4 e 5", "às sextas".
export function diasDoTexto(texto, mes) {
  const [ano, m] = mes.split('-').map(Number)
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate()
  const iso = (d, mm) => {
    const mesD = mm ? Number(mm) : m
    const anoD = mesD < m - 6 ? ano + 1 : mesD > m + 6 ? ano - 1 : ano
    const fim = new Date(Date.UTC(anoD, mesD, 0)).getUTCDate()
    return d >= 1 && d <= fim && mesD >= 1 && mesD <= 12 ? `${anoD}-${pad(mesD)}-${pad(d)}` : null
  }
  // Tira as horas ("8h", "8:00", "às 7h") para não as confundir com dias.
  let t = norm(texto).replace(/\b\d{1,2}\s*(h\d{0,2}|:\d{2})\b/g, ' ')
  const dias = new Set()
  t = t.replace(/\b(\d{1,2})(?:\/(\d{1,2}))?\s*(?:a|ate|ao|-|–)\s*(?:dia\s*)?(\d{1,2})(?:\/(\d{1,2}))?\b/g, (_, a, ma, b, mb) => {
    const de = iso(Number(a), ma || mb), ate = iso(Number(b), mb || ma)
    if (de && ate && de <= ate) for (const d of datasEntre(de, ate)) dias.add(d)
    return ' '
  })
  for (const [, d, mm] of t.matchAll(/\b(\d{1,2})(?:\/(\d{1,2}))?\b/g)) { const x = iso(Number(d), mm); if (x) dias.add(x) }
  if (!dias.size) {
    // "às sextas", "todos os sábados", "sexta": todos esses dias do mês.
    const semana = SEMANA.filter(([n]) => new RegExp(`\\b${n}s?(-feiras?)?\\b`).test(t)).map(([, i]) => i)
    if (/\bfins? de semana\b/.test(t)) semana.push(0, 6)
    for (let d = 1; d <= ultimo; d++) if (semana.includes(new Date(Date.UTC(ano, m - 1, d)).getUTCDay())) dias.add(`${mes}-${pad(d)}`)
  }
  return [...dias].sort()
}

// Dias seguidos → intervalos { de, ate }.
function intervalos(dias) {
  const r = []
  for (const d of dias) {
    const ult = r[r.length - 1]
    const seguinte = ult && new Date(Date.parse(`${ult.ate}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
    if (ult && seguinte === d) ult.ate = d; else r.push({ de: d, ate: d })
  }
  return r
}

export function lerPedidosTexto(texto, h) {
  const equipa = h.equipa.filter(p => p.ativo !== false)
  const pedidos = [], naoPercebi = []
  const linhas = String(texto || '').split(/\n|;|\.(?=\s|$)/).map(l => l.trim()).filter(Boolean)
  for (const linha of linhas) {
    // Cada nome da equipa abre um pedido novo; nomes seguidos ("Nádia e Joelma") partilham o mesmo pedido.
    const palavras = [...linha.matchAll(/[\p{L}]+/gu)]
    const nomes = palavras.map(w => ({ p: pessoaDe(w[0], equipa), i: w.index, fim: w.index + w[0].length })).filter(x => x.p)
    if (!nomes.length) { naoPercebi.push({ texto: linha, motivo: 'não encontrei o nome de ninguém da equipa' }); continue }
    const grupos = []
    for (const n of nomes) {
      const g = grupos[grupos.length - 1]
      if (g && /^[\s,e]*$/i.test(linha.slice(g.fim, n.i))) { g.pessoas.push(n.p); g.fim = n.fim } else grupos.push({ pessoas: [n.p], i: n.i, fim: n.fim })
    }
    grupos.forEach((g, k) => {
      const pedaco = linha.slice(g.fim, k + 1 < grupos.length ? grupos[k + 1].i : undefined)
      const original = linha.slice(g.i, k + 1 < grupos.length ? grupos[k + 1].i : undefined).replace(/[,\s]+$/, '')
      const p = norm(pedaco)
      const tipo = TIPOS.find(([, re]) => re.test(p))?.[0]
      const dias = diasDoTexto(pedaco, h.mes).filter(d => d >= h.inicio && d <= h.fim)
      if (!tipo) { naoPercebi.push({ texto: original, motivo: 'não percebi se é folga, férias, não pode ou preferência de turno' }); return }
      if (!dias.length) { naoPercebi.push({ texto: original, motivo: `não percebi os dias (ou não são de ${h.mes.slice(5)}/${h.mes.slice(0, 4)})` }); return }
      for (const pessoa of g.pessoas) {
        for (const iv of intervalos(dias)) pedidos.push({ pessoa: pessoa.nome, tipo, de: iv.de, ate: iv.ate, nota: original.trim() })
      }
    })
  }
  return { pedidos, naoPercebi }
}
