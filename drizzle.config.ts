import { defineConfig } from "drizzle-kit";
import { resolveMysqlConnectionUrl } from "./src/db/connection-url";

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "mysql",
  dbCredentials: {
    url: resolveMysqlConnectionUrl(process.env.DATABASE_URL!),
  },
});
