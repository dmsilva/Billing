-- Horário de janeiro de 2027: marca como "folga pedida" (asterisco) as folgas que no horário do Joel têm "*".
-- As outras folgas (a verde, sem asterisco) ficam como folgas normais. Só mexe em células que ainda são folga.
-- Pode correr-se mais do que uma vez.
do $$
declare r record; d jsonb;
begin
  select dados into d from public.horarios where mes = '2027-01' for update;
  if d is null then return; end if;
  for r in select * from (values
    ('Galia','2026-12-31'),('Galia','2027-01-01'),('Galia','2027-01-02'),('Galia','2027-01-09'),('Galia','2027-01-10'),('Galia','2027-01-14'),('Galia','2027-01-15'),
    ('Nádia','2027-01-03'),('Nádia','2027-01-08'),('Nádia','2027-01-11'),('Nádia','2027-01-19'),('Nádia','2027-01-23'),('Nádia','2027-01-24'),
    ('Anilta','2027-01-01'),('Anilta','2027-01-02'),
    ('Joelma','2026-12-30'),('Joelma','2026-12-31'),('Joelma','2027-01-11'),('Joelma','2027-01-14'),('Joelma','2027-01-18'),
    ('Erik','2026-12-28'),('Erik','2027-01-01'),('Erik','2027-01-09'),('Erik','2027-01-10'),('Erik','2027-01-11'),('Erik','2027-01-12'),
    ('René','2027-01-30'),('René','2027-01-31'),
    ('Guilherme','2027-01-02'),('Guilherme','2027-01-03'),('Guilherme','2027-01-09'),('Guilherme','2027-01-10'),('Guilherme','2027-01-16'),('Guilherme','2027-01-17'),('Guilherme','2027-01-23'),('Guilherme','2027-01-24'),('Guilherme','2027-01-27'),('Guilherme','2027-01-28'),
    ('Fábio','2026-12-28')) v(pessoa, dia)
  loop
    if d->'celulas'->r.pessoa->r.dia->>'estado' = 'folga' then
      d := jsonb_set(d, array['celulas', r.pessoa, r.dia, 'pedida'], 'true'::jsonb);
    end if;
  end loop;
  update public.horarios set dados = d where mes = '2027-01';
end $$;
