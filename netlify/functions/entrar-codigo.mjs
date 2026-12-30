// Entrar com link + código (página /entrar). Corre no servidor do Netlify com a chave de serviço:
// confirma o código na base (verificar_codigo_acesso, que conta as tentativas e bloqueia) e,
// se estiver certo, devolve um token de uso único que o navegador troca pela sessão da conta
// (supabase.auth.verifyOtp). Não envia emails.
import { createClient } from '@supabase/supabase-js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Separado do handler para poder ser testado com um cliente simulado.
export async function entrarComCodigo(admin, body) {
  const u = String(body?.u || '').trim()
  const codigo = String(body?.codigo || '').trim()
  if (!UUID.test(u)) return json(400, { error: 'Link inválido. Pede um link novo.' })
  if (!/^\d{4,6}$/.test(codigo)) return json(400, { error: 'Escreve o código (só números).' })

  const { data: estado, error } = await admin.rpc('verificar_codigo_acesso', { p_user: u, p_codigo: codigo })
  if (error) return json(500, { error: `Não foi possível confirmar o código: ${error.message}` })
  if (estado === 'bloqueado') return json(429, { error: 'Demasiadas tentativas erradas. Espera 15 minutos e tenta outra vez.' })
  if (estado === 'sem_codigo') return json(403, { error: 'Este link já não tem código ativo. Pede um código novo.' })
  if (estado !== 'ok') return json(401, { error: 'Código errado.' })

  const { data: perfil } = await admin.from('profiles').select('email, role').eq('id', u).maybeSingle()
  if (!perfil?.email) return json(403, { error: 'Conta não encontrada.' })
  if (perfil.role !== 'admin' && perfil.role !== 'rececao') return json(403, { error: 'Esta conta está sem acesso.' })

  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: perfil.email })
  const token = link?.properties?.hashed_token
  if (lErr || !token) return json(500, { error: `Não foi possível abrir a sessão: ${lErr?.message || 'sem token'}` })
  return json(200, { token_hash: token, email: perfil.email })
}

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método não permitido.' })
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return json(500, { error: 'Falta configurar SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente do Netlify.' })
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  let body
  try { body = await req.json() } catch { return json(400, { error: 'Pedido inválido.' }) }
  return entrarComCodigo(admin, body)
}
