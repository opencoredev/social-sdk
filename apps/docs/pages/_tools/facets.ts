// Bluesky rich-text facets for the /tools/bluesky-facets builder. Links and
// hashtags follow the rules the Social SDK Bluesky adapter applies when it posts
// (packages/social-sdk/src/platforms/bluesky.ts, linkFacets and tagFacets), so the
// facets shown here are the ones the SDK sends. The rule that ends a quoted link
// at its closing quote came from PR #207 and is not in npm 0.6.0, which keeps the
// quote in the link. Mentions follow the detection in
// Bluesky's reference parser ("Links, mentions, and rich text" on bsky.network);
// a mention needs the account's DID, which this page doesn't look up, so each one
// carries a placeholder until the handle is resolved.
import { graphemeCount, utf8Bytes } from "./text-count";

export const BLUESKY_TEXT_LIMITS = { graphemes: 300, bytes: 3000 } as const;

export type FacetKind = "link" | "tag" | "mention";

export type DetectedFacet = {
  kind: FacetKind;
  /** The text the facet covers, as the reader sees it. */
  text: string;
  /** UTF-16 offsets: what String.prototype.slice and indexOf use. */
  start: number;
  end: number;
  /** UTF-8 byte offsets: what the facet index stores. */
  byteStart: number;
  byteEnd: number;
  /** The link's URI, the tag without #, or the handle without @. */
  value: string;
};

const encoder = new TextEncoder();

function byteOffset(text: string, index: number): number {
  return encoder.encode(text.slice(0, index)).byteLength;
}

function facet(
  text: string,
  kind: FacetKind,
  start: number,
  end: number,
  value: string,
): DetectedFacet {
  return {
    kind,
    text: text.slice(start, end),
    start,
    end,
    byteStart: byteOffset(text, start),
    byteEnd: byteOffset(text, end),
    value,
  };
}

function closingQuoteFor(opening: string): string | undefined {
  switch (opening) {
    case '"':
    case "'":
      return opening;
    case "“":
      return "”";
    case "‘":
      return "’";
    case "«":
      return "»";
    default:
      return undefined;
  }
}

function trimLinkEnd(value: string): string {
  let trimmed = value.replace(/[.,;:!?]*$/u, "");

  while (
    trimmed.endsWith(")") &&
    (trimmed.match(/\)/g)?.length ?? 0) > (trimmed.match(/\(/g)?.length ?? 0)
  )
    trimmed = trimmed.slice(0, -1).replace(/[.,;:!?]*$/u, "");

  return trimmed;
}

/** Where a URL that follows an opening quote ends: at the matching closing quote that ends a word. */
function closingQuoteIndex(url: string, quote: string): number {
  if (quote !== '"' && quote !== "'") return url.indexOf(quote);

  for (let index = url.indexOf(quote); index > 0; index = url.indexOf(quote, index + 1))
    if (/^(?:$|[\s.,;:!?)]|(?![\p{L}\p{N}])\P{ASCII})/u.test(url.slice(index + 1))) return index;

  return -1;
}

function links(text: string): DetectedFacet[] {
  const found: DetectedFacet[] = [];

  for (const match of text.matchAll(/https?:\/\/[^\s<>]+/g)) {
    const closingQuote = closingQuoteFor(text.charAt(match.index - 1));
    const quoteEnd = closingQuote === undefined ? -1 : closingQuoteIndex(match[0], closingQuote);
    const value = trimLinkEnd(quoteEnd > 0 ? match[0].slice(0, quoteEnd) : match[0]);

    found.push(facet(text, "link", match.index, match.index + value.length, value));
  }

  return found;
}

