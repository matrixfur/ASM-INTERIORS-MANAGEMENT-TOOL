# ASM INTERIORS – Setup & Deployment Guide

## 1. Local Installation

```bash
cd "C:\Users\Admin\Desktop\asm company manager"
npm install
```

Copy `.env.example` to `.env` and fill in your Supabase project credentials:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

> **Security:** Never place `SUPABASE_SERVICE_ROLE_KEY` in `.env` or any `VITE_*` variable. It belongs only in Supabase Edge Function secrets.

## 2. Supabase Cloud Configuration

1. Create a Supabase Cloud project.
2. Disable public sign-ups in **Authentication → Providers → Email** (toggle off **Allow new users to sign up** or restrict via Admin provisioning).
3. Run the SQL migrations in order via Supabase CLI or SQL Editor:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_security.sql`
   - `supabase/migrations/0003_business_rpcs.sql`
4. Deploy the Edge Function:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase functions deploy manage-manager-account
   ```
5. Create your initial **Owner** user in **Supabase Dashboard → Authentication → Users → Add user**, then insert their profile row in SQL Editor (see `supabase/seed.sql` for the exact template).

## 3. Development & Verification Commands

```bash
npm run dev      # Start local Vite dev server
npm run lint     # TypeScript strict check (tsc --noEmit)
npm test         # Run Vitest accounting & logic test suite
npm run build    # Production build (tsc -b && vite build)
```

## 4. Vercel Deployment

1. Connect the repository to Vercel (Root Directory: project root).
2. Add environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Project Settings.
3. Deploy (`vercel.json` is preconfigured with SPA fallback rewrites).
