// Builds the Express application: JSON parsing, routes and error handling.
// Kept separate from server.js so that tests can create the app without starting a real server.

import express from "express";

export function createApp({ database }) {
  const app = express();

  // Turn JSON request bodies into JavaScript objects (req.body)
  app.use(express.json());

  // Health check: lets the mobile app ask "is the server reachable?"
  app.get("/api/health", (request, response) => {
    database.queryOne("SELECT 1 AS ok"); // also proves the database answers
    response.json({ status: "ok", serverTime: new Date().toISOString() });
  });

  // Any path that does not exist
  app.use((request, response) => {
    response.status(404).json({
      error: { code: "NOT_FOUND", message: `No endpoint ${request.method} ${request.path}` },
    });
  });

  // Any unexpected error inside a route
  app.use((error, request, response, next) => {
    console.error(error);
    response.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server." },
    });
  });

  return app;
}
