import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { resolveMysqlConnectionUrl } from "./connection-url";
import * as schema from "./schema";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("Environment variable DATABASE_URL belum diatur.");
}

export const pool = mysql.createPool({
  uri: resolveMysqlConnectionUrl(databaseUrl),
  waitForConnections: true,
  connectionLimit: 10,
});

export const db = drizzle({
  client: pool,
  schema,
  mode: "default",
});
