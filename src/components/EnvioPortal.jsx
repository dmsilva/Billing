import { useEffect, useState } from 'react'
import { Panel } from './ui'
import { pedirEnvio } from '../data/horarioPortal'

const fmt = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`
const quando = t => (t ? new Date(t).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '')

function Resultado({ r }) {
  if (!r) return null
  if (r.error) return <div className="notice danger-text">{r.error}</div>
  if (r.desligado) return null
  if (r.dias === undefined) return 'automatico' in r ? <div className="notice">Envio automático {r.automatico ? 'ligado' : 'desligado'}.</div> : null
  const titulo = r.teste ? 'Teste (nada foi gravado no portal)' : 'Envio'
  return (
    <div className={`notice ${r.falhou || r.falhas?.length ? 'danger-text' : ''}`}>
      <strong>{titulo}:</strong> {r.dias} {r.dias === 1 ? 'dia' : 'dias'} · {r.gravados} {r.teste ? 'aceites' : 'gravados'} · {r.apagados} apagados
      {r.falhas?.length ? ` · ${r.falhas.length} com erro` : ''}{r.fora?.length ? ` · ${r.fora.length} fora do contrato` : ''}
      {r.falhou && <div><b>Falhou:</b> {r.falhou}</div>}
      {r.diagnostico && (
        <div className="small">
          Impressão digital da chave que está no Netlify: <code>{r.diagnostico.impressao}</code> ({r.diagnostico.comprimento} caracteres).
          {r.diagnostico.impressaoSemEspacos && <> A chave tem espaços ou mudanças de linha a mais; sem eles seria <code>{r.diagnostico.impressaoSemEspacos}</code>.</>}
          {' '}Tem de ser igual à que está no portal.
        </div>
      )}
      {r.falhas?.length > 0 && <ul className="hz-avisos">{r.falhas.map((f, i) => <li key={i} className="grave"><b>{f.nome} {fmt(f.data)}</b> {f.erro}</li>)}</ul>}
      {r.fora?.length > 0 && (
        <details><summary>Fora do contrato ({r.fora.length}): dias antes da entrada ou depois da saída; não se repetem</summary>
          <ul className="hz-avisos">{r.fora.map((f, i) => <li key={i}><b>{f.nome} {fmt(f.data)}</b> {f.erro}</li>)}</ul>
        </details>
      )}
      {r.foraDatas?.length > 0 && <div>{r.foraDatas.length} dias ficaram de fora porque o portal só aceita de 62 dias atrás a 400 dias à frente.</div>}
    </div>
  )
}

// Painel "Enviar para o portal" da página Fazer o horário. ultimoEnvio = resultado do envio automático depois de guardar.
export default function EnvioPortal({ mes, h, alterado, ultimoEnvio, onRepetir }) {
  const [info, setInfo] = useState(null)
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [pessoa, setPessoa] = useState('')
  const [dia, setDia] = useState('')

  const carregar = () => pedirEnvio({ mes, modo: 'ver' }).then(setInfo)
  useEffect(() => { setInfo(null); setRes(null); if (mes >= '2027-01') carregar() }, [mes, ultimoEnvio]) // eslint-disable-line react-hooks/exhaustive-deps

  if (mes < '2027-01') return null
  async function correr(corpo) {
    setBusy(true)
    const r = await pedirEnvio({ mes, ...corpo })
    setRes(r); setBusy(false)
    carregar()
  }
  const comId = (info?.pessoas || []).filter(p => h?.equipa?.some(e => e.nome === p.nome))
  const falhouAuto = ultimoEnvio && !ultimoEnvio.desligado && (ultimoEnvio.error || ultimoEnvio.falhou || ultimoEnvio.falhas?.length)

  return (
    <Panel title="Enviar para o Portal do Colaborador" hint="O horário deste mês vai para a escala do portal a partir do servidor. Só vão os dias deste mês (não os do mês anterior no início da grelha) e nunca os dias “8–12 ✓” da gerência.">
      {info?.error && <div className="notice danger-text">{info.error}</div>}
      {falhouAuto && (
        <div className="notice danger-text">
          O horário ficou guardado aqui, mas o envio para o portal falhou. <button className="secondary" disabled={busy} onClick={() => { onRepetir?.(); correr({ modo: 'mes' }) }}>Repetir o envio</button>
          <Resultado r={ultimoEnvio} />
        </div>
      )}
      {info && !info.error && (
        <>
          <p className="small">
            Envio automático ao guardar: <b>{info.automatico ? 'ligado' : 'desligado'}</b>.
            {' '}Dias por enviar (alterados ou apagados desde o último envio): <b>{info.pendentes}</b>.
            {info.ultimo && <> Último envio: {quando(info.ultimo.created_at)} ({info.ultimo.teste ? 'teste' : info.ultimo.tipo}{info.ultimo.falhou ? ', falhou' : ''}).</>}
          </p>
          {info.automatico && info.pendentes > 0 && !alterado && !falhouAuto && (
            <div className="notice">Há {info.pendentes} dias por enviar. <button className="secondary" disabled={busy} onClick={() => correr({ modo: 'mes' })}>Enviar agora</button></div>
          )}
          {info.semId?.length > 0 && (
            <div className="notice danger-text">Sem correspondência no portal (não são enviados): {info.semId.map(s => `${s.nome} (${s.dias} dias)`).join(', ')}.</div>
          )}
          <details>
            <summary>Pessoas e id no portal ({comId.length})</summary>
            <table className="small"><tbody>{comId.map(p => <tr key={p.nome}><td>{p.nome}</td><td>{p.nome_portal}</td><td><code>{p.colaborador_id}</code></td></tr>)}</tbody></table>
          </details>
          <details>
            <summary>Testes e envio à mão</summary>
            <div className="actions">
              <button className="secondary" disabled={busy || alterado} onClick={() => correr({ modo: 'teste' })}>Testar o mês (sem gravar no portal)</button>
              <select className="editselect" value={pessoa} onChange={e => setPessoa(e.target.value)}>
                <option value="">Pessoa…</option>
                {comId.map(p => <option key={p.nome} value={p.nome}>{p.nome}</option>)}
              </select>
              <input type="date" className="editselect" value={dia} min={`${mes}-01`} max={`${mes}-31`} onChange={e => setDia(e.target.value)} />
              <button className="secondary" disabled={busy || alterado || !pessoa || !dia} onClick={() => correr({ modo: 'dia', pessoa, data: dia })}>Enviar só este dia</button>
              <button className="secondary" disabled={busy || alterado || !info.pendentes} onClick={() => correr({ modo: 'mes' })}>Enviar o mês ({info.pendentes})</button>
              <button className="secondary" disabled={busy} onClick={() => correr({ modo: 'config', automatico: !info.automatico })}>{info.automatico ? 'Desligar' : 'Ligar'} o envio automático</button>
            </div>
            {alterado && <p className="small muted">Guarda primeiro: o envio lê o horário guardado.</p>}
          </details>
        </>
      )}
      <Resultado r={res} />
    </Panel>
  )
}
