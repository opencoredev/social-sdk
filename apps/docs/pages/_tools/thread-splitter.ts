// /tools/thread-splitter: paste a long post and split it into a numbered thread
// for X, Bluesky, and Threads using each platform's own counting rule, with
// copy buttons and Social SDK 0.6.0 publishSequence TypeScript.
import { cloudCallout } from "../_cloud/cloud";
import { escapeHtml } from "./escape";
import { platformSpecs } from "./platforms";
import {
  splitThread,
  THREAD_LIMITS,
  threadSnippet,
  type NumberingStyle,
  type SplitResult,
  type ThreadPlatformId,
  type ThreadTarget,
} from "./split";
import { renderSplitPosts, splitSummary } from "./thread-splitter-view";
import {
  breadcrumbs,
  codeBlock,
  jsonLd,
  renderToolShell,
  softwareApplication,
  threadSplitter,
  TOOLS_PATH,
  toolPath,
} from "./tools";

export const SAMPLE_THREAD = `We just shipped our multi-platform publishing flow in TypeScript 🚀

Instead of maintaining three separate REST clients for X, Bluesky, and Threads, one typed package checks every post limit before sending and returns an explicit outcome per network. Full release notes and examples: https://social-sdk.dev/docs/getting-started/mock-quickstart

Here is the catch when you post a thread across all three networks: X counts every URL as 23 weighted characters and emoji as 2 against 280. Bluesky counts 300 graphemes and 3,000 UTF-8 bytes with full URL length. Threads allows 500 graphemes.

If you split once to the shortest limit, social.posts.publishSequence with replyToPrevious: true and stopOnFailure: false chains each network independently, so a failed post on one platform does not block the other two.`;

export const DEFAULT_TARGET: ThreadTarget = "all";

export const DEFAULT_NUMBERING: NumberingStyle = "slash";

const splitterStyles = `<style>
      .tool textarea#post-text {
        min-height: 220px;
      }
      .control-group {
        margin-top: 16px;
        border: 0;
        padding: 0;
      }
      .control-group legend {
        font-size: 16px;
        font-weight: 560;
        color: var(--ink);
      }
      .summary-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        margin-top: 6px;
      }
      .summary {
        margin: 0;
        font-size: 16px;
        color: var(--ink-soft);
      }
      .summary.over {
        color: var(--marker-text);
      }
      .split-list {
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
      }
      .split-item {
        padding: 14px 0;
        border-top: 1.5px dashed var(--rule-soft);
      }
      .split-item:first-child {
        border-top: 0;
        padding-top: 4px;
      }
      .split-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
      }
      .split-badge {
        padding: 1px 8px;
        border: 1.5px solid var(--ink);
        border-radius: 4px;
        background: rgba(232, 84, 47, 0.12);
        font-size: 14px;
        font-weight: 560;
      }
      .split-metrics {
        font-size: 14px;
        color: var(--ink-soft);
        margin-right: auto;
      }
      .split-note {
        display: inline-block;
        margin-top: 6px;
        font-size: 14px;
        color: var(--marker-text);
      }
      .split-text {
        margin: 8px 0 0;
        padding: 10px 12px;
        border: 1.5px solid var(--rule-soft);
        border-radius: 6px;
        background: var(--paper);
        font-family: inherit;
        font-size: 16px;
        line-height: 1.5;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .split-empty {
        color: var(--ink-soft);
        font-size: 16px;
      }
      .table-wrap {
        width: 100%;
        max-width: 100%;
        overflow-x: auto;
        margin-top: 14px;
      }
      .spec-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 15px;
      }
      .spec-table th,
      .spec-table td {
        padding: 10px 12px;
        border-bottom: 1px solid var(--rule-soft);
        text-align: left;
        vertical-align: top;
      }
      .spec-table th {
        font-weight: 600;
      }
      .faq-list {
        margin: 14px 0 0;
        padding: 0;
      }
      .faq-list dt {
        margin-top: 16px;
        font-weight: 600;
        font-size: 17px;
      }
      .faq-list dd {
        margin: 6px 0 0;
        color: var(--ink-soft);
      }
    </style>`;

const faqItems: readonly { readonly question: string; readonly answer: string }[] = [
  {
    question: "How do X, Bluesky, and Threads count characters differently?",
    answer: `X uses a weighted ${THREAD_LIMITS.xWeighted}-character limit where most Latin characters count as 1, emoji and CJK characters count as 2, and every URL counts as 23. Bluesky caps posts at ${THREAD_LIMITS.blueskyGraphemes} graphemes and ${THREAD_LIMITS.blueskyBytes.toLocaleString("en-US")} UTF-8 bytes, counting full URL text. Threads caps posts at ${THREAD_LIMITS.threadsGraphemes} graphemes.`,
  },
  {
    question: "How do I publish a thread to X, Bluesky, and Threads from Node.js with one API?",
    answer:
      "Use @opencoredev/social-sdk with the direct X, Bluesky, and Threads adapters and call social.posts.publishSequence with replyToPrevious set to true and stopOnFailure set to false. Each destination chains its own replies independently, so a failure on one platform leaves the other chains running.",
  },
  {
    question: "Do URLs count as 23 characters on Bluesky and Threads too?",
    answer:
      "No. Only X shortens URLs to a fixed 23-character weight via t.co. Bluesky and Threads count the full grapheme length of the URL string, and Bluesky also counts its UTF-8 byte length toward the 3,000-byte cap.",
  },
  {
    question: "What scopes or permissions do X, Bluesky, and Threads need for threaded replies?",
    answer:
      "X requires tweet.write on an OAuth 2.0 user token; on self-serve API access, X allows replies only when the parent post's author mentioned or quoted the replying account (Enterprise access is exempt). Bluesky uses an app password or atproto OAuth session and chains replies using the parent URI and CID. Threads requires threads_manage_replies in addition to threads_content_publish when passing reply_to_id.",
  },
];

