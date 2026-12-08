import { readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve, basename } from "node:path";

import { fontLoader } from "../apps/docs/pages/_home/font-loader.ts";
import { inlineSidebarFragments } from "../apps/docs/sidebar-fragments.ts";
import { addLastmod, lastChange, type GitDates } from "../apps/docs/sitemap-dates.ts";

const directory = resolve(import.meta.dir, "../apps/docs/dist");

const config = await readFile(resolve(import.meta.dir, "../apps/docs/blume.config.ts"), "utf8");

if (!/\bfeedback:\s*false\b/.test(config))
  throw new Error("Feedback pruning requires feedback:false in the docs configuration.");

async function files(path: string): Promise<string[]> {
  const result: string[] = [];

  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = `${path}/${entry.name}`;

    if (entry.isDirectory()) result.push(...(await files(child)));
    else if (entry.isFile()) result.push(child);
  }

  return result;
}

const entries = await files(directory);

// Blume (checked through 2.0.3) emits this unused feedback chunk even with feedback:false.
// Remove only unreachable generated chunks; a referenced one is a build error.
const candidates = entries.filter((path) =>
  /^PageFeedback\.astro_astro_type_script_index_0_lang\.[\w-]+\.js$/.test(basename(path)),
);

const texts = new Map<string, string>();

for (const path of entries.filter((path) => /\.(html|js|css|json|txt|xml)$/.test(path)))
  texts.set(path, await readFile(path, "utf8"));

for (const candidate of candidates) {
  for (const [path, content] of texts)
    if (path !== candidate && content.includes(basename(candidate)))
      throw new Error(`Disabled feedback chunk is still referenced by ${path}`);
  await unlink(candidate);
}

console.log(`Removed ${candidates.length} unreachable disabled-feedback chunk(s).`);

// The blog route writes its own sitemap with last-modified times from Revnu.
// Blume's sitemap lists the same blog pages without them, so its blog entries
// are replaced by the blog's, and the separate file is removed.
const blogSitemapPath = `${directory}/blog/sitemap.xml`;

const sitemapPath = `${directory}/sitemap.xml`;

const blogSitemap = texts.get(blogSitemapPath);

const sitemap = texts.get(sitemapPath);

if (blogSitemap === undefined || sitemap === undefined)
  throw new Error("Both sitemap.xml and blog/sitemap.xml must exist to merge the blog sitemap.");

// Every <url> entry, whatever its whitespace. A count that differs from the
// number of <url> tags means the format changed, so stop rather than drop entries.
function urlEntries(xml: string, name: string): string[] {
  const entries = (xml.match(/<url>[\s\S]*?<\/url>/g) ?? []).map((entry) => `  ${entry.trim()}`);

  if (entries.length !== (xml.match(/<url>/g) ?? []).length)
    throw new Error(`Couldn't read every <url> entry in ${name}.`);

  return entries;
}

const blogUrls = urlEntries(blogSitemap, "blog/sitemap.xml");

const siteUrls = urlEntries(sitemap, "sitemap.xml").filter(
  (entry) => !/<loc>https:\/\/social-sdk\.dev\/blog(?:[/<])/.test(entry),
);

if (siteUrls.length === 0) throw new Error("sitemap.xml has no non-blog entries to keep.");

if (!sitemap.includes("</urlset>")) throw new Error("sitemap.xml has no closing </urlset>.");

// Blume dates docs pages from git but leaves the custom pages undated, and the
// blog index has no post dates while it is empty. apps/docs/sitemap-dates.ts
// says what each of those renders from; git supplies the last change.
const pagesRoot = resolve(import.meta.dir, "../apps/docs/pages");

type GitResult = { ok: boolean; stdout: string };

function gitOutput(args: readonly string[]): GitResult {
  const result = Bun.spawnSync(["git", ...args], { cwd: pagesRoot });

  return { ok: result.exitCode === 0, stdout: result.stdout.toString().trim() };
}

const buildTime = new Date().toISOString();

const gitDates: GitDates = {
  logDate: (args) => {
    const result = gitOutput(["log", "-1", "--format=%cI", ...args]);

    return result.ok && result.stdout !== "" ? result.stdout : undefined;
  },
  hasUncommittedChanges: (paths) => {
    const result = gitOutput(["status", "--porcelain", "--", ...paths]);

    if (!result.ok) throw new Error(`git status failed for ${paths.join(" ")}.`);

    return result.stdout !== "";
  },
  now: () => buildTime,
};

