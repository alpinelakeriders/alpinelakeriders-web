-- Température de l'eau mesurée par les riders (montre au poignet, pendant la session).
-- La mesure la plus récente d'un lac, sonde ou rider, est celle affichée sur le site.
-- Point d'entrée : POST /api/temperature-eau (functions/api/temperature-eau.js), qui appelle
-- public.rider_water_temp() ci-dessous avec la clé publique « anon ». L'authentification se fait
-- par une clé d'API propre au site (table api_keys, seule l'empreinte SHA-256 est gardée).

create extension if not exists pgcrypto with schema extensions;

-- 1. Origine des mesures directes : « sonde » (Bourget…) ou « rider »
alter table public.lake_live add column if not exists origine text not null default 'sonde';
grant select (lake, measured_at, temp_c, origine) on public.lake_live to anon, authenticated;

-- Dernière mesure directe de chaque lac (évite qu'une sonde très bavarde masque les autres lacs)
create or replace view public.lake_live_latest with (security_invoker = true) as
  select distinct on (lake) lake, measured_at, temp_c, origine
  from public.lake_live order by lake, measured_at desc;
grant select on public.lake_live_latest to anon, authenticated;

-- 2. Rayon de rattachement d'une session à un lac (m autour du point lat/lon du lac)
alter table public.lakes add column if not exists rider_radius_m integer not null default 1500;
update public.lakes set rider_radius_m = case slug
  when 'bourget' then 12000 when 'annecy' then 9000 when 'monteynard' then 6000
  when 'aiguebelette' then 3000 when 'paladru' then 3500 when 'laffrey' then 2000
  when 'grandlarge' then 2000 when 'leman-sciez' then 3000 when 'leman-preverenges' then 3000
  else rider_radius_m end;

-- 3. Clés d'API (une par appareil/rider ou une pour l'appli, révocables)
create table if not exists public.api_keys (
  id bigint generated always as identity primary key,
  label text not null,
  key_hash text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.api_keys enable row level security;   -- aucune politique : invisible depuis le site

-- Crée une clé et la renvoie en clair une seule fois (SQL Editor ou administrateur connecté)
create or replace function public.create_api_key(p_label text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text := 'alr_' || encode(gen_random_bytes(24), 'hex');
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'reserve aux administrateurs'; end if;
  insert into api_keys (label, key_hash) values (p_label, encode(digest(k, 'sha256'), 'hex'));
  return k;
end $$;
revoke execute on function public.create_api_key(text) from public, anon;
grant execute on function public.create_api_key(text) to authenticated;

-- 4. Toutes les mesures reçues (même hors des lacs connus, pour ajouter des spots plus tard).
--    Une session peut envoyer un seul point (son minimum) ou toute sa courbe (un point par minute au plus).
create table if not exists public.rider_water_temp (
  id bigint generated always as identity primary key,
  session_id text not null,                 -- identifiant de session côté appli
  measured_at timestamptz not null,
  temp_c numeric(4,1) not null,
  lat double precision not null,
  lon double precision not null,
  lake text references public.lakes(slug),  -- null si aucun lac à portée
  distance_m integer,
  rider text,                               -- facultatif, jamais affiché
  api_key_id bigint references public.api_keys(id),
  received_at timestamptz not null default now(),
  unique (session_id, measured_at)          -- plusieurs points par session (courbe), renvoi sans doublon
);
alter table public.rider_water_temp enable row level security;
create policy "admins lisent les mesures riders" on public.rider_water_temp for select to authenticated using (public.is_admin());

-- 5. Réception d'une mesure
create or replace function public.rider_water_temp(
  p_key text, p_session_id text, p_measured_at timestamptz, p_temp_c numeric,
  p_lat double precision, p_lon double precision, p_rider text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  kid bigint; lk record; d integer; best text; bestd integer; bestname text; nouveau boolean;
begin
  select id into kid from api_keys where key_hash = encode(digest(coalesce(p_key,''), 'sha256'), 'hex') and active;
  if kid is null then raise exception 'cle invalide' using errcode = '28000'; end if;
  if p_session_id is null or length(p_session_id) not between 1 and 100 then raise exception 'session_id invalide' using errcode = '22023'; end if;
  if p_temp_c is null or p_temp_c < -2 or p_temp_c > 40 then raise exception 'temperature hors plage' using errcode = '22023'; end if;
  if p_measured_at is null or p_measured_at > now() + interval '15 minutes' or p_measured_at < now() - interval '2 years' then
    raise exception 'horodatage invalide' using errcode = '22023'; end if;
  if p_lat is null or p_lon is null or abs(p_lat) > 90 or abs(p_lon) > 180 then raise exception 'position invalide' using errcode = '22023'; end if;
  update api_keys set last_used_at = now() where id = kid;

  -- Lac le plus proche dans son rayon de rattachement
  for lk in select slug, name, lat, lon, rider_radius_m from lakes loop
    d := round(6371000 * 2 * asin(sqrt(power(sin(radians(p_lat - lk.lat) / 2), 2)
         + cos(radians(lk.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lon - lk.lon) / 2), 2))));
    if d <= lk.rider_radius_m and (bestd is null or d < bestd) then best := lk.slug; bestd := d; bestname := lk.name; end if;
  end loop;

  insert into rider_water_temp (session_id, measured_at, temp_c, lat, lon, lake, distance_m, rider, api_key_id)
  values (p_session_id, p_measured_at, round(p_temp_c, 1), p_lat, p_lon, best, bestd, left(p_rider, 60), kid)
  on conflict (session_id, measured_at) do nothing;
  nouveau := found;

  if best is not null and nouveau then
    insert into lake_live (lake, measured_at, temp_c, source, origine)
    values (best, p_measured_at, round(p_temp_c, 1), left('rider:' || p_session_id, 120), 'rider')
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'ok', true, 'doublon', not nouveau, 'lac', best, 'nom', bestname, 'distance_m', bestd,
    'affichee', best is not null and not exists (
      select 1 from lake_live where lake = best and measured_at > p_measured_at));
end $$;
revoke execute on function public.rider_water_temp(text, text, timestamptz, numeric, double precision, double precision, text) from public;
grant execute on function public.rider_water_temp(text, text, timestamptz, numeric, double precision, double precision, text) to anon, authenticated;

-- 6. Envoi groupé : p_items = tableau JSON de { session_id, measured_at, temp_c, lat, lon, rider? } (500 au plus)
--    Chaque mesure est traitée à part : une mesure invalide n'empêche pas les autres.
create or replace function public.rider_water_temp_batch(p_key text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare it jsonb; res jsonb := '[]'::jsonb; r jsonb;
begin
  if not exists (select 1 from api_keys where key_hash = encode(digest(coalesce(p_key,''), 'sha256'), 'hex') and active) then
    raise exception 'cle invalide' using errcode = '28000'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'tableau de 500 mesures au plus attendu' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    begin
      r := public.rider_water_temp(p_key, it->>'session_id', (it->>'measured_at')::timestamptz, (it->>'temp_c')::numeric,
             (it->>'lat')::double precision, (it->>'lon')::double precision, it->>'rider');
      res := res || jsonb_build_array(jsonb_build_object('session_id', it->>'session_id') || r);
    exception when others then
      res := res || jsonb_build_array(jsonb_build_object('session_id', it->>'session_id', 'ok', false, 'erreur', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('ok', true, 'resultats', res);
end $$;
revoke execute on function public.rider_water_temp_batch(text, jsonb) from public;
grant execute on function public.rider_water_temp_batch(text, jsonb) to anon, authenticated;

-- 7. Historique affiché sur le site : un point par lac et par jour ; le jour où un rider a mesuré,
--    sa mesure (la plus froide du jour) remplace le relevé satellite.
create or replace view public.lake_temp_history with (security_invoker = true) as
  with r as (
    select lake, (measured_at at time zone 'Europe/Paris')::date as acquired_on, min(temp_c) as temp_c
    from public.lake_live where origine = 'rider' group by 1, 2)
  select lake, acquired_on, temp_c, 'rider'::text as origine from r
  union all
  select t.lake, t.acquired_on, t.temp_c, 'satellite' from public.lake_temperature t
  where not t.rejected and not exists (select 1 from r where r.lake = t.lake and r.acquired_on = t.acquired_on);
grant select on public.lake_temp_history to anon, authenticated;

-- Créer la clé de l'appli (à faire une fois, la garder de côté) :
--   select public.create_api_key('Montre pumpfoil – bêta');
-- Révoquer : update public.api_keys set active = false where label = '…';

-- 06/12/2026 (appliqué) : pour les riders, la température affichée est la plus basse de la dernière
-- journée de mesures (heure de Paris), comme dans l'historique, et non le dernier point reçu.
create or replace view public.lake_live_latest with (security_invoker = true) as
with last as (
  select distinct on (lake) lake, measured_at, temp_c, origine
  from public.lake_live order by lake, measured_at desc
)
select l.lake,
  coalesce(m.measured_at, l.measured_at) as measured_at,
  coalesce(m.temp_c, l.temp_c) as temp_c,
  l.origine
from last l
left join lateral (
  select r.measured_at, r.temp_c from public.lake_live r
  where l.origine = 'rider' and r.lake = l.lake and r.origine = 'rider'
    and (r.measured_at at time zone 'Europe/Paris')::date = (l.measured_at at time zone 'Europe/Paris')::date
  order by r.temp_c asc, r.measured_at desc limit 1
) m on true;