function sourcesFor(id: ThreadPlatformId): string {
  const spec = platformSpecs.find((item) => item.id === id);

  if (spec === undefined) return "";

  return spec.sources
    .map(
      (source) =>
        `<a href="${escapeHtml(source.url)}">${escapeHtml(source.label)}</a> (checked ${source.checked})`,
    )
    .join(", ");
}

function splitterForm(result: SplitResult): string {
  const targetOptions: readonly { readonly value: ThreadTarget; readonly label: string }[] = [
    { value: "all", label: "All three" },
    { value: "x", label: "X (280)" },
    { value: "bluesky", label: "Bluesky (300)" },
    { value: "threads", label: "Threads (500)" },
  ];

  const numberingOptions: readonly { readonly value: NumberingStyle; readonly label: string }[] = [
    { value: "slash", label: "1/N" },
    { value: "parens", label: "(1/N)" },
    { value: "none", label: "None" },
  ];

  const targetChips = targetOptions
    .map(
      (opt) =>
        `<label class="chip"><input type="radio" name="target" value="${opt.value}"${opt.value === result.target ? " checked" : ""} /><span>${escapeHtml(opt.label)}</span></label>`,
    )
    .join("\n                ");

  const numberingChips = numberingOptions
    .map(
      (opt) =>
        `<label class="chip chip-sm"><input type="radio" name="numbering" value="${opt.value}"${opt.value === result.numbering ? " checked" : ""} /><span>${escapeHtml(opt.label)}</span></label>`,
    )
    .join("\n                ");

  return `<div class="tool">
          <form class="panel sticky" id="splitter-form" aria-labelledby="draft-heading">
            <h2 id="draft-heading">Your draft</h2>
            <div class="field">
              <label for="post-text">Thread text</label>
              <p class="hint" id="post-hint">Splits on paragraphs, sentences, then words without breaking URLs. Put <code>---</code> on its own line to force a post break. Text stays in your browser (<a href="/privacy">privacy</a>).</p>
              <textarea id="post-text" spellcheck="true" aria-describedby="post-hint">${escapeHtml(SAMPLE_THREAD)}</textarea>
            </div>
            <fieldset class="control-group">
              <legend>Platform limit</legend>
              <div class="chips">
                ${targetChips}
              </div>
            </fieldset>
            <fieldset class="control-group">
              <legend>Numbering</legend>
              <div class="chips">
                ${numberingChips}
              </div>
            </fieldset>
          </form>
          <div class="panel" aria-labelledby="output-heading">
            <span class="tape" aria-hidden="true"></span>
            <h2 id="output-heading">Split thread</h2>
            <div class="summary-row">
              <p class="summary${result.hasOverflow ? " over" : ""}" id="summary" aria-live="polite">${escapeHtml(splitSummary(result))}</p>
              <button type="button" class="copy" id="copy-all">Copy all</button>
            </div>
            <ol class="split-list" id="posts-list">
              ${renderSplitPosts(result)}
            </ol>
          </div>
        </div>`;
}

