# Sudoku Store: payment and financial architecture

## Approved product and commercial rules

- Gold digits 1–9 cost 100, 200, ... 900 Telegram Stars.
- Each digit is a permanent entitlement and applies to any matching digit in any game.
- Revenue allocation is calculated from the configured developer reward estimate, never from the retail price paid by the player for Stars:
  - 50% player cashback.
  - 10% referral commission, only when a valid referrer is attached.
  - 10% operating/fee/risk reserve.
  - 30% target Sudoku profit.
- If there is no referrer, the 10% referral allocation remains in an unallocated referral reserve; it is not silently added to profit.
- Sales are disabled until the Telegram payment/webhook path is implemented and tested.
- Crypto payouts are disabled until Fragment, legal, tax, wallet and fraud reviews are complete.

## Important feature flags

The singleton row in `public.store_financial_settings` currently has:

- `sales_enabled = false`
- `crypto_payouts_enabled = false`
- `reward_rate_usd_per_star = NULL`

The reward rate must be configured from the actual current developer reward terms / Fragment result after verification. Do not assume a fixed USD value per Star.

## Data model

- `store_products`: canonical 1–9 catalogue and Stars prices.
- `store_financial_settings`: percentages, verified reward-rate input and disabled-by-default switches.
- `store_referrals`: one immutable referrer attribution per invited Telegram account.
- `store_quotes`: server-calculated quote snapshot; the rate and percentages are copied into the quote so later config changes do not alter an existing offer.
- `store_precheckout_attempts`: one approved pre-checkout reservation per quote.
- `store_purchases`: paid transaction, including Telegram charge identifiers.
- `gold_unlocks`: permanent any-game entitlement, revocable only when the related payment is refunded.
- `cashback_ledger` and `referral_ledger`: accrued liabilities, not proof that crypto has been paid.
- `store_financial_ledger`: append-only, idempotent accounting entries in XTR/USD/TON/USDT.
- `telegram_payment_events`: Telegram update/event processing audit.
- `store_payment_exceptions`: successful extra charges that need a Stars refund.
- `ton_wallets`: wallet association and later TON Connect proof status.
- `crypto_payouts`: payout intent/history; no sender or payout worker is enabled.
- `fragment_reward_batches`: manual reconciliation of Stars earned and actual Fragment proceeds.

All store/finance tables have RLS enabled. Direct grants are revoked from `anon` and `authenticated`; only backend `service_role` receives table access. Financial RPC functions are `SECURITY INVOKER` and executable only by `service_role`. Never place a service-role key or bot token in the Mini App.

## Required Telegram payment lifecycle

1. The Mini App asks the backend for a quote. The server verifies the Telegram WebApp `initData`, derives the Telegram user ID, checks ownership and creates a short-lived quote.
2. The backend creates an invoice in Telegram Stars (`XTR`) using the exact server-stored Stars amount and the quote UUID as an opaque invoice payload.
3. Telegram sends `pre_checkout_query`. The webhook must verify Telegram's webhook secret header and call `store_accept_precheckout`. Only an approved, correctly priced, unexpired quote is accepted. Telegram requires an answer within 10 seconds.
4. Only after Telegram sends `successful_payment` may the server call `store_confirm_successful_payment`. The database checks XTR, user, payload, amount, quote state and unique Telegram charge ID, then records the purchase, entitlement, cashback/referral accrual and accounting entries in one transaction.
5. The webhook must be idempotent by Telegram `update_id` and charge ID. Never trust a client-side "payment succeeded" callback.
6. On a Stars refund, call `store_record_refund`, revoke the permanent entitlement and reverse accruals. Any already-sent crypto is an exposure requiring manual recovery review.
7. Telegram invoice links can be reusable. A second successful charge for an already-used quote is recorded in `store_payment_exceptions` and must be refunded using Telegram's Stars refund method. Do not simply drop or reject that webhook after money has been charged.

Telegram's official instructions: https://core.telegram.org/bots/payments-stars

## Fragment and crypto limitations

- Selling the in-game digital item inside Telegram must use Telegram Stars (XTR); USDT/TON is not an alternate checkout currency.
- The Bot API requires pre-checkout validation, a successful-payment update before delivery, and retention of `telegram_payment_charge_id` for potential refunds.
- Telegram's reward/withdrawal process is separate from the purchase webhook. Fragment withdrawal is not an atomic or guaranteed real-time Stars-to-USDT conversion. Record actual proceeds and transaction hashes in `fragment_reward_batches`.
- Do not automatically promise an exact cashback amount until the developer reward rate has been checked and a quote is created from that rate. Once the quote is shown and paid, its displayed cashback is fixed in the quote snapshot.
- TON receipt and USDT conversion are separate operations with exchange-rate, liquidity, network-fee and custody risk.
- No crypto payout worker, wallet signing key, payout RPC or automatic Fragment integration is part of this phase.

## Operational and legal gates before launch

- Review Telegram Bot Platform Developer Terms and the exact crypto cashback/reward arrangement with qualified counsel for the operator's and users' jurisdictions.
- Confirm Apple/Google store policy treatment, consumer disclosures, tax/accounting treatment, sanctions/AML/KYC requirements and whether the operator may provide crypto rewards.
- Provide accessible Terms, `/paysupport`, purchase history, refund/dispute handling and customer support before live sales.
- Test Telegram's dedicated test environment, duplicate updates, repeated invoice links, pre-checkout timeout, successful payment, refund, webhook retry and DB failure scenarios.
- Maintain a liquid reserve large enough for all immediate cashback/referral commitments plus dispute and fee buffers. The 10% expense allocation is a target budget, not a guarantee that actual costs will fit it.
- Reconcile actual Fragment proceeds and TON/USDT transfers before marking estimated receivables as realized income.
- Enable sales and crypto payouts only through a deliberate admin change after sign-off; never toggle them from the client.

## Database RPCs added

- `store_create_quote(bigint, smallint)`
- `store_mark_invoice_issued(uuid, text)`
- `store_accept_precheckout(text, bigint, uuid, text, text, integer)`
- `store_confirm_successful_payment(bigint, bigint, uuid, text, text, integer, text, text)`
- `store_mark_payment_exception_refund(text, boolean, text)`
- `store_record_refund(bigint, text, text)`

These are backend-only building blocks. The Telegram webhook/invoice Edge Function and frontend checkout wiring are intentionally not activated in this phase.
