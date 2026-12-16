import { BUCKET, localMode, supabase } from '../supabase'
import { fileType } from '../lib/invoiceReading'
import { safeName } from './files'

// Pede à função do Netlify (que fala com a app de caixa) os campos da declaração de um mês.
// Devolve { dados } ou { error, configurar }.
export async function lerTaxaTuristica(mes) {
  if (localMode) return { error: 'A taxa turística vem da app de caixa e só funciona na app publicada.' }
  const { data } = await supabase.auth.getSession()
  let res
  try {
    res = await fetch(`/.netlify/functions/taxa-turistica?mes=${encodeURIComponent(mes)}`, { headers: { authorization: `Bearer ${data.session?.access_token || ''}` } })
  } catch {
    return { error: 'Sem ligação. Tenta outra vez.' }
  }
  if (res.status === 404) return { error: 'A ligação à taxa turística ainda não está publicada.' }
  const body = await res.json().catch(() => ({}))
  if (res.ok) return { dados: body }
  return { error: body.error || `Erro ${res.status}`, configurar: !!body.configurar }
}

// Declaração e comprovativo ficam no bucket privado, na pasta taxa-turistica/AAAA-MM/.
export async function guardarFicheiroTaxa(mes, tipo, file) {
  const path = `taxa-turistica/${mes}/${tipo}-${Date.now()}-${safeName(file.name)}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: fileType(file) || 'application/octet-stream', upsert: false })
  if (error) throw error
  return path
}

export async function apagarFicheiroTaxa(path) {
  if (!path) return
  await supabase.storage.from(BUCKET).remove([path])
}