export function renderThreadSplitter(): string {
  const path = toolPath(threadSplitter);

  const result = splitThread(SAMPLE_THREAD, {
    target: DEFAULT_TARGET,
    numbering: DEFAULT_NUMBERING,
  });

  const faqJsonLd = jsonLd({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  });

  const content = `
        ${splitterForm(result)}
        <div class="measure">
          <section aria-labelledby="rules-heading">
            <h2 id="rules-heading">Counting rules across X, Bluesky, and Threads</h2>
            <p>
              Split once for all three networks when you want one sequence to cross-post with
              <a href="/docs/platforms/x">X direct adapter</a>,
              <a href="/docs/platforms/bluesky">Bluesky direct adapter</a>, and
              <a href="/docs/platforms/threads">Threads direct adapter</a>. To test a sequence locally
              without live credentials, start with the
              <a href="/docs/getting-started/mock-quickstart">mock quickstart</a>, or route through
              <a href="/docs/backends">managed social backends</a> when you prefer hosted OAuth apps.
            </p>
            <div class="table-wrap">
            <table class="spec-table">
              <thead>
                <tr>
                  <th scope="col">Platform</th>
                  <th scope="col">Text limit</th>
                  <th scope="col">URLs and emoji</th>
                  <th scope="col">Thread replies in SDK 0.6.0</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row"><a href="/docs/platforms/x">X</a></th>
                  <td>${THREAD_LIMITS.xWeighted} weighted characters</td>
                  <td>Every URL counts as 23; emoji and CJK count as 2</td>
                  <td><code>publishSequence</code> with <code>replyToPrevious: true</code> (<code>tweet.write</code>)</td>
                </tr>
                <tr>
                  <th scope="row"><a href="/docs/platforms/bluesky">Bluesky</a></th>
                  <td>${THREAD_LIMITS.blueskyGraphemes} graphemes and ${THREAD_LIMITS.blueskyBytes.toLocaleString("en-US")} UTF-8 bytes</td>
                  <td>Full URL grapheme length; family emoji counts as 1 grapheme (more bytes)</td>
                  <td><code>publishSequence</code> with <code>replyToPrevious: true</code> (chains URI and CID)</td>
                </tr>
                <tr>
                  <th scope="row"><a href="/docs/platforms/threads">Threads</a></th>
                  <td>${THREAD_LIMITS.threadsGraphemes} graphemes</td>
                  <td>Full URL grapheme length; grapheme count matches the SDK adapter</td>
                  <td><code>publishSequence</code> with <code>replyToPrevious: true</code> (needs <code>threads_manage_replies</code>)</td>
                </tr>
              </tbody>
            </table>
            </div>
          </section>
          <section aria-labelledby="code-heading">
            <h2 id="code-heading">Publish this thread from TypeScript</h2>
            <p>
              <code>social.posts.publishSequence</code> sends ordered posts one after another and
              sets <code>replyTo</code> from the previous published post on each account. The sample
              below updates as you edit your draft and targets npm release 0.6.0. See the
              <a href="/docs/publishing#publish-a-sequence">publishing sequence docs</a> for error
              handling and partial-failure recovery.
            </p>
            ${codeBlock("snippet", threadSnippet(result.posts, result.target), "thread.ts")}
          </section>
          <section aria-labelledby="how-heading">
            <h2 id="how-heading">How splitting and threading work</h2>
            <ul>
              <li><b>Exact SDK counters.</b> The splitter calls the same <code>xWeightedLength</code> function the X adapter uses (including X's domain list for bare URLs) and checks Bluesky graphemes, Bluesky UTF-8 bytes, and Threads graphemes on every candidate chunk.</li>
              <li><b>Numbering space is reserved upfront.</b> When a thread needs 10 or more posts, the splitter re-runs with the two-digit suffix width (<code>10/10</code> or <code>(10/10)</code>) so no numbered post overflows. A single post never gets a <code>1/1</code> suffix.</li>
              <li><b>URLs stay intact.</b> Splitting prefers explicit <code>---</code> lines, then blank-line paragraph breaks, then sentence boundaries, then spaces. An unbroken non-URL word longer than an entire post is split on grapheme boundaries; a URL longer than a platform's cap is kept intact and flagged over the limit so you can shorten it first.</li>
              <li><b>Reply permissions differ by network.</b> On X, self-serve API access can reply only when the parent post's author mentioned or quoted the replying account; Enterprise access is exempt (<a href="https://docs.x.com/x-api/posts/create-post">X create post</a> and <a href="https://docs.x.com/changelog">X changelog</a>). On Threads, passing <code>reply_to_id</code> requires <code>threads_manage_replies</code>. On Bluesky, adding links or hashtags requires facets, which the SDK adds automatically or you can inspect in the <a href="${TOOLS_PATH}/bluesky-facets">Bluesky facets builder</a>.</li>
            </ul>
            <p>
              Limits come from the platform specs in this repo: X (${sourcesFor("x")}), Bluesky
              (${sourcesFor("bluesky")}), and Threads (${sourcesFor("threads")}). To check images,
              video, and all eight supported networks at once, use the
              <a href="${TOOLS_PATH}/platform-limits">post limits checker</a>, or compare direct and
              hosted options in the <a href="/guides/social-media-apis">social media APIs guide</a>.
            </p>
          </section>
          <section aria-labelledby="faq-heading">
            <h2 id="faq-heading">FAQ</h2>
            <dl class="faq-list">
              ${faqItems
                .map(
                  (item) => `<dt>${escapeHtml(item.question)}</dt>
              <dd>${escapeHtml(item.answer)}</dd>`,
                )
                .join("\n              ")}
            </dl>
            ${cloudCallout}
          </section>
        </div>`;

  return renderToolShell({
    path,
    wide: true,
    title: threadSplitter.title,
    description: threadSplitter.description,
    kicker: "x, bluesky, and threads, counted by each platform's own rules",
    heading: threadSplitter.heading,
    lede: "Paste a long post and split it into a numbered thread that fits X's 280 weighted characters, Bluesky's 300 graphemes and 3,000 bytes, or Threads' 500 graphemes, with copy buttons and TypeScript using publishSequence.",
    structuredData: [
      softwareApplication(threadSplitter),
      breadcrumbs([
        { name: "Home", path: "/" },
        { name: "Tools", path: TOOLS_PATH },
        { name: threadSplitter.heading, path },
      ]),
      faqJsonLd,
    ],
    styles: splitterStyles,
    content,
  });
}
