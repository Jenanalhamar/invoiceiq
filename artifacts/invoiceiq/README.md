# InvoiceIQ

InvoiceIQ is a financial management app for small businesses and freelancers. It manages customers, invoices, payment records, expenses, reminders, analytics, and cash-flow forecasts. The default currency is KWD, and the interface supports English and Arabic.

## Run in Replit

The web app and shared API server are separate managed services:

- Web: `pnpm --filter @workspace/invoiceiq run dev`
- API: `pnpm --filter @workspace/api-server run dev`
- Type check: `pnpm run typecheck`

## Supabase setup

1. Create a Supabase project.
2. In Replit Secrets, set `SUPABASE_URL` and `SUPABASE_ANON_KEY`. InvoiceIQ reads these at Vite startup/build; when both are set, it uses that project and requires Supabase sign-in instead of opening demo data automatically.
3. The connected InvoiceIQ project has the schema from `supabase/migrations/202612140001_invoiceiq_schema.sql`. For another Supabase project, run that migration in its SQL Editor before creating an account.
4. Create an account in InvoiceIQ and finish business setup. Supabase Auth stores the account; the migration's row-level security policies limit business data and files to their owner.

The anon/publishable key is a public browser key, not a service credential. The Vite config exposes only these two specific variables to the browser. Never set a service-role key in the web app or expose it with `VITE_*` variables. When Replit Secrets are not configured, Settings still supports manual connection for non-Replit environments.

The migration creates profiles, businesses, customers, invoices, invoice items, payments, expenses, reminders, owner-only policies, indexes, and the private `invoice-documents` storage bucket.

## AI features

Invoice scanning, the financial assistant, reminder drafts, and forecast explanations use the server-side OpenRouter integration. In Replit, this project uses Replit AI Integrations and the `google/gemini-3.8-flash` model for text and invoice-image understanding. No user OpenRouter key is required in Replit. Each AI request consumes Replit credits. AI features require a valid signed-in Supabase session; when the AI service is unavailable, the app reports the error and does not claim that work was completed.

If hosting outside Replit, configure `AI_INTEGRATIONS_OPENROUTER_BASE_URL` and `AI_INTEGRATIONS_OPENROUTER_API_KEY` as server-only environment variables for the API service. Do not put them in Vite's `VITE_*` variables.

## Data and calculations

The Supabase connection uses the publishable/anon key with user sessions and RLS; it never uses a service-role key in the browser. When a Supabase project is not connected, InvoiceIQ uses clearly labelled browser-local demo records. Demo figures are calculated from those records and are not a shared or authenticated account.

Payments are payment-tracking records only. InvoiceIQ does not process card payments or store card details. The app generates reminder drafts that users can copy; it does not send an email unless an email service is configured and explicitly enabled.

Cash-flow estimates are calculated from recorded payments, unpaid invoice due dates, and expenses. Forecasts are estimates, not guaranteed outcomes. AI explains these calculations; it does not calculate or change the underlying totals.

## Deploy

InvoiceIQ is a static Vite web app with a separate Express API service.

### Vercel web app

From the repository root, use the Vercel **Other** framework preset and configure:

- Build command: `PORT=25380 BASE_PATH=/ pnpm --filter @workspace/invoiceiq run build`
- Output directory: `artifacts/invoiceiq/dist/public`
- Install command: `pnpm install --frozen-lockfile`
- Rewrite all app routes to `/index.html` for Wouter client-side routing.
- Set `VITE_API_BASE_URL` to the HTTPS origin of the deployed API service. Leave it unset when the API is served from the same origin under `/api`.

The Vite build embeds `VITE_API_BASE_URL` in the browser bundle. It must be a public service URL, never a secret.

### API service

Deploy `artifacts/api-server` as a long-running Node.js service that supports Express 5. Build the workspace with `pnpm --filter @workspace/api-server run build`, then start it with `PORT` set and `pnpm --filter @workspace/api-server run start`. Configure `AI_INTEGRATIONS_OPENROUTER_BASE_URL` and `AI_INTEGRATIONS_OPENROUTER_API_KEY` as server-only variables when hosting outside Replit. Add the Vercel web origin to the API host's allowed origins if its platform enforces CORS restrictions.

Add the web app's production origin to Supabase Auth's allowed redirect URLs. Run the SQL migration against the Supabase project before enabling account sign-in. Never commit secret values or a `.env` file.
