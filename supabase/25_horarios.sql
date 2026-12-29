-- =====================================================================
-- FaturaClaro — 25 Horário dos colaboradores (página Horário)
-- Executar depois do 01 e 02 (pode ser executado mais do que uma vez).
--
-- Um registo por mês (AAAA-MM) com o horário completo em JSON: equipa (área, dias por semana,
-- turnos possíveis, reserva), células (dia a dia: trabalho com entrada/saída, folga, férias,
-- feriado, falta, baixa, indisponível; "fixo" = marcado por nós, não mexer) e regras.
-- Só a administração vê e altera.
-- =====================================================================

create table if not exists public.horarios (
  id bigint generated always as identity primary key,
  mes text not null unique check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  dados jsonb not null,
  origem text,
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists horarios_touch on public.horarios;
create trigger horarios_touch before update on public.horarios
  for each row execute function public.touch_updated_at();

alter table public.horarios enable row level security;
drop policy if exists "admin_all" on public.horarios;
create policy "admin_all" on public.horarios for all to authenticated using (public.is_admin()) with check (public.is_admin());
