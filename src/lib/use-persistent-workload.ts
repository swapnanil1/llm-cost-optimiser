"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  WORKLOAD_STORAGE_KEY,
  emptyLine,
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
 */

const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedParsed: WorkloadLineForm[] | null = null;

function readRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(WORKLOAD_STORAGE_KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): WorkloadLineForm[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as WorkloadLineForm[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Corrupt storage — fall through to a fresh line.
    }
  }
  return [emptyLine("line-1")];
}

function getSnapshot(): WorkloadLineForm[] {
  const raw = readRaw();
  if (raw === cachedRaw && cachedParsed) return cachedParsed;
  cachedRaw = raw;
  cachedParsed = parse(raw);
  return cachedParsed;
}

// Cached so getServerSnapshot returns a stable reference across calls —
// React requires this (it warns and can loop during hydration otherwise).
let cachedServerLines: WorkloadLineForm[] | null = null;

function getServerSnapshot(): WorkloadLineForm[] {
  // Server render has no localStorage; render a fresh line. The client
  // hydrates from storage immediately after.
  if (!cachedServerLines) cachedServerLines = [emptyLine("line-1")];
  return cachedServerLines;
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
  cachedRaw = JSON.stringify(lines);
  cachedParsed = lines;
  try {
    localStorage.setItem(WORKLOAD_STORAGE_KEY, cachedRaw);
  } catch {
    // Storage full or unavailable — non-fatal.
  }
  listeners.forEach((l) => l());
}

export function usePersistentWorkload() {
  const lines = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const setLines = useCallback(
    (updater: WorkloadLineForm[] | ((prev: WorkloadLineForm[]) => WorkloadLineForm[])) => {
      const prev = getSnapshot();
      const next = typeof updater === "function" ? updater(prev) : updater;
      write(next);
    },
    [],
  );

  return [lines, setLines] as const;
}