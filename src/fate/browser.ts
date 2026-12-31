import { createHTTPTransport } from "@nkzw/fate";
import type { Result } from "../contracts";
import { selection, topic, type Read, type Reply, type SessionInfo, type Write } from "./protocol";

type API = { mutations: { write: { input: Write; output: Reply<Write> } } };

const endpoint = (path: string) => new URL("./api/" + path, location.href).href;
let session: SessionInfo;
let initializing: Promise<void> | undefined;
let pendingInvite: string | null = null;

// Opening the original invitation in a stale tab can be a same-document navigation.
if (typeof window !== "undefined")
  window.addEventListener("hashchange", () => {
    if (new URLSearchParams(location.hash.slice(1)).has("invite")) location.reload();
  });

export function initialize(): Promise<void> {
  if (initializing) return initializing;
  const invite = new URLSearchParams(location.hash.slice(1)).get("invite");
  if (invite !== null) {
    pendingInvite = invite;
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  // Retrying a failed exchange must never sign in as the previous cookie owner.
  initializing = exchange(pendingInvite).catch((error) => {
    initializing = undefined;
    throw error;
  });
  return initializing;
}

async function exchange(invite: string | null) {
  const response = await fetch(endpoint("session"), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Wedjat": "1" },
    body: JSON.stringify(invite === null ? {} : { invite }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      "Reopen the original reviewer invitation. If it has expired, ask for a new one.",
    );
  session = await response.json();
  pendingInvite = null;
}

export function assetUrl(assetId: string): string {
  return endpoint("assets/" + encodeURIComponent(assetId));
}

function connect() {
  return createHTTPTransport<API>({
    url: endpoint("fate"),
    liveRetryMs: 3000,
    headers: { "X-Wedjat": "1", "X-Wedjat-Session": session.id },
    fetch(input, init) {
      // A stalled write is ambiguous. Only the UI can safely retry its confirmed batch.
      const timeout = init?.method === "POST" ? AbortSignal.timeout(15000) : undefined;
      const signal =
        timeout && init?.signal
          ? AbortSignal.any([timeout, init.signal])
          : (timeout ?? init?.signal);
      return fetch(input, { ...init, signal, redirect: "error" });
    },
  });
}

let client: ReturnType<typeof connect> | undefined;

export async function execute<C extends Read | Write>(command: C): Promise<Result<C>> {
  await initialize();
  client ??= connect();
  const reply = (
    command.op === "saveDraft" || command.op === "submit"
      ? await client.mutate!("write", command, new Set()).catch((error) => {
          // Fate batches simultaneous writes. A 413 rejects the entire request
          // before dispatch, so retry each command once in its own transport.
          if (error?.status !== 413) throw error;
          return connect().mutate!("write", command, new Set());
        })
      : await client.fetchQuery!("read", [], command)
  ) as Reply<C>;
  if (!reply.ok) throw Object.assign(new Error(reply.error.message), reply.error);
  if (command.op === "snapshot" && "cursor" in reply.value) {
    session.cursor = Math.max(session.cursor, reply.value.cursor);
  }
  return reply.value;
}

// The cursor tracks snapshots actually read. A failed refresh must remain eligible for retry.
export function subscribe(onChange: () => void, onError?: (error: Error) => void): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;
  const report = (error: unknown) => {
    if (!signal.aborted)
      onError?.(error instanceof Error ? error : new Error("Review connection interrupted."));
  };
  void initialize()
    .then(() => {
      if (signal.aborted) return;
      const transport = connect();
      let disconnected = false;
      const changed = (row: unknown) => {
        if (
          signal.aborted ||
          !row ||
          typeof row !== "object" ||
          !("cursor" in row) ||
          typeof row.cursor !== "number"
        )
          return;
        const refresh = disconnected || row.cursor > session.cursor;
        disconnected = false;
        if (refresh) onChange();
      };
      const poll = async () => {
        try {
          const [row] = await transport.fetchById(topic, [session.id], selection, undefined, {
            signal,
          });
          changed(row);
        } catch (error) {
          if (signal.aborted) return;
          report(error);
          // Let the UI mark a failed refresh and retry pending edits after the owner returns,
          // even if nothing else changed in the meantime.
          if (!disconnected) onChange();
          disconnected = true;
          if (error instanceof Error && "status" in error && error.status === 401) {
            unsubscribe?.();
            controller.abort();
          }
        } finally {
          if (!signal.aborted) timer = setTimeout(poll, 5000);
        }
      };
      unsubscribe = transport.subscribeById!(topic, session.id, selection, undefined, {
        onData: changed,
        onError: report,
      });
      // Also cover the gap before live registration and a proxy buffering the entire SSE response.
      void poll();
    })
    .catch(report);
  return () => {
    controller.abort();
    clearTimeout(timer);
    unsubscribe?.();
  };
}
