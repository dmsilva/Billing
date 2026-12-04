# Notas para o Claude

- Stack fixa: React + Vite, Supabase (`@supabase/supabase-js`), Netlify. Não introduzir Next.js, Prisma, Drizzle nem outro alojamento.
- Interface e documentação em português europeu.
- Nunca substituir dados reais por dados de demonstração nem perder registos. Os dados migrados vêm de `legacy/index.html` via `npm run seed:build`.
- Só a chave anon do Supabase no frontend; nunca `service_role`. A `SUPABASE_SERVICE_ROLE_KEY` só existe nas funções do Netlify `netlify/functions/criar-utilizador.mjs` (criação de contas; o modo local tem o equivalente em `src/local/localClient.js`) e `netlify/functions/tratar-email-background.mjs` (trata sozinha a fila "Faturas do email", chamada de 15 em 15 minutos por `tratar-email.mjs`). A `ANTHROPIC_API_KEY` só existe nas funções `netlify/functions/ler-fatura.mjs` (leitura automática na Receção; também usada por `tratar-email-background.mjs`), `netlify/functions/perguntar.mjs` (página Perguntar), `netlify/functions/ler-horario.mjs` (horário em PDF na página Ordenados) e `netlify/functions/ler-makro.mjs` (datas das faturas da Makro na página Mapa de kms). As ferramentas do Perguntar (`src/lib/perguntas.js`) são só leitura, com lista fechada de tabelas/colunas, e usam o token do utilizador (RLS).
- Regras financeiras em `src/lib/finance.js` (faturas CGD nunca somam; numerário soma; categorias com `conta_como_despesa=false` ficam fora). Somar sempre com `src/lib/money.js` (milésimos de euro).
- Supabase devolve no máximo 1000 linhas por pedido: usar o carregamento paginado de `src/data/DataProvider.jsx`.
- Faturas "Por pagar" ficam fora dos totais até `liquidar_faturas` (em `supabase/05_faturas_por_pagar.sql`) as passar a CGD/Numerário. Alterações novas de esquema vão em ficheiros SQL numerados à parte (o Daniel executa-os no Supabase).
- Entradas do extrato (créditos) ficam em `bank_credits` (`supabase/06_entradas_transferencias.sql`), nunca em `bank_transactions` (só saídas). A receção só vê `transferencias` e só as altera por `alocar_transferencia`.
- Segurança via RLS em `supabase/02_policies.sql`; o bucket `faturas` é privado (links assinados).
- Antes de terminar: `npm test`, `npm run build` e, havendo PostgreSQL, `npm run test:sql` (não como root).
