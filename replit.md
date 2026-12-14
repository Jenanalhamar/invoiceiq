# InvoiceIQ

InvoiceIQ helps small businesses track customers, invoices, payments, expenses, and cash flow in English or Arabic.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/invoiceiq/src/App.tsx` — web app routes, screens, and workflows
- `artifacts/invoiceiq/src/lib/invoiceiq-data.ts` — Supabase Auth, RLS-backed data access, and private file uploads
- `artifacts/invoiceiq/supabase/migrations/` — Supabase schema, policies, triggers, and storage bucket
- `artifacts/invoiceiq/README.md` — Supabase setup, AI behavior, and Vercel deployment notes
- `artifacts/api-server/src/routes/invoiceiq-ai.ts` — authenticated AI endpoints
- `lib/api-spec/openapi.yaml` — API contract source of truth

## Architecture decisions

- Supabase Auth, Postgres, RLS, and private Storage hold connected business records. The migration is applied by the project owner; no service-role key is used in the browser.
- Without a configured Supabase project, the app stays in clearly labelled browser-local demo mode.
- OpenRouter AI requests run through the API server, verify the Supabase session, and do not send reminders or alter records.
- Cross-currency totals are not converted; dashboard and report totals use the selected business currency.
- The Vite frontend can deploy separately from the Express API; `VITE_API_BASE_URL` points the browser to the deployed API origin.

## Product

The app provides invoice and customer management, payment tracking, expense records with receipts, reminder drafts, financial summaries, cash-flow estimates, AI assistance, printable invoice views, and CSV exports. It is a finance tracking app, not a payment processor or email sender.

## User preferences

- The user requested a professional FinTech workspace for small businesses in Kuwait and the GCC, with KWD defaults and English/Arabic RTL support.
- The user requested a Vercel-compatible web build.

## Gotchas

- Apply the Supabase SQL migration before creating a connected account; the app does not auto-create remote tables.
- Set `VITE_API_BASE_URL` at Vite build time only when the API uses a different origin. Keep AI integration variables server-side.
- Demo records are not connected business data. A failed Supabase sync hides them until the user explicitly chooses demo mode.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
