#!/usr/bin/env bash
# Testa os ficheiros SQL num PostgreSQL local descartável (com uma simulação do Supabase).
# Requer os binários do PostgreSQL (initdb, pg_ctl, psql). Uso: npm run test:sql
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
export PATH="$PGBIN:$PATH"
TMP="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
cleanup() { pg_ctl -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

initdb -D "$TMP/data" -U postgres -A trust >/dev/null
pg_ctl -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" start >/dev/null
PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)

"${PSQL[@]}" -f "$ROOT/supabase/test/00_stub_supabase.sql"
"${PSQL[@]}" -f "$ROOT/supabase/01_schema.sql"
"${PSQL[@]}" -f "$ROOT/supabase/02_policies.sql"
"${PSQL[@]}" -f "$ROOT/supabase/05_faturas_por_pagar.sql"
"${PSQL[@]}" -f "$ROOT/supabase/06_entradas_transferencias.sql"
"${PSQL[@]}" -f "$ROOT/supabase/07_encargos_pessoal.sql"
"${PSQL[@]}" -f "$ROOT/supabase/09_salarios_banco.sql"
"${PSQL[@]}" -f "$ROOT/supabase/10_ordenados_envios.sql"
"${PSQL[@]}" -f "$ROOT/supabase/11_artigos_faturas.sql"
"${PSQL[@]}" -f "$ROOT/supabase/12_faturas_email.sql"
"${PSQL[@]}" -f "$ROOT/supabase/13_faturas_email_sem_detalhe.sql"
"${PSQL[@]}" -f "$ROOT/supabase/14_regras_fornecedor.sql"
"${PSQL[@]}" -f "$ROOT/supabase/15_caixas_app.sql"
"${PSQL[@]}" -f "$ROOT/supabase/17_pagamento_airbnb.sql" >/dev/null
"${PSQL[@]}" -f "$ROOT/supabase/18_notas_credito.sql"
"${PSQL[@]}" -f "$ROOT/supabase/19_dividas_colaboradores.sql"
"${PSQL[@]}" -f "$ROOT/supabase/20_paginas_imprimir.sql"
"${PSQL[@]}" -f "$ROOT/supabase/21_email_tratar_sozinha.sql"
"${PSQL[@]}" -f "$ROOT/supabase/23_taxa_turistica.sql"
"${PSQL[@]}" -f "$ROOT/supabase/24_faturado_oficial.sql"
"${PSQL[@]}" -f "$ROOT/supabase/25_horarios.sql"
"${PSQL[@]}" -f "$ROOT/supabase/26_folgas_pedidas_janeiro.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/01_grants.sql"
"${PSQL[@]}" -f "$ROOT/supabase/03_seed_legacy.sql"
echo "Seed aplicado. A repetir para confirmar que é idempotente…"
"${PSQL[@]}" -f "$ROOT/supabase/01_schema.sql"
"${PSQL[@]}" -f "$ROOT/supabase/02_policies.sql"
"${PSQL[@]}" -f "$ROOT/supabase/03_seed_legacy.sql"
"${PSQL[@]}" -f "$ROOT/supabase/05_faturas_por_pagar.sql"
"${PSQL[@]}" -f "$ROOT/supabase/06_entradas_transferencias.sql"
"${PSQL[@]}" -f "$ROOT/supabase/07_encargos_pessoal.sql"
"${PSQL[@]}" -f "$ROOT/supabase/09_salarios_banco.sql"
"${PSQL[@]}" -f "$ROOT/supabase/10_ordenados_envios.sql"
"${PSQL[@]}" -f "$ROOT/supabase/11_artigos_faturas.sql"
"${PSQL[@]}" -f "$ROOT/supabase/12_faturas_email.sql"
"${PSQL[@]}" -f "$ROOT/supabase/13_faturas_email_sem_detalhe.sql"
"${PSQL[@]}" -f "$ROOT/supabase/14_regras_fornecedor.sql"
"${PSQL[@]}" -f "$ROOT/supabase/15_caixas_app.sql"
"${PSQL[@]}" -f "$ROOT/supabase/17_pagamento_airbnb.sql" >/dev/null
"${PSQL[@]}" -f "$ROOT/supabase/19_dividas_colaboradores.sql"
"${PSQL[@]}" -f "$ROOT/supabase/20_paginas_imprimir.sql"
"${PSQL[@]}" -f "$ROOT/supabase/21_email_tratar_sozinha.sql"
"${PSQL[@]}" -f "$ROOT/supabase/23_taxa_turistica.sql"
"${PSQL[@]}" -f "$ROOT/supabase/24_faturado_oficial.sql"
"${PSQL[@]}" -f "$ROOT/supabase/25_horarios.sql"
"${PSQL[@]}" -f "$ROOT/supabase/26_folgas_pedidas_janeiro.sql"
"${PSQL[@]}" -f "$ROOT/supabase/04_verificacao.sql" >/dev/null
"${PSQL[@]}" -f "$ROOT/supabase/test/02_rls_and_functions_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/03_pagamentos_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/04_entradas_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/05_encargos_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/07_salarios_banco_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/08_ordenados_envios_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/09_artigos_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/10_faturas_email_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/11_regras_fornecedor_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/12_caixas_app_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/22_caixas_antigas.sql"
"${PSQL[@]}" -f "$ROOT/supabase/22_caixas_antigas.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/15_caixas_antigas_test.sql"
(cd "$ROOT" && "${PSQL[@]}" -f supabase/test/13_pagamento_airbnb_test.sql >/dev/null)
"${PSQL[@]}" -f "$ROOT/supabase/test/14_dividas_test.sql"
"${PSQL[@]}" -f "$ROOT/supabase/test/16_taxa_turistica_test.sql"
