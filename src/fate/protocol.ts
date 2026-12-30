import type { Command, Failure, Result } from "../contracts";

export type Read = Extract<Command, { op: "snapshot" | "history" }>;
export type Write = Extract<Command, { op: "saveDraft" | "submit" }>;
export type Reply<C extends Read | Write> =
  | { ok: true; value: Result<C> }
  | { ok: false; error: Failure };
export interface SessionInfo {
  id: string;
  cursor: number;
}
export const topic = "ReviewCursor";
export const selection = ["cursor"];
