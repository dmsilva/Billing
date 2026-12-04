-- 21: a fila "Faturas do email" passa a ser tratada sozinha no servidor (de 15 em 15 minutos).
-- auto_tentado_em: quando a função a leu (uma fatura que ficou para rever não volta a ser lida sozinha).
-- auto_nota: o que a função fez ou porque a deixou para rever.
alter table public.email_faturas add column if not exists auto_tentado_em timestamptz;
alter table public.email_faturas add column if not exists auto_nota text;
create index if not exists email_faturas_auto_idx on public.email_faturas (estado, auto_tentado_em);
