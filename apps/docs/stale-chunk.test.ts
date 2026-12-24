import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import {
  STALE_CHUNK_RELOAD_KEY,
  STALE_CHUNK_RELOAD_WINDOW_MS,
  staleChunkReloadScript,
} from "./stale-chunk";

type Listener = (event: { preventDefault: () => void }) => void;

function page(storage: Map<string, string> | null, start: number) {
  const listeners: Listener[] = [];
  let now = start;
  let reloads = 0;

  const context = createContext({
    addEventListener: (type: string, listener: Listener) => {
      if (type === "vite:preloadError") listeners.push(listener);
    },
    sessionStorage: {
      getItem: (key: string) => {
        if (!storage) throw new Error("storage disabled");

        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (!storage) throw new Error("storage disabled");
        storage.set(key, value);
      },
    },
    location: { reload: () => (reloads += 1) },
    Date: { now: () => now },
    Number,
    String,
  });

  runInContext(staleChunkReloadScript, context);

  return {
    fail: () => {
      let prevented = false;

      for (const listener of listeners) listener({ preventDefault: () => (prevented = true) });

      return prevented;
    },
    advance: (ms: number) => (now += ms),
    reloads: () => reloads,
  };
}

test("reloads once when a lazy chunk fails to load", () => {
  const storage = new Map<string, string>();
  const tab = page(storage, 1_000_000);

  assert.equal(tab.fail(), true);
  assert.equal(tab.reloads(), 1);
  assert.equal(storage.get(STALE_CHUNK_RELOAD_KEY), "1000000");
});

test("does not reload again within the window, so it can't loop", () => {
  const storage = new Map<string, string>();
  page(storage, 1_000_000).fail();

  const reloaded = page(storage, 1_000_000 + 5_000);
  assert.equal(reloaded.fail(), false);
  assert.equal(reloaded.fail(), false);
  assert.equal(reloaded.reloads(), 0);
});

test("reloads again for a later deploy once the window has passed", () => {
  const storage = new Map<string, string>();
  page(storage, 1_000_000).fail();

  const later = page(storage, 1_000_000 + STALE_CHUNK_RELOAD_WINDOW_MS);
  assert.equal(later.fail(), true);
  assert.equal(later.reloads(), 1);
});

test("never reloads without sessionStorage", () => {
  const tab = page(null, 1_000_000);

  assert.equal(tab.fail(), false);
  assert.equal(tab.reloads(), 0);
});
