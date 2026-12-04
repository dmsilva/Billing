// Conferência e classificação automáticas das faturas.
//  - Categoria: primeiro a que já foi usada para o mesmo fornecedor, depois regras por nome.
//  - Extrato: a fatura enviada pela receção liga-se à saída CGD com o mesmo valor (de 2 dias
//    antes a 7 depois da data da fatura) e com o nome do fornecedor no texto do banco, só
//    quando a correspondência é única dos dois lados.
import { daysBetween } from './dates.js'
import { sameAmount } from './money.js'
import { ruleCategory } from './bankImport.js'

const norm = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

// Palavras que não identificam o fornecedor.
const STOP = new Set(['LDA', 'SA', 'UNIPESSOAL', 'UNIP', 'COMERCIO', 'COM', 'DISTRIBUICAO', 'SOCIEDADE', 'PORTUGAL', 'PORTUGUESA', 'LISBOA', 'LOJA', 'ALIMENTAR', 'ALIMENTARES', 'RESTAURACAO', 'SERVICOS', 'EMPRESA', 'COMPANHIA'])
export const supplierKey = s => norm(s).split(' ').filter(w => w && !STOP.has(w)).join(' ')
// Palavras genéricas (o tipo de loja) não chegam para dizer que o movimento é deste fornecedor.
const GENERIC = new Set(['PADARIA', 'PASTELARIA', 'FARMACIA', 'SUPERMERCADO', 'HIPERMERCADOS', 'HIPERMERCADO', 'MERCEARIA', 'RESTAURANTE', 'CAFE', 'TALHO', 'FRUTARIA', 'DROGARIA', 'FERRAGENS', 'COMPRA', 'PAGAMENTO', 'TRANSFERENCIA'])
const supplierWords = s => supplierKey(s).split(' ').filter(w => w.length >= 4 && !GENERIC.has(w))

// [expressão sobre o nome do fornecedor, categoria]
export const INVOICE_RULES = [
  [/PINGO DOCE/, 'Supermercado — Pingo Doce'],
  [/CONTINENTE|MODELO CONTINENTE/, 'Supermercado — Continente'],
  [/\bLIDL\b/, 'Supermercado — Lidl'],
  [/\bMAKRO\b/, 'Supermercado — Makro'],
  [/PADARIA PORTUGUESA/, 'Padaria Portuguesa'],
  // Grão de Trigo: o pão e os bolos do pequeno-almoço (pedido do Daniel, 2026-11-05).
  [/GRAO (DE )?TRIGO|GRAOTRIGO/, 'Pequeno-almoço / pastelaria'],
  [/PADARIA|PANIFICA|PADEIR/, 'Fornecedor — padeiro / Grão Trigo'],
  [/PASTELARIA|CONFEITARIA/, 'Pequeno-almoço / pastelaria'],
  [/\bIKEA\b/, 'IKEA'],
  [/FARMACIA/, 'Farmácia'],
  [/\bEDP\b/, 'Eletricidade / EDP'],
  [/ENDESA/, 'Eletricidade / Endesa'],
  [/VODAFONE/, 'Telecomunicações — Vodafone'],
  [/AMAZON/, 'Compras online / Amazon'],
  [/\bCTT\b/, 'CTT / Correios'],
  [/LEROY MERLIN|BRICOMARCHE|\bAKI\b|MAXMAT/, 'Manutenção / bricolage'],
  [/SKLUM|MAISONS DU MONDE|ZARA HOME|JYSK/, 'Mobiliário / decoração'],
  [/WORTEN|FNAC|MEDIA MARKT/, 'Equipamento / eletrónica'],
  [/STARLINE/, 'Sistema de reservas (Starline)'],
  [/HETIENE/, 'Fornecedor — fruta (Hetiene Faria)'],
]

const UNCLASSIFIED = new Set(['Por classificar', 'Outros / por classificar'])
export const isUnclassified = (categoriaId, categoriesById) => !categoriaId || UNCLASSIFIED.has(categoriesById.get(categoriaId)?.nome)

