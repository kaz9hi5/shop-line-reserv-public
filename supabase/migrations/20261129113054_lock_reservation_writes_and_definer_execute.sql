-- Keep the admin-check helper out of the Data API, and allow reservation
-- writes only from Edge Functions (service_role).

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.is_admin_authenticated_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff s
    where s.auth_user_id = p_user_id
      and s.deleted_at is null
  )
  or exists (
    select 1
    from public.admin_allowed_ips a
    where a.auth_user_id = p_user_id
  )
  or exists (
    select 1
    from public.admin_shop_users asu
    where asu.user_id = p_user_id
      and asu.is_active = true
  );
$$;

revoke all on function private.is_admin_authenticated_user(uuid) from public, anon, authenticated;
grant execute on function private.is_admin_authenticated_user(uuid) to authenticated;

drop policy if exists "reservations_insert_customer" on public.reservations;
drop policy if exists "reservations_insert_admin" on public.reservations;
drop policy if exists "reservations_insert_anon_customer" on public.reservations;
drop policy if exists "reservations_insert_authenticated" on public.reservations;
drop policy if exists "reservations_update_admin" on public.reservations;
drop policy if exists "reservations_delete_admin" on public.reservations;

drop policy if exists "reservations_select_admin" on public.reservations;
create policy "reservations_select_admin"
on public.reservations for select
to authenticated
using (
  deleted_at is null
  and private.is_admin_authenticated_user((select auth.uid()))
);

revoke insert, update, delete on table public.reservations from public, anon, authenticated;

do $shop$
declare
  shop_schema text;
begin
  for shop_schema in
    select n.nspname
    from pg_namespace n
    join pg_class c on c.relnamespace = n.oid
    where c.relname = 'reservations'
      and c.relkind = 'r'
      and n.nspname <> 'public'
      and n.nspname not like 'pg_%'
  loop
    execute format('drop policy if exists %I on %I.reservations', 'reservations_insert_customer', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_insert_admin', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_insert_anon_customer', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_insert_authenticated', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_update_admin', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_delete_admin', shop_schema);
    execute format('drop policy if exists %I on %I.reservations', 'reservations_select_admin', shop_schema);
    execute format(
      'create policy %I on %I.reservations for select to authenticated using (deleted_at is null and private.is_admin_authenticated_user((select auth.uid())))',
      'reservations_select_admin',
      shop_schema
    );
    execute format(
      'revoke insert, update, delete on table %I.reservations from public, anon, authenticated',
      shop_schema
    );
  end loop;
end
$shop$;

drop function if exists public.is_admin_authenticated_user(uuid);

revoke execute on function public.sync_staff_auth_user_on_shop_user_change() from public, anon, authenticated;
