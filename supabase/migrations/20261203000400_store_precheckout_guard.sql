-- Harden Telegram invoice handling: pre-checkout reservation and duplicate-payment recovery.
-- Telegram invoice links can be reusable. Only one pre-checkout attempt per quote may be approved at a time.
-- If an extra successful charge nevertheless arrives, record it for Stars refund instead of losing the webhook.

alter table public.store_quotes
  drop constraint if exists store_quotes_status_check;
alter table public.store_quotes
  add constraint store_quotes_status_check
  check (status in ('pending', 'invoiced', 'checkout_pending', 'paid', 'expired', 'cancelled'));
alter table public.store_quotes
  add column if not exists pre_checkout_query_id text,
  add column if not exists pre_checkout_at timestamptz;

alter table public.telegram_payment_events
  drop constraint if exists telegram_payment_events_event_type_check;
alter table public.telegram_payment_events
  add constraint telegram_payment_events_event_type_check
  check (event_type in ('pre_checkout_query', 'successful_payment', 'refunded_payment', 'dispute'));

create table public.store_precheckout_attempts (
  query_id text primary key,
  quote_id uuid not null references public.store_quotes(id) on delete restrict,
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  status text not null default 'approved'
    check (status in ('approved', 'expired', 'paid', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index store_precheckout_one_approved_per_quote
  on public.store_precheckout_attempts(quote_id)
  where status = 'approved';

create table public.store_payment_exceptions (
  id uuid primary key default gen_random_uuid(),
  update_id bigint not null unique,
  quote_id uuid references public.store_quotes(id) on delete restrict,
  player_telegram_id bigint not null references public.player_profiles(telegram_id) on delete restrict,
  telegram_payment_charge_id text not null unique,
  currency text not null check (currency = 'XTR'),
  total_amount integer not null check (total_amount > 0),
  status text not null default 'refund_required'
    check (status in ('refund_required', 'refund_requested', 'refunded', 'refund_failed')),
  error_detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.store_precheckout_attempts enable row level security;
revoke all on table public.store_precheckout_attempts from anon, authenticated;
grant all on table public.store_precheckout_attempts to service_role;

alter table public.store_payment_exceptions enable row level security;
revoke all on table public.store_payment_exceptions from anon, authenticated;
grant all on table public.store_payment_exceptions to service_role;

create or replace function public.store_accept_precheckout(
  p_query_id text,
  p_player_telegram_id bigint,
  p_quote_id uuid,
  p_invoice_payload text,
  p_currency text,
  p_total_amount integer
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  q public.store_quotes%rowtype;
  existing_attempt public.store_precheckout_attempts%rowtype;
begin
  if p_query_id is null or length(p_query_id) < 1 or length(p_query_id) > 128 then
    return jsonb_build_object('ok', false, 'error', 'INVALID_QUERY_ID');
  end if;
  if p_currency <> 'XTR' or p_total_amount is null or p_total_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'INVALID_CURRENCY_OR_AMOUNT');
  end if;

  select * into q
  from public.store_quotes
  where id = p_quote_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'QUOTE_NOT_FOUND');
  end if;
  if q.player_telegram_id <> p_player_telegram_id
     or q.invoice_payload is distinct from p_invoice_payload
     or q.stars_amount <> p_total_amount then
    return jsonb_build_object('ok', false, 'error', 'QUOTE_VALIDATION_FAILED');
  end if;

  select * into existing_attempt
  from public.store_precheckout_attempts
  where query_id = p_query_id;

  if found then
    return jsonb_build_object(
      'ok', existing_attempt.status = 'approved',
      'duplicate_query', true,
      'error', case when existing_attempt.status = 'approved' then null else 'QUERY_ALREADY_CLOSED' end
    );
  end if;

  if q.status = 'checkout_pending'
     and q.pre_checkout_at < now() - interval '2 minutes' then
    update public.store_precheckout_attempts
    set status = 'expired', updated_at = now()
    where query_id = q.pre_checkout_query_id and status = 'approved';

    update public.store_quotes
    set status = 'invoiced', pre_checkout_query_id = null, pre_checkout_at = null
    where id = q.id;

    q.status := 'invoiced';
  end if;

  if q.status <> 'invoiced' or q.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'QUOTE_NOT_PAYABLE');
  end if;

  insert into public.store_precheckout_attempts (
    query_id, quote_id, player_telegram_id, status
  ) values (p_query_id, q.id, p_player_telegram_id, 'approved');

  update public.store_quotes
  set status = 'checkout_pending',
      pre_checkout_query_id = p_query_id,
      pre_checkout_at = now()
  where id = q.id;

  return jsonb_build_object('ok', true, 'quote_id', q.id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'CHECKOUT_ALREADY_IN_PROGRESS');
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

  if exists (
    select 1 from public.store_purchases
    where telegram_payment_charge_id = p_telegram_payment_charge_id
  ) then
    update public.telegram_payment_events
    set processing_status = 'processed', processed_at = now()
    where update_id = p_update_id;
    return jsonb_build_object('ok', true, 'duplicate_charge', true);
  end if;

  if exists (
    select 1 from public.store_payment_exceptions
    where telegram_payment_charge_id = p_telegram_payment_charge_id
  ) then
    update public.telegram_payment_events
    set processing_status = 'processed', processed_at = now()
    where update_id = p_update_id;
    return jsonb_build_object('ok', true, 'duplicate_exception', true, 'refund_required', true);
  end if;

  select * into q
  from public.store_quotes
  where id = p_quote_id
  for update;

  if not found then raise exception 'QUOTE_NOT_FOUND'; end if;
  if q.player_telegram_id <> p_player_telegram_id then raise exception 'QUOTE_PLAYER_MISMATCH'; end if;
  if q.invoice_payload is distinct from p_invoice_payload then raise exception 'INVOICE_PAYLOAD_MISMATCH'; end if;
  if q.stars_amount <> p_total_amount then raise exception 'PAYMENT_AMOUNT_MISMATCH'; end if;

  -- A reusable invoice may produce another successful charge after the first one.
  -- Never grant a second permanent item for the same quote; record the extra charge for Stars refund.
  if q.status <> 'checkout_pending' then
    insert into public.store_payment_exceptions (
      update_id, quote_id, player_telegram_id, telegram_payment_charge_id,
      currency, total_amount, status, error_detail
    ) values (
      p_update_id, q.id, p_player_telegram_id, p_telegram_payment_charge_id,
      p_currency, p_total_amount, 'refund_required',
      case when q.status = 'paid' then 'Invoice was already paid' else 'Payment arrived without an active pre-checkout reservation' end
    );

    update public.telegram_payment_events
    set processing_status = 'processed', processed_at = now()
    where update_id = p_update_id;

    return jsonb_build_object('ok', true, 'refund_required', true, 'reason', 'QUOTE_NOT_AVAILABLE');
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
  update public.store_precheckout_attempts
  set status = 'paid', updated_at = now()
  where query_id = q.pre_checkout_query_id and status = 'approved';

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

create or replace function public.store_mark_payment_exception_refund(
  p_telegram_payment_charge_id text,
  p_refund_succeeded boolean,
  p_error_detail text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.store_payment_exceptions
  set status = case when p_refund_succeeded then 'refunded' else 'refund_failed' end,
      error_detail = case when p_refund_succeeded then null else left(p_error_detail, 500) end,
      updated_at = now()
  where telegram_payment_charge_id = p_telegram_payment_charge_id
    and status in ('refund_required', 'refund_requested', 'refund_failed');

  return found;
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

  if not found then
    update public.store_payment_exceptions
    set status = 'refunded', updated_at = now(), error_detail = null
    where telegram_payment_charge_id = p_telegram_payment_charge_id;

    if found then
      update public.telegram_payment_events
      set processing_status = 'processed', processed_at = now()
      where update_id = p_update_id;
      return jsonb_build_object('ok', true, 'duplicate_charge_refunded', true);
    end if;

    raise exception 'PURCHASE_NOT_FOUND';
  end if;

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

revoke all on function public.store_accept_precheckout(text, bigint, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.store_mark_payment_exception_refund(text, boolean, text) from public, anon, authenticated;
grant execute on function public.store_accept_precheckout(text, bigint, uuid, text, text, integer) to service_role;
grant execute on function public.store_mark_payment_exception_refund(text, boolean, text) to service_role;
