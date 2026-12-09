// Reads all configuration from environment variables (the .env file),
// so that no settings or secrets are written directly in the code.

import path from "node:path";
import { fileURLToPath } from "node:url";

const serverFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseFile: path.resolve(serverFolder, process.env.DATABASE_FILE ?? "./data/data.db"),
  schemaFile: path.resolve(serverFolder, "../database/schema.sql"),
};
