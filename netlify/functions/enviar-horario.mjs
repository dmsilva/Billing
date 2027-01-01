// Envio do horário feito na app para o Portal do Colaborador (função receber_escala do portal).
// Corre no servidor do Netlify: a PORTAL_ENVIO_CHAVE nunca chega ao navegador nem aparece nos registos.
// Só a administração, com sessão iniciada. Lê o horário da base de dados (nunca do que o navegador manda).
//
// POST { mes, modo }:
//   ver    — pessoas, dias por enviar, interruptor e último envio (não chama o portal);
//   teste  — manda o mês inteiro com p_teste = true (o portal valida sem gravar; nada fica marcado);
//   dia    — manda a sério só { pessoa, data };
//   mes    — manda a sério os dias alterados ou apagados desde o último envio com sucesso;
//   auto   — como "mes", mas só se o envio automático estiver ligado (chamado depois de guardar);
//   config — { automatico: true | false } liga ou desliga o envio automático.
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { PORTAL_URL } from '../../src/lib/escala.js'
import { dentroDasDatas, diasParaPortal, diferencas, emBlocos, lerResposta, mapaPessoas, mesValido, MES_MINIMO } from '../../src/lib/horarioPortal.js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const hojeLisboa = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' })

export const portalEnvioDoAmbiente = () => ({
  url: process.env.PORTAL_SUPABASE_URL || PORTAL_URL,
  anonKey: process.env.PORTAL_SUPABASE_ANON_KEY,
  chave: process.env.PORTAL_ENVIO_CHAVE,
})

// Impressão digital (SHA-256 em hexadecimal) da chave que o servidor tem, para comparar com a do portal.
// Nunca a chave em si. Se a chave tiver espaços ou mudanças de linha a mais, mostra também a impressão sem eles.
export const sha256 = t => createHash('sha256').update(t, 'utf8').digest('hex')
export function diagnosticoChave(chave) {
  if (!chave) return null
  const limpa = chave.trim()
  return { impressao: sha256(chave), comprimento: chave.length, ...(limpa !== chave ? { impressaoSemEspacos: sha256(limpa) } : {}) }
}

// Um pedido ao portal. Devolve { resposta } ou { erro }. A chave nunca entra nas mensagens de erro.
export async function chamarPortal({ url, anonKey, chave, fetchImpl = fetch }, dias, teste) {
  let res
  try {
    res = await fetchImpl(`${url.replace(/\/+$/, '')}/rest/v1/rpc/receber_escala`, {
      method: 'POST',
      headers: { apikey: anonKey, ...(anonKey.startsWith('eyJ') ? { authorization: `Bearer ${anonKey}` } : {}), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ p_chave: chave, p_teste: !!teste, p_dias: dias }),
    })
  } catch {
    return { erro: 'Não foi possível ligar ao Portal do Colaborador. Tenta outra vez.' }
  }
  const corpo = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = String(corpo?.message || '')
    if (res.status === 404 || corpo?.code === 'PGRST202') return { erro: 'O portal ainda não tem a função receber_escala.' }
    const detalhe = `(resposta do portal: ${res.status}${corpo?.code ? ` ${corpo.code}` : ''}${msg ? ` "${msg.slice(0, 200)}"` : ''})`
    if (/chave inv/i.test(msg)) return { erro: `Chave inválida: a chave do envio ainda não foi ativada no portal ou não corresponde. ${detalhe}`, chave: true }
    return { erro: `O Portal do Colaborador respondeu com erro ${detalhe}.` }
  }
  if (!corpo || typeof corpo !== 'object') return { erro: 'O Portal do Colaborador devolveu uma resposta inválida.' }
  return { resposta: corpo }
}

