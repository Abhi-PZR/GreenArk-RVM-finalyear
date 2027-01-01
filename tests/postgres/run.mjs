import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
const db = await PGlite.create({ extensions: { pgcrypto } });
try {
  await db.exec(
    `create role anon; create role authenticated; create role service_role; create schema auth; create schema extensions; create extension pgcrypto with schema extensions; create table auth.users(id uuid primary key,raw_user_meta_data jsonb); create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; create publication supabase_realtime;`,
  );
  for (const f of readdirSync("supabase/migrations").sort()) {
    await db.exec(readFileSync("supabase/migrations/" + f, "utf8"));
    console.log("OK", f);
  }
  if (process.argv[2])
    await (await import(process.cwd() + "/" + process.argv[2])).default(db);
} catch (e) {
  console.error(
    e.message,
    e.detail,
    e.where,
    e.position,
    e.stack?.split("\n").slice(0, 2),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
