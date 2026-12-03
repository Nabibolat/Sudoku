-- Sudoku store: payment, entitlement and accounting foundation.
-- Sales and crypto payouts remain disabled until Telegram/Fragment/legal review.

create table public.store_products (
  product_number smallint primary key check (product_number between 1 and 9),
  stars_price integer not null check (stars_price = product_number * 100),
  is_permanent boolean not null default true,
  applies_to text not null default 'any' check (applies_to = 'any'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.store_products (product_number, stars_price)
select n, n * 100 from generate_series(1, 9) as n
on conflict (product_number) do update
set stars_price = excluded.stars_price,
    is_permanent = true,
    applies_to = 'any';

create table public.store_financial_settings (
  id boolean primary key default true check (id),
  reward_rate_usd_per_star numeric(12,8),
  cashback_percent numeric(5,2) not null default 50.00 check (cashback_percent between 0 and 100),
  referral_percent numeric(5,2) not null default 10.00 check (referral_percent between 0 and 100),
  expense_reserve_percent numeric(5,2) not null default 10.00 check (expense_reserve_percent between 0 and 100),
  target_profit_percent numeric(5,2) not null default 30.00 check (target_profit_percent between 0 and 100),
  sales_enabled boolean not null default false,
  crypto_payouts_enabled boolean not null default false,
  config_version integer not null default 1 check (config_version > 0),
  updated_at timestamptz not null default now(),
  constraint store_financial_percentages_total
    check (cashback_percent + referral_percent + expense_reserve_percent + target_profit_percent = 100.00),
  constraint store_reward_rate_positive
    check (reward_rate_usd_per_star is null or reward_rate_usd_per_star > 0)
);

insert into public.store_financial_settings (id)
values (true)
on conflict (id) do nothing;

create table public.store_referrals (
  invited_telegram_id bigint primary key references public.player_profiles(telegram_id) on delete restrict,
  referrer_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  referral_code text not null,
  created_at timestamptz not null default now(),
  constraint store_referrals_no_self check (invited_telegram_id <> referrer_telegram_id)
);
create index store_referrals_referrer_idx
  on public.store_referrals(referrer_telegram_id, created_at desc);

create table public.store_quotes (
  id uuid primary key default gen_random_uuid(),
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  product_number smallint not null references public.store_products(product_number),
  stars_amount integer not null check (stars_amount > 0),
  reward_rate_usd_per_star numeric(12,8) not null check (reward_rate_usd_per_star > 0),
  estimated_gross_usd numeric(20,8) not null check (estimated_gross_usd > 0),
  cashback_usd numeric(20,8) not null check (cashback_usd >= 0),
  referral_budget_usd numeric(20,8) not null check (referral_budget_usd >= 0),
  referral_commission_usd numeric(20,8) not null check (referral_commission_usd >= 0),
  unallocated_referral_usd numeric(20,8) not null check (unallocated_referral_usd >= 0),
  expense_reserve_usd numeric(20,8) not null check (expense_reserve_usd >= 0),
  target_profit_usd numeric(20,8) not null check (target_profit_usd >= 0),
  referrer_telegram_id bigint references public.player_profiles(telegram_id) on delete restrict,
  config_version integer not null,
  invoice_payload text unique,
  status text not null default 'pending'
    check (status in ('pending', 'invoiced', 'paid', 'expired', 'cancelled')),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index store_quotes_player_created_idx
  on public.store_quotes(player_telegram_id, created_at desc);

create table public.store_purchases (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null unique references public.store_quotes(id) on delete restrict,
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  product_number smallint not null references public.store_products(product_number),
  stars_amount integer not null check (stars_amount > 0),
  currency text not null check (currency = 'XTR'),
  total_amount integer not null check (total_amount > 0),
  telegram_payment_charge_id text not null unique,
  provider_payment_charge_id text,
  status text not null default 'paid'
    check (status in ('paid', 'refunded', 'disputed')),
  paid_at timestamptz not null default now(),
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);
create index store_purchases_player_created_idx
  on public.store_purchases(player_telegram_id, created_at desc);

create table public.gold_unlocks (
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  product_number smallint not null references public.store_products(product_number),
  purchase_id uuid not null unique references public.store_purchases(id) on delete restrict,
  is_permanent boolean not null default true check (is_permanent),
  applies_to text not null default 'any' check (applies_to = 'any'),
  unlocked_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (player_telegram_id, product_number)
);

create table public.cashback_ledger (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null unique references public.store_purchases(id) on delete restrict,
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  amount_usd numeric(20,8) not null check (amount_usd >= 0),
  status text not null default 'accrued'
    check (status in ('accrued', 'held', 'paid', 'reversed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table public.referral_ledger (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null unique references public.store_purchases(id) on delete restrict,
  referrer_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  referred_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  amount_usd numeric(20,8) not null check (amount_usd >= 0),
  status text not null default 'accrued'
    check (status in ('accrued', 'held', 'paid', 'reversed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint referral_ledger_no_self check (referrer_telegram_id <> referred_telegram_id)
);

create table public.store_financial_ledger (
  id uuid primary key default gen_random_uuid(),
  asset_code text not null check (asset_code in ('XTR', 'USD', 'TON', 'USDT')),
  account_code text not null,
  direction text not null check (direction in ('debit', 'credit')),
  amount numeric(24,8) not null check (amount > 0),
  source_type text not null,
  source_id text not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index store_financial_ledger_source_idx
  on public.store_financial_ledger(source_type, source_id, created_at);

create table public.telegram_payment_events (
  update_id bigint primary key,
  event_type text not null check (event_type in ('successful_payment', 'refunded_payment', 'dispute')),
  player_telegram_id bigint references public.player_profiles(telegram_id) on delete restrict,
  telegram_payment_charge_id text,
  invoice_payload text,
  currency text,
  total_amount integer,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  error_code text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table public.ton_wallets (
  player_telegram_id bigint primary key references public.player_profiles(telegram_id) on delete restrict,
  wallet_address text not null,
  network text not null default 'ton' check (network = 'ton'),
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'revoked')),
  proof_nonce text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.crypto_payouts (
  id uuid primary key default gen_random_uuid(),
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  source_type text not null check (source_type in ('cashback', 'referral')),
  source_id uuid not null,
  asset_code text not null default 'USDT' check (asset_code in ('USDT', 'TON')),
  network text not null default 'ton' check (network = 'ton'),
  amount_usd numeric(20,8) not null check (amount_usd > 0),
  token_amount numeric(28,9),
  destination_address text not null,
  status text not null default 'blocked'
    check (status in ('blocked', 'queued', 'submitted', 'confirmed', 'failed', 'cancelled')),
  tx_hash text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  confirmed_at timestamptz
);
create index crypto_payouts_player_idx
  on public.crypto_payouts(player_telegram_id, created_at desc);

create table public.fragment_reward_batches (
  id uuid primary key default gen_random_uuid(),
  period_start timestamptz not null,
  period_end timestamptz not null,
  stars_earned bigint not null default 0 check (stars_earned >= 0),
  estimated_reward_usd numeric(20,8),
  actual_reward_usd numeric(20,8),
  ton_received numeric(28,9),
  ton_wallet_address text,
  fragment_reference text,
  transaction_hash text unique,
  status text not null default 'expected'
    check (status in ('expected', 'available', 'claimed', 'reconciled', 'restricted')),
  claimed_at timestamptz,
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fragment_reward_period_valid check (period_end > period_start)
);

-- All store/finance tables are backend-only. RLS is defense in depth;
-- no anon/authenticated grants are provided.
do $$
declare
  t text;
begin
  foreach t in array array[
    'store_products',
    'store_financial_settings',
    'store_referrals',
    'store_quotes',
    'store_purchases',
    'gold_unlocks',
    'cashback_ledger',
    'referral_ledger',
    'store_financial_ledger',
    'telegram_payment_events',
    'ton_wallets',
    'crypto_payouts',
    'fragment_reward_batches'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

grant usage on schema public to service_role;

create or replace function public.store_create_quote(p_player_telegram_id bigint, p_product_number smallint)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cfg public.store_financial_settings%rowtype;
  product_row public.store_products%rowtype;
  v_referrer bigint;
  v_gross numeric(20,8);
  v_cashback numeric(20,8);
  v_referral_budget numeric(20,8);
  v_referral_commission numeric(20,8);
  v_unallocated_referral numeric(20,8);
  v_expense numeric(20,8);
  v_profit numeric(20,8);
  v_quote public.store_quotes%rowtype;
begin
  if not exists (
    select 1 from public.player_profiles p
    where p.telegram_id = p_player_telegram_id
  ) then
    raise exception 'PLAYER_NOT_FOUND';
  end if;

  select * into product_row
  from public.store_products
  where product_number = p_product_number and active = true;

  if not found then
    raise exception 'PRODUCT_NOT_AVAILABLE';
  end if;

  if exists (
    select 1 from public.gold_unlocks u
    where u.player_telegram_id = p_player_telegram_id
      and u.product_number = p_product_number
      and u.revoked_at is null
  ) then
    raise exception 'PRODUCT_ALREADY_OWNED';
  end if;

  perform pg_advisory_xact_lock(p_player_telegram_id, p_product_number::integer);

  update public.store_quotes
  set status = 'expired'
  where player_telegram_id = p_player_telegram_id
    and product_number = p_product_number
    and status = 'pending'
    and expires_at <= now();

  if exists (
    select 1 from public.store_quotes
    where player_telegram_id = p_player_telegram_id
      and product_number = p_product_number
      and status = 'invoiced'
  ) then
    raise exception 'INVOICE_ALREADY_ACTIVE';
  end if;

  select * into cfg
  from public.store_financial_settings
  where id = true;

  if cfg.reward_rate_usd_per_star is null then
    raise exception 'REWARD_RATE_NOT_CONFIGURED';
  end if;

  select r.referrer_telegram_id into v_referrer
  from public.store_referrals r
  where r.invited_telegram_id = p_player_telegram_id;

  v_gross := round(product_row.stars_price * cfg.reward_rate_usd_per_star, 8);
  v_cashback := round(v_gross * cfg.cashback_percent / 100, 8);
  v_referral_budget := round(v_gross * cfg.referral_percent / 100, 8);
  v_referral_commission := case when v_referrer is null then 0 else v_referral_budget end;
  v_unallocated_referral := v_referral_budget - v_referral_commission;
  v_expense := round(v_gross * cfg.expense_reserve_percent / 100, 8);
  v_profit := round(v_gross * cfg.target_profit_percent / 100, 8);

  insert into public.store_quotes (
    player_telegram_id, product_number, stars_amount, reward_rate_usd_per_star,
    estimated_gross_usd, cashback_usd, referral_budget_usd, referral_commission_usd,
    unallocated_referral_usd, expense_reserve_usd, target_profit_usd,
    referrer_telegram_id, config_version
  ) values (
    p_player_telegram_id, p_product_number, product_row.stars_price, cfg.reward_rate_usd_per_star,
    v_gross, v_cashback, v_referral_budget, v_referral_commission,
    v_unallocated_referral, v_expense, v_profit,
    v_referrer, cfg.config_version
  )
  returning * into v_quote;

  return jsonb_build_object(
    'quote_id', v_quote.id,
    'product_number', v_quote.product_number,
    'stars_amount', v_quote.stars_amount,
    'currency', 'XTR',
    'estimated_gross_usd', v_quote.estimated_gross_usd,
    'cashback_usd', v_quote.cashback_usd,
    'referral_commission_usd', v_quote.referral_commission_usd,
    'expires_at', v_quote.expires_at,
    'status', v_quote.status,
    'sales_enabled', cfg.sales_enabled
  );
end;
$$;

create or replace function public.store_mark_invoice_issued(
  p_quote_id uuid,
  p_invoice_payload text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cfg public.store_financial_settings%rowtype;
begin
  select * into cfg from public.store_financial_settings where id = true;
  if not cfg.sales_enabled then
    raise exception 'STORE_SALES_DISABLED';
  end if;
  if p_invoice_payload is null or length(p_invoice_payload) < 8 or length(p_invoice_payload) > 128 then
    raise exception 'INVALID_INVOICE_PAYLOAD';
  end if;

  update public.store_quotes
  set status = 'invoiced', invoice_payload = p_invoice_payload
  where id = p_quote_id
    and status = 'pending'
    and expires_at > now();

  if not found then
    raise exception 'QUOTE_NOT_ACTIVE';
  end if;
  return true;
end;
$$;

create or replace function public.store_confirm_successful_payment(
  p_update_id bigint,
  p_player_telegram_id bigint,
  p_quote_id uuid,
  p_invoice_payload text,
  p_currency text,
  p_total_amount integer,
  p_telegram_payment_charge_id text,
  p_provider_payment_charge_id text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  q public.store_quotes%rowtype;
  v_purchase public.store_purchases%rowtype;
  v_event_inserted integer;
begin
  if p_update_id is null or p_update_id < 0 then raise exception 'INVALID_UPDATE_ID'; end if;
  if p_currency <> 'XTR' then raise exception 'INVALID_PAYMENT_CURRENCY'; end if;
  if p_total_amount is null or p_total_amount <= 0 then raise exception 'INVALID_PAYMENT_AMOUNT'; end if;
  if p_telegram_payment_charge_id is null or length(p_telegram_payment_charge_id) < 4 then
    raise exception 'INVALID_TELEGRAM_CHARGE_ID';
  end if;

  insert into public.telegram_payment_events (
    update_id, event_type, player_telegram_id, telegram_payment_charge_id,
    invoice_payload, currency, total_amount, processing_status
  ) values (
    p_update_id, 'successful_payment', p_player_telegram_id,
    p_telegram_payment_charge_id, p_invoice_payload, p_currency, p_total_amount, 'received'
  ) on conflict (update_id) do nothing;

  get diagnostics v_event_inserted = row_count;
  if v_event_inserted = 0 then
    return jsonb_build_object('ok', true, 'duplicate_event', true);
  end if;

  select * into q
  from public.store_quotes
  where id = p_quote_id
  for update;

  if not found then raise exception 'QUOTE_NOT_FOUND'; end if;
  if q.player_telegram_id <> p_player_telegram_id then raise exception 'QUOTE_PLAYER_MISMATCH'; end if;
  if q.status <> 'invoiced' then raise exception 'QUOTE_NOT_INVOICED'; end if;
  if q.invoice_payload is distinct from p_invoice_payload then raise exception 'INVOICE_PAYLOAD_MISMATCH'; end if;
  if q.stars_amount <> p_total_amount then raise exception 'PAYMENT_AMOUNT_MISMATCH'; end if;
  if exists (
    select 1 from public.store_purchases
    where telegram_payment_charge_id = p_telegram_payment_charge_id
  ) then
    raise exception 'CHARGE_ALREADY_PROCESSED';
  end if;

  insert into public.store_purchases (
    quote_id, player_telegram_id, product_number, stars_amount, currency,
    total_amount, telegram_payment_charge_id, provider_payment_charge_id, status
  ) values (
    q.id, q.player_telegram_id, q.product_number, q.stars_amount, p_currency,
    p_total_amount, p_telegram_payment_charge_id, p_provider_payment_charge_id, 'paid'
  )
  returning * into v_purchase;

  insert into public.gold_unlocks (
    player_telegram_id, product_number, purchase_id, is_permanent, applies_to
  ) values (
    q.player_telegram_id, q.product_number, v_purchase.id, true, 'any'
  )
  on conflict (player_telegram_id, product_number) do update
  set purchase_id = excluded.purchase_id,
      unlocked_at = now(),
      revoked_at = null
  where public.gold_unlocks.revoked_at is not null;

  if not found then
    raise exception 'PRODUCT_ALREADY_OWNED';
  end if;

  insert into public.cashback_ledger (purchase_id, player_telegram_id, amount_usd, status)
  values (v_purchase.id, q.player_telegram_id, q.cashback_usd, 'accrued');

  if q.referrer_telegram_id is not null and q.referral_commission_usd > 0 then
    insert into public.referral_ledger (
      purchase_id, referrer_telegram_id, referred_telegram_id, amount_usd, status
    ) values (
      v_purchase.id, q.referrer_telegram_id, q.player_telegram_id, q.referral_commission_usd, 'accrued'
    );
  end if;

  -- USD estimate is a management accrual, not a claim that Fragment has paid it.
  insert into public.store_financial_ledger (
    asset_code, account_code, direction, amount, source_type, source_id, idempotency_key
  ) values
    ('USD', 'fragment_reward_receivable_estimate', 'debit', q.estimated_gross_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':gross'),
    ('USD', 'player_cashback_payable', 'credit', q.cashback_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':cashback'),
    ('USD', 'referral_commission_payable', 'credit', q.referral_commission_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':referral'),
    ('USD', 'operating_expense_reserve', 'credit', q.expense_reserve_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':expenses'),
    ('USD', 'target_profit_allocation', 'credit', q.target_profit_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':profit'),
    ('USD', 'unallocated_referral_reserve', 'credit', q.unallocated_referral_usd, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':unallocated_referral'),
    ('XTR', 'telegram_stars_clearing', 'debit', q.stars_amount, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':stars_debit'),
    ('XTR', 'digital_goods_sales_stars', 'credit', q.stars_amount, 'purchase', v_purchase.id::text, 'purchase:' || v_purchase.id || ':stars_credit');

  update public.store_quotes set status = 'paid', paid_at = now() where id = q.id;
  update public.telegram_payment_events
  set processing_status = 'processed', processed_at = now()
  where update_id = p_update_id;

  return jsonb_build_object(
    'ok', true,
    'purchase_id', v_purchase.id,
    'gold_number', q.product_number,
    'cashback_status', 'accrued',
    'crypto_payouts_enabled', false
  );
end;
$$;

create or replace function public.store_record_refund(
  p_update_id bigint,
  p_telegram_payment_charge_id text,
  p_reason text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  p public.store_purchases%rowtype;
  v_event_inserted integer;
begin
  insert into public.telegram_payment_events (
    update_id, event_type, telegram_payment_charge_id, processing_status, error_code
  ) values (
    p_update_id, 'refunded_payment', p_telegram_payment_charge_id, 'received', left(p_reason, 200)
  ) on conflict (update_id) do nothing;

  get diagnostics v_event_inserted = row_count;
  if v_event_inserted = 0 then
    return jsonb_build_object('ok', true, 'duplicate_event', true);
  end if;

  select * into p
  from public.store_purchases
  where telegram_payment_charge_id = p_telegram_payment_charge_id
  for update;

  if not found then raise exception 'PURCHASE_NOT_FOUND'; end if;
  if p.status = 'refunded' then
    update public.telegram_payment_events
    set processing_status = 'processed', processed_at = now()
    where update_id = p_update_id;
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;

  update public.store_purchases
  set status = 'refunded', refunded_at = now()
  where id = p.id;

  update public.gold_unlocks
  set revoked_at = now()
  where purchase_id = p.id and revoked_at is null;

  update public.cashback_ledger
  set status = 'reversed'
  where purchase_id = p.id and status in ('accrued', 'held');

  update public.referral_ledger
  set status = 'reversed'
  where purchase_id = p.id and status in ('accrued', 'held');

  insert into public.store_financial_ledger (
    asset_code, account_code, direction, amount, source_type, source_id, idempotency_key
  )
  select
    l.asset_code,
    l.account_code,
    case when l.direction = 'debit' then 'credit' else 'debit' end,
    l.amount,
    'refund',
    p.id::text,
    'refund:' || p_update_id || ':' || l.id
  from public.store_financial_ledger l
  where l.source_type = 'purchase' and l.source_id = p.id::text
  on conflict (idempotency_key) do nothing;

  update public.telegram_payment_events
  set processing_status = 'processed', processed_at = now()
  where update_id = p_update_id;

  return jsonb_build_object(
    'ok', true,
    'purchase_id', p.id,
    'entitlement_revoked', true,
    'crypto_recovery_required', exists (
      select 1
      from public.crypto_payouts cp
      left join public.cashback_ledger cb
        on cp.source_type = 'cashback' and cp.source_id = cb.id
      left join public.referral_ledger rl
        on cp.source_type = 'referral' and cp.source_id = rl.id
      where (cb.purchase_id = p.id or rl.purchase_id = p.id)
        and cp.status in ('submitted', 'confirmed')
    )
  );
end;
$$;

revoke all on function public.store_create_quote(bigint, smallint) from public, anon, authenticated;
revoke all on function public.store_mark_invoice_issued(uuid, text) from public, anon, authenticated;
revoke all on function public.store_confirm_successful_payment(bigint, bigint, uuid, text, text, integer, text, text) from public, anon, authenticated;
revoke all on function public.store_record_refund(bigint, text, text) from public, anon, authenticated;

grant execute on function public.store_create_quote(bigint, smallint) to service_role;
grant execute on function public.store_mark_invoice_issued(uuid, text) to service_role;
grant execute on function public.store_confirm_successful_payment(bigint, bigint, uuid, text, text, integer, text, text) to service_role;
grant execute on function public.store_record_refund(bigint, text, text) to service_role;
