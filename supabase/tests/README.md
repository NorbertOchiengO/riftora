# Tests

## Database rules (needs a local Postgres, never a real project)
```
createdb riftora_test
psql -d riftora_test -f supabase/tests/local_shim.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -d riftora_test -f $f; done
psql -d riftora_test -f supabase/tests/rls_tests.sql   # migration 2 rules: 44 PASS lines, rolls back
psql -d riftora_test -f supabase/tests/cms_tests.sql   # migration 3 rules (workflow, availability, CRM, audit, storage): 82 PASS lines
psql -d riftora_test -f supabase/tests/shop_tests.sql  # migration 4 rules (products, orders, payments, permission): 56 PASS lines
```

## Edge Function logic (no Deno or network needed)
Bundle the TypeScript with esbuild (any version) and run with Node's test runner:
```
npx esbuild supabase/tests/handlers.test.ts --bundle --platform=node --format=esm --outfile=/tmp/handlers.test.mjs
node --test /tmp/handlers.test.mjs                       # 26 tests
npx esbuild supabase/tests/shop.test.ts --bundle --platform=node --format=esm --outfile=/tmp/shop.test.mjs
node --test /tmp/shop.test.mjs                           # 20 tests: checkout, M-Pesa callback, Stripe webhook
```
These use an in-memory stand-in for the database and a fake Resend, Daraja and Stripe. They do not
prove Supabase, Resend or Deno behave identically: test the deployed functions
once with your real keys (see the README "Verify after deploying" section).

## Migration 5 (trip operations, invitations, notifications)

```sh
# local Postgres built from local_shim.sql + every migration (see the top of this file)
psql -q -d riftora_test -f supabase/tests/ops_tests.sql          # 140 checks, rolls back
DB=riftora_fresh bash supabase/tests/concurrency_test.sh          # two parallel sessions race for the last seats; COMMITS data, use a throwaway DB
# function handlers (bundle with esbuild, run with node --test): handlers.test.ts, shop.test.ts, staff.test.ts
```

`concurrency_test.sh` proves that a second confirmation waits for the first one's lock and is then refused. These
tests run against a local Postgres with a stand-in for Supabase's `auth` schema, not against a real Supabase project.
