import { useEffect, useMemo, useState } from 'react'
import { useData } from '../data/DataProvider'
import { todayIso } from '../lib/dates'
import { lerEscala } from '../data/escala'
import { curto, ESTADOS, maisDiasIso, pessoasPorArea, porArea, precisaReforco, REFORCO_HORAS, resumoDoDia, TURNOS } from '../lib/escala'

const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const dataDe = d => new Date(`${d}T00:00:00Z`)
const diaSemana = d => DIAS_SEMANA[dataDe(d).getUTCDay()]
const dataLonga = d => `${dataDe(d).getUTCDate()} de ${MESES[dataDe(d).getUTCMonth()]}`
const DIAS_GRELHA = 7
const dias0 = inicio => Array.from({ length: DIAS_GRELHA }, (_, i) => maisDiasIso(inicio, i))
const svg = path => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
const ICONE = {
  manha: svg(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>),
  tarde: svg(<><path d="M17 18a5 5 0 0 0-10 0" /><path d="M12 9V3M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1" /></>),
  noite: svg(<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />),
}
const HORAS = { manha: 'até ao meio-dia', tarde: 'a partir do meio-dia', noite: 'das 21h às 5h' }
const iniciais = nome => nome.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase()

function Pessoa({ p }) {
  return (
    <li className="qt-pessoa">
      <span className="qt-avatar">{iniciais(p.pessoa)}</span>
      <span className="qt-nome">
        <strong>{p.pessoa}</strong>
        {p.nome_turno && <small>{p.nome_turno}</small>}
      </span>
      <span className="qt-horas">{p.entrada}<i>–</i>{p.saida}</span>
    </li>
  )
}