// The adapter's hashtag rule: # or ＃ after whitespace or at the start, at least one
// character that is not a digit or punctuation, no whitespace, soft hyphen, or
// zero-width or joining characters, trailing punctuation dropped, at most 64 characters.
const tagPattern =
  /(^|\s)[#＃]((?!\ufe0f)(?:(?!\s|\u00AD|\u2060|\u200A|\u200B|\u200C|\u200D|\u20E2).)*(?:(?!\d|\p{P}|\s|\u00AD|\u2060|\u200A|\u200B|\u200C|\u200D|\u20E2).)+(?:(?!\s|\u00AD|\u2060|\u200A|\u200B|\u200C|\u200D|\u20E2).)*)?/gu;

function tags(text: string): DetectedFacet[] {
  const found: DetectedFacet[] = [];

  for (const match of text.matchAll(tagPattern)) {
    const tag = (match[2] ?? "").trim().replace(/\p{P}+$/gu, "");

    if (tag.length === 0 || tag.length > 64) continue;

    const start = match.index + (match[1] ?? "").length;

    found.push(facet(text, "tag", start, start + 1 + tag.length, tag));
  }

  return found;
}

/** A handle is a domain name: dot-separated labels ending in a top-level label that starts with a letter. */
const handlePattern =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function mentions(text: string): DetectedFacet[] {
  const found: DetectedFacet[] = [];

  for (const match of text.matchAll(/(^|\s|\()@([a-zA-Z0-9.-]+)(?![\w.-])/g)) {
    const handle = (match[2] ?? "").replace(/\.+$/, "");

    if (handle.length > 253 || !handlePattern.test(handle)) continue;

    const start = match.index + (match[1] ?? "").length;

    found.push(facet(text, "mention", start, start + 1 + handle.length, handle.toLowerCase()));
  }

  return found;
}

function overlaps(item: DetectedFacet, others: readonly DetectedFacet[]): boolean {
  return others.some((other) => item.byteStart < other.byteEnd && item.byteEnd > other.byteStart);
}

/** Every link, hashtag, and mention in the text, in order, with no two overlapping. */
export function detectFacets(text: string): DetectedFacet[] {
  const linkFacets = links(text);

  const tagFacets = tags(text).filter((item) => !overlaps(item, linkFacets));

  const mentionFacets = mentions(text).filter(
    (item) => !overlaps(item, [...linkFacets, ...tagFacets]),
  );

  return [...linkFacets, ...tagFacets, ...mentionFacets].sort((a, b) => a.byteStart - b.byteStart);
}

/** Stands in for a mentioned account's DID until the handle is resolved. */
export function didPlaceholder(handle: string): string {
  return `<DID of ${handle}>`;
}

export type FacetFeature =
  | { $type: "app.bsky.richtext.facet#link"; uri: string }
  | { $type: "app.bsky.richtext.facet#tag"; tag: string }
  | { $type: "app.bsky.richtext.facet#mention"; did: string };

export type PostRecord = {
  $type: "app.bsky.feed.post";
  text: string;
  createdAt: string;
  facets?: { index: { byteStart: number; byteEnd: number }; features: FacetFeature[] }[];
};

function feature(item: DetectedFacet): FacetFeature {
  if (item.kind === "link") return { $type: "app.bsky.richtext.facet#link", uri: item.value };

  if (item.kind === "tag") return { $type: "app.bsky.richtext.facet#tag", tag: item.value };

  return { $type: "app.bsky.richtext.facet#mention", did: didPlaceholder(item.value) };
}

/** The app.bsky.feed.post record for the text, ready for com.atproto.repo.createRecord. */
export function postRecord(
  text: string,
  facets: readonly DetectedFacet[],
  createdAt: string,
): PostRecord {
  const record: PostRecord = { $type: "app.bsky.feed.post", text, createdAt };

  if (facets.length > 0)
    record.facets = facets.map((item) => ({
      index: { byteStart: item.byteStart, byteEnd: item.byteEnd },
      features: [feature(item)],
    }));

  return record;
}

export type FacetReport = {
  graphemes: number;
  bytes: number;
  fits: boolean;
  facets: DetectedFacet[];
};

export function facetReport(text: string): FacetReport {
  const graphemes = graphemeCount(text);

  const bytes = utf8Bytes(text);

  return {
    graphemes,
    bytes,
    fits: graphemes <= BLUESKY_TEXT_LIMITS.graphemes && bytes <= BLUESKY_TEXT_LIMITS.bytes,
    facets: detectFacets(text),
  };
}

const resolveHandle = `
// A mention needs the account's DID. Resolve each handle before posting.
async function resolveHandle(handle: string): Promise<string> {
  const url = new URL("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle");
  url.searchParams.set("handle", handle);
  const response = await fetch(url);
  if (!response.ok) throw new Error(\`Could not resolve @\${handle}: HTTP \${response.status}\`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("did" in body) || typeof body.did !== "string")
    throw new Error("Unexpected resolveHandle response");
  return body.did;
}
`;

/** Social SDK code that posts the text. The adapter adds link and hashtag facets; mentions need DIDs. */
export function facetsSnippet(text: string, facets: readonly DetectedFacet[]): string {
  const mentionFacets = facets.filter((item) => item.kind === "mention");

  const mentionLines = mentionFacets
    .map(
      (item) =>
        `  { byteStart: ${item.byteStart}, byteEnd: ${item.byteEnd}, did: await resolveHandle(${JSON.stringify(item.value)}) },`,
    )
    .join("\n");

  const mentionCode =
    mentionFacets.length === 0
      ? ""
      : `${resolveHandle}
// UTF-8 byte offsets of each @handle, from the facet builder.
const mentions = [
${mentionLines}
];
`;

  const target = mentionFacets.length === 0 ? "{ account }" : "{ account, options: { mentions } }";

  return `import { createSocial, connectedAccountRef } from "@opencoredev/social-sdk";
import { bluesky } from "@opencoredev/social-sdk/bluesky";

const identifier = process.env["BLUESKY_HANDLE"];
const password = process.env["BLUESKY_APP_PASSWORD"];
if (!identifier || !password) throw new Error("Set BLUESKY_HANDLE and BLUESKY_APP_PASSWORD");

// bsky.social serves accounts Bluesky hosts. For a self-hosted account, use its PDS URL.
const service = "https://bsky.social";

const login = await fetch(\`\${service}/xrpc/com.atproto.server.createSession\`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ identifier, password }),
});
if (!login.ok) throw new Error(\`Bluesky login failed with HTTP \${login.status}\`);
const session: unknown = await login.json();
if (
  typeof session !== "object" || session === null ||
  !("did" in session) || typeof session.did !== "string" ||
  !("accessJwt" in session) || typeof session.accessJwt !== "string"
) throw new Error("Unexpected createSession response");

const social = createSocial({
  backend: bluesky({
    auth: { service, did: session.did, accessJwt: session.accessJwt },
  }),
});
const account = connectedAccountRef({ backend: "default", platform: "bluesky", accountId: session.did });

// Social SDK adds the link and hashtag facets itself, with UTF-8 byte offsets.
const text = ${JSON.stringify(text)};
${mentionCode}
const result = await social.posts.publish({
  targets: [${target}],
  content: { text },
});

for (const outcome of result.outcomes) {
  if (outcome.state === "published") console.log("published", outcome.post.native);
  else console.log(outcome.state, outcome);
}
`;
}
