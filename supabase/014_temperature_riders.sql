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

-- 4. Toutes les mesures reçues (même hors des lacs connus, pour ajouter des spots plus tard)
create table if not exists public.rider_water_temp (
  id bigint generated always as identity primary key,
  session_id text not null unique,          -- identifiant de session côté appli : renvoi sans doublon
  measured_at timestamptz not null,
  temp_c numeric(4,1) not null,
  lat double precision not null,
  lon double precision not null,
  lake text references public.lakes(slug),  -- null si aucun lac à portée
  distance_m integer,
  rider text,                               -- facultatif, jamais affiché
  api_key_id bigint references public.api_keys(id),
  received_at timestamptz not null default now()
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
  if p_measured_at is null or p_measured_at > now() + interval '15 minutes' or p_measured_at < now() - interval '30 days' then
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
  on conflict (session_id) do nothing;
  nouveau := found;

  if best is not null and nouveau then
    insert into lake_live (lake, measured_at, temp_c, source, origine)
    values (best, p_measured_at, round(p_temp_c, 1), 'rider:' || p_session_id, 'rider')
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'ok', true, 'doublon', not nouveau, 'lac', best, 'nom', bestname, 'distance_m', bestd,
    'affichee', best is not null and not exists (
      select 1 from lake_live where lake = best and measured_at > p_measured_at));
end $$;
revoke execute on function public.rider_water_temp(text, text, timestamptz, numeric, double precision, double precision, text) from public;
grant execute on function public.rider_water_temp(text, text, timestamptz, numeric, double precision, double precision, text) to anon, authenticated;

-- Créer la clé de l'appli (à faire une fois, la garder de côté) :
--   select public.create_api_key('Montre pumpfoil – bêta');
-- Révoquer : update public.api_keys set active = false where label = '…';
