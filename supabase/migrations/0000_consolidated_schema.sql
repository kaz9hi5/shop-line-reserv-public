-- Consolidated schema for shop-line-reserv
-- Current public schema, RLS, functions, and shop-schema helpers.

begin;

-- =========================================================
-- Extensions
-- =========================================================
create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

-- =========================================================
-- App settings（店舗単位・PK は shop_id）
-- =========================================================
create table if not exists public.app_settings (
  shop_id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- latest bookable start for new and changed reservations (hours before start_at)
  reservation_deadline_hours int not null default 24 check (reservation_deadline_hours between 1 and 48),
  -- same-day reservation lead time (minutes from "now" when showing/selecting slots)
  customer_same_day_lead_minutes int not null default 90 check (customer_same_day_lead_minutes >= 0 and customer_same_day_lead_minutes <= 1440),
  -- customer reservation slot grid interval (minutes)
  customer_slot_interval_minutes int not null default 15 check (customer_slot_interval_minutes in (15, 30, 60)),
  -- default slot duration for quantity_unit=none treatments (minutes)
  default_slot_duration_minutes int not null default 60 check (default_slot_duration_minutes > 0 and default_slot_duration_minutes <= 1440),

  -- default business hours
  default_open_time time not null default '10:00',
  default_close_time time not null default '19:00',

  -- default lunch break
  default_lunch_enabled boolean not null default false,
  default_lunch_start time,
  default_lunch_end time,

  -- reservation limits
  reservation_daily_limit int check (reservation_daily_limit is null or reservation_daily_limit > 0),
  reservation_hourly_limit int check (reservation_hourly_limit is null or reservation_hourly_limit > 0),
  reservation_limit_mode text check (reservation_limit_mode is null or reservation_limit_mode in ('daily', 'hourly', 'both')),
  headcount_hourly_limit_mode text not null default 'per_reservation' check (headcount_hourly_limit_mode in ('per_reservation', 'per_person')),

  -- closed weekdays template for bulk business-day fill (0=Sun .. 6=Sat)
  default_closed_weekdays smallint[] not null default '{}',
  -- true after manager saves shop default hours (hours scope on settings tab)
  shop_hours_configured boolean not null default false
);

insert into public.app_settings (shop_id) values ('default')
on conflict (shop_id) do nothing;

comment on column public.app_settings.reservation_daily_limit is '日毎の予約上限数（nullの場合は上限なし）';
comment on column public.app_settings.reservation_hourly_limit is '時間毎の予約上限数（nullの場合は上限なし）';
comment on column public.app_settings.reservation_limit_mode is '予約上限数の適用方法: daily=日毎のみ, hourly=時間毎のみ, both=両方を合わせた上限';
comment on column public.app_settings.reservation_deadline_hours is '新規予約・予約変更で選べる時刻の上限。来店開始のこの時間前まで（1〜48）';
comment on column public.app_settings.customer_same_day_lead_minutes is '当日予約の最短リードタイム（分）。0 の場合は制限なし';
comment on column public.app_settings.customer_slot_interval_minutes is '顧客向け予約枠の刻み（分）。15 / 30 / 60';

comment on column public.app_settings.default_closed_weekdays is
  '定休曜日テンプレート（0=日..6=土）。空配列=定休曜日なし。一括営業日設定の生成に使用';

comment on column public.app_settings.shop_hours_configured is
  '設定タブ「店の営業時間」でデフォルト営業時間を保存済みか。営業日カレンダーの操作可否に使用';

-- =========================================================
-- Staff (店員) ※ admin_allowed_ips の FK で参照されるため先に作成
-- =========================================================
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,

  shop_id text not null default 'default',
  name text not null,
  role text not null check (role in ('manager', 'staff')),
  auth_user_id uuid references auth.users (id) on delete set null
);

create index if not exists idx_staff_auth_user_id
  on public.staff (auth_user_id)
  where auth_user_id is not null;

create unique index if not exists idx_staff_shop_auth_user_id
  on public.staff (shop_id, auth_user_id)
  where auth_user_id is not null and deleted_at is null;

-- Insert initial manager record
insert into public.staff (name, role, shop_id)
select '店長', 'manager', 'default'
where not exists (
  select 1
  from public.staff s
  where s.shop_id = 'default'
    and s.role = 'manager'
    and s.deleted_at is null
);

-- =========================================================
-- Admin allowed IPs (whitelist)
-- =========================================================
create table if not exists public.admin_allowed_ips (
  ip inet primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  
  -- Device fingerprint for device identification
  device_fingerprint text,
  
  -- Staff ID (optional, links to staff table)
  staff_id uuid references public.staff (id),
  
  -- Auth user ID
  auth_user_id uuid,
  is_inside boolean not null default true,
  shop_id text
);

create index if not exists idx_admin_allowed_ips_staff_id 
on public.admin_allowed_ips (staff_id);

create index if not exists idx_admin_allowed_ips_auth_user_id 
on public.admin_allowed_ips (auth_user_id) 
where auth_user_id is not null;

create index if not exists idx_admin_allowed_ips_is_inside
  on public.admin_allowed_ips (is_inside);

-- =========================================================
-- Admin shop users / trusted devices
-- =========================================================

create table if not exists public.admin_shop_users (
  user_id uuid not null references auth.users (id) on delete cascade,
  shop_id text not null,
  role text not null check (role in ('manager', 'staff')),
  is_active boolean not null default true,
  outside_login_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, shop_id)
);

create index if not exists idx_admin_shop_users_user_id
  on public.admin_shop_users (user_id);

create index if not exists idx_admin_shop_users_shop_id
  on public.admin_shop_users (shop_id);

create or replace function public.sync_staff_auth_user_on_shop_user_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_active = true then
    if new.role = 'manager' then
      update public.staff s
      set auth_user_id = new.user_id,
          updated_at = now()
      where s.shop_id = new.shop_id
        and s.role = 'manager'
        and s.deleted_at is null
        and (s.auth_user_id is null or s.auth_user_id = new.user_id);
    elsif new.role = 'staff' then
      if (
        select count(*)
        from public.staff s2
        where s2.shop_id = new.shop_id
          and s2.role = 'staff'
          and s2.deleted_at is null
          and s2.auth_user_id is null
      ) = 1 then
        update public.staff s
        set auth_user_id = new.user_id,
            updated_at = now()
        where s.shop_id = new.shop_id
          and s.role = 'staff'
          and s.deleted_at is null
          and s.auth_user_id is null;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_staff_auth_user_on_shop_user on public.admin_shop_users;
create trigger trg_sync_staff_auth_user_on_shop_user
after insert or update of user_id, shop_id, role, is_active
on public.admin_shop_users
for each row
execute function public.sync_staff_auth_user_on_shop_user_change();

create table if not exists public.trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
  last_ip inet,
  last_used_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id)
);

create index if not exists idx_trusted_devices_user_id
  on public.trusted_devices (user_id);

create table if not exists public.device_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
  ip inet,
  user_agent text,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists idx_device_sessions_user_id
  on public.device_sessions (user_id);

create index if not exists idx_device_sessions_expires_at
  on public.device_sessions (expires_at);

-- =========================================================
-- Treatments (施術メニュー)
-- =========================================================
create table if not exists public.treatments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  shop_id text not null default 'default',
  name text not null,
  description text not null default '',
  duration_minutes int not null check (duration_minutes > 0),
  quantity_unit text not null default 'minute' check (quantity_unit in ('minute', 'headcount', 'none')),
  quantity_value int check (quantity_value is null or quantity_value > 0),
  slot_duration_minutes int check (slot_duration_minutes is null or slot_duration_minutes > 0),
  parent_id uuid references public.treatments (id) on delete restrict,
  allows_guest_count_input boolean not null default false,
  price_yen int not null check (price_yen >= 0),
  sort_order int not null default 1
);

-- =========================================================
-- Business Days (営業日設定)
-- =========================================================
create table if not exists public.business_days (
  shop_id text not null default 'default',
  day date not null,
  staff_id uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  status text not null check (status in ('open', 'holiday', 'closed')),
  
  primary key (shop_id, day, staff_id)
);

create index if not exists idx_business_days_staff_id 
on public.business_days (staff_id);

-- =========================================================
-- Business Hours Overrides (日毎の営業時間上書き)
-- =========================================================
create table if not exists public.business_hours_overrides (
  shop_id text not null default 'default',
  day date not null,
  staff_id uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  open_time time not null,
  close_time time not null,

  lunch_enabled boolean not null default false,
  lunch_start time,
  lunch_end time,
  
  primary key (shop_id, day, staff_id)
);