await writeFile(
  sitemapPath,
  sitemap.replace(/<urlset([^>]*)>[\s\S]*<\/urlset>/, (_, attributes: string) =>
    [
      `<urlset${attributes}>`,
      ...[...siteUrls, ...blogUrls].map((entry) =>
        addLastmod({
          entry,
          origin: "https://social-sdk.dev",
          dateOf: (source) => lastChange(source, gitDates),
        }),
      ),
      "</urlset>",
    ].join("\n"),
  ),
);

await unlink(blogSitemapPath);

console.log(`Merged ${blogUrls.length} blog URL(s) into sitemap.xml.`);

// Blume writes the same index to llms.txt and to index.md, which is what the
// homepage serves to agents that ask for Markdown. Both get when-to-use guidance
// under the summary, and the custom Astro routes (landing, about, contact,
// cloud, privacy, terms) that Blume's generated index leaves out.
const guidance = `
## When to use Social SDK

Use Social SDK when server-side TypeScript or JavaScript code (Node.js 22.12+ or Bun) needs to:

- Publish text, images, or video to Bluesky, Instagram, LinkedIn, Threads, TikTok, X, or YouTube through one typed client.
- Read posts, post metrics, search results, the social graph, notifications, or analytics reports from those platforms.
- Handle comments, direct messages, and verified platform webhooks.
- Send the same calls through the Zernio, Post for Me, PostFast, Postiz, or Buffer managed backends instead of each platform's API.
- Build and test a social feature offline with a deterministic mock backend, without credentials or billable calls.

It is not the right tool for browser-only code (credentials must stay on a server), for a hosted scheduler or dashboard (the package is a library; the hosted Social SDK Cloud is in early development, with an early-access list at https://social-sdk.dev/cloud), or for accounts your application is not authorized to act for.

## How an agent should use it

1. Install the package: \`npm install @opencoredev/social-sdk\` or \`bun add @opencoredev/social-sdk\`.
2. Start with \`mockBackend\` from \`@opencoredev/social-sdk/testing\`, following the [Quickstart](https://social-sdk.dev/docs/getting-started/mock-quickstart).
3. Import only the adapters you need from their subpaths, such as \`@opencoredev/social-sdk/x\` or \`@opencoredev/social-sdk/cloud/zernio\`. Check an operation against the [capability matrix](https://social-sdk.dev/docs/reference/capabilities) before calling it.
4. Treat each target's outcome separately. A processing or uncertain outcome is not a published post.
5. Use the offline CLI to discover adapters and validate requests without network calls: \`npx @opencoredev/social-sdk adapters --json\` or \`npx @opencoredev/social-sdk validate --adapter mock --file request.json --json\`. See the [CLI reference](https://social-sdk.dev/docs/reference/cli).
6. Follow [Integrate with an agent](https://social-sdk.dev/docs/agents/integrate-social-sdk) and the [integration checklist](https://social-sdk.dev/docs/agents/integration-checklist) for connections, tenant authorization, and webhooks.

## Packages and source

- [npm package](https://www.npmjs.com/package/@opencoredev/social-sdk): \`@opencoredev/social-sdk\`, including the \`social-sdk\` CLI.
- [Source on GitHub](https://github.com/opencoredev/social-sdk): MIT-licensed source, issues, and changelog.
`;

