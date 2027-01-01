import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import { Modal, Panel, useToast } from '../components/ui'
import {
  abreAs7, AREAS, folgaPedida, avisos as calcAvisos, capacidade, celulaDeTexto, comContexto, coberturaRececao, curtaHora, datasEntre, diaDoMes, diaSemana, ehAlta, ehFds, ehFeriado,
  estadoPedidos, exportarExcel, folgasFixas, gerenciaVem, HORARIOS_LIMPEZA, importarExcel, limpezaNoDia, limparAutomatico, marcarGerencia, marcarIntervalo, nomeDoMes, novaPessoa, novoMes,
  precisaLimpeza, precisaRececao, quemReforca, regrasLimpeza, resumoPessoa, sugerir, textoCelula, tipoTurno, TIPOS_PEDIDO, TURNOS_RECECAO,
} from '../lib/horario'
import { lerPedidosTexto } from '../lib/pedidosTexto'
import EnvioPortal from '../components/EnvioPortal'
import { pedirEnvio } from '../data/horarioPortal'

const TABELA = 'horarios'
const mesSeguinte = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7) }
const mesAntes = mes => { const [a, m] = mes.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}` }
const textoEditavel = c => (c.estado === 'trabalho' ? `${curtaHora(c.entrada)}-${curtaHora(c.saida)}` : c.estado === 'folga' ? (folgaPedida(c) ? '*' : 'folga') : c.estado === 'indisponivel' ? 'x' : c.estado === 'ferias' ? 'férias' : c.estado)
const fmtData = d => `${diaSemana(d)} ${diaDoMes(d)}/${d.slice(5, 7)}`

// Coluna Gerência: dias em que a gerência tem de vir das 8h às 12h (só 1 rececionista de manhã e ninguém da
// equipa a fazer o reforço). Nos dias em que a gerência não pode (quartas), fica a vermelho: falta alguém.
function CelulaGerencia({ h, d, fora, onMarcar }) {
  if (fora || d.slice(0, 7) !== h.mes) return <td className="hz-ger-col" />
  const temRececao = h.equipa.some(p => p.area === 'rececao' && h.celulas[p.nome]?.[d])
  if (!temRececao) return <td className="hz-ger-col" />
  if (gerenciaVem(h, d)) {
    return <td className="hz-ger-col hz-ger hz-ger-marcada hz-clicavel" title="Marcado à mão: a gerência (Patrícia ou Joel) vem das 8h às 12h. Clicar para tirar." onClick={() => onMarcar(d, false)}>8–12 ✓</td>
  }
  const marcar = { onClick: () => onMarcar(d, true) }
  const c = coberturaRececao(h, d)
  if (c.M !== 1 || quemReforca(h, d).length) return <td className="hz-ger-col hz-clicavel" title="Clicar para pôr a gerência (Patrícia ou Joel) das 8h às 12h neste dia" {...marcar} />
  const naoPode = (h.regras.diasSemGerencia || []).includes(new Date(`${d}T00:00:00Z`).getUTCDay())
  return naoPode
    ? <td className="hz-ger-col hz-ger-falta hz-clicavel" title="A gerência não costuma vir às 8h neste dia: falta o reforço (Juan ou outra pessoa). Clicar para pôr a gerência." {...marcar}>8–12 ?</td>
    : <td className="hz-ger-col hz-ger hz-clicavel" title="Só 1 rececionista de manhã: a gerência (Patrícia ou Joel) vem das 8h às 12h. Clicar para confirmar." {...marcar}>8–12</td>
}

function classeCelula(c, area) {
  if (!c) return 'hz-vazio'
  if (c.estado !== 'trabalho') return `hz-${c.estado}`
  return area === 'rececao' ? `hz-t${tipoTurno(c)}` : 'hz-limp'
}

function EditarCelula({ pessoa, data, atual, onEscolher, onIntervalo, onClose }) {
  const [ate, setAte] = useState(data)
  const [entrada, setEntrada] = useState(atual?.entrada || '07:00')
  const [saida, setSaida] = useState(atual?.saida || '15:00')
  const turnos = pessoa.area === 'rececao'
    ? Object.values(TURNOS_RECECAO).map(t => ({ rotulo: `${t.nome} ${textoCelula({ estado: 'trabalho', ...t })}`, c: { estado: 'trabalho', entrada: t.entrada, saida: t.saida } }))
    : HORARIOS_LIMPEZA.map(([e, s]) => ({ rotulo: textoCelula({ estado: 'trabalho', entrada: e, saida: s }), c: { estado: 'trabalho', entrada: e, saida: s } }))
  const estados = [['folga', 'Folga'], ['folga-pedida', 'Folga pedida (*)'], ['ferias', 'Férias'], ['feriado', 'Feriado (gozado)'], ['falta', 'Falta'], ['baixa', 'Baixa médica'], ['indisponivel', 'Indisponível']]
  return (
    <Modal title={`${pessoa.nome} · ${fmtData(data)}`} onClose={onClose}>
      <p className="muted small">Agora: <strong>{atual ? textoCelula(atual) : 'vazio'}</strong>{atual && atual.fixo === false ? ' (proposta da app)' : atual ? ' (marcado)' : ''}. O que escolheres fica marcado e a app não lhe mexe.</p>
      <div className="hz-opcoes">
        {turnos.map(t => <button key={t.rotulo} className="secondary" onClick={() => onEscolher({ ...t.c, fixo: true })}>{t.rotulo}</button>)}
      </div>
      <div className="hz-opcoes">
        {estados.map(([k, v]) => <button key={k} className={`secondary hz-btn-${k}`} onClick={() => onEscolher(k === 'folga-pedida' ? { estado: 'folga', pedida: true, fixo: true } : { estado: k, fixo: true })}>{v}</button>)}
      </div>
      <div className="hz-outro">
        <label>Entrada<input type="time" value={entrada} onChange={e => setEntrada(e.target.value)} /></label>
        <label>Saída<input type="time" value={saida} onChange={e => setSaida(e.target.value)} /></label>
        <button className="primary" onClick={() => entrada && saida && onEscolher({ estado: 'trabalho', entrada, saida, fixo: true })}>Usar este horário</button>
      </div>
      <div className="hz-outro" style={{ marginTop: 10 }}>
        <label>Até ao dia<input type="date" value={ate} min={data} onChange={e => setAte(e.target.value)} /></label>
        <button className="secondary hz-btn-ferias" onClick={() => onIntervalo(ate, 'ferias')}>Férias até lá</button>
        <button className="secondary" onClick={() => onIntervalo(ate, 'folga')}>Folgas até lá</button>
        <button className="secondary" onClick={() => onIntervalo(ate, 'indisponivel')}>Não pode até lá</button>
      </div>
      <div className="actions" style={{ marginTop: 12 }}>
        <button className="link-btn" onClick={() => onEscolher(null)}>Deixar vazio (a app pode preencher)</button>
      </div>
    </Modal>
  )
}

function Equipa({ h, onChange }) {
  const [nova, setNova] = useState({ nome: '', area: 'rececao' })
  const acrescentar = () => {
    const nome = nova.nome.trim()
    if (!nome || h.equipa.some(p => p.nome.toLowerCase() === nome.toLowerCase())) return
    onChange({ ...h, equipa: [...h.equipa, novaPessoa(nome, nova.area)], celulas: { ...h.celulas, [nome]: {} } })
    setNova({ ...nova, nome: '' })
  }
  const muda = (nome, campos) => onChange({ ...h, equipa: h.equipa.map(p => (p.nome === nome ? { ...p, ...campos } : p)) })
  const regras = h.regras
  const mudaRegra = (campos) => onChange({ ...h, regras: { ...regras, ...campos } })
  const num = v => Math.max(0, Number(v) || 0)
  return (
    <>
      <div className="tablewrap">
        <table className="hz-equipa">
          <thead><tr><th>Pessoa</th><th>Área</th><th>Entra na proposta</th><th>Dias por semana</th><th>Só quando faltar alguém</th><th>Reforço 8h–12h</th><th>Noturno</th><th>Turnos / horário habitual</th><th>Limpeza: às 7h</th><th>Folga fixa</th></tr></thead>
          <tbody>{h.equipa.map(p => (
            <tr key={p.nome} className={p.ativo === false ? 'row-muted' : ''}>
              <td><strong>{p.nome}</strong></td>
              <td><select value={p.area} onChange={e => muda(p.nome, { area: e.target.value, turnos: e.target.value === 'rececao' ? ['M', 'T', 'N'] : undefined, habitual: e.target.value === 'limpeza' ? { entrada: '07:00', saida: '15:30' } : undefined })}>
                {Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></td>
              <td><input type="checkbox" checked={p.ativo !== false} onChange={e => muda(p.nome, { ativo: e.target.checked })} /></td>
              <td><input type="number" min="0" max="7" value={p.diasSemana ?? 5} onChange={e => muda(p.nome, { diasSemana: Math.min(7, num(e.target.value)) })} style={{ width: 60 }} /></td>
              <td><input type="checkbox" checked={!!p.extra} onChange={e => muda(p.nome, { extra: e.target.checked })} /></td>
              <td>{p.area === 'rececao' && <input type="checkbox" checked={!!p.reforco} title="Faz o reforço das 8h às 12h nos dias com só 1 rececionista de manhã (primeiro nos dias em que a gerência não pode)" onChange={e => muda(p.nome, { reforco: e.target.checked, habitual: e.target.checked ? { entrada: '08:00', saida: '12:00' } : undefined })} />}</td>
              <td>{p.area === 'rececao' && <input type="checkbox" checked={!!p.noturno} title="Rececionista noturno: faz as noites; nas folgas dele, as noites repartem-se pelos rececionistas de dia" onChange={e => muda(p.nome, { noturno: e.target.checked, turnos: e.target.checked ? ['N'] : ['M', 'T', 'N'] })} />}</td>
              <td>{p.area === 'rececao'
                ? ['M', 'T', 'N'].map(t => (
                  <label key={t} className="check-inline" style={{ marginRight: 10 }}>
                    <input type="checkbox" checked={(p.turnos || []).includes(t)} onChange={e => muda(p.nome, { turnos: e.target.checked ? [...(p.turnos || []), t] : (p.turnos || []).filter(x => x !== t) })} />
                    {TURNOS_RECECAO[t].nome}
                  </label>
                ))
                : <span className="hz-hab">
                  Semana <input type="time" value={p.habitual?.entrada || ''} onChange={e => muda(p.nome, { habitual: { ...p.habitual, entrada: e.target.value } })} />–<input type="time" value={p.habitual?.saida || ''} onChange={e => muda(p.nome, { habitual: { ...p.habitual, saida: e.target.value } })} />
                  {' '}Fim de semana <input type="time" value={p.habitualFds?.entrada || ''} onChange={e => muda(p.nome, { habitualFds: { ...p.habitualFds, entrada: e.target.value } })} />–<input type="time" value={p.habitualFds?.saida || ''} onChange={e => muda(p.nome, { habitualFds: { ...p.habitualFds, saida: e.target.value } })} />
                </span>}
              </td>
              <td>{p.area === 'limpeza' && <select value={abreAs7(p)} title="Às 7h entram as precisas para os pequenos-almoços; as outras às 9h" onChange={e => muda(p.nome, { abre: e.target.value })}>
                <option value="sempre">Entra sempre às 7h</option><option value="pode">Pode entrar às 7h</option><option value="nao">Não (8h ou 9h)</option>
              </select>}</td>
              <td className="hz-nowrap">{['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((n, i) => (
                <label key={n} className="check-inline" style={{ marginRight: 4 }}><input type="checkbox" checked={folgasFixas(p).includes(i)} onChange={e => muda(p.nome, { folgaFixa: e.target.checked ? [...folgasFixas(p), i] : folgasFixas(p).filter(x => x !== i) })} />{n}</label>
              ))}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="hz-outro" style={{ marginTop: 10 }}>
        <label>Pessoa nova<input value={nova.nome} onChange={e => setNova({ ...nova, nome: e.target.value })} placeholder="Nome" style={{ width: 180 }} /></label>
        <label>Área<select value={nova.area} onChange={e => setNova({ ...nova, area: e.target.value })}>{Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <button className="secondary" onClick={acrescentar}>Acrescentar</button>
        <span className="muted small">Quem deixou de trabalhar: tira o visto em "Entra na proposta".</span>
      </div>
      <div className="hz-regras">
        <label>Receção, dia de semana: manhã <input type="number" min="0" value={regras.rececao.normal.M} onChange={e => mudaRegra({ rececao: { ...regras.rececao, normal: { ...regras.rececao.normal, M: num(e.target.value) } } })} /> tarde <input type="number" min="0" value={regras.rececao.normal.T} onChange={e => mudaRegra({ rececao: { ...regras.rececao, normal: { ...regras.rececao.normal, T: num(e.target.value) } } })} /> noite <input type="number" min="0" value={regras.rececao.normal.N} onChange={e => mudaRegra({ rececao: { ...regras.rececao, normal: { ...regras.rececao.normal, N: num(e.target.value) } } })} /> 12h–20h <input type="number" min="0" value={regras.rececao.normal.R ?? 1} onChange={e => mudaRegra({ rececao: { ...regras.rececao, normal: { ...regras.rececao.normal, R: num(e.target.value) } } })} /></label>
        <label>Receção, fim de semana, feriado e verão: manhã <input type="number" min="0" value={regras.rececao.alta.M} onChange={e => mudaRegra({ rececao: { ...regras.rececao, alta: { ...regras.rececao.alta, M: num(e.target.value) } } })} /> tarde <input type="number" min="0" value={regras.rececao.alta.T} onChange={e => mudaRegra({ rececao: { ...regras.rececao, alta: { ...regras.rececao.alta, T: num(e.target.value) } } })} /> noite <input type="number" min="0" value={regras.rececao.alta.N} onChange={e => mudaRegra({ rececao: { ...regras.rececao, alta: { ...regras.rececao.alta, N: num(e.target.value) } } })} /> 12h–20h <input type="number" min="0" value={regras.rececao.alta.R ?? 0} onChange={e => mudaRegra({ rececao: { ...regras.rececao, alta: { ...regras.rececao.alta, R: num(e.target.value) } } })} /> (sem 2 de manhã e 2 à tarde, a app põe 12h–20h)</label>
        <label>Limpeza, mínimo por dia: semana <input type="number" min="0" value={regras.limpeza.semana} onChange={e => mudaRegra({ limpeza: { ...regras.limpeza, semana: num(e.target.value) } })} /> fim de semana <input type="number" min="0" value={regras.limpeza.fds} onChange={e => mudaRegra({ limpeza: { ...regras.limpeza, fds: num(e.target.value) } })} /></label>
        <label>Limpeza, às 7h (pequenos-almoços) <input type="number" min="0" value={regrasLimpeza(h).abertura} onChange={e => mudaRegra({ limpeza: { ...regrasLimpeza(h), abertura: num(e.target.value) } })} /> · uma às 8h só com mais de <input type="number" min="0" value={regrasLimpeza(h).oitoSeMaisDe} onChange={e => mudaRegra({ limpeza: { ...regrasLimpeza(h), oitoSeMaisDe: num(e.target.value) } })} /> no dia; as outras às 9h</label>
        <label>Dias em que a gerência não pode fazer o reforço das 8h: {['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((n, i) => (
          <span key={n} className="check-inline" style={{ marginLeft: 6 }}><input type="checkbox" checked={(regras.diasSemGerencia || []).includes(i)} onChange={e => mudaRegra({ diasSemGerencia: e.target.checked ? [...(regras.diasSemGerencia || []), i] : (regras.diasSemGerencia || []).filter(x => x !== i) })} />{n}</span>
        ))}</label>
        <label>Meses de verão: {['jun', 'jul', 'ago', 'set'].map((n, i) => (
          <span key={n} className="check-inline" style={{ marginLeft: 6 }}><input type="checkbox" checked={regras.mesesAlta.includes(i + 6)} onChange={e => mudaRegra({ mesesAlta: e.target.checked ? [...regras.mesesAlta, i + 6] : regras.mesesAlta.filter(m => m !== i + 6) })} />{n}</span>
        ))}</label>
      </div>
    </>
  )
}

function Pedidos({ h, onChange }) {
  const pessoas = h.equipa.filter(p => p.ativo !== false)
  const [novo, setNovo] = useState({ pessoa: pessoas[0]?.nome || '', tipo: 'folga', de: `${h.mes}-01`, ate: '', nota: '' })
  const estados = useMemo(() => estadoPedidos(h), [h])
  const juntar = () => {
    if (!novo.pessoa || !novo.de) return
    const id = `p${Date.now().toString(36)}`
    onChange({ ...h, pedidos: [...(h.pedidos || []), { ...novo, id, ate: novo.ate && novo.ate > novo.de ? novo.ate : novo.de }] })
    setNovo({ ...novo, de: novo.de, ate: '', nota: '' })
  }
  const tirar = id => {
    // Sai da lista e da grelha (as células que vieram deste pedido ficam vazias outra vez).
    const celulas = Object.fromEntries(Object.entries(h.celulas).map(([n, ds]) => [n, Object.fromEntries(Object.entries(ds).filter(([, c]) => c.pedido !== id))]))
    onChange({ ...h, pedidos: h.pedidos.filter(x => x.id !== id), celulas })
  }
  const datas = x => (x.ate && x.ate !== x.de ? `${fmtData(x.de)} a ${fmtData(x.ate)}` : fmtData(x.de))
  const [texto, setTexto] = useState('')
  const lidos = useMemo(() => (texto.trim() ? lerPedidosTexto(texto, h) : null), [texto, h])
  const juntarLidos = (depoisSugerir) => {
    const base = Date.now().toString(36)
    const novos = lidos.pedidos.map((x, i) => ({ ...x, id: `p${base}${i}` }))
    const h2 = { ...h, pedidos: [...(h.pedidos || []), ...novos] }
    onChange(depoisSugerir ? sugerir(h2) : h2)
    setTexto('')
  }
  return (
    <>
      <div className="hz-escrever">
        <label>Escrever os pedidos, um por linha (ou separados por vírgula)
          <textarea rows={4} value={texto} onChange={e => setTexto(e.target.value)} placeholder={'Nádia folga a 19\nGalia férias de 7 a 13, René não pode 3 e 4\nErik prefere manhãs de 1 a 15\nJoelma folga às sextas'} />
        </label>
        <p className="muted small">Percebe: folga, férias, não pode, prefere manhã/tarde/noite; dias como 19, 19/02, de 7 a 13, 3 e 4, às sextas, fim de semana. Vês aqui o que a app percebeu antes de entrar.</p>
        {lidos && (
          <div className="hz-lidos">
            {lidos.pedidos.length > 0 && (
              <table className="mini-table">
                <thead><tr><th>Quem</th><th>Pedido</th><th>Dias</th><th>Escrito</th></tr></thead>
                <tbody>{lidos.pedidos.map((x, i) => <tr key={i}><td><strong>{x.pessoa}</strong></td><td>{TIPOS_PEDIDO[x.tipo]}</td><td>{datas(x)}</td><td className="muted">{x.nota}</td></tr>)}</tbody>
              </table>
            )}
            {lidos.naoPercebi.map((x, i) => <div key={i} className="danger-text small">✗ “{x.texto}”: {x.motivo}. Escreve de outra maneira ou junta à mão em baixo.</div>)}
            {lidos.pedidos.length > 0 && (
              <div className="hz-outro" style={{ marginTop: 8 }}>
                <button className="primary" onClick={() => juntarLidos(true)}>Juntar {lidos.pedidos.length} {lidos.pedidos.length === 1 ? 'pedido' : 'pedidos'} e sugerir horário</button>
                <button className="secondary" onClick={() => juntarLidos(false)}>Só juntar</button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="hz-outro">
        <label>Quem<select value={novo.pessoa} onChange={e => setNovo({ ...novo, pessoa: e.target.value })}>{pessoas.map(p => <option key={p.nome} value={p.nome}>{p.nome}</option>)}</select></label>
        <label>Pedido<select value={novo.tipo} onChange={e => setNovo({ ...novo, tipo: e.target.value })}>{Object.entries(TIPOS_PEDIDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Dia<input type="date" value={novo.de} min={h.inicio} max={h.fim} onChange={e => setNovo({ ...novo, de: e.target.value })} /></label>
        <label>Até (opcional)<input type="date" value={novo.ate} min={novo.de} max={h.fim} onChange={e => setNovo({ ...novo, ate: e.target.value })} /></label>
        <label>Nota<input value={novo.nota} onChange={e => setNovo({ ...novo, nota: e.target.value })} placeholder="ex.: consulta" style={{ width: 160 }} /></label>
        <button className="secondary" onClick={juntar}>+ Juntar pedido</button>
      </div>
      {estados.length > 0 && (
        <table className="mini-table hz-pedidos">
          <thead><tr><th>Quem</th><th>Pedido</th><th>Dias</th><th>Nota</th><th>Como ficou</th><th /></tr></thead>
          <tbody>{estados.map(x => (
            <tr key={x.id}>
              <td><strong>{x.pessoa}</strong></td><td>{TIPOS_PEDIDO[x.tipo]}</td><td>{datas(x)}</td><td className="muted">{x.nota}</td>
              <td className={x.estado === 'falhou' ? 'danger-text' : x.estado === 'problema' ? 'hz-amarelo' : 'hz-verde'}>
                {x.estado === 'ok' ? '✓ Cumprido' : x.estado === 'falhou' ? `✗ Não deu (${x.falhas.join('; ')})` : `⚠ Cumprido, mas ${x.problemas.join('; ')}`}
              </td>
              <td><button className="link-btn" onClick={() => tirar(x.id)}>Tirar</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  )
}

export default function Horario() {
  const toast = useToast()
  const [mes, setMes] = useState(mesSeguinte)
  const [guardados, setGuardados] = useState({})
  const [semTabela, setSemTabela] = useState(false)
  const [h, setH] = useState(null)
  const [alterado, setAlterado] = useState(false)
  const [editar, setEditar] = useState(null)
  const [busy, setBusy] = useState(false)
  const [verEquipa, setVerEquipa] = useState(false)
  const [ecra, setEcra] = useState(false)
  const [aEscrever, setAEscrever] = useState(null)
  const [envio, setEnvio] = useState(null)

  // Esc sai do ecrã inteiro (quando não se está a escrever numa célula nem com uma janela aberta).
  useEffect(() => {
    if (!ecra) return undefined
    const onKey = e => { if (e.key === 'Escape' && !aEscrever && !editar) setEcra(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ecra, aEscrever, editar])

  function escrever(p, d, texto) {
    setAEscrever(null)
    const c = celulaDeTexto(texto)
    if (c === undefined) return toast(`Não percebi "${texto}". Escreve por exemplo 7-15, 7h30-16h, folga, * (folga pedida), férias, feriado, falta, baixa ou x (não pode).`, 'bad')
    const atual = h.celulas[p.nome]?.[d]
    if (!c && !atual) return
    if (c && atual && textoEditavel(atual) === textoEditavel(c) && atual.fixo !== false) return
    const dias2 = { ...(h.celulas[p.nome] || {}) }
    if (c) dias2[d] = { ...c, fixo: true }; else delete dias2[d]
    mudar({ ...h, celulas: { ...h.celulas, [p.nome]: dias2 } })
  }

  useEffect(() => {
    let ativo = true
    supabase.from(TABELA).select('mes,dados,updated_at').order('mes').then(({ data, error }) => {
      if (!ativo) return
      if (error) { setSemTabela(true); return }
      setGuardados(Object.fromEntries((data || []).map(r => [r.mes, r])))
    })
    return () => { ativo = false }
  }, [])

  useEffect(() => {
    setH(comContexto(guardados[mes]?.dados || null, guardados[mesAntes(mes)]?.dados))
    setAlterado(false)
  }, [mes, guardados])
  useEffect(() => { setEnvio(null) }, [mes])
  const envioFalhou = !!(envio && (envio.error || envio.falhou || envio.falhas?.length))

  const mudar = novo => { setH(novo); setAlterado(true) }
  const anterior = guardados[mesAntes(mes)]?.dados

  async function importar(file) {
    setBusy(true)
    try {
      const novo = await importarExcel(await file.arrayBuffer(), mes, h?.equipa || anterior?.equipa || [])
      novo.origem = file.name
      mudar(novo)
      const ign = novo.ignorados?.length ? ` A coluna "?" ficou como "${novo.ignorados.join('", "')}" (marca em Equipa e regras se é o noturno).` : ''
      toast(`Horário de ${nomeDoMes(mes)} importado: ${novo.equipa.length} pessoas.${ign}`)
    } catch (e) { toast(e.message, 'bad') }
    setBusy(false)
  }

  async function guardar() {
    if (!h) return
    setBusy(true)
    const { data, error } = await supabase.from(TABELA).upsert({ mes, dados: h, origem: h.origem || null }, { onConflict: 'mes' }).select('mes,dados,updated_at').single()
    setBusy(false)
    if (error) return toast(semTabela ? 'Falta executar o SQL 25 (supabase/25_horarios.sql) no Supabase.' : `Não guardei: ${error.message}`, 'bad')
    setGuardados(g => ({ ...g, [mes]: data }))
    setAlterado(false)
    toast('Horário guardado.')
    // Depois de bem guardado: envia para o portal (no servidor) os dias alterados, se o envio automático estiver ligado.
    const r = await pedirEnvio({ mes, modo: 'auto' })
    setEnvio({ ...r, quando: Date.now() })
    if (r.error || r.falhou || r.falhas?.length) toast('O horário ficou guardado, mas o envio para o portal falhou. Vê o aviso por cima da grelha.', 'bad')
    else if (!r.desligado && r.dias) toast(`Enviado para o portal: ${r.dias} ${r.dias === 1 ? 'dia' : 'dias'}.`)
  }

  async function descarregar() {
    const buf = await exportarExcel(h)
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const a = document.createElement('a')
    a.href = url; a.download = `Horario_${nomeDoMes(mes).replace(' ', '_')}.xlsx`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const lista = useMemo(() => (h ? calcAvisos(h) : []), [h])
  const cap = useMemo(() => (h ? capacidade(h) : []), [h])
  const dias = h ? datasEntre(h.inicio, h.fim) : []
  const areas = h ? ['limpeza', 'rececao'].map(a => ({ area: a, pessoas: h.equipa.filter(p => p.area === a) })).filter(g => g.pessoas.length) : []
  const avisosDia = d => lista.filter(a => a.data === d && a.grave)
  const vazios = h ? h.equipa.filter(p => p.ativo !== false).reduce((t, p) => t + dias.filter(d => d.slice(0, 7) === mes && !h.celulas[p.nome]?.[d]).length, 0) : 0
  const propostos = h ? Object.values(h.celulas).reduce((t, ds) => t + Object.values(ds).filter(c => c.fixo === false).length, 0) : 0
  const graves = lista.filter(a => a.grave)
  const outros = lista.filter(a => !a.grave && !a.tipo.startsWith('reforco'))
  const reforcos = lista.filter(a => a.tipo === 'reforco')
  const comReforco = lista.filter(a => a.tipo === 'reforco-feito')

  return (
    <div className={`hz ${ecra && h ? 'hz-ecra' : ''}`}>
      {ecra && h && (
        <div className="hz-ecra-barra">
          <strong>Horário de {nomeDoMes(mes)}</strong>
          <span className={graves.length ? 'danger-text' : 'hz-verde'}>{graves.length ? `${graves.length} ${graves.length === 1 ? 'problema grave' : 'problemas graves'} (ver “!” nos dias)` : 'Sem problemas graves'}</span>
          <span className="hz-ecra-acoes">
            <button className="secondary" disabled={busy} onClick={() => mudar(sugerir(h))}>✨ Sugerir horário</button>
            <button className="primary" disabled={busy || !alterado} onClick={guardar}>{alterado ? 'Guardar' : 'Guardado'}</button>
            <button className="secondary" onClick={() => setEcra(false)}>✕ Sair do ecrã inteiro</button>
          </span>
        </div>
      )}
      <div className="cash-hero">
        <div>
          <h2>Horário de {nomeDoMes(mes)}</h2>
          <p>Põe os pedidos dos colaboradores e carrega em “Sugerir horário”. O que está marcado (férias, folgas pedidas, turnos escritos à mão) fica como está; a app só preenche o que está vazio (a tracejado) e avisa dos problemas. Para mudar uma célula, clica e escreve: <b>7-15</b>, <b>7h30-16h</b>, <b>folga</b>, <b>*</b> folga pedida pelo colaborador (a app tenta não lhe mexer), <b>férias</b>, <b>feriado</b>, <b>falta</b>, <b>baixa</b> ou <b>x</b> (não pode).</p>
        </div>
        <div className="cash-hero-actions">
          <input type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} className="editselect" style={{ minWidth: 150 }} />
        </div>
      </div>

      {semTabela && <div className="notice">Para guardar os horários na app falta executar o SQL 25 (<code>supabase/25_horarios.sql</code>) no Supabase. Entretanto podes importar, preencher e descarregar.</div>}

      <div className="actions hz-acoes">
        {!h && <button className="primary" onClick={() => mudar(novoMes(mes, anterior))}>Criar o horário de {nomeDoMes(mes)}{anterior ? ` (continua ${nomeDoMes(mesAntes(mes))})` : ''}</button>}
        {h && <button className="primary" disabled={busy} onClick={() => { mudar(sugerir(h)); toast('Horário sugerido: pedidos na grelha e dias vazios preenchidos (a tracejado). Vê como ficou cada pedido.') }}>✨ Sugerir horário</button>}
        {h && propostos > 0 && <button className="secondary" onClick={() => mudar(limparAutomatico(h))}>Tirar a proposta ({propostos})</button>}
        {h && <button className="secondary" onClick={() => setVerEquipa(v => !v)}>{verEquipa ? 'Esconder equipa e regras' : 'Equipa e regras'}</button>}
        {h && <button className="secondary" onClick={() => setEcra(true)}>⛶ Ecrã inteiro</button>}
        {h && <button className="secondary" onClick={descarregar}>⬇ Descarregar Excel</button>}
        {h && <button className="primary" disabled={busy || !alterado} onClick={guardar}>{alterado ? 'Guardar' : 'Guardado'}</button>}
        <label className="link-btn hz-importar"><input type="file" accept=".xlsx" disabled={busy} hidden onChange={e => { if (e.target.files[0]) importar(e.target.files[0]); e.target.value = '' }} />Importar de um Excel</label>
      </div>

      {!h && <Panel><div className="emptybox">Ainda não há horário de {nomeDoMes(mes)}. Carrega em “Criar o horário”: a equipa, as regras e os últimos dias de {nomeDoMes(mesAntes(mes))} vêm do mês anterior.</div></Panel>}

      {h && verEquipa && (
        <Panel title="Equipa e regras" hint="Quem entra na proposta, quantos dias trabalha por semana e quem só vem quando faltar alguém (reserva). Fica guardado para os meses seguintes.">
          <Equipa h={h} onChange={mudar} />
        </Panel>
      )}

      {h && envioFalhou && <div className="notice bad hz-topo-aviso">O horário ficou guardado, mas o envio para o portal falhou. <a href="#hz-envio">Ver o aviso</a></div>}
      {h && graves.length > 0 && <div className="hz-topo-aviso hz-topo-graves"><b>{graves.length} {graves.length === 1 ? 'problema grave' : 'problemas graves'}</b> (dias com ! na grelha). <a href="#hz-avisos">Ver os avisos</a></div>}

      {h && (
        <div className="hz-grelha tablewrap">
          <table>
            <thead>
              <tr>
                {areas.flatMap((g, i) => [
                  ...(i > 0 ? [<th key={`sep-${g.area}`} rowSpan={2} className="hz-sep" />] : []),
                  <th key={`dia-${g.area}`} rowSpan={2} colSpan={2} className="hz-dia">DIA</th>,
                  ...g.pessoas.map((p, j) => <th key={p.nome} colSpan={2} className={`hz-nome hz-cor${j % 8} ${p.ativo === false ? 'hz-inativo' : ''}`} title={p.ativo === false ? 'Fora da proposta' : p.reforco ? 'Reforço da manhã (só quando for preciso)' : p.extra ? 'Só quando faltar alguém' : `${p.diasSemana} dias por semana`}>{p.nome}{p.reforco || p.extra ? ' ⓡ' : ''}</th>),
                  ...(g.area === 'rececao' ? [<th key="ger" rowSpan={2} className="hz-nome hz-ger-col" title="Reforço da manhã das 8h às 12h pela gerência (Patrícia ou Joel), nos dias com só 1 rececionista de manhã">Gerência</th>] : []),
                  <th key={`conta-${g.area}`} rowSpan={2} className="hz-conta" title={g.area === 'rececao' ? 'Pessoas de manhã (7h30), tarde (22h) e noite' : 'Pessoas na limpeza'}>{g.area === 'rececao' ? 'M·T·N' : 'Nº'}</th>,
                ])}
              </tr>
              <tr>
                {areas.flatMap(g => g.pessoas.flatMap(p => [<th key={`${p.nome}-e`} className="hz-sub">Entrada</th>, <th key={`${p.nome}-s`} className="hz-sub">Saída</th>]))}
              </tr>
            </thead>
            <tbody>
              {dias.map(d => {
                const fora = d.slice(0, 7) !== mes
                const graveDia = avisosDia(d)
                return (
                  <tr key={d} className={`${ehFds(d) ? 'hz-fds' : ''} ${fora ? 'hz-fora' : ''} ${dataSemana(d) === 1 ? 'hz-segunda' : ''}`}>
                    {areas.flatMap((g, i) => [
                      ...(i > 0 ? [<td key={`sep-${g.area}`} className="hz-sep" />] : []),
                      <td key={`ds-${g.area}`} className="hz-dia hz-ds" title={graveDia.map(a => a.texto).join('\n') || undefined}>{diaSemana(d)}</td>,
                      <td key={`dn-${g.area}`} className={`hz-dia hz-dn ${ehFeriado(d) ? 'hz-dia-feriado' : ''}`} title={ehFeriado(d) ? 'Feriado' : undefined}>{diaDoMes(d)}{graveDia.length > 0 && <span className="hz-alerta" title={graveDia.map(a => a.texto).join('\n')}>!</span>}</td>,
                      ...g.pessoas.flatMap(p => {
                        const c = h.celulas[p.nome]?.[d]
                        const problema = graveDia.some(a => a.pessoa === p.nome)
                        const cls = `hz-cel ${classeCelula(c, p.area)} ${c?.fixo === false ? 'hz-auto' : ''} ${problema ? 'hz-problema' : ''}`
                        const k = `${p.nome}|${d}`
                        if (aEscrever?.k === k) {
                          return [<td key={k} colSpan={2} className="hz-cel hz-a-escrever">
                            <input autoFocus value={aEscrever.texto} placeholder="7-15, *, férias…" onChange={e => setAEscrever({ ...aEscrever, texto: e.target.value })}
                              onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); escrever(p, d, aEscrever.texto) } else if (e.key === 'Escape') setAEscrever(null) }}
                              onBlur={() => escrever(p, d, aEscrever.texto)} />
                            <button type="button" className="hz-mais" title="Mais opções" onMouseDown={e => { e.preventDefault(); setAEscrever(null); setEditar({ pessoa: p, data: d }) }}>⋯</button>
                          </td>]
                        }
                        const abrir = () => setAEscrever({ k, texto: c ? textoEditavel(c) : '' })
                        if (c?.estado === 'trabalho') {
                          return [
                            <td key={`${k}-e`} className={`${cls} hz-e`} onClick={abrir}>{curtaHora(c.entrada)}</td>,
                            <td key={`${k}-s`} className={`${cls} hz-s`} onClick={abrir}>{curtaHora(c.saida)}</td>,
                          ]
                        }
                        return [<td key={k} colSpan={2} className={cls} onClick={abrir}>{c ? (c.estado === 'folga' ? (folgaPedida(c) ? '*' : '') : c.estado === 'indisponivel' ? '' : textoCelula(c)) : ''}</td>]
                      }),
                      ...(g.area === 'rececao' ? [<CelulaGerencia key="ger" h={h} d={d} fora={fora} onMarcar={(dia, vem) => mudar(marcarGerencia(h, dia, vem))} />] : []),
                      <td key={`conta-${g.area}`} className="hz-conta">{g.area === 'rececao' ? <ContaRececao h={h} d={d} /> : <ContaLimpeza h={h} d={d} />}</td>,
                    ])}
                  </tr>
                )
              })}
              <tr className="hz-totais">
                {areas.flatMap((g, i) => [
                  ...(i > 0 ? [<td key={`sep-${g.area}`} className="hz-sep" />] : []),
                  <td key={`m-${g.area}`} colSpan={2} className="hz-dia">Mês</td>,
                  ...g.pessoas.map(p => { const r = resumoPessoa(h, p.nome); return <td key={p.nome} colSpan={2} title={`${r.trabalho} dias de trabalho, ${r.folga} folgas, ${r.ferias} férias, ${r.noites} noites, ${r.fds} dias de fim de semana`}>{r.trabalho}d{r.noites ? ` · ${r.noites}n` : ''}</td> }),
                  ...(g.area === 'rececao' ? [<td key="ger" />] : []),
                  <td key={`c-${g.area}`} />,
                ])}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {h && (
        <div className="qt-legenda hz-legenda">
          <span className="hz-cel hz-tM">Manhã</span><span className="hz-cel hz-tR">Meio</span><span className="hz-cel hz-tT">Tarde</span><span className="hz-cel hz-tN">Noite</span>
          <span className="hz-cel hz-limp">Limpeza</span><span className="hz-cel hz-folga">Folga</span><span className="hz-cel hz-folga">* Folga pedida</span><span className="hz-cel hz-ger">8–12 Gerência</span><span className="hz-cel hz-ger-falta">8–12 falta alguém</span><span className="hz-cel hz-ferias">Férias</span>
          <span className="hz-cel hz-falta">Falta/baixa</span><span className="hz-cel hz-indisponivel">Indisponível</span><span className="hz-cel hz-auto">Proposta da app</span>
          <span className="muted small">ⓡ = só quando faltar alguém · d = dias de trabalho · n = noites</span>
        </div>
      )}

      {h && (
        <div className="hz-resumo">
          <div className={`hz-kpi ${graves.length ? 'mau' : 'bom'}`}><strong>{graves.length}</strong><span>{graves.length === 1 ? 'problema grave' : 'problemas graves'}</span></div>
          <div className="hz-kpi"><strong>{vazios}</strong><span>dias por preencher</span></div>
          <div className="hz-kpi"><strong>{propostos}</strong><span>propostos pela app</span></div>
          <div className="hz-kpi"><strong>{reforcos.length}</strong><span>manhãs com reforço da gerência (8h–12h){comReforco.length ? ` · ${comReforco.length} com reforço da equipa` : ''}</span></div>
        </div>
      )}

      {h && (graves.length > 0 || outros.length > 0) && (
        <div id="hz-avisos"><Panel title="Avisos" hint={graves.length ? 'A vermelho o que tem mesmo de ser corrigido. Clica numa célula da grelha para a mudar.' : 'Sem problemas graves.'}>
          <ul className="hz-avisos">
            {graves.map((a, i) => <li key={`g${i}`} className="grave">{a.data && <b>{fmtData(a.data)}</b>} {a.texto}</li>)}
          </ul>
          {outros.length > 0 && (
            <details className="hz-outros">
              <summary>Outros avisos ({outros.length}): turnos com menos gente do que as regras pedem, dias por preencher</summary>
              <ul className="hz-avisos">{outros.map((a, i) => <li key={`o${i}`}>{a.data && <b>{fmtData(a.data)}</b>} {a.texto}</li>)}</ul>
            </details>
          )}
        </Panel></div>
      )}

      {h && (
        <Panel title="Pedidos dos colaboradores" hint="Folgas, férias, dias em que não podem e preferências de turno. Depois carrega em “Sugerir horário”: os pedidos entram na grelha e a app preenche o resto; aqui vês se cada pedido ficou cumprido e, se não, porquê.">
          <Pedidos h={h} onChange={mudar} />
        </Panel>
      )}

      {h && <div id="hz-envio"><EnvioPortal mes={mes} h={h} alterado={alterado} ultimoEnvio={envio} onRepetir={() => setEnvio(null)} /></div>}

      {h && cap.length > 0 && (
        <Panel title="Tamanho da equipa" hint="Por semana: turnos precisos (pelas regras acima) e dias de trabalho que a equipa tem, sem contar com quem só vem quando faltar alguém.">
          <div className="tablewrap">
            <table className="mini-table">
              <thead><tr><th>Semana</th><th>Receção: precisos</th><th>Receção: equipa</th><th>Limpeza: precisos</th><th>Limpeza: equipa</th></tr></thead>
              <tbody>{cap.map(s => (
                <tr key={s.inicio}>
                  <td>{fmtData(s.inicio)} a {fmtData(s.fim)}</td>
                  <td>{s.rececao.precisos}</td>
                  <td className={s.rececao.equipa < s.rececao.precisos ? 'danger-text' : ''}>{s.rececao.equipa}{s.rececao.equipa !== s.rececao.precisos ? ` (${s.rececao.equipa > s.rececao.precisos ? '+' : ''}${s.rececao.equipa - s.rececao.precisos})` : ''}{s.rececao.extra ? ` + ${s.rececao.extra} reserva` : ''}</td>
                  <td>{s.limpeza.precisos}</td>
                  <td className={s.limpeza.equipa < s.limpeza.precisos ? 'danger-text' : ''}>{s.limpeza.equipa}{s.limpeza.equipa !== s.limpeza.precisos ? ` (${s.limpeza.equipa > s.limpeza.precisos ? '+' : ''}${s.limpeza.equipa - s.limpeza.precisos})` : ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      )}

      {editar && (
        <EditarCelula
          pessoa={editar.pessoa} data={editar.data} atual={h.celulas[editar.pessoa.nome]?.[editar.data]} onClose={() => setEditar(null)}
          onEscolher={c => {
            const dias2 = { ...(h.celulas[editar.pessoa.nome] || {}) }
            if (c) dias2[editar.data] = c; else delete dias2[editar.data]
            mudar({ ...h, celulas: { ...h.celulas, [editar.pessoa.nome]: dias2 } })
            setEditar(null)
          }}
          onIntervalo={(ate, estado) => { mudar(marcarIntervalo(h, editar.pessoa.nome, editar.data, ate, estado)); setEditar(null) }}
        />
      )}
    </div>
  )
}

const dataSemana = d => new Date(`${d}T00:00:00Z`).getUTCDay()

function ContaRececao({ h, d }) {
  const c = coberturaRececao(h, d), q = precisaRececao(h, d)
  const temAlgo = h.equipa.some(p => p.area === 'rececao' && h.celulas[p.nome]?.[d])
  if (!temAlgo) return null
  return (
    <span className="hz-mtn" title={`Manhã ${c.M}/${q.M} · Tarde ${c.T}/${q.T} · Noite ${c.N}/${q.N}${ehAlta(h, d) ? ' (dia com mais gente)' : ''}`}>
      {['M', 'T', 'N'].map(k => <i key={k} className={c[k] === 0 ? 'zero' : c[k] < q[k] ? 'pouco' : ''}>{c[k]}</i>)}
    </span>
  )
}
function ContaLimpeza({ h, d }) {
  const n = limpezaNoDia(h, d), q = precisaLimpeza(h, d)
  const temAlgo = h.equipa.some(p => p.area === 'limpeza' && h.celulas[p.nome]?.[d]?.estado === 'trabalho')
  if (!temAlgo) return null
  return <span className={`hz-mtn ${n < q ? 'pouco' : ''}`} title={`${n} de ${q} no mínimo`}><i className={n < q ? 'pouco' : ''}>{n}</i></span>
}
