// After a deploy, a tab opened on the previous build still asks for that build's
// hashed chunks, which no longer exist. Blume loads lazy chunks such as
// mermaid-element through Vite's preload helper, which fires `vite:preloadError`
// when a dynamic import or its preloads fail. Reloading fetches the current
// build's HTML and chunk names. The timestamp in sessionStorage allows one reload
// per minute per tab, so a chunk that stays broken can't cause a reload loop, and
// without sessionStorage the page never reloads.

/** The sessionStorage key holding the time of the last stale-chunk reload. */
export const STALE_CHUNK_RELOAD_KEY = "social-sdk:stale-chunk-reload";

/** How long after a stale-chunk reload another one is refused, in milliseconds. */
export const STALE_CHUNK_RELOAD_WINDOW_MS = 60_000;

/** Inline head script that reloads the page once when a lazy chunk fails to load. */
export const staleChunkReloadScript = `(() => {
  const key = ${JSON.stringify(STALE_CHUNK_RELOAD_KEY)};
  addEventListener("vite:preloadError", (event) => {
    const now = Date.now();
    try {
      const last = Number(sessionStorage.getItem(key));
      if (last > 0 && now - last < ${STALE_CHUNK_RELOAD_WINDOW_MS}) return;
      sessionStorage.setItem(key, String(now));
    } catch {
      return;
    }
    event.preventDefault();
    location.reload();
  });
})();`;
