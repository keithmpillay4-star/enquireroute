import { defineConfig } from "drizzle-kit";
import { loadEnvLocal } from "./lib/load-env";

loadEnvLocal();

export default defineConfig({
  dialect: "sqlite",
  schema: "./db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DB_PATH ?? "./enquireroute.db" },
});
