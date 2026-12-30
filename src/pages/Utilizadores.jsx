import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { useData } from '../data/DataProvider'
import { localMode, supabase } from '../supabase'
import { createUser } from '../data/users'
import { MIN_PASSWORD } from '../lib/users'
import { Empty, Panel, Select, useToast } from '../components/ui'
import { formatDateTime } from '../lib/dates'
import { definirCodigo, estadoCodigos, linkEntrar, removerCodigo } from '../data/codigos'

const ROLES = [
  { value: 'admin', label: 'Administradora' },
  { value: 'rececao', label: 'Receção' },
  { value: 'pendente', label: 'Sem acesso' },
]

export default function Utilizadores() {
  const { profiles, upsertLocal, reload } = useData()
  const { user } = useAuth()
  const toast = useToast()
  const [codigos, setCodigos] = useState({})
  const loadCodigos = useCallback(async () => {
    if (localMode) return
    const { data, error } = await estadoCodigos()
    if (!error) setCodigos(Object.fromEntries(data.map(c => [c.user_id, c])))
  }, [])
  useEffect(() => { loadCodigos() }, [loadCodigos])

  async function update(p, patch) {
    const { data, error } = await supabase.from('profiles').update(patch).eq('id', p.id).select().single()
    if (error) { toast(error.message.includes('administradora') ? 'Tem de existir pelo menos uma administradora.' : error.message, 'bad'); reload('profiles'); return }
    upsertLocal('profiles', data)
    toast('Acesso atualizado.')
  }

  return (
    <>
      <Panel title="Utilizadores" hint="A administradora vê e gere tudo. A receção só tem acesso à página de envio de faturas e vê apenas o que enviou. Podes mudar o papel de cada pessoa a qualquer momento; “Sem acesso” bloqueia a conta.">
        <div className="tablewrap">
          <table>
            <thead><tr><th>Email</th><th>Nome</th><th>Papel</th><th>Entrar com código</th><th>Criada</th></tr></thead>
            <tbody>
              {profiles.length ? profiles.map(p => (
                <tr key={p.id}>
                  <td>{p.email}{p.id === user.id && <span className="muted"> (tu)</span>}</td>
                  <td><input className="cell" defaultValue={p.nome || ''} onBlur={e => e.target.value !== (p.nome || '') && update(p, { nome: e.target.value })} /></td>
                  <td><Select className="editselect" value={p.role} onChange={v => update(p, { role: v })} options={ROLES} disabled={p.id === user.id} /></td>
                  <td><CodigoCell p={p} estado={codigos[p.id]} onChange={loadCodigos} /></td>
                  <td>{formatDateTime(p.created_at)}</td>
                </tr>
              )) : <Empty colSpan={5} />}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="muted small">Entrar com código: define um código de 4 a 6 números e envia o link à pessoa (por exemplo por WhatsApp). Ela abre o link e só escreve o código; entra com o papel que tem acima. 5 códigos errados bloqueiam 15 minutos e 15 errados apagam o código. Manda o código numa mensagem separada do link.</p>
      <NewUser onCreated={p => upsertLocal('profiles', p)} />
    </>
  )
}

async function copiar(texto, toast) {
  try { await navigator.clipboard.writeText(texto); toast('Link copiado. Envia-o à pessoa.') } catch { window.prompt('Copia o link:', texto) }
}