// Categoria mais usada por fornecedor, a partir das faturas já classificadas.
export function categoryHistory(invoices, categoriesById) {
  const counts = new Map()
  for (const i of invoices) {
    if (isUnclassified(i.categoria_id, categoriesById) || i.estado === 'Rejeitada') continue
    const k = supplierKey(i.fornecedor)
    if (!k) continue
    const m = counts.get(k) || new Map()
    m.set(i.categoria_id, (m.get(i.categoria_id) || 0) + 1)
    counts.set(k, m)
  }
  const best = new Map()
  for (const [k, m] of counts) best.set(k, [...m].sort((a, b) => b[1] - a[1])[0][0])
  return best
}

// Igual a public.chave_fornecedor (supabase/14_regras_fornecedor.sql):
// minúsculas, sem acentos, sem "de/da/do" e sem espaços. "Grão de Trigo, Lda" → "graotrigolda".
const LINKS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E'])
export const ruleKey = s => norm(s).split(' ').filter(w => w && !LINKS.has(w)).join('').toLowerCase()

// Regras por fornecedor (tabela regras_fornecedor): a mais específica que sirva, como public.regra_do_fornecedor.
export function ruleFor(fornecedor, rules = []) {
  const k = ruleKey(fornecedor)
  if (k.length < 3) return null
  const hit = rules.map(r => ({ r, chave: r.chave || ruleKey(r.fornecedor) }))
    .filter(({ chave }) => chave.length >= 3 && k.includes(chave))
    .sort((a, b) => b.chave.length - a.chave.length || a.r.id - b.r.id)[0]
  return hit?.r ?? null
}
export const ruleCategoryFor = (fornecedor, rules = []) => ruleFor(fornecedor, rules)?.categoria_id ?? null

export function suggestInvoiceCategory(inv, history, categories, rules = []) {
  const fixed = ruleCategoryFor(inv.fornecedor, rules)
  if (fixed) return fixed
  const k = supplierKey(inv.fornecedor)
  if (k && history.has(k)) return history.get(k)
  const name = norm(inv.fornecedor)
  if (!name) return null
  const nome = INVOICE_RULES.find(([re]) => re.test(name))?.[1] || ruleCategory(name)
  return nome ? categories.find(c => c.nome.toLowerCase() === nome.toLowerCase())?.id ?? null : null
}

// O texto do banco menciona o fornecedor (alguma palavra com 4 ou mais letras).
export function mentionsSupplier(fornecedor, descricao) {
  const d = ` ${norm(descricao)} `
  return supplierWords(fornecedor).some(w => d.includes(` ${w}`))
}

// Faturas do email gravadas como débito direto: o débito no banco pode vir semanas depois da fatura.
export const isDirectDebit = i => /Paga por débito direto/.test(i.observacoes || '')
// Faturas que vieram do email (gravadas da fila ou com o PDF do email junto a uma foto da receção).
export const fromEmail = i => /Recebida por email|Ficheiro do email junto/.test(i.observacoes || '')
export const canAutoMatch = i => (i.origem === 'rececao' || isDirectDebit(i) || fromEmail(i)) && !i.bank_transaction_id && !i.payment_id && i.pagamento !== 'Por pagar'
  && i.estado !== 'Rejeitada' && i.valor != null && i.data

// Movimentos que podem ser o pagamento desta fatura (mesmo valor, perto da data, nome do fornecedor no texto).
const bankCandidates = (inv, transactions) => transactions.filter(t => {
  if (!sameAmount(Math.abs(Number(t.valor)), Number(inv.valor))) return false
  const d = daysBetween(inv.data, t.data_mov)
  if (d < -2 || d > (isDirectDebit(inv) ? 40 : 7)) return false
  // O valor sozinho não chega (há muitas compras com o mesmo valor): o texto do banco
  // tem de ter o nome do fornecedor.
  return mentionsSupplier(inv.fornecedor, t.descricao)
})