async function lerTudo(supabase, mes) {
  const [pes, hor, env, cfg, ult] = await Promise.all([
    supabase.from('horario_portal_pessoas').select('nome,colaborador_id,nome_portal').order('nome'),
    supabase.from('horarios').select('mes,dados,updated_at').eq('mes', mes).maybeSingle(),
    supabase.from('horario_portal_enviado').select('colaborador_id,data,estado,entrada,saida,resultado').eq('mes', mes),
    supabase.from('horario_portal_config').select('envio_automatico').eq('id', 1).maybeSingle(),
    supabase.from('horario_portal_envios').select('id,mes,tipo,teste,dias,gravados,apagados,erros,falhou,created_at').eq('mes', mes).order('id', { ascending: false }).limit(1),
  ])
  const erro = [pes, hor, env, cfg, ult].find(r => r.error)?.error
  if (erro) return { erro: /horario_portal|does not exist|schema cache/i.test(erro.message) ? 'Falta executar o SQL 28 (supabase/28_horario_portal.sql) no Supabase.' : erro.message }
  return {
    pessoasLinhas: pes.data || [], horario: hor.data?.dados || null, enviados: (env.data || []).map(e => ({ ...e, data: String(e.data).slice(0, 10) })),
    automatico: !!cfg.data?.envio_automatico, ultimo: ult.data?.[0] || null,
  }
}

// Marca como enviados os dias sem erro ("fora do contrato" também, para não se repetirem).
async function marcarEnviados(supabase, mes, ok, fora) {
  const apagar = ok.filter(d => d.estado === 'apagado')
  const gravar = [...ok.filter(d => d.estado !== 'apagado').map(d => ({ ...d, resultado: 'ok' })), ...fora.filter(d => d.estado !== 'apagado').map(({ erro, ...d }) => ({ ...d, resultado: 'fora do contrato' }))]
  for (const d of [...apagar, ...fora.filter(d => d.estado === 'apagado')]) {
    const { error } = await supabase.from('horario_portal_enviado').delete().eq('colaborador_id', d.colaborador_id).eq('data', d.data)
    if (error) return error.message
  }
  for (const bloco of emBlocos(gravar, 500)) {
    const linhas = bloco.map(d => ({ colaborador_id: d.colaborador_id, data: d.data, mes, estado: d.estado, entrada: d.entrada || null, saida: d.saida || null, resultado: d.resultado, enviado_em: new Date().toISOString() }))
    const { error } = await supabase.from('horario_portal_enviado').upsert(linhas, { onConflict: 'colaborador_id,data' })
    if (error) return error.message
  }
  return null
}

