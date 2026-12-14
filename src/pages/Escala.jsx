import { useEffect, useMemo, useState } from 'react'
import { Empty, Panel } from '../components/ui'
import { useData } from '../data/DataProvider'
import { formatDate, todayIso } from '../lib/dates'
import { lerEscala } from '../data/escala'
import { curto, maisDiasIso, resumoDoDia, TURNOS } from '../lib/escala'

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const diaSemana = data => DIAS_SEMANA[new Date(`${data}T00:00:00Z`).getUTCDay()]
const DIAS_GRELHA = 7

export default function Escala() {
  const { caixa_app_turnos: caixas } = useData()
  const hoje = todayIso()
  const [dia, setDia] = useState(hoje)
  const [linhas, setLinhas] = useState(null)
  const [erro, setErro] = useState(null)

  const fim = maisDiasIso(dia, DIAS_GRELHA - 1)
  useEffect(() => {
    let ativo = true
    setLinhas(null)
    lerEscala(dia, fim).then(r => {
      if (!ativo) return
      if (r.error) { setErro(r); setLinhas([]) } else { setErro(null); setLinhas(r.linhas) }
    })
    return () => { ativo = false }
  }, [dia, fim])

  const resumo = useMemo(() => resumoDoDia(linhas || [], dia, caixas || []), [linhas, dia, caixas])
  const dias = useMemo(() => Array.from({ length: DIAS_GRELHA }, (_, i) => maisDiasIso(dia, i)), [dia])
  const pessoas = useMemo(() => [...new Set((linhas || []).filter(l => l.estado === 'trabalho').map(l => l.pessoa))].sort((a, b) => a.localeCompare(b)), [linhas])
  const celula = (pessoa, data) => (linhas || []).find(l => l.pessoa === pessoa && l.data === data)

  return (
    <>
      <Panel title="Quem trabalha" hint="A escala vem do Portal do Colaborador (só leitura). Nos dias passados aparece também quem fechou a caixa na app da receção."
        actions={<div className="actions" style={{ margin: 0 }}>
          <button className="secondary" onClick={() => setDia(maisDiasIso(dia, -1))} aria-label="Dia anterior">◀</button>
          <input type="date" value={dia} onChange={e => e.target.value && setDia(e.target.value)} aria-label="Dia" />
          <button className="secondary" onClick={() => setDia(maisDiasIso(dia, 1))} aria-label="Dia seguinte">▶</button>
          {dia !== hoje && <button className="link-btn" onClick={() => setDia(hoje)}>Hoje</button>}
        </div>}>
        <h3 style={{ margin: '0 0 10px' }}>{diaSemana(dia)}, {formatDate(dia)}{dia === hoje ? ' · hoje' : ''}</h3>
        {erro && <div className={`notice ${erro.configurar ? 'warn' : 'bad'}`}>{erro.error}</div>}
        {linhas === null && <p className="muted">A ler a escala…</p>}
        {linhas && !erro && !resumo.temEscala && <div className="notice">O Portal do Colaborador ainda não tem escala para este dia.</div>}
        {resumo.temEscala && (
          <div className="cash-shift-summary">
            {resumo.turnos.map(t => (
              <div key={t.turno}>
                <span>{t.nome}</span>
                {t.pessoas.length ? t.pessoas.map(p => (
                  <strong key={p.pessoa}>{p.pessoa} <small className="muted">{p.entrada}–{p.saida}{p.nome_turno ? ` · ${p.nome_turno}` : ''}</small></strong>
                )) : <strong className="muted">Ninguém</strong>}
                {t.fechouCaixa.length > 0 && <small className="muted">Fechou a caixa: {t.fechouCaixa.join(', ')}</small>}
              </div>
            ))}
          </div>
        )}
        {!resumo.temEscala && resumo.turnos.some(t => t.fechouCaixa.length) && (
          <p>Fechou a caixa: {resumo.turnos.filter(t => t.fechouCaixa.length).map(t => `${t.nome}: ${t.fechouCaixa.join(', ')}`).join(' · ')}</p>
        )}
        {resumo.ausentes.length > 0 && (
          <p className="muted">{resumo.ausentes.map(a => `${a.nome}: ${a.pessoas.join(', ')}`).join(' · ')}</p>
        )}
      </Panel>

      <Panel title={`Próximos ${DIAS_GRELHA} dias`} hint="Horas de entrada e saída de cada pessoa. Clica num dia para o ver em cima.">
        <div className="tablewrap"><table className="mini-table">
          <thead><tr><th>Pessoa</th>{dias.map(d => (
            <th key={d} style={{ cursor: 'pointer', textAlign: 'center' }} onClick={() => setDia(d)}>{diaSemana(d)} {d.slice(8, 10)}/{d.slice(5, 7)}</th>
          ))}</tr></thead>
          <tbody>{pessoas.length ? pessoas.map(p => (
            <tr key={p}><td><strong>{p}</strong></td>{dias.map(d => {
              const l = celula(p, d)
              return <td key={d} style={{ textAlign: 'center', whiteSpace: 'nowrap' }} className={l?.estado === 'trabalho' ? '' : 'muted'} title={l?.turno ? `${TURNOS[l.turno]}${l.nome_turno ? ` · ${l.nome_turno}` : ''}` : ''}>{curto(l)}</td>
            })}</tr>
          )) : <Empty colSpan={DIAS_GRELHA + 1}>{linhas === null ? 'A ler…' : 'Sem escala para estes dias.'}</Empty>}</tbody>
        </table></div>
      </Panel>
    </>
  )
}
