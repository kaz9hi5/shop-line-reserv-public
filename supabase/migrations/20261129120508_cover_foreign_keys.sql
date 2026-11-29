-- Cover foreign keys so deletes and joins on the referenced row do not scan the child table.

alter table public.reservations
  add column if not exists replaces_reservation_id uuid;

alter table public.reservations
  add column if not exists replaced_by_reservation_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'reservations_replaces_reservation_id_fkey'
      and conrelid = 'public.reservations'::regclass
  ) then
    alter table public.reservations
      add constraint reservations_replaces_reservation_id_fkey
      foreign key (replaces_reservation_id) references public.reservations (id);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'reservations_replaced_by_reservation_id_fkey'
      and conrelid = 'public.reservations'::regclass
  ) then
    alter table public.reservations
      add constraint reservations_replaced_by_reservation_id_fkey
      foreign key (replaced_by_reservation_id) references public.reservations (id);
  end if;
end $$;

create index if not exists idx_line_users_channel_id
  on public.line_users (channel_id);

create index if not exists idx_reservation_limit_overrides_staff_id
  on public.reservation_limit_overrides (staff_id);

create index if not exists idx_reservation_treatment_items_treatment_id
  on public.reservation_treatment_items (treatment_id);

create index if not exists idx_reservation_treatment_items_parent_treatment_id
  on public.reservation_treatment_items (parent_treatment_id);

create index if not exists idx_reservations_replaces_reservation_id
  on public.reservations (replaces_reservation_id);

create index if not exists idx_reservations_replaced_by_reservation_id
  on public.reservations (replaced_by_reservation_id);
