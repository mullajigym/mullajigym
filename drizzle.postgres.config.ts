import { defineConfig } from "drizzle-kit";
export default defineConfig({schema:"./drizzle/schema.postgres.ts",out:"./drizzle/postgres",dialect:"postgresql"});
