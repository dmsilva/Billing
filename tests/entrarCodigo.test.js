import { describe, expect, it, vi } from 'vitest'
import { entrarComCodigo } from '../netlify/functions/entrar-codigo.mjs'

const U = '0b8e7d6c-1a2b-4c3d-8e9f-001122334455'

function fakeAdmin({ estado = 'ok', role = 'admin' } = {}) {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: role ? { email: 'joel@ex.pt', role } : null }) }
  return {
    rpc: vi.fn(async () => ({ data: estado, error: null })),
    from: () => q,
    auth: { admin: { generateLink: vi.fn(async () => ({ data: { properties: { hashed_token: 'tok' } }, error: null })) } },
  }
}

describe('função entrar-codigo', () => {
  it('recusa link ou código mal escritos sem consultar a base', async () => {
    const a = fakeAdmin()
    expect((await entrarComCodigo(a, { u: 'x', codigo: '1234' })).status).toBe(400)
    expect((await entrarComCodigo(a, { u: U, codigo: '12' })).status).toBe(400)
    expect(a.rpc).not.toHaveBeenCalled()
  })
  it('código certo devolve token de uso único da conta', async () => {
    const a = fakeAdmin()
    const res = await entrarComCodigo(a, { u: U, codigo: '1234' })
    expect(res.status).toBe(200)
    expect((await res.json()).token_hash).toBe('tok')
    expect(a.rpc).toHaveBeenCalledWith('verificar_codigo_acesso', { p_user: U, p_codigo: '1234' })
    expect(a.auth.admin.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'joel@ex.pt' })
  })
  it('errado, bloqueado ou sem código não abre sessão', async () => {
    for (const [estado, status] of [['errado', 401], ['bloqueado', 429], ['sem_codigo', 403]]) {
      const a = fakeAdmin({ estado })
      expect((await entrarComCodigo(a, { u: U, codigo: '1234' })).status).toBe(status)
      expect(a.auth.admin.generateLink).not.toHaveBeenCalled()
    }
  })
  it('conta sem acesso não entra', async () => {
    const a = fakeAdmin({ role: 'pendente' })
    expect((await entrarComCodigo(a, { u: U, codigo: '1234' })).status).toBe(403)
    expect(a.auth.admin.generateLink).not.toHaveBeenCalled()
  })
})
