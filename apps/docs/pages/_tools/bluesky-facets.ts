// /tools/bluesky-facets: paste a Bluesky post and get its rich-text facets with
// UTF-8 byte offsets, the app.bsky.feed.post record, and Social SDK code that
// posts it. The page renders the sample post on the server, so it is a complete
// reference without JavaScript; facets.client.ts makes it live.
import { escapeHtml } from "./escape";
import { cloudCallout } from "../_cloud/cloud";
import { facetSummary, renderFacetRows } from "./bluesky-facets-view";
import { facetReport, facetsSnippet, postRecord, type FacetReport } from "./facets";
import {
  blueskyFacets,
  breadcrumbs,
  codeBlock,
  renderToolShell,
  softwareApplication,
  TOOLS_PATH,
  toolPath,
} from "./tools";

export const SAMPLE_POST =
  "Shipped v2 of our scheduler 🚀 thanks @bsky.app for the docs. Notes: https://example.com/changelog #buildinpublic";

/** A fixed timestamp keeps the server-rendered record stable between builds. */
export const SAMPLE_CREATED_AT = "2026-12-01T12:00:00.000Z";

const facetStyles = `<style>
      .tool textarea#post-text {
        min-height: 170px;
      }
      .summary {
        margin-top: 6px;
        font-size: 17px;
      }
      .summary.over {
        color: var(--marker-text);
      }
      .facets {
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
      }
      .facets > li {
        padding: 12px 0;
        border-top: 1.5px dashed var(--rule-soft);
      }
      .facets > li:first-child {
        border-top: 0;
      }
      .facet-head {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
      }
      .facet-kind {
        padding: 1px 8px;
        border: 1.5px solid var(--ink);
        border-radius: 4px;
        font-size: 14px;
        font-weight: 560;
      }
      .facet-link {
        background: rgba(232, 84, 47, 0.12);
      }
      .facet-text {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .facet-range {
        margin-top: 4px;
        color: var(--ink-soft);
        font-size: 15px;
      }
      .facet-empty {
        color: var(--ink-soft);
        font-size: 16px;
      }
    </style>`;

function builder(report: FacetReport): string {
  return `<div class="tool">
          <form class="panel sticky" id="facet-form" aria-labelledby="post-heading">
            <h2 id="post-heading">Your post</h2>
            <div class="field">
              <label for="post-text">Post text</label>
              <p class="hint" id="post-hint">Links need http:// or https://. Mentions are full handles, such as @alice.bsky.social. Your text stays in your browser and is never sent to a server (<a href="/privacy">privacy</a>).</p>
              <textarea id="post-text" spellcheck="true" aria-describedby="post-hint">${escapeHtml(SAMPLE_POST)}</textarea>
            </div>
          </form>
          <div class="panel" aria-labelledby="facets-heading">
            <span class="tape" aria-hidden="true"></span>
            <h2 id="facets-heading">Facets</h2>
            <p class="summary${report.fits ? "" : " over"}" id="summary" aria-live="polite">${escapeHtml(facetSummary(report))}</p>
            <ul class="facets" id="facets">
              ${renderFacetRows(report.facets)}
            </ul>
          </div>
        </div>`;
}

