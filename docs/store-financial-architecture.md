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


## Edge Functions — Stars checkout foundation

Deployed Supabase Edge Functions:

- `telegram-store` — validates Telegram Mini App `initData` (HMAC + auth_date), derives the Telegram user ID from the signed payload, reads server-side store configuration, creates a financial quote through `store_create_quote`, asks Telegram Bot API for an XTR invoice link, then marks the quote as invoiced. Client-provided user IDs and prices are ignored.
- `telegram-store-webhook` — validates `X-Telegram-Bot-Api-Secret-Token`; handles `pre_checkout_query`, `successful_payment`, and `refunded_payment`; calls the transactional RPCs; and requests a Stars refund for extra successful charges recorded as payment exceptions.

Security and rollout state:

- Both functions are deployed with gateway JWT verification disabled because they perform their own authentication: signed Telegram `initData` for the store endpoint and the Telegram webhook secret header for the webhook endpoint.
- `TELEGRAM_BOT_TOKEN` is read from the existing Supabase Edge Function secret; its value is never stored in the repository or returned to the client.
- Add a new Edge Function secret named `TELEGRAM_WEBHOOK_SECRET` before registering the webhook. Until then, the webhook fails closed with HTTP 503. Do not put this secret in source control.
- The Telegram webhook has NOT been registered with Bot API. No live invoice has been created or paid as part of this deployment.
- `sales_enabled=false` and `reward_rate_usd_per_star=NULL` remain unchanged. The store endpoint returns a closed-store response before quote creation or invoice issuance.
- `crypto_payouts_enabled=false`; there is no wallet signer or crypto payout worker.

Frontend:

- Store product cards now call `telegram-store` rather than pretending checkout is available.
- The UI displays the server-returned cashback amount before opening an invoice, when the backend is eventually enabled.
- Current server configuration blocks purchase requests, so the UI shows the closed-store reason and does not open Telegram checkout.
- The permanent entitlement remains `applies_to='any'`.

Before launch, test the full sequence with a controlled Telegram test bot/account: valid and invalid initData, disabled-store rejection, quote ownership, XTR amount mismatch, duplicate pre-checkout, duplicate successful update, second distinct charge against a reusable invoice, refund success/failure, and entitlement reversal. Only after these tests and a separate review should the webhook be registered and sales considered for enablement.


## Friends invitations and referral attribution

- The Friends card calls Telegram Mini Apps `switchInlineQuery('invite_<telegram_id>', ['users'])` to open Telegram's native private-chat picker. The user then taps the returned Sudoku inline result to send the invitation; Telegram does not send a message merely because a chat was selected.
- Bot inline mode must be enabled once with `/setinline` in @BotFather. The inline handler validates that the query's inviter ID matches the Telegram sender and returns a localized invitation containing the main Mini App deep link `https://t.me/<bot_username>?startapp=ref_<telegram_id>`.
- `telegram-store-webhook` now handles `inline_query` updates in addition to the existing payment updates. The webhook is still not registered with Telegram until `TELEGRAM_WEBHOOK_SECRET` is configured and Bot API `setWebhook` is called.
- Register the webhook with the URL `https://ukqsdjtivydtrvhvjsvg.supabase.co/functions/v1/telegram-store-webhook`, a `secret_token` matching the Supabase Edge Function secret `TELEGRAM_WEBHOOK_SECRET`, and `allowed_updates` containing `message`, `pre_checkout_query`, and `inline_query`. Keep the bot token and webhook secret out of source control and chat.
- On a signed Mini App auth request, `telegram-auth` reads `start_param`, validates the `ref_<telegram_id>` shape, rejects self-referrals, verifies the referrer profile exists, and inserts the first attribution into `store_referrals`. The invited account's first attribution is immutable because the insert ignores conflicts on `invited_telegram_id`.
- The production frontend must also be deployed before the new Friends button behavior is available to players.
