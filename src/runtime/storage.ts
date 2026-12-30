import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Review } from "../contracts";

export function directory(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id))
    throw new Error("Review ID must be alphanumeric with optional - or _ (max 96 characters).");
  return resolve(process.env.WEDJAT_HOME || join(homedir(), ".wedjat"), "reviews", id);
}

export function initialize(review: Review) {
  if (typeof review.title !== "string" || !review.title.trim() || review.title.length > 1024)
    throw new Error("Enter a review title (1–1024 characters).");
  const dir = directory(review.id);
  mkdirSync(join(dir, ".."), { recursive: true, mode: 0o700 });
  if (existsSync(dir))
    throw new Error("Review ID is already in use. Call wedjat.open(id) to resume.");
  mkdirSync(dir, { mode: 0o700 });
  store(dir, "review.json", review);
}

export function load<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(join(dir, file), "utf8"));
}

export function store(dir: string, file: string, value: unknown) {
  const temp = join(dir, file + "." + crypto.randomUUID());
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  renameSync(temp, join(dir, file));
}

export function lock(dir: string) {
  // A separate file lets the authority transact freely. SQLite releases the
  // exclusive OS lock even when the owner is killed without cleanup.
  chmodSync(dir, 0o700);
  const db = new Database(join(dir, "owner.lock"));
  try {
    db.exec("BEGIN EXCLUSIVE;");
  } catch (error) {
    db.close();
    throw error;
  }
  return () => db.close();
}

export type Discovery = { id: string; socket: string; pid: number; key: string; version: string };
export type Details = Review & { origin: string; url: string };
