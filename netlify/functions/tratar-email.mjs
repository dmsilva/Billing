// De 15 em 15 minutos, pede à função de fundo que trate a fila "Faturas do email".
// (As funções agendadas só podem correr 30 segundos; a leitura das faturas corre na função de fundo.)
import { tokenInterno } from './tratar-email-background.mjs'

export const config = { schedule: '*/15 * * * *' }

export default async () => {
  const base = process.env.URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!base || !key) { console.error('tratar-email: falta URL ou SUPABASE_SERVICE_ROLE_KEY'); return new Response('', { status: 500 }) }
  const res = await fetch(`${base}/.netlify/functions/tratar-email-background`, { method: 'POST', headers: { 'x-tratar-email': tokenInterno(key) } })
  console.log('tratar-email: pedido enviado', res.status)
  return new Response('', { status: 202 })
}
