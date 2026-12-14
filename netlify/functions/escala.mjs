// Escala de quem trabalha (página "Quem trabalha"), lida do Portal do Colaborador só em leitura.
// Corre no servidor do Netlify: a PORTAL_ESCALA_CHAVE nunca chega ao navegador. Só a administradora.
import { createClient } from '@supabase/supabase-js'
import { lerEscalaPortal, PORTAL_URL } from '../../src/lib/escala.js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// Separado do handler para poder ser testado com clientes simulados.
export async function obterEscala({ supabase, token, de, ate, portal, fetchImpl = fetch }) {
  if (!token) return json(401, { error: 'Sessão em falta. Volta a entrar.' })
  const { data: who, error: whoErr } = await supabase.auth.getUser(token)
  if (whoErr || !who?.user) return json(401, { error: 'Sessão inválida. Volta a entrar.' })
  const { data: me } = await supabase.from('profiles').select('role').eq('id', who.user.id).maybeSingle()
  if (me?.role !== 'admin') return json(403, { error: 'Só a administradora pode ver a escala.' })
  const r = await lerEscalaPortal({ de, ate, ...portal, fetchImpl })
  if (r.erro) return json(r.configurar ? 503 : 502, { error: r.erro, configurar: !!r.configurar })
  return json(200, { linhas: r.linhas })
}

export const portalDoAmbiente = () => ({
  url: process.env.PORTAL_SUPABASE_URL || PORTAL_URL,
  anonKey: process.env.PORTAL_SUPABASE_ANON_KEY,
  chave: process.env.PORTAL_ESCALA_CHAVE,
})

export default async req => {
  if (req.method !== 'GET') return json(405, { error: 'Método não permitido.' })
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return json(500, { error: 'Falta configurar o Supabase nas variáveis de ambiente do Netlify.' })
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const q = new URL(req.url).searchParams
  return obterEscala({ supabase, token, de: q.get('de'), ate: q.get('ate'), portal: portalDoAmbiente() })
}
