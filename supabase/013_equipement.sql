-- Formulaire « Ton équipement de rider » (page publique /equipement, réponses privées).
-- 03/12 : ajout de « nom » (prénom et nom, facultatif) et « beta » (candidat bêta-testeur, e-mail obligatoire).
-- Les visiteurs n'écrivent jamais directement dans docs : tout passe par donner_equipement().
-- La collection « equipement » n'est lisible que par les admins (elle n'est pas dans la liste publique de docs).
-- Une réponse par navigateur (identifiant aléatoire, on n'en garde que l'empreinte md5) : un nouvel envoi remplace l'ancien.
create or replace function public.donner_equipement(p_visiteur text, p_rep jsonb, p_piege text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_visiteur,'')); a jsonb := coalesce(p_rep,'{}'::jsonb);
  tel text := btrim(coalesce(a->>'tel',''));
  apple text := btrim(coalesce(a->>'apple',''));
  garmin text := btrim(coalesce(a->>'garmin',''));
  pratique text := btrim(coalesce(a->>'pratique',''));
  commentaire text := btrim(coalesce(a->>'commentaire',''));
  email text := lower(btrim(coalesce(a->>'email','')));
  src text := left(btrim(coalesce(a->>'src','')),20);
  nom text := btrim(coalesce(a->>'nom',''));
  beta boolean := coalesce((a->>'beta')::boolean, false);
  montres jsonb := '[]'::jsonb; m text;
begin
  if coalesce(p_piege,'') <> '' then return true; end if;
  if length(v) < 8 or length(v) > 64 then raise exception 'param' using errcode = '22023'; end if;
  if tel not in ('iphone','android','autre') then raise exception 'tel' using errcode = '22023'; end if;
  if jsonb_typeof(a->'montres') = 'array' then
    for m in select jsonb_array_elements_text(a->'montres') loop
      if m not in ('apple','garmin','coros','suunto','polar','samsung','pixel','huawei','amazfit','wahoo','aucune') then
        raise exception 'montre' using errcode = '22023'; end if;
      if not montres ? m then montres := montres || to_jsonb(m); end if;
    end loop;
  end if;
  if jsonb_array_length(montres) = 0 then raise exception 'montre' using errcode = '22023'; end if;
  if not montres ? 'apple' then apple := ''; end if;
  if not montres ? 'garmin' then garmin := ''; end if;
  if apple not in ('','ultra','s9','s8','se','nsp') then raise exception 'apple' using errcode = '22023'; end if;
  if garmin not in ('','fenix','epix','enduro','forerunner','instinct','venu','quatix','descent','autre') then raise exception 'garmin' using errcode = '22023'; end if;
  if pratique not in ('regulier','parfois','pasencore') then raise exception 'pratique' using errcode = '22023'; end if;
  if length(nom) > 80 then raise exception 'long' using errcode = '22023'; end if;
  if beta and email = '' then raise exception 'email' using errcode = '22023'; end if;
  if length(commentaire) > 1500 then raise exception 'long' using errcode = '22023'; end if;
  if email <> '' and (length(email) > 200 or email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'email' using errcode = '22023'; end if;
  if (select count(*) from docs where collection = 'equipement' and updated_at > now() - interval '10 minutes') >= 80
     then raise exception 'trop' using errcode = '54000'; end if;
  insert into docs (collection, id, data, updated_at)
  values ('equipement', 'e-' || md5(v), jsonb_strip_nulls(jsonb_build_object(
      'tel', tel, 'montres', montres, 'apple', nullif(apple,''), 'garmin', nullif(garmin,''),
      'pratique', pratique, 'commentaire', nullif(commentaire,''), 'email', nullif(email,''),
      'nom', nullif(nom,''), 'beta', case when beta then true end,
      'src', nullif(src,''), 'date', now(), 'lu', false)), now())
  on conflict (collection, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;
revoke all on function public.donner_equipement(text,jsonb,text) from public;
grant execute on function public.donner_equipement(text,jsonb,text) to anon, authenticated;
