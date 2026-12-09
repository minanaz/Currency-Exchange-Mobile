// Database module: opens the SQLite file, creates the tables on first start,
// and offers runInTransaction() so that several changes are saved all together or not at all.

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export class Database {
  constructor(databaseFile, schemaFile) {
    fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
    this.connection = new DatabaseSync(databaseFile);
    this.connection.exec("PRAGMA foreign_keys = ON;");
    this.createTablesIfMissing(schemaFile);
  }

  createTablesIfMissing(schemaFile) {
    const usersTable = this.connection
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
      .get();
    if (!usersTable) {
      const schemaSql = fs.readFileSync(schemaFile, "utf8");
      this.connection.exec(schemaSql);
      console.log("Database created from", schemaFile);
    }
  }

  // Returns one row (or undefined)
  queryOne(sql, ...parameters) {
    return this.connection.prepare(sql).get(...parameters);
  }

  // Returns all matching rows
  queryAll(sql, ...parameters) {
    return this.connection.prepare(sql).all(...parameters);
  }

  // Runs INSERT / UPDATE / DELETE; returns { changes, lastInsertRowid }
  execute(sql, ...parameters) {
    return this.connection.prepare(sql).run(...parameters);
  }

  // Runs `work` inside one database transaction.
  // If `work` throws an error, every change it made is undone (ROLLBACK).
  runInTransaction(work) {
    this.connection.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.connection.exec("COMMIT");
      return result;
    } catch (error) {
      this.connection.exec("ROLLBACK");
      throw error;
    }
  }

  close() {
    this.connection.close();
  }
}
