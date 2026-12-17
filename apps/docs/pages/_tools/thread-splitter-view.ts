// Rendering helpers for /tools/thread-splitter, shared by the server-rendered
// page and split.client.ts. Imports only escapeHtml and split.ts so the page
// shell stays out of the browser bundle.
import { escapeHtml } from "./escape";
import { THREAD_LIMITS, type SplitPost, type SplitResult, type ThreadTarget } from "./split";

const targetLabels: Readonly<Record<ThreadTarget, string>> = {
  all: "X, Bluesky, and Threads",
  x: "X",
  bluesky: "Bluesky",
  threads: "Threads",
};

function targetLimitText(target: ThreadTarget): string {
  if (target === "x") return `${THREAD_LIMITS.xWeighted} weighted characters`;

  if (target === "bluesky")
    return `${THREAD_LIMITS.blueskyGraphemes} graphemes and ${THREAD_LIMITS.blueskyBytes.toLocaleString("en-US")} UTF-8 bytes`;

  if (target === "threads") return `${THREAD_LIMITS.threadsGraphemes} graphemes`;

  return `${THREAD_LIMITS.xWeighted} X weighted, ${THREAD_LIMITS.blueskyGraphemes} Bluesky graphemes (${THREAD_LIMITS.blueskyBytes.toLocaleString("en-US")} bytes), ${THREAD_LIMITS.threadsGraphemes} Threads graphemes`;
}

export function splitSummary(result: SplitResult): string {
  const count = result.posts.length;
  const label = targetLabels[result.target];

  if (count === 0) return `Paste text on the left to split a thread for ${label}.`;

  const noun = count === 1 ? "post" : "posts";

  const statusNote = result.hasOverflow
    ? " One or more posts exceed the limit because a single URL is longer than the cap; shorten that link first."
    : count === 1
      ? " Fits in one post (no numbering added)."
      : ` Fits ${targetLimitText(result.target)}.`;

  return `${count} ${noun} for ${label}.${statusNote}`;
}

function metricLabel(post: SplitPost, target: ThreadTarget): string {
  const m = post.metrics;

  if (target === "x") return `${m.xWeighted} / ${m.xLimit} weighted`;

  if (target === "bluesky")
    return `${m.blueskyGraphemes} / ${m.blueskyLimit} graphemes · ${m.blueskyBytes.toLocaleString("en-US")} / ${m.blueskyMaxBytes.toLocaleString("en-US")} bytes`;

  if (target === "threads") return `${m.threadsGraphemes} / ${m.threadsLimit} graphemes`;

  return `X ${m.xWeighted}/${m.xLimit} · Bluesky ${m.blueskyGraphemes}/${m.blueskyLimit} (${m.blueskyBytes} B) · Threads ${m.threadsGraphemes}/${m.threadsLimit}`;
}

export function renderSplitPosts(result: SplitResult): string {
  if (result.posts.length === 0) {
    return `<li class="split-empty">No posts yet. Paste a draft on the left, or insert a line with <code>---</code> to force a break.</li>`;
  }

  return result.posts
    .map((post) => {
      const id = `split-post-${post.index}`;

      const note = !post.metrics.fits
        ? `<span class="split-note">Over limit: URL exceeds the post cap; shorten this link before posting.</span>`
        : post.hardBroken
          ? `<span class="split-note">Long word split to fit</span>`
          : "";

      return `<li class="split-item">
                <div class="split-head">
                  <span class="split-badge">Post ${post.index} of ${post.total}</span>
                  <span class="split-metrics num">${escapeHtml(metricLabel(post, result.target))}</span>
                  <button type="button" class="copy split-copy" data-copy-post="${id}">Copy</button>
                </div>
                ${note}
                <pre class="split-text" id="${id}">${escapeHtml(post.text)}</pre>
              </li>`;
    })
    .join("\n              ");
}

export function joinPostsForCopy(posts: readonly SplitPost[]): string {
  return posts.map((post) => post.text).join("\n\n---\n\n");
}