function CodigoCell({ p, estado, onChange }) {
  const toast = useToast()
  const [aberto, setAberto] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [busy, setBusy] = useState(false)
  if (localMode) return <span className="muted small">Só no site publicado</span>
  if (p.role === 'pendente') return <span className="muted small">—</span>
  const link = linkEntrar(p.id)

  async function guardar(e) {
    e.preventDefault()
    if (!/^\d{4,6}$/.test(codigo)) return toast('O código tem de ter 4 a 6 números.', 'bad')
    setBusy(true)
    const { error } = await definirCodigo(p.id, codigo)
    setBusy(false)
    if (error) return toast(error.message.includes('definir_codigo_acesso') ? 'Falta correr o SQL 27 no Supabase.' : error.message, 'bad')
    setAberto(false); setCodigo('')
    onChange()
    copiar(link, toast)
  }
  async function tirar() {
    if (!window.confirm(`Tirar o código de ${p.nome || p.email}? Deixa de poder entrar com ele.`)) return
    const { error } = await removerCodigo(p.id)
    if (error) return toast(error.message, 'bad')
    onChange()
    toast('Código tirado.')
  }

  if (aberto) return (
    <form className="codigo-cell" onSubmit={guardar}>
      <input className="cell" inputMode="numeric" maxLength={6} autoFocus value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))} placeholder="1234" />
      <button className="primary" disabled={busy}>Guardar</button>
      <button type="button" className="secondary" onClick={() => setAberto(false)}>Cancelar</button>
    </form>
  )
  const bloqueado = estado?.bloqueado_ate && new Date(estado.bloqueado_ate) > new Date()
  return (
    <div className="codigo-cell">
      {estado ? <>
        <span className={bloqueado ? 'bad small' : 'small'}>{bloqueado ? `Bloqueado até ${formatDateTime(estado.bloqueado_ate)}` : estado.ultimo_uso ? `Ativo · entrou ${formatDateTime(estado.ultimo_uso)}` : 'Ativo · ainda não entrou'}</span>
        <button type="button" className="secondary" onClick={() => copiar(link, toast)}>Copiar link</button>
        <button type="button" className="link-btn" onClick={() => setAberto(true)}>Mudar código</button>
        <button type="button" className="link-btn" onClick={tirar}>Tirar</button>
      </> : <button type="button" className="secondary" onClick={() => setAberto(true)}>Definir código</button>}
    </div>
  )
}

const EMPTY = { email: '', nome: '', role: 'rececao', modo: localMode ? 'password' : 'convite', password: '' }

function NewUser({ onCreated }) {
  const toast = useToast()
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const set = patch => setF(prev => ({ ...prev, ...patch }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    const res = await createUser(f)
    setBusy(false)
    if (res.error) return toast(res.error, 'bad')
    onCreated(res.profile)
    toast(res.convite ? `Convite enviado para ${res.profile.email}.` : `Conta ${res.profile.email} criada. Já pode entrar.`)
    setF(EMPTY)
  }

  return (
    <Panel title="Criar utilizador" hint="A conta fica logo com o papel escolhido.">
      <form className="new-user" onSubmit={submit}>
        <label>Email<input type="email" required value={f.email} onChange={e => set({ email: e.target.value })} placeholder="nome@exemplo.pt" /></label>
        <label>Nome<input value={f.nome} onChange={e => set({ nome: e.target.value })} placeholder="Ex.: Ana Silva" /></label>
        <label>Papel<Select value={f.role} onChange={v => set({ role: v })} options={ROLES.filter(r => r.value !== 'pendente')} /></label>
        <fieldset className="new-user-mode">
          <legend>Acesso</legend>
          {!localMode && <label className="radio"><input type="radio" checked={f.modo === 'convite'} onChange={() => set({ modo: 'convite' })} /> Enviar convite por email (a pessoa define a palavra-passe)</label>}
          <label className="radio"><input type="radio" checked={f.modo === 'password'} onChange={() => set({ modo: 'password' })} /> Definir já a palavra-passe</label>
          {f.modo === 'password' && <input type="text" autoComplete="new-password" minLength={MIN_PASSWORD} required value={f.password} onChange={e => set({ password: e.target.value })} placeholder={`Pelo menos ${MIN_PASSWORD} caracteres`} />}
        </fieldset>
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'A criar…' : 'Criar utilizador'}</button></div>
      </form>
      {localMode && <p className="muted small">Modo local: a conta fica só neste navegador. Não são enviados emails.</p>}
    </Panel>
  )
}