create index if not exists idx_business_hours_overrides_staff_id 
on public.business_hours_overrides (staff_id);

-- =========================================================
-- Reservation Limit Overrides (営業日ごとの予約上限上書き)
-- =========================================================
create table if not exists public.reservation_limit_overrides (
  shop_id text not null default 'default',
  day date not null,
  staff_id uuid not null references public.staff (id),
  daily_limit int check (daily_limit is null or daily_limit > 0),
  hourly_limit int check (hourly_limit is null or hourly_limit > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (shop_id, day)
);

create index if not exists idx_reservation_limit_overrides_day
on public.reservation_limit_overrides (day);

create index if not exists idx_reservation_limit_overrides_staff_id
on public.reservation_limit_overrides (staff_id);

comment on table public.reservation_limit_overrides is '営業日ごとの予約上限上書き（未設定日は app_settings のデフォルトを使用）';
comment on column public.reservation_limit_overrides.daily_limit is '日毎上限（null=上限なし）。適用方法が daily/both のときのみ参照';
comment on column public.reservation_limit_overrides.hourly_limit is '時間毎上限（null=上限なし）。適用方法が hourly/both のときのみ参照';

-- =========================================================
-- Reservations
-- =========================================================
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,

  -- user identity (LINE-based)
  line_user_id text not null,
  line_display_name text,
  user_name text not null,

  -- menu
  treatment_id uuid references public.treatments (id),
  treatment_name_snapshot text not null default '',
  treatment_duration_minutes_snapshot int not null default 0,
  treatment_quantity_snapshot text not null default '',
  treatment_price_yen_snapshot int not null default 0,

  -- schedule
  start_at timestamptz not null,
  end_at timestamptz not null,

  -- visit confirmation
  arrived_at timestamptz,

  -- cancellation token for secure cancel URL
  cancel_token text,

  via text not null default 'web' check (via in ('web','phone','admin')),
  shop_id text not null default 'default',
  slot_consumption int not null default 1 check (slot_consumption > 0),
  replaces_reservation_id uuid references public.reservations (id),
  replaced_by_reservation_id uuid references public.reservations (id)
);

create index if not exists idx_reservations_start_at on public.reservations (start_at);
create index if not exists idx_reservations_line_user_id on public.reservations (line_user_id);
create index if not exists idx_reservations_treatment_id on public.reservations (treatment_id);
create index if not exists idx_reservations_deleted_at on public.reservations (deleted_at);
create index if not exists idx_reservations_arrived_at on public.reservations (arrived_at);
create index if not exists idx_reservations_cancel_token on public.reservations (cancel_token);
create index if not exists idx_reservations_replaces_reservation_id on public.reservations (replaces_reservation_id);
create index if not exists idx_reservations_replaced_by_reservation_id on public.reservations (replaced_by_reservation_id);

-- =========================================================
-- Reservation treatment items（セット明細）
-- =========================================================
create table if not exists public.reservation_treatment_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  treatment_id uuid not null references public.treatments (id),
  parent_treatment_id uuid references public.treatments (id),
  treatment_name_snapshot text not null default '',
  treatment_price_yen_snapshot int not null default 0 check (treatment_price_yen_snapshot >= 0),
  treatment_quantity_snapshot text not null default '',
  guest_count int check (guest_count is null or guest_count >= 0),
  sort_order int not null default 0
);

create index if not exists reservation_treatment_items_reservation_id_idx
  on public.reservation_treatment_items (reservation_id);
create index if not exists idx_reservation_treatment_items_treatment_id
  on public.reservation_treatment_items (treatment_id);
create index if not exists idx_reservation_treatment_items_parent_treatment_id
  on public.reservation_treatment_items (parent_treatment_id);

grant select, insert, update, delete on table public.reservation_treatment_items to service_role;

create index if not exists treatments_parent_id_idx on public.treatments (parent_id);

create index if not exists idx_reservations_shop_id on public.reservations (shop_id);

