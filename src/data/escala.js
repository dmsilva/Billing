import { localMode, supabase } from '../supabase'

// Pede a escala de um período à função do Netlify (que a lê do Portal do Colaborador).
// Devolve { linhas } ou { error, configurar }.
export async function lerEscala(de, ate) {
  if (localMode) return { error: 'A escala vem do Portal do Colaborador e só funciona na app publicada.' }
  const { data } = await supabase.auth.getSession()
  let res
  try {
    res = await fetch(`/.netlify/functions/escala?de=${de}&ate=${ate}`, { headers: { authorization: `Bearer ${data.session?.access_token || ''}` } })
  } catch {
    return { error: 'Sem ligação. Tenta outra vez.' }
  }
  if (res.status === 404) return { error: 'A ligação à escala ainda não está publicada.' }
  const body = await res.json().catch(() => ({}))
  if (res.ok && Array.isArray(body.linhas)) return { linhas: body.linhas }
  return { error: body.error || `Erro ${res.status}`, configurar: !!body.configurar }
}
