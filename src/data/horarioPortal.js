import { localMode, supabase } from '../supabase'

// Pede à função do Netlify "enviar-horario" (no servidor) para ver ou enviar o horário para o Portal do Colaborador.
// Devolve o corpo da resposta ou { error }.
export async function pedirEnvio(corpo) {
  if (localMode) return { error: 'O envio para o portal só funciona na app publicada.' }
  const { data } = await supabase.auth.getSession()
  let res
  try {
    res = await fetch('/.netlify/functions/enviar-horario', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
      body: JSON.stringify(corpo),
    })
  } catch {
    return { error: 'Sem ligação. O horário ficou guardado aqui; tenta enviar outra vez.' }
  }
  if (res.status === 404) return { error: 'O envio para o portal ainda não está publicado.' }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) return { error: body.error || `Erro ${res.status}` }
  return body
}
