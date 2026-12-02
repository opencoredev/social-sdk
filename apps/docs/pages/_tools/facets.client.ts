// The Bluesky facets page script: rebuilds the facets, the post record, and the
// code sample as the reader types.
import { element, wireCopyButtons } from "./dom";
import { facetReport, facetsSnippet, postRecord } from "./facets";
import { facetSummary, renderFacetRows } from "./bluesky-facets-view";

const text = element("post-text", HTMLTextAreaElement);

const summaryLine = element("summary", HTMLElement);

const facetList = element("facets", HTMLElement);

const record = element("record", HTMLElement);

const snippet = element("snippet", HTMLElement);

function update(): void {
  const report = facetReport(text.value);

  summaryLine.textContent = facetSummary(report);
  summaryLine.classList.toggle("over", !report.fits);
  facetList.innerHTML = renderFacetRows(report.facets);
  record.textContent = JSON.stringify(
    postRecord(text.value, report.facets, new Date().toISOString()),
    null,
    2,
  );
  snippet.textContent = facetsSnippet(text.value, report.facets);
}

text.addEventListener("input", update);

element("facet-form", HTMLFormElement).addEventListener("submit", (event) =>
  event.preventDefault(),
);

update();

wireCopyButtons();