export default function Escala() {
  const { caixa_app_turnos: caixas } = useData()
  const hoje = todayIso()
  const [dia, setDia] = useState(hoje)
  const [linhas, setLinhas] = useState(null)
  const [erro, setErro] = useState(null)
  const [semHorario, setSemHorario] = useState([])

  const inicioGrelha = dia
  const fim = maisDiasIso(inicioGrelha, DIAS_GRELHA - 1)
  useEffect(() => {
    let ativo = true
    setLinhas(null)
    lerEscala(inicioGrelha, fim).then(r => {
      if (!ativo) return
      if (r.error) { setErro(r); setLinhas([]); setSemHorario([]) } else { setErro(null); setLinhas(r.linhas); setSemHorario(r.semHorario || []) }
    })
    return () => { ativo = false }
  }, [inicioGrelha, fim])

  const reforcoDia = linhas ? precisaReforco(linhas, dia) : false
  const diasSoUm = linhas ? dias0(inicioGrelha).filter(d => precisaReforco(linhas, d)).length : 0

  const resumo = useMemo(() => resumoDoDia(linhas || [], dia, caixas || []), [linhas, dia, caixas])
  const dias = useMemo(() => Array.from({ length: DIAS_GRELHA }, (_, i) => maisDiasIso(inicioGrelha, i)), [inicioGrelha])
  // Pessoas da grelha pela ordem do primeiro turno da semana (manhã, tarde, noite) e depois pelo nome.
  const grupos = useMemo(() => pessoasPorArea(linhas || []), [linhas])
  const celula = (pessoa, data) => (linhas || []).find(l => l.pessoa === pessoa && l.data === data)
  const aCarregar = linhas === null

  return (
    <div className="qt">
      <div className="qt-topo">
        <div>
          <div className="qt-eyebrow">{dia === hoje ? 'Hoje' : dia === maisDiasIso(hoje, 1) ? 'Amanhã' : dia === maisDiasIso(hoje, -1) ? 'Ontem' : diaSemana(dia)}</div>
          <h2>{diaSemana(dia)}, {dataLonga(dia)}</h2>
          <p>{aCarregar ? 'A ler a escala…' : resumo.temEscala ? `${resumo.total} ${resumo.total === 1 ? 'pessoa a trabalhar' : 'pessoas a trabalhar'}` : semHorario.includes(dia) ? 'Sem horário registado na app para este dia' : 'Sem escala para este dia'}</p>
        </div>
        <div className="qt-nav">
          <button onClick={() => setDia(maisDiasIso(dia, -1))} aria-label="Dia anterior">‹</button>
          <button className={dia === hoje ? 'ativo' : ''} onClick={() => setDia(hoje)}>Hoje</button>
          <button onClick={() => setDia(maisDiasIso(dia, 1))} aria-label="Dia seguinte">›</button>
          <input type="date" value={dia} onChange={e => e.target.value && setDia(e.target.value)} aria-label="Escolher dia" />
        </div>
      </div>

      {erro && <div className="notice bad">{erro.error}</div>}
      {!erro && semHorario.length > 0 && <div className="notice warn">Sem horário registado na app para {semHorario.length === 1 ? 'o dia' : `${semHorario.length} dias`} {semHorario.length <= 3 ? semHorario.map(d => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(', ') : `de ${semHorario[0].slice(8, 10)}/${semHorario[0].slice(5, 7)} a ${semHorario.at(-1).slice(8, 10)}/${semHorario.at(-1).slice(5, 7)}`}. O horário faz-se na página Fazer o horário.</div>}

      <div className="qt-turnos">
        {resumo.turnos.map(t => (
          <section key={t.turno} className={`qt-turno qt-${t.turno}`}>
            <header>
              <span className="qt-icone">{ICONE[t.turno]}</span>
              <div><h3>{t.nome}</h3><small>{HORAS[t.turno]}</small></div>
              <span className="qt-conta">{t.pessoas.length}</span>
            </header>
            {aCarregar ? <div className="qt-vazio">A ler…</div>
              : t.pessoas.length ? porArea(t.pessoas).map((g, i, grupos) => (
                <div key={g.area} className="qt-area">
                  {grupos.length > 1 && <div className="qt-area-nome">{g.nome}<span>{g.pessoas.length}</span></div>}
                  <ul>{g.pessoas.map(p => <Pessoa key={p.pessoa} p={p} />)}</ul>
                </div>
              ))
                : <div className="qt-vazio">Ninguém neste turno</div>}
            {t.turno === 'manha' && reforcoDia && !aCarregar && (
              <div className="qt-reforco">
                <strong>⚠ Só 1 rececionista de manhã</strong>
                <small>Reforço das {REFORCO_HORAS}: Patrícia ou Joel.</small>
              </div>
            )}
            {t.fechouCaixa.length > 0 && <footer>✓ Fechou a caixa: <strong>{t.fechouCaixa.join(', ')}</strong></footer>}
          </section>
        ))}
      </div>

      {resumo.ausentes.length > 0 && (
        <div className="qt-ausentes">
          <span className="qt-rotulo">Não trabalham</span>
          {resumo.ausentes.map(a => a.pessoas.map(p => (
            <span key={`${a.estado}-${p}`} className={`qt-chip qt-${a.estado}`}>{p}<small>{a.nome}</small></span>
          )))}
        </div>
      )}

      <section className="qt-semana">
        <header>
          <div>
            <h3>Os próximos {DIAS_GRELHA} dias</h3>
            {diasSoUm > 0 && <small className="qt-alerta">⚠ {diasSoUm} {diasSoUm === 1 ? 'dia só com 1 rececionista' : 'dias só com 1 rececionista'} de manhã (reforço das {REFORCO_HORAS})</small>}
          </div>
          <div className="qt-legenda">
            {Object.entries(TURNOS).map(([k, v]) => <span key={k} className={`qt-cel qt-${k}`}>{v}</span>)}
            <span className="qt-cel qt-ausente">Folga / férias</span>
          </div>
        </header>
        <div className="tablewrap">
          <table>
            <thead><tr><th />{dias.map(d => (
              <th key={d} className={`${d === dia ? 'sel' : ''} ${d === hoje ? 'hoje' : ''} ${linhas && precisaReforco(linhas, d) ? 'so-um' : ''}`} onClick={() => setDia(d)} title={linhas && precisaReforco(linhas, d) ? 'Só 1 rececionista de manhã' : undefined}>
                <span>{diaSemana(d).slice(0, 3)}</span><strong>{dataDe(d).getUTCDate()}</strong>
              </th>
            ))}</tr></thead>
            <tbody>{grupos.length ? grupos.flatMap(g => [
              <tr key={`area-${g.area}`} className="qt-area-linha"><td colSpan={DIAS_GRELHA + 1}>{g.nome}<span>{g.pessoas.length}</span></td></tr>,
              ...g.pessoas.map(p => (
              <tr key={p}>
                <td className="qt-quem"><span className="qt-avatar pequeno">{iniciais(p)}</span>{p}</td>
                {dias.map(d => {
                  const l = celula(p, d)
                  const classe = !l ? '' : l.estado === 'trabalho' ? `qt-${l.turno}` : `qt-ausente qt-${l.estado}`
                  return (
                    <td key={d} className={d === dia ? 'sel' : ''}>
                      {l && <span className={`qt-cel ${classe}`} title={l.nome_turno || ESTADOS[l.estado] || ''}>{curto(l)}</span>}
                    </td>
                  )
                })}
              </tr>
            )),
              ...(g.area === 'rececao' ? [
                <tr key="reforco" className="qt-reforco-linha">
                  <td className="qt-quem"><span className="qt-avatar pequeno">!</span>Manhã</td>
                  {dias.map(d => (
                    <td key={d} className={d === dia ? 'sel' : ''}>
                      {precisaReforco(linhas || [], d) && <span className="qt-cel qt-reforco-cel" title={`Só 1 rececionista de manhã: reforço das ${REFORCO_HORAS}`}>⚠ Só 1</span>}
                    </td>
                  ))}
                </tr>,
              ] : []),
            ]) : <tr><td colSpan={DIAS_GRELHA + 1} className="qt-vazio">{aCarregar ? 'A ler…' : 'Sem escala para estes dias.'}</td></tr>}</tbody>
          </table>
        </div>
      </section>
      <p className="qt-nota">A escala vem do horário feito na app (página Fazer o horário), que é o mesmo que vai para o Portal do Colaborador. Nos dias que já passaram aparece também quem fechou cada turno da caixa.</p>
    </div>
  )
}
