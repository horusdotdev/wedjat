import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Principal, Review } from "../contracts";
import { conflict, missing, parse, review } from "./validation";

export const grants = sqliteTable("grants", {
  digest: text().primaryKey(),
  principal: text({ mode: "json" }).$type<Principal>().notNull(),
});

const initialSchema = `
CREATE TABLE review (id TEXT PRIMARY KEY, title TEXT NOT NULL);
CREATE TABLE grants (digest TEXT PRIMARY KEY, principal TEXT NOT NULL);
CREATE TABLE assets (id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL);
CREATE TABLE asset_owners (asset TEXT NOT NULL REFERENCES assets, author TEXT NOT NULL, PRIMARY KEY(asset,author));
CREATE TABLE revisions (item TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(item,revision));
CREATE TABLE evidence (asset TEXT NOT NULL REFERENCES assets,item TEXT NOT NULL, PRIMARY KEY(asset,item));
CREATE TABLE drafts (author TEXT NOT NULL,target TEXT NOT NULL,body TEXT NOT NULL,previous TEXT,PRIMARY KEY(author,target));
CREATE TABLE submissions (id TEXT PRIMARY KEY, author TEXT NOT NULL,retry TEXT NOT NULL, payload TEXT NOT NULL,cursor INTEGER NOT NULL UNIQUE,body TEXT NOT NULL, UNIQUE(author,retry));
CREATE TABLE acknowledgements (submission TEXT NOT NULL REFERENCES submissions, author TEXT NOT NULL, PRIMARY KEY(submission,author));
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, privateTo TEXT);
CREATE INDEX private_events ON events(privateTo,seq);
PRAGMA user_version=1;
`;

export function open(directory: string, init?: Review) {
  const path = join(directory, "review.sqlite");
  if (!init && !existsSync(path)) missing("Review");
  if (init) parse(review, init);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const sql = new Database(path, { create: !!init, readwrite: true, strict: true });
  try {
    sql.exec("PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;");
    const schema = sql
      .query<{ user_version: number }, []>("PRAGMA user_version")
      .get()!.user_version;
    if (schema === 0 && init) {
      sql
        .transaction(() => {
          sql.exec(initialSchema);
          sql.run("INSERT INTO review VALUES(?,?)", [init.id, init.title]);
        })
        .immediate();
    } else if (schema !== 1)
      conflict("Unsupported database version. Open with a compatible Wedjat version.");
    const saved = sql.query<Review, []>("SELECT * FROM review").get();
    if (!saved) missing("Review");
    if (init && saved.id !== init.id) conflict("This directory belongs to another review.");
    sql.exec("PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;");
    return { sql, db: drizzle(sql), review: saved };
  } catch (e) {
    sql.close();
    throw e;
  }
}
