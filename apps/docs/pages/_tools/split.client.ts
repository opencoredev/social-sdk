// Live client script for /tools/thread-splitter: re-splits the draft and updates
// the per-post counters, copy buttons, and Social SDK TypeScript snippet.
import { copyText, element, elements, wireCopyButtons } from "./dom";
import {
  isNumberingStyle,
  isThreadTarget,
  splitThread,
  threadSnippet,
  type NumberingStyle,
  type SplitResult,
  type ThreadTarget,
} from "./split";
import { joinPostsForCopy, renderSplitPosts, splitSummary } from "./thread-splitter-view";

const text = element("post-text", HTMLTextAreaElement);

const form = element("splitter-form", HTMLFormElement);

const summary = element("summary", HTMLElement);

const postsList = element("posts-list", HTMLElement);

const snippet = element("snippet", HTMLElement);

const copyAllButton = element("copy-all", HTMLButtonElement);

function selectedTarget(): ThreadTarget {
  const checked = elements('input[name="target"]', HTMLInputElement).find((el) => el.checked);

  return checked !== undefined && isThreadTarget(checked.value) ? checked.value : "all";
}

function selectedNumbering(): NumberingStyle {
  const checked = elements('input[name="numbering"]', HTMLInputElement).find((el) => el.checked);

  return checked !== undefined && isNumberingStyle(checked.value) ? checked.value : "slash";
}

let latest: SplitResult = splitThread(text.value, {
  target: selectedTarget(),
  numbering: selectedNumbering(),
});

function update(): void {
  latest = splitThread(text.value, {
    target: selectedTarget(),
    numbering: selectedNumbering(),
  });

  summary.textContent = splitSummary(latest);
  summary.classList.toggle("over", latest.hasOverflow);
  postsList.innerHTML = renderSplitPosts(latest);
  snippet.textContent = threadSnippet(latest.posts, latest.target);
  copyAllButton.disabled = latest.posts.length === 0;
}

postsList.addEventListener("click", async (event) => {
  const target = event.target;

  if (!(target instanceof HTMLButtonElement)) return;

  const id = target.dataset["copyPost"];

  if (id === undefined) return;

  const body = document.getElementById(id);
  const copied = body !== null && (await copyText(body.textContent ?? ""));

  target.textContent = copied ? "Copied" : "Select and copy";
  window.setTimeout(() => {
    target.textContent = "Copy";
  }, 1800);
});

copyAllButton.addEventListener("click", async () => {
  if (latest.posts.length === 0) return;

  const copied = await copyText(joinPostsForCopy(latest.posts));

  copyAllButton.textContent = copied ? "Copied all" : "Copy failed";
  window.setTimeout(() => {
    copyAllButton.textContent = "Copy all";
  }, 1800);
});

text.addEventListener("input", update);

form.addEventListener("change", update);

form.addEventListener("submit", (event) => event.preventDefault());

update();

wireCopyButtons();