const site = `
## Site

- [Social SDK home](https://social-sdk.dev/): The landing page for the typed social platform toolkit.
- [About](https://social-sdk.dev/about): What Social SDK is, what it is not, and who maintains it.
- [Contact](https://social-sdk.dev/contact): Where to report bugs, ask questions, and raise security issues.
- [Social SDK Cloud](https://social-sdk.dev/cloud): The hosted version of Social SDK, in early development, and its early-access list.
- [Privacy](https://social-sdk.dev/privacy): What the website records, what the SDK never collects, and how Social SDK Cloud and its waitlist handle data.
- [Terms](https://social-sdk.dev/terms): Terms for the website, the MIT-licensed package, and Social SDK Cloud.
- [Blog](https://social-sdk.dev/blog): Guides and updates, with an RSS feed at https://social-sdk.dev/blog/rss.xml.
- [Guides](https://social-sdk.dev/guides): How each social platform's API works, with sources and tested TypeScript examples.
- [Multi-tenant SaaS social media API guide](https://social-sdk.dev/guides/social-media-api-for-saas): Add social media capabilities to SaaS customer workspaces with direct multi-tenant OAuth (ConnectionManager and AuthorizationPolicy), pluggable managed backends (Zernio, PostFast, Postiz, Post for Me, Buffer), or Social SDK Cloud early access.
- [YouTube Analytics API guide](https://social-sdk.dev/guides/youtube-analytics-api): Channel views, watch time, and top videos with reports.query: OAuth scopes, metrics and dimensions, report rules, the 48 to 72 hour delay, revenue access, and the Reporting API.
- [YouTube Data API guide](https://social-sdk.dev/guides/youtube-data-api): API keys versus OAuth scopes, quota costs per method, parts and fields, pagination, errors, and the 2026 changes.
- [Facebook Page access token guide](https://social-sdk.dev/guides/facebook-page-access-token): Getting a long-lived Page access token: user and Page tokens, fb_exchange_token, /me/accounts, permissions and Page tasks, debug_token, and error 190.
- [Ayrshare alternatives guide](https://social-sdk.dev/guides/ayrshare-alternatives): Other unified APIs, self-hosted open-source schedulers, and open-source libraries, and how Ayrshare profiles and post calls map to Social SDK.
- [YouTube upload API guide](https://social-sdk.dev/guides/youtube-upload-api): Uploading videos with videos.insert: OAuth scopes, the resumable protocol, the 100-uploads-a-day quota, and processing states.
- [LinkedIn Posts API guide](https://social-sdk.dev/guides/linkedin-posts-api): Posting as a member or a Page with the versioned Posts API: scopes, access tiers, author URNs, text escaping, images, and rate limits.
- [Social media APIs guide](https://social-sdk.dev/guides/social-media-apis): Native platform APIs, unified social media APIs, and open-source libraries compared, with access rules and limits per platform.
- [Buffer API guide](https://social-sdk.dev/guides/buffer-api): Buffer's GraphQL API, API keys versus OAuth apps, scheduling posts, rate limits per plan, and alternatives.
- [Bluesky API guide](https://social-sdk.dev/guides/bluesky-api): Hosts, app passwords and OAuth, posting with createRecord, link facets, images, video, and rate limits.
- [Threads API guide](https://social-sdk.dev/guides/threads-api): Access and App Review, tokens, the container and publish flow, and daily publishing limits.
- [X API pricing guide](https://social-sdk.dev/guides/x-api-pricing): Pay-per-use credits, what a post and a read cost, free credits for new accounts, spending limits, and posting rate limits.
- [Developer tools](https://social-sdk.dev/tools): Free in-browser tools for planning social media API work.
- [Social media API cost calculator](https://social-sdk.dev/tools/api-cost-calculator): Estimates a month of posting through direct platform APIs, with X's pay-per-use credits, against a per-profile unified API, using rates the reader enters.
- [Social media post limits and preflight checker](https://social-sdk.dev/tools/platform-limits): Checks a post's text, images, and video against X, Bluesky, Threads, Instagram, LinkedIn, TikTok, YouTube, and Facebook limits, with each platform's access and review rules.
- [Bluesky facets builder](https://social-sdk.dev/tools/bluesky-facets): Turns a Bluesky post's links, mentions, and hashtags into rich-text facets with UTF-8 byte offsets, and shows the app.bsky.feed.post record and the TypeScript that posts it.
- [Thread splitter](https://social-sdk.dev/tools/thread-splitter): Splits a long post into a numbered thread for X, Bluesky, and Threads using each platform's own counting rules, with copy buttons and Social SDK publishSequence TypeScript.
`;

for (const name of ["llms.txt", "index.md"]) {
  const path = `${directory}/${name}`;
  const index = await readFile(path, "utf8");

  if (index.includes("## When to use Social SDK")) continue;

  // Insert after the "> summary" line that follows the title.
  const summary = index.match(/^> .*\n/m);

  if (!summary || summary.index === undefined)
    throw new Error(`${name} is missing the summary line the guidance follows.`);

  const end = summary.index + summary[0].length;

  await writeFile(path, `${index.slice(0, end)}${guidance}${index.slice(end).trimEnd()}\n${site}`);
  console.log(`Added agent guidance and site pages to ${name}.`);
}

// Blume defers each collapsed sidebar group's links to a fragment the sidebar
// script fetches on first open, so crawlers that don't run JavaScript miss them.
// apps/docs/sidebar-fragments.ts copies the fragments into every page; the
// groups stay closed, and opening one no longer needs a request.
const fragmentRoot = `${directory}/blume-nav/`;

