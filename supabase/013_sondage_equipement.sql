-- Sondage « équipement » (téléphone et montre portée sur l'eau) : page alpinelakeriders.com/sondage
-- Les visiteurs n'écrivent jamais directement dans docs : tout passe par repondre_sondage().
-- Les réponses vont dans la collection « sondages », lisible par les admins seulement (elle n'est pas dans la liste publique).
-- Une réponse par navigateur (identifiant aléatoire, on n'en garde que l'empreinte md5) : un nouvel envoi remplace l'ancien.
create or replace function public.repondre_sondage(p_visiteur text, p_reponse jsonb, p_piege text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_visiteur,'')); r jsonb := coalesce(p_reponse,'{}'::jsonb);
  pratique text := btrim(coalesce(r->>'pratique','')); tel text := btrim(coalesce(r->>'tel',''));
  com text := btrim(coalesce(r->>'commentaire','')); mail text := lower(btrim(coalesce(r->>'email',''))); src text := left(btrim(coalesce(r->>'src','')),20);
  montres jsonb; apple jsonb; garmin jsonb;
  -- garde seulement les valeurs connues d'une liste à choix multiples
  f_liste constant text := 'select coalesce(jsonb_agg(distinct x), ''[]''::jsonb) from jsonb_array_elements_text(case when jsonb_typeof($1) = ''array'' then $1 else ''[]''::jsonb end) x where x = any($2)';
begin
  if coalesce(p_piege,'') <> '' then return true; end if;
  if length(v) < 8 or length(v) > 64 then raise exception 'param' using errcode = '22023'; end if;
  if pratique not in ('','regulier','parfois','pasencore') then raise exception 'pratique' using errcode = '22023'; end if;
  if tel not in ('iphone','android','les2') then raise exception 'tel' using errcode = '22023'; end if;
  execute f_liste into montres using r->'montres', array['apple','garmin','coros','suunto','polar','wearos','huawei','amazfit','wahoo','autre','aucune'];
  execute f_liste into apple using r->'apple', array['ultra','series','se'];
  execute f_liste into garmin using r->'garmin', array['fenix','epix','enduro','forerunner','instinct','venu','quatix','descent','autre'];
  if jsonb_array_length(montres) = 0 then raise exception 'montres' using errcode = '22023'; end if;
  if not montres ? 'apple' then apple := '[]'::jsonb; end if;
  if not montres ? 'garmin' then garmin := '[]'::jsonb; end if;
  if mail <> '' and (mail !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(mail) > 200) then raise exception 'email' using errcode = '22023'; end if;
  if length(com) > 1000 then raise exception 'long' using errcode = '22023'; end if;
  if (select count(*) from docs where collection = 'sondages' and updated_at > now() - interval '10 minutes') >= 120
     then raise exception 'trop' using errcode = '54000'; end if;
  insert into docs (collection, id, data, updated_at)
  values ('sondages', 'equipement-' || md5(v), jsonb_strip_nulls(jsonb_build_object(
      'sondage', 'equipement', 'pratique', nullif(pratique,''), 'tel', tel, 'montres', montres,
      'apple', case when jsonb_array_length(apple) > 0 then apple end,
      'garmin', case when jsonb_array_length(garmin) > 0 then garmin end,
      'commentaire', nullif(com,''), 'email', nullif(mail,''), 'src', nullif(src,''), 'date', now())), now())
  on conflict (collection, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;
revoke all on function public.repondre_sondage(text,jsonb,text) from public;
grant execute on function public.repondre_sondage(text,jsonb,text) to anon, authenticated;