// Pingo Doce do email (Daniel, 2026-12-04): se o extrato da CGD já cobre os dias em que a compra
// apareceria e não há lá nenhum movimento dela, foi paga em numerário.
export const NUMERARIO_SEM_EXTRATO = /PINGO DOCE/
const DIAS_EXTRATO = 7
export function paidInCashInstead(inv, transactions, lastBankDate) {
  if (!lastBankDate || !fromEmail(inv) || !canAutoMatch(inv) || inv.pagamento !== 'CGD' || isDirectDebit(inv)) return false
  if (!NUMERARIO_SEM_EXTRATO.test(supplierKey(inv.fornecedor))) return false
  if (daysBetween(inv.data, lastBankDate) < DIAS_EXTRATO) return false
  return bankCandidates(inv, transactions).length === 0
}

// Pares fatura ↔ movimento sem ambiguidade. used: ids de movimentos já ligados a outra coisa.
export function matchInvoicesToBank(invoices, transactions, used = new Set()) {
  const free = transactions.filter(t => !used.has(t.id))
  const options = new Map()
  for (const inv of invoices.filter(canAutoMatch)) {
    const cands = bankCandidates(inv, free)
    if (cands.length === 1) options.set(inv.id, cands[0].id)
  }
  const perTx = new Map()
  for (const tx of options.values()) perTx.set(tx, (perTx.get(tx) || 0) + 1)
  return [...options].filter(([, tx]) => perTx.get(tx) === 1).map(([invoiceId, txId]) => ({ invoiceId, txId }))
}

// Alterações a gravar: faturas (categoria e/ou ligação ao extrato) e movimentos sem categoria.
export function planAutoUpdates({ invoices, transactions, categories, payments = [], rules = [], userId = null, now = new Date().toISOString() }) {
  const categoriesById = new Map(categories.map(c => [c.id, c]))
  const history = categoryHistory(invoices, categoriesById)
  const used = new Set([...invoices.map(i => i.bank_transaction_id), ...payments.map(p => p.bank_transaction_id)].filter(Boolean))
  const txById = new Map(transactions.map(t => [t.id, t]))
  const invoicePatches = new Map()
  const txPatches = new Map()
  const patch = (id, p) => invoicePatches.set(id, { ...(invoicePatches.get(id) || {}), ...p })

  const categoryOf = new Map()
  for (const inv of invoices) {
    // Os dados migrados (legado) ficam como estão; só se classificam faturas novas.
    if (inv.origem === 'legado' || inv.estado === 'Rejeitada' || !isUnclassified(inv.categoria_id, categoriesById)) { categoryOf.set(inv.id, inv.categoria_id); continue }
    const id = suggestInvoiceCategory(inv, history, categories, rules)
    categoryOf.set(inv.id, id || inv.categoria_id)
    if (id && id !== inv.categoria_id) patch(inv.id, { categoria_id: id })
  }

  const invById = new Map(invoices.map(i => [i.id, i]))
  for (const { invoiceId, txId } of matchInvoicesToBank(invoices, transactions, used)) {
    const validate = invById.get(invoiceId).estado !== 'Validada' ? { estado: 'Validada', validated_by: userId, validated_at: now } : {}
    patch(invoiceId, { bank_transaction_id: txId, pagamento: 'CGD', ...validate })
    const tx = txById.get(txId)
    const cat = categoryOf.get(invoiceId)
    if (cat && !isUnclassified(cat, categoriesById) && isUnclassified(tx.categoria_id, categoriesById)) txPatches.set(txId, { categoria_id: cat })
  }
  const lastBankDate = transactions.reduce((m, t) => (t.data_mov && t.data_mov > m ? t.data_mov : m), '')
  for (const inv of invoices) {
    if (invoicePatches.get(inv.id)?.bank_transaction_id || !paidInCashInstead(inv, transactions, lastBankDate)) continue
    const nota = `Sem movimento no extrato da CGD: passou a numerário (${now.slice(0, 10)}).`
    patch(inv.id, { pagamento: 'Numerário', observacoes: [String(inv.observacoes || '').trim(), nota].filter(Boolean).join('\n') })
  }
  return {
    invoices: [...invoicePatches].map(([id, p]) => ({ id, patch: p })),
    transactions: [...txPatches].map(([id, p]) => ({ id, patch: p })),
  }
}
