import { useState } from 'react'
import { CODIGO_KEY, entrarComCodigo } from '../data/codigos'

// Página /entrar?u=<conta>: só pede o código (4 a 6 números) que a administradora definiu.
export default function EntrarCodigo() {
  const params = new URLSearchParams(window.location.search)
  const u = params.get('u') || (() => { try { return localStorage.getItem(CODIGO_KEY) } catch { return null } })()
  const [codigo, setCodigo] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const res = await entrarComCodigo(u, codigo)
    setBusy(false)
    if (res.error) { setMsg(res.error); setCodigo(''); return }
    try { localStorage.setItem(CODIGO_KEY, u) } catch { /* sem armazenamento */ }
  }

  return (
    <div className="center-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand dark"><strong>Fatura <span>Chalet</span></strong><small>Gestão financeira</small></div>
        <h2>Entrar com código</h2>
        {u ? (
          <>
            <label>Código
              <input className="codigo-input" type="password" inputMode="numeric" autoComplete="one-time-code" pattern="\d{4,6}" maxLength={6}
                autoFocus required value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
            </label>
            <button className="primary full" disabled={busy || codigo.length < 4}>{busy ? 'A entrar…' : 'Entrar'}</button>
          </>
        ) : <div className="notice bad">Este link está incompleto. Pede o link outra vez.</div>}
        {msg && <div className="notice bad">{msg}</div>}
        <a className="link-btn" href="/">Entrar com email e palavra-passe</a>
      </form>
    </div>
  )
}
