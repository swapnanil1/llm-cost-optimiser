"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  WORKLOAD_STORAGE_KEY,
  emptyLine,
  sanitizePersistedWorkload,
  type WorkloadLineForm,
} from "@/lib/workload";

/**
 * Persists workload lines to localStorage across reloads (assignment
 * requirement) using useSyncExternalStore — React's blessed API for reading an
 * external store during render without triggering cascading setState-in-effect
 * renders.
 *
 * The parsed snapshot is cached against the raw localStorage string so
 * getSnapshot returns a stable reference when nothing changed (otherwise
 * useSyncExternalStore would loop).
 *
 * Review follow-up 4: persisted payloads may be malformed (null entries,
 * unknown model ids, missing fields). `sanitizePersistedWorkload` keeps
 * everything renderable and counts what had to be dropped; the hook exposes
 * the result as a `notice` so the form can report repairs to the user
 * instead of silently discarding data. Nothing here throws — the form's own
 * render guards cover the rest.
 */

/** What the form should tell the user about their persisted workload. */
export type WorkloadNotice =
  | { kind: "repaired"; droppedCount: number }
  | { kind: "unreadable" };

interface WorkloadSnapshot {
  lines: WorkloadLineForm[];
  notice: WorkloadNotice | null;
}

const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedSnapshot: WorkloadSnapshot | null = null;

function readRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(WORKLOAD_STORAGE_KEY);
  } catch {
    return null;
  }
}

function freshSnapshot(): WorkloadSnapshot {
  return { lines: [emptyLine("line-1")], notice: null };
}

/**
 * Turn a raw storage payload into a renderable snapshot. Unparseable or
 * non-array content yields one fresh blank line plus an "unreadable" notice;
 * arrays with unrenderable entries keep everything recoverable and report
 * how many entries were dropped. An empty array is a valid save: one blank
 * line, no notice.
 */
function parseOutcome(raw: string | null): WorkloadSnapshot {
  if (!raw) return freshSnapshot();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { lines: [emptyLine("line-1")], notice: { kind: "unreadable" } };
  }
  const sanitized = sanitizePersistedWorkload(parsed);
  if (sanitized === null) {
    return { lines: [emptyLine("line-1")], notice: { kind: "unreadable" } };
  }
  const notice: WorkloadNotice | null =
    sanitized.droppedCount > 0
      ? { kind: "repaired", droppedCount: sanitized.droppedCount }
      : null;
  if (sanitized.lines.length === 0) {
    // Either an empty array (valid) or every entry was unrenderable: start
    // from one blank line, but still report what was dropped.
    return { lines: [emptyLine("line-1")], notice };
  }
  return { lines: sanitized.lines, notice };
}

function getSnapshot(): WorkloadSnapshot {
  const raw = readRaw();
  if (raw === cachedRaw && cachedSnapshot) return cachedSnapshot;
  cachedRaw = raw;
  cachedSnapshot = parseOutcome(raw);
  return cachedSnapshot;
}

// Cached so getServerSnapshot returns a stable reference across calls —
// React requires this (it warns and can loop during hydration otherwise).
let cachedServerSnapshot: WorkloadSnapshot | null = null;

function getServerSnapshot(): WorkloadSnapshot {
  // Server render has no localStorage; render a fresh line. The client
  // hydrates from storage immediately after.
  if (!cachedServerSnapshot) cachedServerSnapshot = freshSnapshot();
  return cachedServerSnapshot;
}

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", handler);
  };
}

function write(lines: WorkloadLineForm[]): void {
  const raw = JSON.stringify(lines);
  try {
    localStorage.setItem(WORKLOAD_STORAGE_KEY, raw);
  } catch {
    // Storage full or unavailable — non-fatal; keep in-memory state working.
    listeners.forEach((l) => l());
    return;
  }
  // Only advance the cache once storage actually holds the new payload, so a
  // failed write re-parses the old storage on the next snapshot check.
  cachedRaw = raw;
  cachedSnapshot = { lines, notice: null };
  listeners.forEach((l) => l());
}

export function usePersistentWorkload() {
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const setLines = useCallback(
    (
      updater:
        | WorkloadLineForm[]
        | ((prev: WorkloadLineForm[]) => WorkloadLineForm[]),
    ) => {
      const prev = getSnapshot().lines;
      const next = typeof updater === "function" ? updater(prev) : updater;
      write(next);
    },
    [],
  );

  return [snapshot.lines, setLines, snapshot.notice] as const;
}
