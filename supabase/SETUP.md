# Private Server & iPhone Push Setup (3 Minutes, \$0 Free)

All company data, CEO permission toggles, soft-delete protection, and immutable audit logs live in **your own private Supabase project**.

## 1. Create Your Free Private Database
1. Go to [supabase.com](https://supabase.com) → **New Project** (choose a nearby EU region like Frankfurt).
2. Open **SQL Editor** → paste the entire contents of [`schema.sql`](./schema.sql) → click **Run**.
3. Go to **Authentication → Providers → Email** and turn **OFF** *"Confirm email"* (so employees sign up immediately with their `+964` phone number & password, while the CEO Approval Gate controls all workspace access).
4. Copy your **Project URL** (`https://xxxx.supabase.co`) and **Anon Public Key** from **Project Settings → API**.

## 2. Enable iPhone Lock-Screen Push Notifications (Optional, Free)
1. Generate VAPID keys once on your Mac:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Deploy the Push Edge Function (`supabase` CLI):
   ```bash
   supabase secrets set VAPID_PUBLIC_KEY="YOUR_PUBLIC_KEY" VAPID_PRIVATE_KEY="YOUR_PRIVATE_KEY" VAPID_SUBJECT="mailto:you@example.com"
   supabase functions deploy send-ceo-push --no-verify-jwt
   ```
3. In Supabase Dashboard → **Database → Webhooks → Create Webhook**:
   - **Table:** `audit_logs`
   - **Events:** `Insert`
   - **Type:** `Supabase Edge Functions` → select `send-ceo-push`.

## 3. Connect Your App
- **Option A (In-App — Zero Rebuild):** Open `قەرزەکانم` → **Settings** → **سێرڤەری تایبەت / کۆمپانیا** → paste your **Project URL**, **Anon Key**, and (optional) **VAPID Public Key** → sign up with your `+964` phone number and create your company!
- **Option B (Bake into Build):** Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_VAPID_PUBLIC_KEY` as GitHub Repository Secrets (or `.env.local`) so every employee who opens your link is pre-connected automatically.
