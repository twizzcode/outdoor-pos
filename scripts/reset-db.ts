import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { client as appClient, db } from '../src/lib/server/db';

if (process.env.NODE_ENV === 'production')
	throw new Error('Database produksi tidak boleh di-reset');
if (process.env.CONFIRM_DB_RESET !== 'outdoor-pos') {
	throw new Error('Set CONFIRM_DB_RESET=outdoor-pos untuk mengonfirmasi reset');
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = postgres(process.env.DATABASE_URL, { max: 1 });
await client.unsafe(
	'drop schema public cascade; drop schema if exists drizzle cascade; create schema public'
);
await client.end();
await migrate(db, { migrationsFolder: 'drizzle' });
await appClient.end();
console.log('database reset: ok');
