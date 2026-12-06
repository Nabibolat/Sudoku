# Telegram Serverless frontend hosting

This project is a React 18 + Vite Telegram Mini App. Telegram Serverless is used only to host the built static frontend in this migration. Supabase remains the database and application backend.

## What is configured

- `tgcloud.jsonc` publishes Vite's `dist/` directory.
- SPA fallback is enabled.
- Vite's content-hashed `/assets/*` files may be cached as immutable.
- `npm run deploy:telegram` builds the frontend and runs `tgcloud push dist/`.

The targeted `dist/` push is intentional: it deploys static files only and leaves Telegram Serverless modules/handlers untouched. Do not use a plain full-project `npx tgcloud push` for this frontend-only migration.

## One-time setup

1. In @BotFather, open the Sudoku bot and enable **Serverless**. This is separate from changing the Mini App URL.
2. From the repository root, install dependencies: `npm install`.
3. Initialize the existing project without replacing frontend files: `npx tgcloud init`.
4. Inspect the generated changes. Keep the existing `tgcloud.jsonc` static configuration in this repository; do not add application handlers as part of this frontend-only move.
5. Authenticate with the **Serverless CLI Access token** from @BotFather → Sudoku bot → Serverless → CLI Access: `npx tgcloud login`. This token is not the Telegram Bot API token and must never be committed or pasted into chat. It is stored under `.tgcloud/`, which is git-ignored.
6. Build and publish only the static frontend: `npm run deploy:telegram`.
7. Copy the exact `https://app<app_id>.tgcloud.ai/` address printed by the CLI. Do not guess the app ID.

## Critical webhook protection

The current Sudoku bot uses a Supabase Edge Function webhook for payment updates and inline referral invitations. Telegram Serverless can manage the bot webhook when handlers are deployed. Therefore:

- Do not deploy Serverless handlers during this frontend-only phase.
- Do not run an unscoped `npx tgcloud push`; use `npm run deploy:telegram`, which targets `dist/` only.
- Do not run `npx tgcloud webhook sync`.
- Do not change the existing Supabase webhook registration.
- Do not migrate any data or create a Telegram Serverless database schema.

## Validation before switching Mini App URL

Open the new URL directly and test the app inside Telegram before changing BotFather's Mini App URL:

- Telegram user initialization and Supabase `telegram-auth` verification.
- Existing game, daily Sudoku, battle, achievements and statistics.
- Friends invitation flow (inline query still handled by the existing Supabase webhook).
- Store page remains closed while sales are disabled; no real Stars payment is attempted.
- Confirm browser requests still target the existing Supabase project.

Only after these checks pass should the Mini App URL in @BotFather be changed. Keep the old hosting URL available for rollback. Supabase tables, Edge Functions, RLS policies, payment records and player data are not moved or modified by this deployment.
