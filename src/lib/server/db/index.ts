import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

type Client = ReturnType<typeof postgres>;
type Database = PostgresJsDatabase<typeof schema>;

let clientInstance: Client | undefined;
let dbInstance: Database | undefined;

function getClient(): Client {
	if (clientInstance) return clientInstance;
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	clientInstance = postgres(url);
	return clientInstance;
}

function getDb(): Database {
	if (dbInstance) return dbInstance;
	dbInstance = drizzle(getClient(), { schema });
	return dbInstance;
}

// Lazy so importing this module during build analysis does not require DATABASE_URL.
export const client = new Proxy({} as Client, {
	get(_target, property) {
		const value = Reflect.get(getClient(), property);
		return typeof value === 'function' ? value.bind(getClient()) : value;
	}
});

export const db = new Proxy({} as Database, {
	get(_target, property) {
		const value = Reflect.get(getDb(), property);
		return typeof value === 'function' ? value.bind(getDb()) : value;
	}
});
