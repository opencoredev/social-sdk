import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.js";
import type { ExampleDatabase } from "../src/storage.js";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

let snapshot: Promise<Blob> | undefined;

async function migratedSnapshot(): Promise<Blob> {
  const client = await PGlite.create();

  try {
    await migrate(drizzle({ client, schema }), { migrationsFolder });

    return await client.dumpDataDir("none");
  } finally {
    await client.close();
  }
}

/**
 * Opens a private in-memory database that already has every migration.
 *
 * `openExampleDatabase` initializes Postgres from nothing, which takes about a second of CPU. This
 * does it once per test file and starts each database from a copy. Tests of opening, migrating and
 * reopening keep using `openExampleDatabase`.
 */
export async function openTestDatabase(): Promise<ExampleDatabase> {
  snapshot ??= migratedSnapshot();
  const client = await PGlite.create({ loadDataDir: await snapshot });

  return { db: drizzle({ client, schema }), driver: "pglite", close: () => client.close() };
}
