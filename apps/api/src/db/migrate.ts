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
console.log("migrations applied");
await sql.end();