-- =========================================================
-- Customer Sessions (短期トークン)
-- =========================================================
create table if not exists public.customer_sessions (
  token text primary key,
  line_user_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_customer_sessions_line_user_id
  on public.customer_sessions (line_user_id);

create index if not exists idx_customer_sessions_expires_at
  on public.customer_sessions (expires_at);

-- =========================================================
-- Customer Action Counters (ユーザーアクション回数)
-- =========================================================
create table if not exists public.customer_action_counters (
  line_user_id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  cancel_count int not null default 0 check (cancel_count >= 0),
  change_count int not null default 0 check (change_count >= 0)
);

-- =========================================================
-- LINE Channels
-- =========================================================
create table if not exists public.line_channels (
  shop_id text not null,
  channel_id text primary key,
  channel_secret text not null,
  channel_access_token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_line_channels_shop_id on public.line_channels (shop_id);

-- =========================================================
-- LINE Users (お友達登録情報)
-- =========================================================
create table if not exists public.line_users (
  line_user_id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  channel_id text references public.line_channels (channel_id),
  line_display_name text,
  name text,
  picture_url text,
  is_friend boolean not null default true, -- false when user blocks/unfriends
  unfriended_at timestamptz,
  reservation_suspended boolean not null default false
);

create index if not exists idx_line_users_is_friend on public.line_users (is_friend);
create index if not exists idx_line_users_channel_id on public.line_users (channel_id);

comment on table public.line_users is 'LINE users who have added the bot as a friend';
comment on column public.line_users.line_user_id is 'LINE User ID (primary key)';
comment on column public.line_users.channel_id is 'LINE channel id resolved from webhook destination';
comment on column public.line_users.line_display_name is 'LINE display name';
comment on column public.line_users.name is 'User name (can be set manually or from LINE profile)';
comment on column public.line_users.picture_url is 'LINE profile picture URL';
comment on column public.line_users.is_friend is 'Whether the user is still a friend (false when blocked/unfriended)';
comment on column public.line_users.unfriended_at is 'Timestamp when user unfriended/blocked';
comment on column public.line_users.reservation_suspended is 'Staff suspended this user from customer reservation, change, and cancel. Unchanged by follow, unfollow, and arrival.';

-- =========================================================
-- LINE Message Templates (送信メッセージテンプレート)
-- =========================================================
create table if not exists public.line_message_templates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  shop_id text not null default 'default',
  sort_order int not null check (sort_order between 1 and 3),
  is_active boolean not null default true, -- true = used when sending messages
  message_json jsonb not null default '{}'::jsonb
);

-- =========================================================
-- 店外 LIFF ログイン: LINE user ↔ auth user
-- =========================================================

create table if not exists public.admin_line_auth_links (
  line_user_id text primary key,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_line_auth_links_auth_user_id
  on public.admin_line_auth_links (auth_user_id);

grant select, insert, update, delete on table public.admin_line_auth_links to service_role;

-- =========================================================
-- Functions
-- =========================================================

-- Auto-update updated_at timestamp
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Snapshot treatment fields + compute end_at on insert/update when treatment_id changes or start_at changes.
create or replace function public.reservations_apply_treatment_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  v_default_slot int;
  v_duration int;
begin
  if new.treatment_id is null then
    raise exception 'treatment_id is required';
  end if;

  if new.start_at is null then
    raise exception 'start_at is required';
  end if;

  new.end_at := new.start_at;

  if coalesce(new.treatment_duration_minutes_snapshot, 0) > 0
     and coalesce(trim(new.treatment_name_snapshot), '') <> '' then
    return new;
  end if;

  -- Fetch treatment data
  select id, name, price_yen, quantity_unit, quantity_value, slot_duration_minutes, duration_minutes
    into strict t
  from public.treatments
  where id = new.treatment_id;

  select coalesce(s.default_slot_duration_minutes, 60)
    into v_default_slot
  from public.app_settings s
  where s.shop_id = coalesce(new.shop_id, 'default');

  v_duration := case coalesce(t.quantity_unit, 'minute')
    when 'minute' then coalesce(t.quantity_value, t.duration_minutes)
    when 'headcount' then v_default_slot
    when 'none' then v_default_slot
    else t.duration_minutes
  end;

  -- Set snapshot fields
  new.treatment_name_snapshot := t.name;
  new.treatment_duration_minutes_snapshot := v_duration;
  new.treatment_price_yen_snapshot := t.price_yen;
  new.treatment_quantity_snapshot := case coalesce(t.quantity_unit, 'minute')
    when 'minute' then coalesce(t.quantity_value, t.duration_minutes)::text || '分'
    when 'headcount' then
      case when t.quantity_value is not null then t.quantity_value::text || '人' else '' end
    else ''
  end;
  
  return new;
exception
  when no_data_found then
    raise exception 'treatment_id not found: %', new.treatment_id;
  when others then
    raise exception 'Error in reservations_apply_treatment_snapshot: %', SQLERRM;
end;
$$;

-- Generate cancel_token on insert if not provided
create or replace function public.reservations_generate_cancel_token()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Generate cancel_token if not provided (on insert only)
  if new.cancel_token is null or new.cancel_token = '' then
    -- Use gen_random_uuid() to generate a secure random token
    new.cancel_token := gen_random_uuid()::text;
  end if;
  return new;
end;
$$;

-- Helper: mark arrived and reset counts in one call.
create or replace function public.mark_arrived_and_reset_counts(p_reservation_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_line_user_id text;
begin
  select line_user_id into v_line_user_id
  from public.reservations
  where id = p_reservation_id
    and deleted_at is null;
  
  if v_line_user_id is null then
    raise exception 'Reservation not found or already deleted';
  end if;
  
  -- Mark as arrived
  update public.reservations
  set arrived_at = now()
  where id = p_reservation_id;
  
  -- Delete counter (physical delete)
  delete from public.customer_action_counters
  where line_user_id = v_line_user_id;
end;
$$;

-- キャンセル回数が閾値以上、または予約停止中の LINE ユーザー。友だち解除では行を消さない。
-- last_arrived_at は、その LINE ユーザーの来店確認日時（arrived_at）の最新。未確認なら null。
-- 来店で回数が消えても、予約停止中は残す。
drop function if exists public.list_customers_cancel_count_at_least(integer);
create or replace function public.list_customers_cancel_count_at_least(p_min_count integer)
returns table (
  line_user_id text,
  name text,
  line_display_name text,
  cancel_count integer,
  last_arrived_at timestamptz,
  reservation_suspended boolean
)
language sql
stable
set search_path = public
as $$
  select
    ids.line_user_id,
    u.name,
    u.line_display_name,
    coalesce(c.cancel_count, 0) as cancel_count,
    (
      select max(r.arrived_at)
      from public.reservations r
      where r.line_user_id = ids.line_user_id
        and r.arrived_at is not null
    ) as last_arrived_at,
    coalesce(u.reservation_suspended, false) as reservation_suspended
  from (
    select c.line_user_id
    from public.customer_action_counters c
    where p_min_count >= 0
      and c.cancel_count >= p_min_count
    union
    select u.line_user_id
    from public.line_users u
    where u.reservation_suspended is true
  ) ids
  left join public.customer_action_counters c on c.line_user_id = ids.line_user_id
  left join public.line_users u on u.line_user_id = ids.line_user_id
  order by coalesce(c.cancel_count, 0) desc, u.name asc nulls last, ids.line_user_id asc;
$$;

create or replace function public.set_line_user_reservation_suspended(
  p_line_user_id text,
  p_suspended boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_line_user_id is null or length(trim(p_line_user_id)) = 0 then
    raise exception 'line_user_id is required';
  end if;
  if p_suspended is null then
    raise exception 'suspended is required';
  end if;

  update public.line_users
  set reservation_suspended = p_suspended
  where line_user_id = trim(p_line_user_id);

  if not found then
    raise exception 'line user not found';
  end if;
end;
$$;

-- RPC: Check if admin IP is allowed (with device fingerprint check + IP-only fallback when staff_id linked)
create or replace function public.is_admin_ip_allowed(
  p_ip inet,
  p_device_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed_ip record;
  v_staff_role text;
begin
  -- First: exact match (ip + device_fingerprint)
  select ip, device_fingerprint, staff_id
  into v_allowed_ip
  from public.admin_allowed_ips
  where ip = p_ip
    and device_fingerprint = p_device_fingerprint;

  -- Fallback: when staff_id is already linked, allow IP-only match
  -- (handles fingerprint mismatch e.g. client format diff, timezone/screen change)
  if v_allowed_ip is null then
    select ip, device_fingerprint, staff_id
    into v_allowed_ip
    from public.admin_allowed_ips
    where ip = p_ip
      and staff_id is not null
    limit 1;
  end if;

  if v_allowed_ip is null then
    return jsonb_build_object('allowed', false, 'role', null);
  end if;

  -- Get role from staff table if staff_id is linked
  if v_allowed_ip.staff_id is not null then
    select role into v_staff_role
    from public.staff
    where id = v_allowed_ip.staff_id
      and deleted_at is null;

    if v_staff_role is not null then
      return jsonb_build_object('allowed', true, 'role', v_staff_role);
    end if;
  end if;

  -- If staff_id is null, check if there are any other IPs with manager role
  if not exists (
    select 1
    from public.admin_allowed_ips aip
    join public.staff s on s.id = aip.staff_id
    where s.role = 'manager'
      and s.shop_id = 'default'
      and s.deleted_at is null
      and aip.ip != p_ip
  ) then
    update public.admin_allowed_ips
    set staff_id = (
      select id from public.staff
      where role = 'manager' and shop_id = 'default' and deleted_at is null
      limit 1
    )
    where ip = p_ip
      and staff_id is null;

    return jsonb_build_object('allowed', true, 'role', 'manager');
  else
    return jsonb_build_object('allowed', false, 'role', null);
  end if;
end;
$$;

-- RPC: Add allowed IP from gate screen (with manager name verification)
create or replace function public.gate_add_allowed_ip(
  p_ip inet,
  p_device_fingerprint text,
  p_manager_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_manager_input text;
  v_manager_exists boolean;
begin
  -- Verify manager name matches any active manager row.
  -- Normalize both values:
  -- - trim leading/trailing whitespace
  -- - convert full-width spaces to half-width spaces
  -- - collapse consecutive spaces into one
  v_manager_input := regexp_replace(replace(btrim(coalesce(p_manager_name, '')), '　', ' '), '\s+', ' ', 'g');

  select exists (
    select 1
    from public.staff
    where role = 'manager'
      and shop_id = 'default'
      and deleted_at is null
      and regexp_replace(replace(btrim(name), '　', ' '), '\s+', ' ', 'g') = v_manager_input
  ) into v_manager_exists;

  if not v_manager_exists then
    return jsonb_build_object('success', false, 'error', 'パスワードが一致しません');
  end if;
  
  -- Insert or update IP (staff_id remains null, to be set later in IP management page)
  insert into public.admin_allowed_ips (ip, device_fingerprint)
  values (p_ip, p_device_fingerprint)
  on conflict (ip) do update
  set device_fingerprint = p_device_fingerprint,
      updated_at = now();
  
  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.resolve_admin_access_flow_context(
  p_ip inet,
  p_device_id text,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inside boolean := false;
  v_trusted boolean := false;
  v_shops jsonb := '[]'::jsonb;
begin
  select exists(
    select 1
    from public.admin_allowed_ips
    where ip = p_ip
      and is_inside = true
  ) into v_inside;

  if p_user_id is not null and coalesce(p_device_id, '') <> '' then
    select exists(
      select 1
      from public.trusted_devices
      where user_id = p_user_id
        and device_id = p_device_id
        and revoked_at is null
    ) into v_trusted;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'shop_id', aus.shop_id,
          'role', aus.role
        )
      ),
      '[]'::jsonb
    )
    into v_shops
    from public.admin_shop_users aus
    where aus.user_id = p_user_id
      and aus.is_active = true;
  end if;

  return jsonb_build_object(
    'inside_ip', v_inside,
    'outside_ip', not v_inside,
    'trusted_device', v_trusted,
    'shops', v_shops
  );
end;
$$;

create or replace function public.touch_trusted_device(
  p_user_id uuid,
  p_device_id text,
  p_ip inet
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.trusted_devices (user_id, device_id, last_ip, last_used_at, revoked_at)
  values (p_user_id, p_device_id, p_ip, now(), null)
  on conflict (user_id, device_id)
  do update
    set last_ip = excluded.last_ip,
        last_used_at = now(),
        revoked_at = null,
        updated_at = now();
end;
$$;

-- SECURITY DEFINER 関数は公開ロールから実行不可にする
revoke execute on function public.sync_staff_auth_user_on_shop_user_change() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.reservations_apply_treatment_snapshot() from public, anon, authenticated;
revoke execute on function public.reservations_generate_cancel_token() from public, anon, authenticated;
revoke execute on function public.is_admin_ip_allowed(inet, text) from public, anon, authenticated;
revoke execute on function public.gate_add_allowed_ip(inet, text, text) from public, anon, authenticated;
revoke execute on function public.resolve_admin_access_flow_context(inet, text, uuid) from public, anon, authenticated;
revoke execute on function public.touch_trusted_device(uuid, text, inet) from public, anon, authenticated;
revoke execute on function public.list_customers_cancel_count_at_least(integer) from public, anon, authenticated;
revoke execute on function public.set_line_user_reservation_suspended(text, boolean) from public, anon, authenticated;

grant execute on function public.is_admin_ip_allowed(inet, text) to service_role;
grant execute on function public.gate_add_allowed_ip(inet, text, text) to service_role;
grant execute on function public.resolve_admin_access_flow_context(inet, text, uuid) to service_role;
grant execute on function public.touch_trusted_device(uuid, text, inet) to service_role;
grant execute on function public.list_customers_cancel_count_at_least(integer) to service_role;
grant execute on function public.set_line_user_reservation_suspended(text, boolean) to service_role;
grant select, insert, update, delete on table public.admin_shop_users to service_role;

-- 顧客カレンダー用: 指定スキーマに customer_reservable_days_in_range を生成する
create or replace function public.apply_customer_reservable_days_function(target_schema text)
returns void
language plpgsql
security definer
set search_path = public
as $apply$
begin
  execute format($exec$
    create or replace function %I.customer_reservable_days_in_range(
      p_start_date date,
      p_end_date date,
      p_duration_minutes integer,
      p_slot_consumption integer default 1
    )
    returns setof date
    language plpgsql
    security definer
    set search_path = %I, public
    as $function_body$
    declare
      d date;
      v_day_tstz timestamptz;
      v_open int;
      v_close int;
      v_lunch_en boolean;
      v_ls int;
      v_le int;
      v_slot int;
      v_slot_start timestamptz;
      v_slot_end timestamptz;
      v_found boolean;
      v_settings record;
      v_override record;
      v_daily_limit int;
      v_hourly_limit int;
      v_limit_override_daily int;
      v_limit_override_hourly int;
      v_mode text;
      v_daily_count int;
      v_hourly_used int;
      v_hour_start_tstz timestamptz;
      v_hour_end_tstz timestamptz;
      v_same_day_lead_minutes int;
      v_jst_today date;
      v_jst_now timestamptz;
      v_min_start_tstz timestamptz;
      v_slot_interval int;
      v_prospective int;
    begin
      v_prospective := greatest(coalesce(p_slot_consumption, 1), 1);

      for d in
        select gs::date
        from generate_series(p_start_date, p_end_date, interval '1 day') gs
      loop
        v_found := false;

        if not exists (
          select 1
          from business_days bd
          where bd.shop_id = 'default'
            and bd.day = d
            and bd.status = 'open'
        ) then
          continue;
        end if;

        select * into v_settings from app_settings where shop_id = 'default' limit 1;
        if v_settings is null then
          continue;
        end if;

        v_slot_interval := coalesce(v_settings.customer_slot_interval_minutes, 15);

        select * into v_override
        from business_hours_overrides o
        where o.shop_id = 'default'
          and o.day = d
        order by o.created_at asc nulls last
        limit 1;

        if found then
          v_open := extract(hour from v_override.open_time)::int * 60 + extract(minute from v_override.open_time)::int;
          v_close := extract(hour from v_override.close_time)::int * 60 + extract(minute from v_override.close_time)::int;
          v_lunch_en := v_override.lunch_enabled;
          v_ls := case
            when v_override.lunch_start is not null then
              extract(hour from v_override.lunch_start)::int * 60 + extract(minute from v_override.lunch_start)::int
            else 0
          end;
          v_le := case
            when v_override.lunch_end is not null then
              extract(hour from v_override.lunch_end)::int * 60 + extract(minute from v_override.lunch_end)::int
            else 0
          end;
        else
          v_open := extract(hour from v_settings.default_open_time)::int * 60 + extract(minute from v_settings.default_open_time)::int;
          v_close := extract(hour from v_settings.default_close_time)::int * 60 + extract(minute from v_settings.default_close_time)::int;
          v_lunch_en := v_settings.default_lunch_enabled;
          v_ls := case
            when v_settings.default_lunch_start is not null then
              extract(hour from v_settings.default_lunch_start)::int * 60 + extract(minute from v_settings.default_lunch_start)::int
            else 0
          end;
          v_le := case
            when v_settings.default_lunch_end is not null then
              extract(hour from v_settings.default_lunch_end)::int * 60 + extract(minute from v_settings.default_lunch_end)::int
            else 0
          end;
        end if;

        v_mode := v_settings.reservation_limit_mode::text;
        v_daily_limit := v_settings.reservation_daily_limit;
        v_hourly_limit := v_settings.reservation_hourly_limit;

        select o.daily_limit, o.hourly_limit
        into v_limit_override_daily, v_limit_override_hourly
        from reservation_limit_overrides o
        where o.shop_id = 'default'
          and o.day = d
        limit 1;

        if found then
          if v_mode in ('daily', 'both') then
            v_daily_limit := v_limit_override_daily;
          end if;
          if v_mode in ('hourly', 'both') then
            v_hourly_limit := v_limit_override_hourly;
          end if;
        end if;

        v_same_day_lead_minutes := coalesce(v_settings.customer_same_day_lead_minutes, 90);
        v_jst_today := (now() at time zone 'Asia/Tokyo')::date;
        v_jst_now := now();

        v_day_tstz := (to_char(d, 'YYYY-MM-DD') || ' 00:00:00')::timestamp at time zone 'Asia/Tokyo';

        v_slot := v_open;
        while v_slot + p_duration_minutes <= v_close loop
          if v_lunch_en and v_slot < v_le and v_slot + p_duration_minutes > v_ls then
            v_slot := v_slot + v_slot_interval;
            continue;
          end if;

          v_slot_start := v_day_tstz + make_interval(mins => v_slot);
          v_slot_end := v_slot_start + make_interval(mins => p_duration_minutes);

          -- 新規・変更で選べる時刻の上限: 開始が「現在 + deadline 時間」より前なら除外
          if v_slot_start < v_jst_now + make_interval(hours => coalesce(v_settings.reservation_deadline_hours, 24)) then
            v_slot := v_slot + v_slot_interval;
            continue;
          end if;

          -- 当日枠は「現在 + lead 分」より前なら候補から除外
          if d = v_jst_today and v_same_day_lead_minutes > 0 then
            v_min_start_tstz := v_jst_now + make_interval(mins => v_same_day_lead_minutes);
            if v_slot_start < v_min_start_tstz then
              v_slot := v_slot + v_slot_interval;
              continue;
            end if;
          end if;

          if v_mode is null then
            v_found := true;
            exit;
          end if;

          select count(*)::int into v_daily_count
          from reservations r
          where r.deleted_at is null
            and r.shop_id = 'default'
            and ((r.start_at at time zone 'Asia/Tokyo')::date = d);

          v_hour_start_tstz := (
            date_trunc('hour', (v_slot_start at time zone 'Asia/Tokyo'))
            at time zone 'Asia/Tokyo'
          );
          v_hour_end_tstz := v_hour_start_tstz + interval '1 hour';

          select coalesce(sum(r.slot_consumption), 0)::int into v_hourly_used
          from reservations r
          where r.deleted_at is null
            and r.shop_id = 'default'
            and r.start_at >= v_hour_start_tstz
            and r.start_at < v_hour_end_tstz;

          if v_mode = 'daily' then
            if v_daily_limit is not null and v_daily_count >= v_daily_limit then
              v_slot := v_slot + v_slot_interval;
              continue;
            end if;
            v_found := true;
            exit;
          elsif v_mode = 'hourly' then
            if v_hourly_limit is not null and v_hourly_used + v_prospective > v_hourly_limit then
              v_slot := v_slot + v_slot_interval;
              continue;
            end if;
            v_found := true;
            exit;
          elsif v_mode = 'both' then
            if v_daily_limit is not null and v_daily_count >= v_daily_limit then
              v_slot := v_slot + v_slot_interval;
              continue;
            end if;
            if v_hourly_limit is not null and v_hourly_used + v_prospective > v_hourly_limit then
              v_slot := v_slot + v_slot_interval;
              continue;
            end if;
            v_found := true;
            exit;
          else
            v_found := true;
            exit;
          end if;
        end loop;

        if v_found then
          return next d;
        end if;
      end loop;
      return;
    end;
    $function_body$;

    revoke all on function %I.customer_reservable_days_in_range(date, date, integer, integer) from public, anon, authenticated;
    grant execute on function %I.customer_reservable_days_in_range(date, date, integer, integer) to service_role;
  $exec$, target_schema, target_schema, target_schema, target_schema);
end;
$apply$;

revoke execute on function public.apply_customer_reservable_days_function(text) from public, anon, authenticated;
grant execute on function public.apply_customer_reservable_days_function(text) to service_role;

select public.apply_customer_reservable_days_function('public');

-- =========================================================
-- Triggers
-- =========================================================

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
before update on public.app_settings
for each row execute function public.set_updated_at();

drop trigger if exists trg_admin_shop_users_updated_at on public.admin_shop_users;
create trigger trg_admin_shop_users_updated_at
before update on public.admin_shop_users
for each row execute function public.set_updated_at();

drop trigger if exists trg_trusted_devices_updated_at on public.trusted_devices;
create trigger trg_trusted_devices_updated_at
before update on public.trusted_devices
for each row execute function public.set_updated_at();

drop trigger if exists trg_admin_allowed_ips_updated_at on public.admin_allowed_ips;
create trigger trg_admin_allowed_ips_updated_at
before update on public.admin_allowed_ips
for each row execute function public.set_updated_at();

drop trigger if exists trg_staff_updated_at on public.staff;
create trigger trg_staff_updated_at
before update on public.staff
for each row execute function public.set_updated_at();

drop trigger if exists trg_treatments_updated_at on public.treatments;
create trigger trg_treatments_updated_at
before update on public.treatments
for each row execute function public.set_updated_at();

drop trigger if exists trg_business_days_updated_at on public.business_days;
create trigger trg_business_days_updated_at
before update on public.business_days
for each row execute function public.set_updated_at();

drop trigger if exists trg_business_hours_overrides_updated_at on public.business_hours_overrides;
create trigger trg_business_hours_overrides_updated_at
before update on public.business_hours_overrides
for each row execute function public.set_updated_at();

drop trigger if exists trg_reservation_limit_overrides_updated_at on public.reservation_limit_overrides;
create trigger trg_reservation_limit_overrides_updated_at
before update on public.reservation_limit_overrides
for each row execute function public.set_updated_at();

drop trigger if exists trg_reservations_updated_at on public.reservations;
create trigger trg_reservations_updated_at
before update on public.reservations
for each row execute function public.set_updated_at();

drop trigger if exists trg_reservations_apply_snapshot on public.reservations;
drop trigger if exists trg_reservations_apply_snapshot_insert on public.reservations;
drop trigger if exists trg_reservations_apply_snapshot_update on public.reservations;
-- Create trigger for INSERT (always fires on insert)
create trigger trg_reservations_apply_snapshot_insert
before insert
on public.reservations
for each row execute function public.reservations_apply_treatment_snapshot();

-- Create trigger for UPDATE (only fires when treatment_id or start_at changes)
create trigger trg_reservations_apply_snapshot_update
before update of treatment_id, start_at
on public.reservations
for each row execute function public.reservations_apply_treatment_snapshot();

drop trigger if exists trg_reservations_generate_cancel_token on public.reservations;
create trigger trg_reservations_generate_cancel_token
before insert
on public.reservations
for each row execute function public.reservations_generate_cancel_token();

drop trigger if exists trg_line_users_updated_at on public.line_users;
create trigger trg_line_users_updated_at
before update on public.line_users
for each row execute function public.set_updated_at();

create or replace function public.delete_customer_action_counters_on_unfriend()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.is_friend is true and new.is_friend is false then
    delete from public.customer_action_counters
    where line_user_id = new.line_user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_line_users_unfriend_clear_counters on public.line_users;
create trigger trg_line_users_unfriend_clear_counters
after update of is_friend on public.line_users
for each row execute function public.delete_customer_action_counters_on_unfriend();

revoke execute on function public.delete_customer_action_counters_on_unfriend() from public, anon, authenticated;
grant execute on function public.delete_customer_action_counters_on_unfriend() to service_role;

drop trigger if exists trg_line_channels_updated_at on public.line_channels;
create trigger trg_line_channels_updated_at
before update on public.line_channels
for each row execute function public.set_updated_at();

drop trigger if exists trg_customer_action_counters_updated_at on public.customer_action_counters;
create trigger trg_customer_action_counters_updated_at
before update on public.customer_action_counters
for each row execute function public.set_updated_at();

drop trigger if exists trg_line_message_templates_updated_at on public.line_message_templates;
create trigger trg_line_message_templates_updated_at
before update on public.line_message_templates
for each row execute function public.set_updated_at();

-- =========================================================
-- Row Level Security (RLS)
-- =========================================================

alter table public.app_settings enable row level security;
alter table public.staff enable row level security;
alter table public.admin_allowed_ips enable row level security;
alter table public.treatments enable row level security;
alter table public.business_days enable row level security;
alter table public.business_hours_overrides enable row level security;
alter table public.reservation_limit_overrides enable row level security;
alter table public.reservations enable row level security;
alter table public.reservation_treatment_items enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.customer_action_counters enable row level security;
alter table public.line_users enable row level security;
alter table public.line_channels enable row level security;
alter table public.line_message_templates enable row level security;
alter table public.admin_shop_users enable row level security;
alter table public.trusted_devices enable row level security;
alter table public.device_sessions enable row level security;
alter table public.admin_line_auth_links enable row level security;

-- Drop existing policies (idempotent)
drop policy if exists "app_settings_select_manager" on public.app_settings;
drop policy if exists "app_settings_update_manager" on public.app_settings;
drop policy if exists "admin_allowed_ips_select_all" on public.admin_allowed_ips;
drop policy if exists "admin_allowed_ips_insert_all" on public.admin_allowed_ips;
drop policy if exists "admin_allowed_ips_update_all" on public.admin_allowed_ips;
drop policy if exists "admin_allowed_ips_delete_all" on public.admin_allowed_ips;
drop policy if exists "staff_select_all" on public.staff;
drop policy if exists "staff_insert_all" on public.staff;
drop policy if exists "staff_update_all" on public.staff;
drop policy if exists "staff_delete_all" on public.staff;
drop policy if exists "treatments_select_all" on public.treatments;
drop policy if exists "treatments_insert_all" on public.treatments;
drop policy if exists "treatments_update_all" on public.treatments;
drop policy if exists "treatments_delete_all" on public.treatments;
drop policy if exists "business_days_select_all" on public.business_days;
drop policy if exists "business_days_insert_all" on public.business_days;
drop policy if exists "business_days_update_all" on public.business_days;
drop policy if exists "business_days_delete_all" on public.business_days;
drop policy if exists "business_hours_overrides_select_all" on public.business_hours_overrides;
drop policy if exists "business_hours_overrides_insert_all" on public.business_hours_overrides;
drop policy if exists "business_hours_overrides_update_all" on public.business_hours_overrides;
drop policy if exists "business_hours_overrides_delete_all" on public.business_hours_overrides;
drop policy if exists "reservation_limit_overrides_select_all" on public.reservation_limit_overrides;
drop policy if exists "reservations_select_admin" on public.reservations;
drop policy if exists "reservations_insert_customer" on public.reservations;
drop policy if exists "reservations_insert_admin" on public.reservations;
drop policy if exists "reservations_insert_anon_customer" on public.reservations;
drop policy if exists "reservations_insert_authenticated" on public.reservations;
drop policy if exists "reservations_update_admin" on public.reservations;
drop policy if exists "reservations_delete_admin" on public.reservations;
drop policy if exists "customer_sessions_deny_anon_authenticated" on public.customer_sessions;
drop policy if exists "customer_action_counters_select_all" on public.customer_action_counters;
drop policy if exists "customer_action_counters_insert_all" on public.customer_action_counters;
drop policy if exists "customer_action_counters_update_all" on public.customer_action_counters;
drop policy if exists "customer_action_counters_delete_all" on public.customer_action_counters;
drop policy if exists "line_users_select_all" on public.line_users;
drop policy if exists "line_users_insert_all" on public.line_users;
drop policy if exists "line_users_update_all" on public.line_users;
drop policy if exists "line_users_delete_all" on public.line_users;
drop policy if exists "line_channels_select_all" on public.line_channels;
drop policy if exists "line_channels_insert_all" on public.line_channels;
drop policy if exists "line_channels_update_all" on public.line_channels;
drop policy if exists "line_channels_delete_all" on public.line_channels;
drop policy if exists "line_message_templates_select_all" on public.line_message_templates;
drop policy if exists "line_message_templates_insert_all" on public.line_message_templates;
drop policy if exists "line_message_templates_update_all" on public.line_message_templates;
drop policy if exists "line_message_templates_delete_all" on public.line_message_templates;
drop policy if exists "admin_shop_users_select_self" on public.admin_shop_users;
drop policy if exists "trusted_devices_select_self" on public.trusted_devices;
drop policy if exists "device_sessions_select_self" on public.device_sessions;
drop policy if exists "admin_line_auth_links_deny" on public.admin_line_auth_links;

-- RLS policies for app_settings (SELECT for anon/auth; writes via Edge service_role only)
create policy "app_settings_select_manager"
on public.app_settings for select
to authenticated, anon
using (true); -- Allow read for all (settings are needed for customer pages too)

-- RLS policies for admin_allowed_ips (SELECT for anon/auth; writes via Edge service_role only)
create policy "admin_allowed_ips_select_all"
on public.admin_allowed_ips for select
to authenticated, anon
using (true); -- Allow read for all (needed for IP check)

-- RLS policies for staff (SELECT for anon/auth; writes via Edge service_role only)
create policy "staff_select_all"
on public.staff for select
to authenticated, anon
using (deleted_at is null); -- Allow read for all (needed for role check)

-- RLS policies for treatments (SELECT for anon/auth; writes via Edge service_role only)
create policy "treatments_select_all"
on public.treatments for select
to authenticated, anon
using (true); -- Allow read for all (needed for customer pages)

-- RLS policies for business_days (SELECT for anon/auth; writes via Edge service_role only)
create policy "business_days_select_all"
on public.business_days for select
to authenticated, anon
using (true); -- Allow read for all (needed for customer pages)

-- RLS policies for business_hours_overrides (SELECT for anon/auth; writes via Edge service_role only)
create policy "business_hours_overrides_select_all"
on public.business_hours_overrides for select
to authenticated, anon
using (true); -- Allow read for all (needed for customer pages)

-- RLS policies for reservation_limit_overrides (SELECT for anon/auth; writes via Edge service_role only)
create policy "reservation_limit_overrides_select_all"
on public.reservation_limit_overrides for select
to authenticated, anon
using (true);

grant select, insert, update, delete on table public.reservation_limit_overrides to service_role;

-- Not exposed by the Data API. SELECT policy on reservations calls it as authenticated.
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

-- reservations: authenticated admins may read. Writes are Edge Function (service_role) only.
create policy "reservations_select_admin"
on public.reservations for select
to authenticated
using (
  deleted_at is null
  and private.is_admin_authenticated_user((select auth.uid()))
);

revoke insert, update, delete on table public.reservations from public, anon, authenticated;

create policy "reservation_treatment_items_deny_anon"
on public.reservation_treatment_items for all
to anon, authenticated
using (false)
with check (false);

-- customer_sessions: Edge Function (service_role) only; explicit deny for PostgREST roles
create policy "customer_sessions_deny_anon_authenticated"
on public.customer_sessions for all
to anon, authenticated
using (false)
with check (false);

-- RLS policies for customer_action_counters (SELECT for anon/auth; writes via Edge service_role only)
create policy "customer_action_counters_select_all"
on public.customer_action_counters for select
to authenticated, anon
using (true); -- Allow read for all

-- RLS policies for line_users (SELECT for anon/auth; writes via Edge service_role only)
create policy "line_users_select_all"
on public.line_users for select
to authenticated, anon
using (true); -- Allow read for all

-- RLS policies for line_channels (SELECT for anon/auth; writes via Edge service_role only)
create policy "line_channels_select_all"
on public.line_channels for select
to authenticated, anon
using (true); -- Allow read for all

-- RLS policies for line_message_templates (SELECT for anon/auth; writes via Edge service_role only)
create policy "line_message_templates_select_all"
on public.line_message_templates for select
to authenticated, anon
using (true); -- Allow read for all (needed for sending messages)

create policy "admin_shop_users_select_self"
on public.admin_shop_users for select
to authenticated
using (user_id = (select auth.uid()));

create policy "trusted_devices_select_self"
on public.trusted_devices for select
to authenticated
using (user_id = (select auth.uid()));

create policy "device_sessions_select_self"
on public.device_sessions for select
to authenticated
using (user_id = (select auth.uid()));

create policy "admin_line_auth_links_deny"
on public.admin_line_auth_links for all
to anon, authenticated
using (false)
with check (false);

-- =========================================================
-- Initial Data
-- =========================================================

-- Insert default LINE message templates
insert into public.line_message_templates (shop_id, sort_order, is_active, message_json)
select 'default', 1, true, jsonb_build_object(
  'messages', jsonb_build_array(
    jsonb_build_object(
      'type', 'template',
      'altText', '予約確定',
      'template', jsonb_build_object(
        'type', 'buttons',
        'text', '【◯◯店舗】' || chr(10) || 'ご予約ありがとうございます' || chr(10) || chr(10) || '{reservation_date} {reservation_time}〜' || chr(10) || '{treatment_name}',
        'actions', jsonb_build_array(
          jsonb_build_object('type', 'uri', 'label', '予約を変更', 'uri', '{change_url}'),
          jsonb_build_object('type', 'uri', 'label', '予約をキャンセル', 'uri', '{cancel_url}')
        )
      )
    )
  )
)
where not exists (
  select 1
  from public.line_message_templates
  where shop_id = 'default'
    and sort_order = 1
);

-- sort_order=1 always includes the change and cancel buttons. Labels are fixed.
-- Saved body text, emojis, and altText stay as they are.
update public.line_message_templates
set message_json = jsonb_strip_nulls(jsonb_build_object(
  'messages', jsonb_build_array(
    jsonb_build_object(
      'type', 'template',
      'altText', coalesce(nullif(message_json->'messages'->0->>'altText', ''), '予約確定'),
      'template', jsonb_strip_nulls(jsonb_build_object(
        'type', 'buttons',
        'text', coalesce(
          message_json->'messages'->0->'template'->>'text',
          message_json->'messages'->0->>'text',
          ''
        ),
        'emojis', coalesce(
          message_json->'messages'->0->'template'->'emojis',
          message_json->'messages'->0->'emojis'
        ),
        'actions', jsonb_build_array(
          jsonb_build_object('type', 'uri', 'label', '予約を変更', 'uri', '{change_url}'),
          jsonb_build_object('type', 'uri', 'label', '予約をキャンセル', 'uri', '{cancel_url}')
        )
      ))
    )
  )
))
where sort_order = 1
  and (
    message_json->'messages'->0->>'type' is distinct from 'template'
    or message_json->'messages'->0->'template'->>'type' is distinct from 'buttons'
    or message_json->'messages'->0->'template'->'actions' is distinct from jsonb_build_array(
      jsonb_build_object('type', 'uri', 'label', '予約を変更', 'uri', '{change_url}'),
      jsonb_build_object('type', 'uri', 'label', '予約をキャンセル', 'uri', '{cancel_url}')
    )
  );

insert into public.line_message_templates (shop_id, sort_order, is_active, message_json)
select 'default', 2, false, jsonb_build_object(
  'messages', jsonb_build_array(
    jsonb_build_object(
      'type', 'text',
      'text', '【◯◯店舗】' || chr(10) || 'ご予約ありがとうございます' || chr(10) || chr(10) || '{reservation_date} {reservation_time}〜' || chr(10) || '{treatment_name}'
    )
  )
)
where not exists (
  select 1
  from public.line_message_templates
  where shop_id = 'default'
    and sort_order = 2
);

insert into public.line_message_templates (shop_id, sort_order, is_active, message_json)
select 'default', 3, true, jsonb_build_object(
  'messages', jsonb_build_array(
    jsonb_build_object(
      'type', 'text',
      'text', '【◯◯店舗】' || chr(10) || 'ご予約をキャンセルしました。' || chr(10) || chr(10) || '{reservation_date} {reservation_time}〜'
    )
  )
)
where not exists (
  select 1
  from public.line_message_templates
  where shop_id = 'default'
    and sort_order = 3
);

-- =========================================================
-- Enable Realtime for reservations table
-- =========================================================
-- Add reservations table to supabase_realtime publication
-- This allows clients to subscribe to changes via Supabase Realtime
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'reservations'
  ) then
    alter publication supabase_realtime add table public.reservations;
  end if;
end;
$$;

-- =========================================================
-- Multi-shop: 店舗スキーマの RLS 同期と create_shop_schema
-- =========================================================

-- apply_shop_rls_policies: 店舗スキーマ上のポリシーをすべて DROP してから public をコピー（孤児ポリシー除去）
create or replace function public.apply_shop_rls_policies(schema_name text)
returns void
language plpgsql
set search_path = public
as $$
declare
  tbl record;
  pol record;
  roles_list text;
  using_clause text;
  check_clause text;
  perm_clause text;
begin
  for tbl in
    select tablename from pg_tables where schemaname = schema_name
  loop
    execute format('alter table %I.%I enable row level security', schema_name, tbl.tablename);
  end loop;

  -- Remove all policies on the shop schema first so orphaned policies (removed from public earlier) are dropped
  for pol in
    select policyname, tablename
    from pg_policies
    where schemaname = schema_name
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, schema_name, pol.tablename);
  end loop;

  for pol in
    select * from pg_policies where schemaname = 'public'
  loop
    roles_list := coalesce(array_to_string(pol.roles, ', '), 'public');
    using_clause := case
      when pol.qual is null or pol.qual = '' then ''
      else format(' using (%s)', pol.qual)
    end;
    check_clause := case
      when pol.with_check is null or pol.with_check = '' then ''
      else format(' with check (%s)', pol.with_check)
    end;
    perm_clause := case when pol.permissive = 'PERMISSIVE' then ' as permissive' else ' as restrictive' end;

    execute format('drop policy if exists %I on %I.%I', pol.policyname, schema_name, pol.tablename);
    execute format(
      'create policy %I on %I.%I%s for %s to %s%s%s',
      pol.policyname,
      schema_name,
      pol.tablename,
      perm_clause,
      lower(pol.cmd),
      roles_list,
      using_clause,
      check_clause
    );
  end loop;
end;
$$;

create or replace function public.create_shop_schema(schema_name text)
returns void
language plpgsql
set search_path = public
as $$
declare
  fk record;
  target_schema text := schema_name;
begin
  execute format('create schema if not exists %I', target_schema);

  -- Base tables (clone public schema)
  execute format('create table if not exists %I.app_settings (like public.app_settings including all)', target_schema);
  execute format('create table if not exists %I.admin_allowed_ips (like public.admin_allowed_ips including all)', target_schema);
  execute format('create table if not exists %I.admin_shop_users (like public.admin_shop_users including all)', target_schema);
  execute format('create table if not exists %I.trusted_devices (like public.trusted_devices including all)', target_schema);
  execute format('create table if not exists %I.device_sessions (like public.device_sessions including all)', target_schema);
  execute format('create table if not exists %I.staff (like public.staff including all)', target_schema);
  execute format('create table if not exists %I.treatments (like public.treatments including all)', target_schema);
  execute format('create table if not exists %I.business_days (like public.business_days including all)', target_schema);
  execute format('create table if not exists %I.business_hours_overrides (like public.business_hours_overrides including all)', target_schema);
  execute format('create table if not exists %I.reservation_limit_overrides (like public.reservation_limit_overrides including all)', target_schema);
  execute format('create table if not exists %I.reservations (like public.reservations including all)', target_schema);
  execute format('create table if not exists %I.reservation_treatment_items (like public.reservation_treatment_items including all)', target_schema);
  execute format('create table if not exists %I.customer_sessions (like public.customer_sessions including all)', target_schema);
  execute format('create table if not exists %I.customer_action_counters (like public.customer_action_counters including all)', target_schema);
  execute format('create table if not exists %I.line_channels (like public.line_channels including all)', target_schema);
  execute format('create table if not exists %I.line_users (like public.line_users including all)', target_schema);
  execute format('alter table %I.line_users add column if not exists reservation_suspended boolean not null default false', target_schema);
  execute format('create table if not exists %I.line_message_templates (like public.line_message_templates including all)', target_schema);
  execute format('create table if not exists %I.admin_line_auth_links (like public.admin_line_auth_links including all)', target_schema);

  -- Staff ID (optional, links to staff table). Drop first so re-running create_shop_schema on an existing schema is idempotent.
  execute format('alter table %I.admin_allowed_ips drop constraint if exists admin_allowed_ips_staff_id_fkey', target_schema);
  execute format('alter table %I.admin_allowed_ips add constraint admin_allowed_ips_staff_id_fkey foreign key (staff_id) references %I.staff (id)', target_schema, target_schema);
  execute format('alter table %I.business_days drop constraint if exists business_days_staff_id_fkey', target_schema);
  execute format('alter table %I.business_days add constraint business_days_staff_id_fkey foreign key (staff_id) references %I.staff (id)', target_schema, target_schema);
  execute format('alter table %I.business_hours_overrides drop constraint if exists business_hours_overrides_staff_id_fkey', target_schema);
  execute format('alter table %I.business_hours_overrides add constraint business_hours_overrides_staff_id_fkey foreign key (staff_id) references %I.staff (id)', target_schema, target_schema);
  execute format('alter table %I.reservation_limit_overrides drop constraint if exists reservation_limit_overrides_staff_id_fkey', target_schema);
  execute format('alter table %I.reservation_limit_overrides add constraint reservation_limit_overrides_staff_id_fkey foreign key (staff_id) references %I.staff (id)', target_schema, target_schema);
  -- menu
  execute format('alter table %I.reservations drop constraint if exists reservations_treatment_id_fkey', target_schema);
  execute format('alter table %I.reservations add constraint reservations_treatment_id_fkey foreign key (treatment_id) references %I.treatments (id)', target_schema, target_schema);

  -- Seed data
  execute format(
    'insert into %I.app_settings (shop_id) values (''default'') on conflict (shop_id) do nothing',
    target_schema
  );
  execute format('insert into %I.staff (name, role) values (''店長'', ''manager'') on conflict do nothing', target_schema);

  -- Fix foreign keys to point to the target schema instead of public
  -- (LIKE ... INCLUDING ALL でコピーしたテーブルは FK が public を参照するため、同一スキーマ内を参照するよう付け直す)
  for fk in
    select c.conname,
           (c.conrelid::regclass)::text as table_name,
           pg_get_constraintdef(c.oid) as constraint_def
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where c.contype = 'f'
      and n.nspname = target_schema
  loop
    execute format('alter table %s drop constraint if exists %I', fk.table_name, fk.conname);
    execute format(
      'alter table %s add constraint %I %s',
      fk.table_name,
      fk.conname,
      replace(fk.constraint_def, 'public.', format('%I.', target_schema))
    );
  end loop;

  -- Functions (schema-scoped)
  execute format($fn$
    create or replace function %I.set_updated_at()
    returns trigger
    language plpgsql
    security definer
    set search_path = %I
    as $body$
    begin
      new.updated_at := now();
      return new;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format($fn$
    create or replace function %I.reservations_apply_treatment_snapshot()
    returns trigger
    language plpgsql
    security definer
    set search_path = %I
    as $body$
    declare
      t record;
      v_default_slot int;
      v_duration int;
    begin
      if new.treatment_id is null then
        raise exception 'treatment_id is required';
      end if;

      if new.start_at is null then
        raise exception 'start_at is required';
      end if;

      new.end_at := new.start_at;

      if coalesce(new.treatment_duration_minutes_snapshot, 0) > 0
         and coalesce(trim(new.treatment_name_snapshot), '') <> '' then
        return new;
      end if;

      select id, name, price_yen, quantity_unit, quantity_value, slot_duration_minutes, duration_minutes
        into strict t
      from treatments
      where id = new.treatment_id;

      select coalesce(s.default_slot_duration_minutes, 60)
        into v_default_slot
      from app_settings s
      where s.shop_id = coalesce(new.shop_id, 'default');

      v_duration := case coalesce(t.quantity_unit, 'minute')
        when 'minute' then coalesce(t.quantity_value, t.duration_minutes)
        when 'headcount' then v_default_slot
        when 'none' then v_default_slot
        else t.duration_minutes
      end;

      new.treatment_name_snapshot := t.name;
      new.treatment_duration_minutes_snapshot := v_duration;
      new.treatment_price_yen_snapshot := t.price_yen;
      new.treatment_quantity_snapshot := case coalesce(t.quantity_unit, 'minute')
        when 'minute' then coalesce(t.quantity_value, t.duration_minutes)::text || '分'
        when 'headcount' then
          case when t.quantity_value is not null then t.quantity_value::text || '人' else '' end
        else ''
      end;

      return new;
    exception
      when no_data_found then
        raise exception 'treatment_id not found: %%', new.treatment_id;
      when others then
        raise exception 'Error in reservations_apply_treatment_snapshot: %%', SQLERRM;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format($fn$
    create or replace function %I.reservations_generate_cancel_token()
    returns trigger
    language plpgsql
    security definer
    set search_path = %I
    as $body$
    begin
      if new.cancel_token is null or new.cancel_token = '' then
        new.cancel_token := gen_random_uuid()::text;
      end if;
      return new;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format($fn$
    create or replace function %I.mark_arrived_and_reset_counts(p_reservation_id uuid)
    returns void
    language plpgsql
    set search_path = %I
    as $body$
    declare
      v_line_user_id text;
    begin
      select line_user_id into v_line_user_id
      from reservations
      where id = p_reservation_id
        and deleted_at is null;

      if v_line_user_id is null then
        raise exception 'Reservation not found or already deleted';
      end if;

      update reservations
      set arrived_at = now()
      where id = p_reservation_id;

      delete from customer_action_counters
      where line_user_id = v_line_user_id;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format($fn$
    create or replace function %I.is_admin_ip_allowed(
      p_ip inet,
      p_device_fingerprint text
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = %I
    as $body$
    declare
      v_allowed_ip record;
      v_staff_role text;
    begin
      -- First: exact match (ip + device_fingerprint)
      select ip, device_fingerprint, staff_id
      into v_allowed_ip
      from admin_allowed_ips
      where ip = p_ip
        and device_fingerprint = p_device_fingerprint;

      -- Fallback: when staff_id is already linked, allow IP-only match
      if v_allowed_ip is null then
        select ip, device_fingerprint, staff_id
        into v_allowed_ip
        from admin_allowed_ips
        where ip = p_ip
          and staff_id is not null
        limit 1;
      end if;

      if v_allowed_ip is null then
        return jsonb_build_object('allowed', false, 'role', null);
      end if;

      if v_allowed_ip.staff_id is not null then
        select role into v_staff_role
        from staff
        where id = v_allowed_ip.staff_id
          and deleted_at is null;

        if v_staff_role is not null then
          return jsonb_build_object('allowed', true, 'role', v_staff_role);
        end if;
      end if;

      if not exists (
        select 1
        from admin_allowed_ips aip
        join staff s on s.id = aip.staff_id
        where s.role = 'manager'
          and s.deleted_at is null
          and aip.ip != p_ip
      ) then
        update admin_allowed_ips
        set staff_id = (select id from staff where role = 'manager' and deleted_at is null limit 1)
        where ip = p_ip
          and staff_id is null;

        return jsonb_build_object('allowed', true, 'role', 'manager');
      else
        return jsonb_build_object('allowed', false, 'role', null);
      end if;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format($fn$
    create or replace function %I.gate_add_allowed_ip(
      p_ip inet,
      p_device_fingerprint text,
      p_manager_name text
    )
    returns jsonb
    language plpgsql
    security definer
    set search_path = %I
    as $body$
    declare
      v_manager_name text;
    begin
      select name into v_manager_name
      from staff
      where role = 'manager'
        and deleted_at is null
      limit 1;

      if v_manager_name is null or v_manager_name != p_manager_name then
        return jsonb_build_object('success', false, 'error', '店長名が一致しません');
      end if;

      insert into admin_allowed_ips (ip, device_fingerprint)
      values (p_ip, p_device_fingerprint)
      on conflict (ip) do update
      set device_fingerprint = p_device_fingerprint,
          updated_at = now();

      return jsonb_build_object('success', true);
    end;
    $body$;
  $fn$, target_schema, target_schema);

  -- Triggers (schema-scoped)
  execute format('drop trigger if exists trg_app_settings_updated_at on %I.app_settings', target_schema);
  execute format('create trigger trg_app_settings_updated_at before update on %I.app_settings for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_admin_allowed_ips_updated_at on %I.admin_allowed_ips', target_schema);
  execute format('create trigger trg_admin_allowed_ips_updated_at before update on %I.admin_allowed_ips for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_admin_shop_users_updated_at on %I.admin_shop_users', target_schema);
  execute format('create trigger trg_admin_shop_users_updated_at before update on %I.admin_shop_users for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_trusted_devices_updated_at on %I.trusted_devices', target_schema);
  execute format('create trigger trg_trusted_devices_updated_at before update on %I.trusted_devices for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_staff_updated_at on %I.staff', target_schema);
  execute format('create trigger trg_staff_updated_at before update on %I.staff for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_treatments_updated_at on %I.treatments', target_schema);
  execute format('create trigger trg_treatments_updated_at before update on %I.treatments for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_business_days_updated_at on %I.business_days', target_schema);
  execute format('create trigger trg_business_days_updated_at before update on %I.business_days for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_business_hours_overrides_updated_at on %I.business_hours_overrides', target_schema);
  execute format('create trigger trg_business_hours_overrides_updated_at before update on %I.business_hours_overrides for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_reservation_limit_overrides_updated_at on %I.reservation_limit_overrides', target_schema);
  execute format('create trigger trg_reservation_limit_overrides_updated_at before update on %I.reservation_limit_overrides for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_reservations_updated_at on %I.reservations', target_schema);
  execute format('create trigger trg_reservations_updated_at before update on %I.reservations for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_reservations_apply_snapshot on %I.reservations', target_schema);
  execute format('drop trigger if exists trg_reservations_apply_snapshot_insert on %I.reservations', target_schema);
  execute format('drop trigger if exists trg_reservations_apply_snapshot_update on %I.reservations', target_schema);
  execute format('create trigger trg_reservations_apply_snapshot_insert before insert on %I.reservations for each row execute function %I.reservations_apply_treatment_snapshot()', target_schema, target_schema);
  execute format('create trigger trg_reservations_apply_snapshot_update before update of treatment_id, start_at on %I.reservations for each row execute function %I.reservations_apply_treatment_snapshot()', target_schema, target_schema);

  execute format('drop trigger if exists trg_reservations_generate_cancel_token on %I.reservations', target_schema);
  execute format('create trigger trg_reservations_generate_cancel_token before insert on %I.reservations for each row execute function %I.reservations_generate_cancel_token()', target_schema, target_schema);

  execute format('drop trigger if exists trg_line_channels_updated_at on %I.line_channels', target_schema);
  execute format('create trigger trg_line_channels_updated_at before update on %I.line_channels for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_line_users_updated_at on %I.line_users', target_schema);
  execute format('create trigger trg_line_users_updated_at before update on %I.line_users for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format($fn$
    create or replace function %I.delete_customer_action_counters_on_unfriend()
    returns trigger
    language plpgsql
    set search_path = %I
    as $body$
    begin
      if old.is_friend is true and new.is_friend is false then
        delete from customer_action_counters
        where line_user_id = new.line_user_id;
      end if;
      return new;
    end;
    $body$;
  $fn$, target_schema, target_schema);

  execute format('drop trigger if exists trg_line_users_unfriend_clear_counters on %I.line_users', target_schema);
  execute format(
    'create trigger trg_line_users_unfriend_clear_counters after update of is_friend on %I.line_users for each row execute function %I.delete_customer_action_counters_on_unfriend()',
    target_schema,
    target_schema
  );

  execute format('drop trigger if exists trg_customer_action_counters_updated_at on %I.customer_action_counters', target_schema);
  execute format('create trigger trg_customer_action_counters_updated_at before update on %I.customer_action_counters for each row execute function %I.set_updated_at()', target_schema, target_schema);

  execute format('drop trigger if exists trg_line_message_templates_updated_at on %I.line_message_templates', target_schema);
  execute format('create trigger trg_line_message_templates_updated_at before update on %I.line_message_templates for each row execute function %I.set_updated_at()', target_schema, target_schema);

  perform public.apply_customer_reservable_days_function(target_schema);

  -- Apply RLS policies
  perform public.apply_shop_rls_policies(target_schema);

  -- Grant permissions so anon, authenticated, service_role can access
  -- Required for Edge Functions (admin-db-proxy) and client apps
  execute format('grant usage on schema %I to anon, authenticated, service_role', target_schema);
  execute format('grant all on all tables in schema %I to anon, authenticated, service_role', target_schema);
  execute format('grant all on all routines in schema %I to anon, authenticated, service_role', target_schema);
  execute format('grant all on all sequences in schema %I to anon, authenticated, service_role', target_schema);
  execute format('alter default privileges in schema %I grant all on tables to anon, authenticated, service_role', target_schema);
  execute format('alter default privileges in schema %I grant all on routines to anon, authenticated, service_role', target_schema);
  execute format('alter default privileges in schema %I grant all on sequences to anon, authenticated, service_role', target_schema);

  execute format(
    'revoke execute on function %I.customer_reservable_days_in_range(date, date, integer, integer) from anon, authenticated',
    target_schema
  );
  execute format(
    'revoke execute on function %I.delete_customer_action_counters_on_unfriend() from public, anon, authenticated',
    target_schema
  );
  execute format(
    'revoke insert, update, delete on table %I.reservations from public, anon, authenticated',
    target_schema
  );
end;
$$;

-- 既存の line_users（public と店舗スキーマ）へ予約停止列を足す
do $$
declare
  s text;
begin
  for s in
    select n.nspname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'line_users'
      and c.relkind = 'r'
      and n.nspname not in ('pg_catalog', 'information_schema')
  loop
    execute format(
      'alter table %I.line_users add column if not exists reservation_suspended boolean not null default false',
      s
    );
  end loop;
end;
$$;

commit;