// Separado do handler para poder ser testado com clientes simulados.
export async function enviarHorario({ supabase, token, body, portal, fetchImpl = fetch, hoje = hojeLisboa() }) {
  if (!token) return json(401, { error: 'Sessão em falta. Volta a entrar.' })
  const { data: who, error: whoErr } = await supabase.auth.getUser(token)
  if (whoErr || !who?.user) return json(401, { error: 'Sessão inválida. Volta a entrar.' })
  const { data: me } = await supabase.from('profiles').select('role').eq('id', who.user.id).maybeSingle()
  if (me?.role !== 'admin') return json(403, { error: 'Só a administração pode enviar o horário.' })

  const { mes, modo } = body || {}
  if (modo === 'config') {
    const { error } = await supabase.from('horario_portal_config').upsert({ id: 1, envio_automatico: !!body.automatico, updated_at: new Date().toISOString() })
    if (error) return json(500, { error: error.message })
    return json(200, { automatico: !!body.automatico })
  }
  if (!mesValido(mes)) return json(400, { error: `Mês inválido (só de ${MES_MINIMO} em diante).` })
  if (!['ver', 'teste', 'dia', 'mes', 'auto'].includes(modo)) return json(400, { error: 'Pedido inválido.' })

  const t = await lerTudo(supabase, mes)
  if (t.erro) return json(500, { error: t.erro })
  const pessoas = mapaPessoas(t.pessoasLinhas)
  const nomePorId = Object.fromEntries(t.pessoasLinhas.map(p => [p.colaborador_id, p.nome]))
  const { dias, semId } = diasParaPortal(t.horario ? { ...t.horario, mes } : null, pessoas)
  const pendentes = diferencas(dias, t.enviados)
  const base = { mes, automatico: t.automatico, semId, pessoas: t.pessoasLinhas, pendentes: pendentes.length, ultimo: t.ultimo }

  if (modo === 'ver') return json(200, base)
  if (modo === 'auto' && !t.automatico) return json(200, { ...base, desligado: true })
  if (!t.horario) return json(404, { error: `Ainda não há horário de ${mes} guardado.` })

  let lista
  if (modo === 'teste') lista = dias
  else if (modo === 'dia') {
    const id = pessoas[body.pessoa]?.colaborador_id
    if (!id) return json(400, { error: `${body.pessoa || 'Essa pessoa'} não tem correspondência no portal: não envio.` })
    if (String(body.data || '').slice(0, 7) !== mes) return json(400, { error: 'Esse dia não é deste mês.' })
    lista = dias.filter(d => d.colaborador_id === id && d.data === body.data)
    if (!lista.length && t.enviados.some(e => e.colaborador_id === id && e.data === body.data)) lista = [{ colaborador_id: id, data: body.data, estado: 'apagado' }]
    if (!lista.length) return json(400, { error: 'Esse dia está vazio no horário e nunca foi enviado: não há nada para enviar.' })
  } else lista = pendentes

  const teste = modo === 'teste'
  const { ok: aEnviar, fora: foraDatas } = dentroDasDatas(lista, hoje)
  const nomear = d => ({ ...d, nome: nomePorId[d.colaborador_id] || d.colaborador_id })
  const r = { ...base, teste, tipo: modo, dias: aEnviar.length, gravados: 0, apagados: 0, falhas: [], fora: [], foraDatas: foraDatas.map(nomear), falhou: null }

  if (aEnviar.length) {
    if (!portal.anonKey || !portal.chave) r.falhou = 'O envio ainda não está configurado (faltam PORTAL_SUPABASE_ANON_KEY ou PORTAL_ENVIO_CHAVE no Netlify).'
    for (const bloco of r.falhou ? [] : emBlocos(aEnviar)) {
      const c = await chamarPortal({ ...portal, fetchImpl }, bloco, teste)
      if (c.erro) { r.falhou = c.erro; if (c.chave) r.diagnostico = diagnosticoChave(portal.chave); break }
      r.gravados += Number(c.resposta.gravados) || 0
      r.apagados += Number(c.resposta.apagados) || 0
      const l = lerResposta(bloco, c.resposta)
      r.falhas.push(...l.falhas.map(nomear))
      r.fora.push(...l.fora.map(nomear))
      if (!teste) {
        const err = await marcarEnviados(supabase, mes, l.ok, l.fora)
        if (err) { r.falhou = `Enviado, mas não consegui marcar como enviado aqui: ${err}. Repetir não faz mal.`; break }
      }
    }
  }

  await supabase.from('horario_portal_envios').insert({
    mes, tipo: modo, teste, dias: r.dias, gravados: r.gravados, apagados: r.apagados,
    erros: [...r.falhas, ...r.fora].slice(0, 500).map(({ nome, data, erro }) => ({ nome, data, erro })), falhou: r.falhou,
  })
  if (!teste) {
    const { data: env } = await supabase.from('horario_portal_enviado').select('colaborador_id,data,estado,entrada,saida,resultado').eq('mes', mes)
    if (env) r.pendentes = diferencas(dias, env.map(e => ({ ...e, data: String(e.data).slice(0, 10) }))).length
  }
  return json(200, r)
}

export default async req => {
  if (req.method !== 'POST') return json(405, { error: 'Método não permitido.' })
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return json(500, { error: 'Falta configurar o Supabase nas variáveis de ambiente do Netlify.' })
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const body = await req.json().catch(() => ({}))
  return enviarHorario({ supabase, token, body, portal: portalEnvioDoAmbiente() })
}
