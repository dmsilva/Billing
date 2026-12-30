import { supabase } from '../supabase'

// Entrar com link + código: o link leva o id da conta (?u=…) e a pessoa escreve o código.
export const CODIGO_KEY = 'faturaclaro.entrar.u'
export const linkEntrar = (userId, origin = window.location.origin) => `${origin}/entrar?u=${userId}`

export async function entrarComCodigo(u, codigo) {
  let res
  try {
    res = await fetch('/.netlify/functions/entrar-codigo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ u, codigo }),
    })
  } catch (e) {
    return { error: `Sem ligação ao servidor: ${e.message}` }
  }
  if (res.status === 404) return { error: 'Entrar com código só funciona no site publicado.' }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) return { error: body.error || `Erro ${res.status}` }
  const { error } = await supabase.auth.verifyOtp({ token_hash: body.token_hash, type: 'magiclink' })
  return error ? { error: error.message } : {}
}

export async function estadoCodigos() {
  const { data, error } = await supabase.rpc('estado_codigos_acesso')
  return { data: data || [], error }
}
export const definirCodigo = (userId, codigo) => supabase.rpc('definir_codigo_acesso', { p_user: userId, p_codigo: codigo })
export const removerCodigo = userId => supabase.rpc('remover_codigo_acesso', { p_user: userId })
