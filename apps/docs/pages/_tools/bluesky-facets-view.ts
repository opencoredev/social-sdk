// The facet list and summary line for /tools/bluesky-facets, shared by the
// server-rendered page and facets.client.ts. It imports only the escaper and the
// facet logic, so the page shell stays out of the browser bundle.
import { escapeHtml } from "./escape";
import { BLUESKY_TEXT_LIMITS, type DetectedFacet, type FacetReport } from "./facets";

const kindLabels: Readonly<Record<DetectedFacet["kind"], string>> = {
  link: "Link",
  tag: "Hashtag",
  mention: "Mention",
};

/** The facet rows for the results panel. */
export function renderFacetRows(facets: readonly DetectedFacet[]): string {
  if (facets.length === 0)
    return `<li class="facet-empty">No links, hashtags, or mentions found. Bluesky shows the text as plain text.</li>`;

  return facets
    .map(
      (item) => `<li class="facet">
                <div class="facet-head"><span class="facet-kind facet-${item.kind}">${kindLabels[item.kind]}</span><code class="facet-text">${escapeHtml(item.text)}</code></div>
                <p class="facet-range num">bytes ${item.byteStart} to ${item.byteEnd}<span class="facet-js"> (JavaScript index ${item.start} to ${item.end})</span></p>
              </li>`,
    )
    .join("\n              ");
}

/** One line on length and facet counts. */
export function facetSummary(report: FacetReport): string {
  const over =
    report.graphemes > BLUESKY_TEXT_LIMITS.graphemes
      ? ` Over the ${BLUESKY_TEXT_LIMITS.graphemes}-character limit by ${report.graphemes - BLUESKY_TEXT_LIMITS.graphemes}.`
      : report.bytes > BLUESKY_TEXT_LIMITS.bytes
        ? ` Over the ${BLUESKY_TEXT_LIMITS.bytes.toLocaleString("en-US")}-byte limit.`
        : "";

  const count = report.facets.length;

  return `${report.graphemes} of ${BLUESKY_TEXT_LIMITS.graphemes} characters (graphemes), ${report.bytes.toLocaleString("en-US")} of ${BLUESKY_TEXT_LIMITS.bytes.toLocaleString("en-US")} bytes, ${count} ${count === 1 ? "facet" : "facets"}.${over}`;
}
