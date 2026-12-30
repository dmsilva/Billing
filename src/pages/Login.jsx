import { useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { localMode } from '../supabase'
import { CODIGO_KEY } from '../data/codigos'

export default function Login() {
  const { signIn, resetPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const isRececao = window.location.pathname.startsWith('/rececao')
  const codigoU = (() => { try { return localStorage.getItem(CODIGO_KEY) } catch { return null } })()

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { error } = await signIn(email.trim(), password)
    setBusy(false)
    if (error) setMsg({ tone: 'bad', text: error.message === 'Invalid login credentials' ? 'Email ou palavra-passe incorretos.' : error.message })
  }

  async function forgot() {
    if (!email.trim()) return setMsg({ tone: 'bad', text: 'Escreve primeiro o teu email.' })
    const { error } = await resetPassword(email.trim())
    setMsg(error ? { tone: 'bad', text: error.message } : { tone: 'ok', text: 'Enviámos um email com o link para criares a tua palavra-passe. Abre-o neste aparelho.' })
  }

  return (
    <div className="center-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand dark"><strong>Fatura <span>Chalet</span></strong><small>{isRececao ? 'Envio de faturas · Receção' : 'Gestão financeira'}</small></div>
        <h2>Entrar</h2>
        {localMode && <div className="notice">Modo local: entra com <strong>admin@local</strong> (administradora) ou <strong>rececao@local</strong> (receção), com qualquer palavra-passe, ou com uma conta criada na página Utilizadores.</div>}
        <label>Email<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Palavra-passe<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
        <button className="primary full" disabled={busy}>{busy ? 'A entrar…' : 'Entrar'}</button>
        <button type="button" className="link-btn" onClick={forgot}>Criar ou recuperar palavra-passe</button>
        {codigoU && !isRececao && <a className="link-btn" href={`/entrar?u=${codigoU}`}>Entrar com o meu código</a>}
        {msg && <div className={`notice ${msg.tone}`}>{msg.text}</div>}
      </form>
    </div>
  )
}
