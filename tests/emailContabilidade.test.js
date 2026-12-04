import { describe, expect, it } from 'vitest'
import { gmailQuery, isReciboVencimento } from '../src/lib/emailFaturas.js'
import { juntarRecibos } from '../src/lib/recibos.js'
import { matchInvoicesToBank, paidInCashInstead, planAutoUpdates } from '../src/lib/autoInvoices.js'

describe('email da contabilidade', () => {
  it('reconhece os recibos de vencimento do contabilista', () => {
    expect(isReciboVencimento({ nome_ficheiro: 'Lst_20260730_16530566.pdf' })).toBe(true)
    expect(isReciboVencimento({ nome_ficheiro: 'recibos.pdf', remetente: 'AGP <agp.facontima@gmail.com>', assunto: 'recibos retificados' })).toBe(true)
    expect(isReciboVencimento({ nome_ficheiro: 'FT 2026-123.pdf', remetente: 'agp.facontima@gmail.com', assunto: 'fatura honorários' })).toBe(false)
    expect(isReciboVencimento({ nome_ficheiro: 'fatura.pdf', remetente: 'Pingo Doce <x@pingodoce.pt>', assunto: 'Recibo' })).toBe(false)
    const q = gmailQuery(30)
    expect(q).toContain('recibos')
    expect(q).toContain('from:agp.facontima@gmail.com')
  })

  it('o recibo corrigido mais recente de cada pessoa substitui o anterior', () => {
    const r = (codigo, nome, pago) => ({ codigo, nome, pago, rubricas: {}, vencimento: 900 })
    const grupos = juntarRecibos([
      { ficheiro: 'Lst_20261030_1.pdf', recebido: '2026-10-30T10:00:00Z', ano: 2026, mes: 10, recibos: [r(1, 'Fábio', 700), r(2, 'Silvia', 800), r(3, 'Kevin', 600)] },
      { ficheiro: 'Lst_20261102_1.pdf', recebido: '2026-11-02T09:00:00Z', ano: 2026, mes: 10, recibos: [r(1, 'Fábio', 750)] },
      { ficheiro: 'Lst_20260930_1.pdf', recebido: '2026-09-30T10:00:00Z', ano: 2026, mes: 9, recibos: [r(1, 'Fábio', 690)] },
      { ficheiro: 'Lst_20261103_1.pdf', recebido: '2026-11-03T09:00:00Z', ano: 2026, mes: 10, recibos: [r(2, 'Silvia', 810)] },
    ])
    expect(grupos.map(g => g.mes)).toEqual([10, 9])
    const out = grupos[0]
    expect(out.recibos.map(x => [x.nome, x.pago])).toEqual([['Fábio', 750], ['Silvia', 810], ['Kevin', 600]])
    expect(out.substituidos.map(s => s.nome)).toEqual(['Fábio', 'Silvia'])
    expect(out.ficheiros).toHaveLength(3)
    expect(grupos[1].recibos[0].pago).toBe(690)
  })
})

describe('Pingo Doce do email', () => {
  const pd = o => ({ id: 1, origem: 'manual', estado: 'Por validar', pagamento: 'CGD', categoria_id: null, bank_transaction_id: null, payment_id: null,
    fornecedor: 'Pingo Doce - Distribuição Alimentar', valor: 23.45, data: '2026-11-10', observacoes: 'NIF do fornecedor: 500829993\nRecebida por email de Pingo Doce.', ...o })
  const tx = (id, data_mov, valor, descricao = 'PINGO DOCE DUQUE D A 0000833311') => ({ id, data_mov, valor, descricao })

  it('liga ao movimento da CGD quando existe', () => {
    expect(matchInvoicesToBank([pd()], [tx(5, '2026-11-11', 23.45)])).toEqual([{ invoiceId: 1, txId: 5 }])
  })
  it('sem movimento e com o extrato já depois da compra passa a numerário', () => {
    const txs = [tx(5, '2026-11-11', 10), tx(6, '2026-11-20', 4, 'COMPRA OUTRA')]
    expect(paidInCashInstead(pd(), txs, '2026-11-20')).toBe(true)
    const plan = planAutoUpdates({ invoices: [pd({ categoria_id: 2 })], transactions: txs, categories: [{ id: 2, nome: 'Supermercado — Pingo Doce' }], now: '2026-12-04T10:00:00Z' })
    expect(plan.invoices).toHaveLength(1)
    expect(plan.invoices[0].patch.pagamento).toBe('Numerário')
    expect(plan.invoices[0].patch.observacoes).toMatch(/Recebida por email[\s\S]*passou a numerário/)
  })
  it('espera enquanto o extrato não chega à data da compra (mais 7 dias)', () => {
    expect(paidInCashInstead(pd(), [tx(6, '2026-11-15', 4, 'X')], '2026-11-15')).toBe(false)
  })
  it('não mexe noutros fornecedores, nas que não vieram do email, nem nas já em numerário ou por pagar', () => {
    const txs = [tx(6, '2026-11-30', 4, 'X')]
    expect(paidInCashInstead(pd({ fornecedor: 'Continente' }), txs, '2026-11-30')).toBe(false)
    expect(paidInCashInstead(pd({ observacoes: 'Adicionada arrastando o ficheiro.' }), txs, '2026-11-30')).toBe(false)
    expect(paidInCashInstead(pd({ pagamento: 'Numerário' }), txs, '2026-11-30')).toBe(false)
    expect(paidInCashInstead(pd({ pagamento: 'Por pagar' }), txs, '2026-11-30')).toBe(false)
    expect(paidInCashInstead(pd({ bank_transaction_id: 9 }), txs, '2026-11-30')).toBe(false)
  })
  it('com dois movimentos possíveis não passa a numerário (está no banco, só não se sabe qual)', () => {
    const txs = [tx(5, '2026-11-11', 23.45), tx(7, '2026-11-12', 23.45), tx(8, '2026-11-30', 1, 'X')]
    expect(paidInCashInstead(pd(), txs, '2026-11-30')).toBe(false)
  })
  it('a foto da receção com o PDF do email junto também conta', () => {
    expect(paidInCashInstead(pd({ origem: 'rececao', observacoes: 'Ficheiro do email junto (Pingo Doce).' }), [tx(8, '2026-11-30', 1, 'X')], '2026-11-30')).toBe(true)
  })
})

describe('tratar automaticamente', () => {
  it('pagamento por remetente', async () => {
    const { pagamentoAutomatico } = await import('../src/lib/emailFaturas.js')
    expect(pagamentoAutomatico('CUR Gás Natural <no-reply@fe.curgasnatural.pt>')).toBe('CGD')
    expect(pagamentoAutomatico('apoiocliente@vodafone.pt')).toBe('CGD')
    expect(pagamentoAutomatico('Pingo Doce <faturas@pingodoce.pt>')).toBe('CGD-cartao')
    expect(pagamentoAutomatico('Makro <x@makro.pt>')).toBe('')
    expect(pagamentoAutomatico('CUR <faturas@cur.pt>')).toBe('CGD')
    expect(pagamentoAutomatico('Securitas <x@securitas.pt>')).toBe('')
  })
})
