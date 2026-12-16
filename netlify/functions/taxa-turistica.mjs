// Taxa turística (página "Taxa turística"): vai buscar à app de caixa os campos da declaração mensal.
// Corre no servidor do Netlify: a TAXA_KEY nunca chega ao navegador. Só a administradora.
import { createClient } from '@supabase/supabase-js'
import { pedirTaxaACaixa } from '../../src/lib/taxaTuristica.js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// Separado do handler para poder ser testado com clientes simulados.
export async function obterTaxa({ supabase, token, mes, caixa, fetchImpl = fetch }) {
  if (!token) return json(401, { error: 'Sessão em falta. Volta a entrar.' })
  const { data: who, error: whoErr } = await supabase.auth.getUser(token)
  if (whoErr || !who?.user) return json(401, { error: 'Sessão inválida. Volta a entrar.' })
  const { data: me } = await supabase.from('profiles').select('role').eq('id', who.user.id).maybeSingle()
  if (me?.role !== 'admin') return json(403, { error: 'Só a administradora pode ver a taxa turística.' })
  const r = await pedirTaxaACaixa({ mes, ...caixa, fetchImpl })
  if (r.erro) return json(r.status, { error: r.erro, configurar: !!r.configurar })
  return json(200, r.dados)
}

export default async req => {
  if (req.method !== 'GET') return json(405, { error: 'Método não permitido.' })
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return json(500, { error: 'Falta configurar o Supabase nas variáveis de ambiente do Netlify.' })
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const mes = new URL(req.url).searchParams.get('mes')
  return obterTaxa({ supabase, token, mes, caixa: { url: process.env.CAIXA_URL, chave: process.env.TAXA_KEY } })
}
