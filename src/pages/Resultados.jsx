import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useFinance } from '../data/useFinance'
import { useFilters } from '../data/FiltersProvider'
import { useMonthOptions } from '../components/FilterBar'
import { Kpi, Panel, Select, useToast } from '../components/ui'
import { useData } from '../data/DataProvider'
import { supabase } from '../supabase'
import { yearResults } from '../lib/finance'
import { euro, parseMoney, sum } from '../lib/money'
import { monthLabel, monthShort } from '../lib/dates'

const euroAxis = v => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k €` : `${v} €`)
const tone = v => (v < 0 ? 'negative' : 'positive')

// Resultados: quanto faturámos, quanto gastámos e o que sobra, mês a mês e no ano.
export default function Resultados() {
  const { all, cash_closes, bank_credits, encargos_pessoal, encargosReady, faturado_oficial, faturadoOficialReady } = useFinance()
  const { filters } = useFilters()
  const monthOptions = useMonthOptions()
  const years = useMemo(() => [...new Set(monthOptions.map(m => m.value.slice(0, 4)))].sort(), [monthOptions])
  const [year, setYear] = useState((filters.month || monthOptions.at(-1)?.value || String(new Date().getFullYear())).slice(0, 4))
  const [open, setOpen] = useState(null)
  const [bonusText, setBonusText] = useState('')
  const y = useMemo(() => yearResults(year, { closes: cash_closes, credits: bank_credits, expenseRows: all, encargos: encargos_pessoal, oficial: faturado_oficial }), [year, cash_closes, bank_credits, all, encargos_pessoal, faturado_oficial])
  const chart = y.months.map(m => ({ ...m, label: monthShort(m.month) }))
  const bonus = parseMoney(bonusText) || 0
  const depoisBonus = sum([y.resultado, -bonus])
  const avisos = y.completos.filter(m => m.semEntradasBanco)

  return (
    <div className="resultados">
      <div className="dash-welcome">
        <div>
          <div className="eyebrow">RESULTADOS</div>
          <h2>Faturado, despesas e lucro</h2>
          <p>Quanto entrou, quanto saiu e o que sobra, mês a mês e no ano.</p>
        </div>
        <div className="dash-month">
          <span>Ano</span>
          <Select value={year} onChange={setYear} options={years.length ? years : [year]} aria-label="Ano" />
        </div>
      </div>

      <div className="dash-kpis">
        <Kpi color="green" icon="↗" label={`Faturado em ${year}`} value={euro(y.faturado)} note={y.comDados.some(m => m.oficial) ? `Caixa + banco; InvoiceXpress em ${y.comDados.filter(m => m.oficial).map(m => monthShort(m.month)).join(', ')}` : 'Caixa diária + entradas no banco'} />
        <Kpi color="orange" icon="↘" label={`Despesas em ${year}`} value={euro(y.despesas)} note="Saídas CGD + pagamentos em numerário" />
        <Kpi color={y.resultado < 0 ? 'red' : 'blue'} icon="=" label={y.resultado < 0 ? 'Prejuízo do ano' : 'Lucro do ano'} value={euro(y.resultado)} note={y.faturado ? `Margem de ${Math.round((y.resultado / y.faturado) * 100)}%` : 'Sem faturado registado'} />
        <Kpi color="purple" icon="!" label="Meses com prejuízo" value={`${y.mesesComPrejuizo.length} de ${y.completos.length}`} note={y.mesesComPrejuizo.map(monthShort).join(', ') || 'Nenhum'} />
      </div>

      {y.incompletos.length > 0 && (
        <div className="notice warn">
          Os totais do ano contam só os meses com caixa diária e extrato da CGD importados ({y.completos.map(m => monthShort(m.month)).join(', ') || 'nenhum ainda'}). Sem resultado por falta de dados: {y.incompletos.map(m => `${monthShort(m.month)} (${m.semCaixa ? 'falta a caixa diária' : 'falta o extrato da CGD'})`).join(' · ')}. Importa o extrato desses meses em CGD / Extrato para os incluir.
        </div>
      )}
      {avisos.length > 0 && (
        <div className="notice warn">Sem entradas do banco importadas em {avisos.map(m => monthShort(m.month)).join(', ')}: Expedia, Booking e transferências desses meses ainda não estão no faturado.</div>
      )}

      <Panel title="Mês a mês" hint="Verde = faturado · laranja = despesas">
        <div className="chart-box">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eee9eb" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#8e7d85' }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={euroAxis} tick={{ fontSize: 10, fill: '#8e7d85' }} axisLine={false} tickLine={false} width={52} />
              <Tooltip formatter={(v, n) => [euro(v), n]} labelFormatter={(_, p) => (p?.[0] ? monthLabel(p[0].payload.month) : '')} cursor={{ fill: '#faf3f6' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="faturado" name="Faturado" fill="#15905f" radius={[6, 6, 0, 0]} />
              <Bar dataKey="despesas" name="Despesas" fill="#f28b31" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="tablewrap">
          <table className="mini-table result-table">
            <thead><tr><th>Mês</th><th className="money">Caixa diária</th><th className="money">Entradas no banco</th><th className="money">Faturado</th><th className="money">Despesas</th><th className="money">Resultado</th></tr></thead>
            <tbody>
              {y.comDados.length ? y.comDados.map(m => (
                <MonthRows key={m.month} m={m} open={open === m.month} onToggle={() => setOpen(open === m.month ? null : m.month)} />
              )) : <tr><td colSpan={6} className="emptybox">Sem dados neste ano.</td></tr>}
            </tbody>
            {y.comDados.length > 0 && (
              <tfoot><tr><th>Total {year}{y.incompletos.length > 0 && <div className="muted small">só meses completos</div>}</th><th className="money">{euro(sum(y.completos.map(m => m.caixa.total)))}</th><th className="money">{euro(sum(y.completos.map(m => m.banco)))}</th><th className="money">{euro(y.faturado)}</th><th className="money">{euro(y.despesas)}</th><th className={`money ${tone(y.resultado)}`}>{euro(y.resultado)}</th></tr></tfoot>
            )}
          </table>
        </div>
        <div className="hint">Clica num mês para ver o detalhe.</div>
      </Panel>

      <OficialPanel months={y.months.filter(m => m.faturado || m.despesas || m.oficial)} ready={faturadoOficialReady} />

      <EncargosPanel months={y.comDados} ready={encargosReady} />

      <div className="twocol">
        <Panel title="Bónus de fim de ano" hint="Simula quanto podes pagar sem ficar em prejuízo.">
          <div className="bonus-grid">
            <div><span>Resultado do ano até agora</span><strong className={tone(y.resultado)}>{euro(y.resultado)}</strong></div>
            <div><span>Custo com pessoal no ano</span><strong>{euro(y.pessoal)}</strong><small className="muted">Salários {euro(y.salarios)} + TSU e IRS {euro(sum([y.pessoal, -y.salarios]))}</small></div>
            <label><span>Bónus a pagar</span><input inputMode="decimal" value={bonusText} onChange={e => setBonusText(e.target.value)} placeholder="Ex.: 3000" /></label>
            <div><span>Resultado depois do bónus</span><strong className={tone(depoisBonus)}>{euro(depoisBonus)}</strong></div>
          </div>
          <div className="hint">
            {y.resultado <= 0
              ? 'Neste momento o ano está em prejuízo: um bónus aumentaria o prejuízo.'
              : bonus > 0
                ? `O bónus representa ${Math.round((bonus / y.resultado) * 100)}% do lucro${y.pessoal ? ` e ${Math.round((bonus / y.pessoal) * 100)}% do custo com pessoal do ano` : ''}.`
                : 'Escreve um valor para ver como fica o resultado.'}
            {' '}Conta só com os meses já registados.
          </div>
        </Panel>
        <Panel title="Como é calculado">
          <ul className="calc-list">
            <li><strong>Faturado</strong> = tudo o que a receção registou na caixa diária (dinheiro, CV, MB, City MB) + entradas no banco que não passam pela caixa (Expedia, Booking, Airbnb, Stripe, transferências de hóspedes).</li>
            <li>Num mês com <strong>faturado oficial do InvoiceXpress</strong> (quadro “Faturado oficial”), o faturado é esse total; a caixa diária e as entradas do banco desse mês ficam só para conferência e não se somam.</li>
            <li>Os créditos <strong>TPA / Multibanco</strong> e os <strong>depósitos</strong> não contam outra vez: são o dinheiro da caixa a chegar ao banco. As entradas marcadas como “não conta” também ficam fora.</li>
            <li><strong>Despesas</strong> = saídas da conta CGD (sem transferências entre empresas) + faturas pagas em numerário. Faturas pagas por CGD não somam outra vez.</li>
            <li>A <strong>taxa turística</strong> (City MB, em numerário ou cobrada pelas plataformas) entra no faturado e sai nas despesas quando se paga à Câmara (“Taxa turística / CML”). No resultado anula-se: não é lucro nem prejuízo.</li>
            <li><strong>Resultado</strong> = faturado − despesas. Negativo quer dizer prejuízo nesse mês.</li>
          </ul>
        </Panel>
      </div>
    </div>
  )
}

function MonthRows({ m, open, onToggle }) {
  return (
    <>
      <tr className="clickable" onClick={onToggle}>
        <td><strong>{open ? '▾' : '▸'} {monthLabel(m.month)}</strong>{!m.completo ? <span className="badge pending">{m.semCaixa ? 'falta a caixa' : 'falta o extrato'}</span> : m.semEntradasBanco && <span className="badge pending">sem entradas do banco</span>}</td>
        <td className="money">{euro(m.caixa.total)}</td>
        <td className="money">{euro(m.banco)}</td>
        <td className="money"><strong>{euro(m.faturado)}</strong>{m.oficial && <div className="muted small">InvoiceXpress</div>}</td>
        <td className="money">{euro(m.despesas)}</td>
        <td className={`money ${m.completo ? tone(m.resultado) : 'muted'}`}>{m.completo ? <strong>{euro(m.resultado)}</strong> : 'incompleto'}</td>
      </tr>
      {open && (
        <tr className="result-detail"><td colSpan={6}>
          <div className="result-detail-grid">
            {m.oficial && (
              <div>
                <div className="subhead">Faturado oficial ({m.oficial.origem})</div>
                <Line label="Total com IVA" v={m.oficial.total} />
                {m.oficial.semIva != null && <Line label="Total sem IVA" v={m.oficial.semIva} />}
                {m.oficial.iva != null && <Line label="IVA" v={m.oficial.iva} />}
                {m.oficial.taxaTuristica != null && <Line label="dos quais taxa turística" v={m.oficial.taxaTuristica} />}
                <div className="muted small">Caixa + banco registados: {euro(m.faturadoRegistado)} (só para conferência, não se somam)</div>
              </div>
            )}
            <div>
              <div className="subhead">Caixa diária ({m.caixa.dias} dias)</div>
              <Line label="Recebido em numerário" v={m.caixa.dinheiro} />
              <Line label="MB" v={m.caixa.mb} />
              <Line label="Taxa turística em MB (City MB)" v={m.caixa.cityTax} />
              <Line label="CV" v={m.caixa.cv} />
            </div>
            <div>
              <div className="subhead">Entradas no banco</div>
              {m.bancoPorTipo.length ? m.bancoPorTipo.map(t => <Line key={t.tipo} label={t.tipo} v={t.total} />) : <div className="muted small">{m.semEntradasBanco ? 'Extrato com entradas ainda não importado.' : 'Sem entradas a somar.'}</div>}
              {m.foraDoFaturado > 0 && <div className="muted small">Não somados (TPA, depósitos e outros): {euro(m.foraDoFaturado)}</div>}
            </div>
            <div>
              <div className="subhead">Despesas</div>
              <Line label="Saídas CGD" v={m.despesasCgd} />
              <Line label="Pagas em numerário" v={m.despesasNumerario} />
              <Line label="das quais salários" v={m.salarios} />
              <div className="subhead">Custo com pessoal</div>
              <Line label="Salários + TSU + IRS" v={m.pessoal} />
            </div>
          </div>
        </td></tr>
      )}
    </>
  )
}

const Line = ({ label, v }) => <div className="result-line"><span>{label}</span><strong>{euro(v)}</strong></div>

// Faturado oficial do mês, copiado do InvoiceXpress (supabase/24_faturado_oficial.sql).
// Serve para os meses em que a caixa diária está incompleta (ex.: setembro e outubro de 2026).
function OficialPanel({ months, ready }) {
  const { faturado_oficial, upsertLocal, removeLocal } = useData()
  const toast = useToast()
  const byMonth = new Map(faturado_oficial.map(o => [o.mes, o]))
  const fmt = v => (v == null ? '' : Number(v).toFixed(2).replace('.', ','))

  async function save(mes, field, text) {
    const cur = byMonth.get(mes)
    const blank = text.trim() === ''
    const v = blank ? null : parseMoney(text)
    if (!blank && (v == null || v < 0)) return toast('Valor inválido.', 'bad')
    if ((cur?.[field] == null ? null : Number(cur[field])) === v) return
    if (field === 'total' && v == null) {
      if (!cur) return
      const { error } = await supabase.from('faturado_oficial').delete().eq('id', cur.id)
      if (error) return toast(`Não foi possível apagar: ${error.message}`, 'bad')
      removeLocal('faturado_oficial', cur.id)
      return toast(`${monthLabel(mes)} volta a usar a caixa diária e o banco.`)
    }
    if (!cur && field !== 'total') return toast('Escreve primeiro o Total.', 'bad')
    const row = { mes, total: cur?.total ?? v, sem_iva: cur?.sem_iva ?? null, iva: cur?.iva ?? null, taxa_turistica: cur?.taxa_turistica ?? null, [field]: v }
    const { data, error } = await supabase.from('faturado_oficial').upsert(row, { onConflict: 'mes' }).select().single()
    if (error) return toast(`Não foi possível guardar: ${error.message}`, 'bad')
    upsertLocal('faturado_oficial', data)
    toast(`Faturado oficial de ${monthLabel(mes)} guardado.`)
  }

  const fields = [['total', 'Total'], ['sem_iva', 'Sem IVA'], ['iva', 'IVA'], ['taxa_turistica', 'Taxa turística']]
  return (
    <Panel title="Faturado oficial (InvoiceXpress)" hint="Para os meses em que a caixa diária está incompleta. Copia o Total, o Total sem IVA e o IVA do InvoiceXpress. Com Total preenchido, o faturado desse mês passa a ser esse valor (a caixa e o banco desse mês deixam de somar). Apaga o Total para voltar à caixa diária.">
      {!ready ? <div className="notice warn">Para guardar o faturado oficial, executa uma vez o ficheiro supabase/24_faturado_oficial.sql no Supabase.</div> : (
        <div className="tablewrap">
          <table className="mini-table">
            <thead><tr><th>Mês</th><th className="money">Caixa + banco</th>{fields.map(([f, l]) => <th key={f} className="money">{l}</th>)}</tr></thead>
            <tbody>{months.length ? months.map(m => (
              <tr key={m.month}>
                <td>{monthLabel(m.month)}</td>
                <td className="money">{euro(m.faturadoRegistado)}</td>
                {fields.map(([f, l]) => (
                  <td className="money" key={f}><input key={`${m.month}-${f}-${byMonth.get(m.month)?.[f] ?? ''}`} className="money-input" inputMode="decimal" aria-label={`${l} de ${monthLabel(m.month)}`}
                    defaultValue={fmt(byMonth.get(m.month)?.[f])} placeholder="—"
                    onBlur={e => save(m.month, f, e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></td>
                ))}
              </tr>
            )) : <tr><td colSpan={6} className="emptybox">Sem meses com dados.</td></tr>}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

// TSU e IRS de cada mês (vêm no documento da contabilidade; já estão pagos dentro dos "Gastos do mês").
function EncargosPanel({ months, ready }) {
  const { encargos_pessoal, upsertLocal } = useData()
  const toast = useToast()
  const byMonth = new Map(encargos_pessoal.map(e => [e.mes, e]))

  async function save(mes, field, text) {
    const v = text.trim() === '' ? 0 : parseMoney(text)
    if (v == null || v < 0) return toast('Valor inválido.', 'bad')
    const cur = byMonth.get(mes)
    if (Number(cur?.[field] || 0) === v) return
    const { data, error } = await supabase.from('encargos_pessoal').upsert({ mes, tsu: cur?.tsu ?? 0, irs: cur?.irs ?? 0, [field]: v }, { onConflict: 'mes' }).select().single()
    if (error) return toast(`Não foi possível guardar: ${error.message}`, 'bad')
    upsertLocal('encargos_pessoal', data)
    toast(`${field === 'tsu' ? 'TSU' : 'IRS'} de ${monthLabel(mes)} guardado.`)
  }

  return (
    <Panel title="TSU e IRS dos funcionários" hint="Copia os valores do documento mensal da contabilidade. Já estão pagos dentro dos “Gastos do mês”, por isso não somam às despesas: servem para saber o custo real com o pessoal.">
      {!ready ? <div className="notice warn">Para guardar a TSU e o IRS, executa uma vez o ficheiro supabase/07_encargos_pessoal.sql no Supabase.</div> : (
        <div className="tablewrap">
          <table className="mini-table">
            <thead><tr><th>Mês</th><th className="money">Salários (extrato)</th><th className="money">TSU</th><th className="money">IRS</th><th className="money">Custo com pessoal</th></tr></thead>
            <tbody>{months.length ? months.map(m => (
              <tr key={m.month}>
                <td>{monthLabel(m.month)}</td>
                <td className="money">{euro(m.salarios)}</td>
                {['tsu', 'irs'].map(f => (
                  <td className="money" key={f}><input key={`${m.month}-${f}-${byMonth.get(m.month)?.[f] ?? ''}`} className="money-input" inputMode="decimal" aria-label={`${f.toUpperCase()} de ${monthLabel(m.month)}`}
                    defaultValue={byMonth.get(m.month)?.[f] ? Number(byMonth.get(m.month)[f]).toFixed(2).replace('.', ',') : ''} placeholder="0,00"
                    onBlur={e => save(m.month, f, e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /></td>
                ))}
                <td className="money"><strong>{euro(m.pessoal)}</strong></td>
              </tr>
            )) : <tr><td colSpan={5} className="emptybox">Sem meses com dados.</td></tr>}</tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