function readFragment(src: string): string | undefined {
  if (!/^\/blume-nav\/[\w./-]+$/.test(src) || src.includes(".."))
    throw new Error(`Unexpected sidebar fragment URL ${src}.`);

  return texts.get(`${directory}${src}/index.html`);
}

let inlinedPages = 0;

let inlinedSections = 0;

for (const path of entries.filter(
  (path) => path.endsWith(".html") && !path.startsWith(fragmentRoot),
)) {
  const html = await readFile(path, "utf8");

  const { html: inlined, inlined: count } = inlineSidebarFragments(html, readFragment);

  if (count === 0) continue;

  await writeFile(path, inlined);
  inlinedPages++;
  inlinedSections += count;
}

console.log(`Inlined ${inlinedSections} sidebar section(s) into ${inlinedPages} docs page(s).`);

// Blume preloads Geist and uses it from the first paint, so on a slow phone the
// fonts hold back the first paint. Docs pages start in metric-matched
// fallbacks instead and switch to Geist after the first paint, the way the
// landing page loads its fonts.
//
// The sidebar's integration icons are images, and all of them load before the
// first paint even inside the closed mobile drawer. Lazy loading defers them
// until they're visible.
const deferredFontClass = "wf-geist";

// Blume's Geist fallback only names local("Arial"), which Android and most Linux
// systems don't have, so their first paint used an unadjusted system font that
// wrapped differently and shifted the page when Geist arrived. These faces cover
// the Arial clones and Roboto. size-adjust is the width of docs text in Geist
// over each font, measured in Chromium; the vertical metrics are Geist's own.
const geistFallbacks = [
  ["Geist Arial", ["Arial", "ArialMT", "Liberation Sans", "Arimo", "Helvetica"], 1.026],
  ["Geist Roboto", ["Roboto", "Roboto-Regular"], 1.029],
] as const;

const geistFallbackFaces = geistFallbacks
  .map(([family, locals, sizeAdjust]) => {
    const override = (metric: number) => `${((metric / sizeAdjust) * 100).toFixed(2)}%`;
    const src = locals.map((name) => `local("${name}")`).join(",");

    return `@font-face{font-family:"${family}";src:${src};size-adjust:${+(sizeAdjust * 100).toFixed(2)}%;ascent-override:${override(1.005)};descent-override:${override(0.295)};line-gap-override:0%}`;
  })
  .join("");

const geistFallbackFamilies = geistFallbacks.map(([family]) => `"${family}"`).join(",");

let deferredPages = 0;

for (const path of entries.filter((path) => path.endsWith(".html"))) {
  const html = await readFile(path, "utf8");

  if (!html.includes("--blume-ff-")) continue;

  const fonts = [
    ...new Set(
      [...html.matchAll(/@font-face\{font-family:("?)([^;"]+)\1;src:url\(/g)].map(
        (match) => match[2],
      ),
    ),
  ];

  let rewritten = 0;

  const deferred = html
    .replace(/<link rel="preload" href="[^"]*" as="font"[^>]*>/g, "")
    .replace(/:root\{(--blume-ff-[\w-]+):([^;}]+);\}/g, (rule, name: string, value: string) => {
      const [first = "", ...fallbacks] = value.split(",");

      if (!fonts.includes(first.replaceAll('"', ""))) return rule;

      rewritten++;

      if (name === "--blume-ff-geist") {
        const matched = [geistFallbackFamilies, ...fallbacks].join(",");

        return `${geistFallbackFaces}:root{${name}:${matched};}:root.${deferredFontClass}{${name}:${first},${matched};}`;
      }

      return `:root{${name}:${fallbacks.join(",")};}:root.${deferredFontClass}{${name}:${value};}`;
    })
    .replace(/<img (?![^>]*\bloading=)([^>]*\bsrc="\/integrations\/)/g, '<img loading="lazy" $1')
    .replace(
      "</head>",
      `<script>${fontLoader(
        deferredFontClass,
        fonts.map((font) => `400 1em "${font}"`),
      )}</script></head>`,
    );

  if (fonts.length === 0 || rewritten !== fonts.length)
    throw new Error(`Couldn't defer the Blume fonts in ${path}; check the generated font CSS.`);

  await writeFile(path, deferred);
  deferredPages++;
}

console.log(`Deferred Geist and lazy-loaded sidebar icons on ${deferredPages} docs page(s).`);