export function renderBlueskyFacets(): string {
  const path = toolPath(blueskyFacets);

  const report = facetReport(SAMPLE_POST);

  const record = JSON.stringify(postRecord(SAMPLE_POST, report.facets, SAMPLE_CREATED_AT), null, 2);

  const content = `
        ${builder(report)}
        <div class="measure">
          <section aria-labelledby="record-heading">
            <h2 id="record-heading">The post record</h2>
            <p>
              Send this as the <code>record</code> of a
              <code>com.atproto.repo.createRecord</code> call with the
              <code>app.bsky.feed.post</code> collection. Replace each mention's
              <code>&lt;DID of …&gt;</code> placeholder with the DID that
              <code>com.atproto.identity.resolveHandle</code> returns for that handle, and set
              <code>createdAt</code> to the time you post.
            </p>
            ${codeBlock("record", record, "app.bsky.feed.post")}
          </section>
          <section aria-labelledby="code-heading">
            <h2 id="code-heading">Post it from TypeScript</h2>
            <p>
              With <a href="/">Social SDK</a>, you don't build link or hashtag facets yourself:
              the Bluesky adapter adds them with the same rules this page uses, checks the
              300-character and 3,000-byte limits, and creates the record. Mentions are the one
              thing you pass in, as byte offsets with a resolved DID, because the SDK never looks
              up a handle for you. The code follows the text above and uses the npm release 0.6.0.
              One difference: when a URL starts right after an opening quote, as in
              <code>“https://example.com”</code>, 0.6.0 keeps the closing quote in the link. This
              page leaves it out, as the SDK's source on GitHub now does.
            </p>
            ${codeBlock("snippet", facetsSnippet(SAMPLE_POST, report.facets), "post.ts")}
          </section>
          <section aria-labelledby="how-heading">
            <h2 id="how-heading">How the builder works</h2>
            <ul>
              <li><b>Offsets are UTF-8 bytes.</b> A facet's <code>byteStart</code> and <code>byteEnd</code> count bytes of the UTF-8 text, with an inclusive start and an exclusive end. JavaScript's <code>indexOf</code> and <code>slice</code> count UTF-16 code units, so they drift as soon as the text holds an emoji or an accented letter. Each facet above shows both, so you can see the gap.</li>
              <li><b>Links</b> are http:// and https:// URLs, without trailing punctuation or an unmatched closing parenthesis. A URL right after an opening quote usually ends at the matching closing quote, so <code>“https://example.com”</code> links only the address and <code>'https://example.com/it's'</code> keeps the apostrophe in <code>it's</code>. Straight quotes can be ambiguous, so check the link facet above when you quote a URL that way. Bluesky doesn't link a URL that has no link facet.</li>
              <li><b>Hashtags</b> start with # (or the full-width ＃) after whitespace or at the start of the text and need at least one character that isn't a digit or punctuation. Like the SDK, the builder skips a tag longer than 64 JavaScript characters, and a hashtag inside a link isn't tagged.</li>
              <li><b>Mentions</b> are an @ followed by a full handle, which is a domain name such as alice.bsky.social. The facet stores the account's DID, not the handle, so resolve each handle before you post. Facets can't overlap.</li>
              <li><b>Length</b> is counted in graphemes, what a reader sees as one character, so a family emoji is 1. A post holds 300 graphemes and must also fit in 3,000 UTF-8 bytes.</li>
            </ul>
            <p>
              Bluesky documents facets in
              <a href="https://bsky.network/docs/about-bluesky-content/post-richtext">links, mentions, and rich text</a>
              (read on 1 December 2026). For sessions, images, video, and rate limits, read the
              <a href="/guides/bluesky-api">Bluesky API guide</a>. To check one post against
              every platform's limits at once, use the
              <a href="${TOOLS_PATH}/platform-limits">post limits checker</a>, and for the SDK's
              Bluesky options, see the <a href="/docs/platforms/bluesky">Bluesky platform page</a>.
            </p>
            ${cloudCallout}
          </section>
        </div>`;

  return renderToolShell({
    path,
    wide: true,
    title: blueskyFacets.title,
    description: blueskyFacets.description,
    kicker: "links, mentions, and hashtags, by the byte",
    heading: blueskyFacets.heading,
    lede: "Paste a Bluesky post and get every link, mention, and hashtag as a facet with its UTF-8 byte offsets, the post record to send with createRecord, and TypeScript that posts it.",
    structuredData: [
      softwareApplication(blueskyFacets),
      breadcrumbs([
        { name: "Home", path: "/" },
        { name: "Tools", path: TOOLS_PATH },
        { name: blueskyFacets.heading, path },
      ]),
    ],
    styles: facetStyles,
    content,
  });
}
