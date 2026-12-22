import { join } from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, sql } from "./index";

await migrate(db, { migrationsFolder: join(import.meta.dir, "../../drizzle") });
await sql`ALTER TABLE wa_accounts ADD COLUMN IF NOT EXISTS assigned_user_id text REFERENCES "user"(id) ON DELETE SET NULL;`;
await sql`CREATE INDEX IF NOT EXISTS wa_accounts_assigned_user_idx ON wa_accounts(assigned_user_id);`;
await sql`DROP INDEX IF EXISTS pixel_wa_accounts_wa_uq;`;
await sql`DROP INDEX IF EXISTS trigger_wa_accounts_wa_uq;`;
await sql`CREATE INDEX IF NOT EXISTS pixel_wa_accounts_wa_idx ON pixel_wa_accounts(wa_account_id);`;
await sql`CREATE INDEX IF NOT EXISTS trigger_wa_accounts_wa_idx ON trigger_wa_accounts(wa_account_id);`;
await sql`ALTER TABLE pixels ADD COLUMN IF NOT EXISTS ads_access_token_enc text;`;
await sql`CREATE TABLE IF NOT EXISTS ad_metadata (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  ad_id text NOT NULL,
  ad_name text,
  campaign_id text,
  campaign_name text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ad_id)
);`;
await sql`ALTER TABLE ad_metadata ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'meta';`;
await sql`CREATE INDEX IF NOT EXISTS leads_account_first_msg_idx ON leads(wa_account_id, first_message_at DESC);`;
await sql`ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'owner';`;
await sql`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS is_primary_owner boolean NOT NULL DEFAULT false;`;
await sql`ALTER TABLE "session" ADD COLUMN IF NOT EXISTS impersonated_user_id text REFERENCES "user"(id) ON DELETE SET NULL;`;
await sql`UPDATE "user" SET role = 'owner', is_primary_owner = true WHERE lower(email) = 'ferdinangordat2@gmail.com';`;
console.log("migrations applied");
await sql.end();
