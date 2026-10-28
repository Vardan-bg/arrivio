-- Correct the old generated defaults only; preserve customized country targets.
update public.editorial_countries
set quota = case
  when population is null or population < 100000 then 1
  when population >= 100000000 then 20
  else 2 + floor(6 * log(population::numeric / 100000))::int
end
where quota = case
  when population is null or population < 100000 then 1
  when population >= 100000000 then 20
  else 1 + floor(19 * log(population::numeric / 100000) / 3)::int
end;
