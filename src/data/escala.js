import { supabase } from '../supabase'
import { lerEscalaDaApp } from '../lib/escala'

// Escala de um período, lida do horário feito na app (tabela horarios; só a administração vê).
// Devolve { linhas, semHorario } ou { error }.
export async function lerEscala(de, ate) {
  const r = await lerEscalaDaApp(supabase, { de, ate })
  return r.erro ? { error: r.erro } : r
}
