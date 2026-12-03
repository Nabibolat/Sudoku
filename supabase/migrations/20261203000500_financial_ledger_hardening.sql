-- Preserve the exact allocation percentages on each quote and make the accounting journal immutable.

alter table public.store_quotes
  add column if not exists cashback_percent_snapshot numeric(5,2) not null default 50.00,
  add column if not exists referral_percent_snapshot numeric(5,2) not null default 10.00,
  add column if not exists expense_reserve_percent_snapshot numeric(5,2) not null default 10.00,
  add column if not exists target_profit_percent_snapshot numeric(5,2) not null default 30.00;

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
  -- Use the residual so each USD quote balances exactly to the gross estimate.
  v_profit := v_gross - v_cashback - v_referral_budget - v_expense;

  insert into public.store_quotes (
    player_telegram_id, product_number, stars_amount, reward_rate_usd_per_star,
    estimated_gross_usd, cashback_usd, referral_budget_usd, referral_commission_usd,
    unallocated_referral_usd, expense_reserve_usd, target_profit_usd,
    referrer_telegram_id, config_version, cashback_percent_snapshot,
    referral_percent_snapshot, expense_reserve_percent_snapshot, target_profit_percent_snapshot
  ) values (
    p_player_telegram_id, p_product_number, product_row.stars_price, cfg.reward_rate_usd_per_star,
    v_gross, v_cashback, v_referral_budget, v_referral_commission,
    v_unallocated_referral, v_expense, v_profit,
    v_referrer, cfg.config_version, cfg.cashback_percent,
    cfg.referral_percent, cfg.expense_reserve_percent, cfg.target_profit_percent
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
  q public.store_quotes%rowtype;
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

  if found then
    return true;
  end if;

  select * into q from public.store_quotes where id = p_quote_id;
  if found
     and q.status in ('invoiced', 'checkout_pending')
     and q.invoice_payload = p_invoice_payload then
    return true;
  end if;

  raise exception 'QUOTE_NOT_ACTIVE';
end;
$$;

create or replace function public.prevent_store_financial_ledger_mutation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'STORE_FINANCIAL_LEDGER_IS_APPEND_ONLY';
end;
$$;

drop trigger if exists store_financial_ledger_immutable on public.store_financial_ledger;
create trigger store_financial_ledger_immutable
before update or delete on public.store_financial_ledger
for each row execute function public.prevent_store_financial_ledger_mutation();

revoke all on function public.store_create_quote(bigint, smallint) from public, anon, authenticated;
revoke all on function public.store_mark_invoice_issued(uuid, text) from public, anon, authenticated;
revoke all on function public.prevent_store_financial_ledger_mutation() from public, anon, authenticated;
grant execute on function public.store_create_quote(bigint, smallint) to service_role;
grant execute on function public.store_mark_invoice_issued(uuid, text) to service_role;
grant execute on function public.prevent_store_financial_ledger_mutation() to service_role;
