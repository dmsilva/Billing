// Tratar sozinha a fila "Faturas do email" (função agendada no Netlify, sem ninguém carregar em nada).
// Mesmas regras do botão "Tratar automaticamente": grava as novas e completas (as pagas entram validadas),
// junta o PDF às que a receção já registou, ignora as que não têm o NIF da empresa e deixa as duvidosas para rever.
// Lógica pura, testável; a função do Netlify só lê/grava.
import { buildDraft, clienteEmpresa, findInvoiceDuplicates, sameInvoice } from './invoiceDrop.js'
import { NUMERARIO_SEM_EXTRATO, supplierKey } from './autoInvoices.js'
import { isReciboVencimento, pagamentoAutomatico, senderName } from './emailFaturas.js'

export const LIMITE_POR_VEZ = 25
// Uma fatura que ficou para rever não volta a ser lida sozinha (cada leitura custa dinheiro).
export const elegivel = row => row && row.estado === 'pendente' && !row.auto_tentado_em && !isReciboVencimento(row)

export function prepararRascunho({ row, leitura, invoices = [], properties = [], rules = [], today }) {
  const draft = buildDraft({ qr: null, leitura: leitura || null, invoices, properties, rules, today })
  draft.emailDe = senderName(row.remetente) || 'email'
  const pagamento = pagamentoAutomatico(row.remetente)
  if (pagamento && !draft.regraPagamento) {
    draft.pagamento = pagamento === 'CGD-cartao' ? 'CGD' : pagamento
    draft.debitoDireto = pagamento === 'CGD' && !NUMERARIO_SEM_EXTRATO.test(supplierKey(draft.fornecedor))
  }
  draft.clienteEmpresa = clienteEmpresa(draft)
  return draft
}

// { acao: 'ignorar' | 'juntar' | 'gravar' | 'rever', alvo?, motivo }
export function decidir(draft, invoices = []) {
  if (draft.clienteEmpresa === 'nao') return { acao: 'ignorar', motivo: 'Não tem o NIF da empresa.' }
  if (draft.clienteEmpresa === '?') return { acao: 'rever', motivo: 'Não consegui confirmar o NIF da empresa.' }
  const dups = findInvoiceDuplicates(draft, invoices)
  const alvo = sameInvoice(dups)
  if (alvo) return { acao: 'juntar', alvo, motivo: 'Já estava registada: juntei o PDF do email.' }
  if (dups.length) return { acao: 'rever', motivo: 'Parece repetida de uma fatura já registada.' }
  const falta = [!draft.data && 'data', !String(draft.fornecedor || '').trim() && 'fornecedor', !draft.valor && 'valor', !draft.pagamento && 'pagamento'].filter(Boolean)
  if (falta.length) return { acao: 'rever', motivo: `Falta: ${falta.join(', ')}.` }
  return { acao: 'gravar', motivo: 'Gravada sozinha.' }
}

// Observações a acrescentar à fatura a que se junta o PDF do email.
export function observacoesJuntar(target, draft) {
  const obs = String(target.observacoes || '')
  const extra = [
    draft.nif && !obs.includes(draft.nif) && `NIF do fornecedor: ${draft.nif}`,
    draft.atcud && !obs.includes(draft.atcud) && `ATCUD: ${draft.atcud}`,
    `Ficheiro do email junto${draft.emailDe ? ` (${draft.emailDe})` : ''}.`,
  ].filter(Boolean)
  return [obs.trim(), ...extra].filter(Boolean).join('\n')
}
