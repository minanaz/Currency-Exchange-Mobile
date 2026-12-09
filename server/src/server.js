// Entry point: opens the database, creates the app and starts listening for requests.

import os from "node:os";
import { config } from "./config.js";
import { Database } from "./database.js";
import { createApp } from "./app.js";

const database = new Database(config.databaseFile, config.schemaFile);
const app = createApp({ database });

app.listen(config.port, () => {
  console.log(`Server running on port ${config.port}`);
  console.log(`  On this computer:  http://localhost:${config.port}/api/health`);
  // The phone must use the computer's address in the local Wi-Fi network
  for (const networkAddresses of Object.values(os.networkInterfaces())) {
    for (const address of networkAddresses ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        console.log(`  From the phone:    http://${address.address}:${config.port}/api/health`);
      }
    }
  }
});
