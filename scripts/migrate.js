import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error('Set DATABASE_URL before running the migration.');
  process.exitCode = 1;
} else {
  let sql;
  try {
    sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    const directory = new URL('../db/', import.meta.url);
    const files = (await readdir(directory)).filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file)).sort();
    for (const file of files) {
      await sql.unsafe(await readFile(new URL(file, directory), 'utf8'));
    }
    console.log('SmartSehat database migration applied.');
  } catch {
    console.error('SmartSehat database migration failed. Check the connection and schema permissions.');
    process.exitCode = 1;
  } finally {
    await sql?.end({ timeout: 5 });
  }
}
