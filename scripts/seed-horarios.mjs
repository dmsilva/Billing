// Gera as linhas de janeiro e fevereiro de 2027 para supabase/25_horarios.sql a partir dos prints
// transcritos em tests/fixtures/horarioJaneiro2027.js. Correr: node scripts/seed-horarios.mjs > linhas.sql
import { workbookJaneiro } from '../tests/fixtures/horarioJaneiro2027.js'
import { aplicarPedidos, importarFolha, novoMes } from '../src/lib/horario.js'

  const jan = importarFolha((await workbookJaneiro()).worksheets[0], '2027-01')
  delete jan.ignorados
  jan.origem = 'Horário de janeiro do Joel (print de 29/12/2026)'
  jan.pedidos = []
  let fev = novoMes('2027-02', jan)
  fev.origem = 'Férias do René (print de fevereiro, 29/12/2026)'
  fev.equipa.find(p => p.nome === 'Fábio').ativo = false
  Object.assign(fev.equipa.find(p => p.nome === 'Manuel'), { noturno: true, turnos: ['N'] })
  const semana = (n, de, ate) => ({ id: `rene-ferias-${n}`, pessoa: 'René', tipo: 'ferias', de, ate, nota: 'Férias aprovadas' })
  fev.pedidos = [
    semana(1, '2027-02-01', '2027-02-05'), semana(2, '2027-02-08', '2027-02-12'),
    semana(3, '2027-02-15', '2027-02-19'), semana(4, '2027-02-22', '2027-02-26'),
    ...['06', '07', '13', '14', '20', '21', '27', '28'].map(d => ({ id: `rene-folga-${d}`, pessoa: 'René', tipo: 'folga', de: `2027-02-${d}`, ate: `2027-02-${d}`, nota: 'Folga (fim de semana das férias)' })),
  ]
  fev = aplicarPedidos(fev)
  const linhas = [
    '',
    '-- Janeiro e fevereiro de 2027, passados dos prints do Google Sheets enviados pelo Daniel a 29/12/2026',
    '-- (janeiro: o que o Joel já tinha feito; fevereiro: férias do René, o Fábio já não está, Manuel como noturno).',
    '-- Só entram se esses meses ainda não existirem na app.',
    'insert into public.horarios (mes, dados, origem) values',
    `  ('2027-01', $horario$${JSON.stringify(jan)}$horario$::jsonb, 'print de janeiro (Joel)'),`,
    `  ('2027-02', $horario$${JSON.stringify(fev)}$horario$::jsonb, 'print de fevereiro')`,
    'on conflict (mes) do nothing;',
    '',
  ]
  process.stdout.write(linhas.join('\n'))
