// The social media APIs guide: the three ways a developer can post to social
// networks from code. Platform facts quote each platform's own docs, and provider
// descriptions quote each provider's own site, with the date they were read. No
// prices, user counts, or rankings. Zernio, Post for Me, PostFast, Postiz, and
// Buffer are supported backends and partners, so they are listed neutrally. The
// Social SDK sample type-checks against the published npm package and was run
// with a stubbed fetch on Node.js 24 and Bun.
import { escapeHtml } from "../_blog/render";
import type { Guide } from "./guides";

const fetched = "13 December 2026";

const metaFetched = "30 October 2026";

const instagramPublishing =
  "https://developers.facebook.com/documentation/instagram-platform/content-publishing";

const linkedinPosts =
  "https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api";

const tiktokPosting = "https://developers.tiktok.com/doc/content-posting-api-get-started";

const youtubeQuota = "https://developers.google.com/youtube/v3/determine_quota_cost";

const sdkExample = `import { createSocial, connectedAccountRef } from "@opencoredev/social-sdk";
import { bluesky } from "@opencoredev/social-sdk/bluesky";
import { x } from "@opencoredev/social-sdk/x";

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(\`Set \${name}\`);
  return value;
};

// Direct adapters: your own X app token and a Bluesky session, no intermediary.
const social = createSocial({
  backends: {
    x: x({ auth: { userId: env("X_USER_ID"), accessToken: env("X_ACCESS_TOKEN") } }),
    bluesky: bluesky({
      backend: "bluesky",
      auth: {
        service: "https://bsky.social",
        did: env("BLUESKY_DID"),
        accessJwt: env("BLUESKY_ACCESS_JWT"),
      },
    }),
  },
});

const result = await social.posts.publish({
  targets: [
    { account: connectedAccountRef({ backend: "x", platform: "x", accountId: env("X_USER_ID") }) },
    {
      account: connectedAccountRef({
        backend: "bluesky",
        platform: "bluesky",
        accountId: env("BLUESKY_DID"),
      }),
    },
  ],
  content: { text: "Release notes for v2 are up." },
});

// One typed outcome per destination; a failure on one network doesn't hide the other.
for (const outcome of result.outcomes) {
  console.log(outcome.account.platform, outcome.state);
}`;

const code = (source: string) => `<pre><code>${escapeHtml(source)}</code></pre>`;

type FaqItem = { readonly question: string; readonly answerHtml: string };

const faqItems: readonly FaqItem[] = [
  {
    question: "What is a social media API?",
    answerHtml:
      "An HTTP interface that lets code act on a social network: publish posts, upload media, read posts and comments, or fetch analytics, for an account that authorized your app.",
  },
  {
    question: "Is there a free social media API?",
    answerHtml:
      "It depends on the network. Bluesky needs no developer account or key. X bills pay-per-use and has no general free tier. Meta, LinkedIn, TikTok, and YouTube require app review, an audit, or quota limits before you can post publicly for other users; check each platform's terms for costs.",
  },
  {
    question: "What is a unified social media API?",
    answerHtml:
      "One API from a provider that posts to many networks for you. The provider stores the account connections and, for most networks, the platform apps.",
  },
  {
    question: "Can I post to several networks with one API call?",
    answerHtml:
      "Yes, through a unified API, or with a library such as Social SDK that sends one call to each network's own API and returns a result per network.",
  },
  {
    question: "Which social media APIs work with AI agents?",
    answerHtml:
      'Several unified providers ship MCP servers. Social SDK ships <code>@opencoredev/social-sdk/ai</code> and <code>@opencoredev/social-sdk/mcp</code> in npm 0.6.0, has an <a href="/docs/agents/integrate-social-sdk">agent integration guide</a>, and returns per-destination outcomes an agent can check before it retries.',
  },
];

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const faqHtml = faqItems
  .map(
    (item) => `            <dt>${escapeHtml(item.question)}</dt>
            <dd>
              ${item.answerHtml}
            </dd>`,
  )
  .join("\n");

export const socialMediaApisFaqJsonLd = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqItems.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: stripTags(item.answerHtml),
    },
  })),
}).replaceAll("<", "\\u003c")}</script>`;

export const socialMediaApis: Guide = {
  slug: "social-media-apis",
  title: "Social media APIs for developers in 2026",
  description:
    "Compare native social media APIs, unified posting APIs, and open-source TypeScript SDKs: access rules, limits, providers, and a tested 0.6.0 example.",
  summary:
    "Native platform APIs, unified posting APIs, and open-source libraries compared: what each platform requires before you can post, daily limits, the unified API providers, and a tested TypeScript example.",
  heading: "Social media APIs for developers",
  lede: "A social media API lets your server publish, read, or manage posts on a social network. Developers choose between three models: native platform APIs with your own apps, a unified social media API that hosts account connections, or an open-source library over direct adapters and managed backends.",
  published: "2026-10-30",
  updated: "2026-12-13",
  content: `
          <ul>
            <li><strong>Three models:</strong> call each network directly (most control, own app reviews), pay a unified API (fastest multi-network launch, vendor dependency), or use an open-source SDK like <a href="/docs/getting-started/installation">Social SDK</a> (MIT, Node.js 22.12+ and Bun) over direct adapters or <a href="/docs/backends">hosted backend adapters</a>.</li>
            <li><strong>Zero-key local test:</strong> start with the <a href="/docs/getting-started/mock-quickstart">offline mock quickstart</a>, compare direct vs hosted costs in the <a href="/tools/api-cost-calculator">API cost calculator</a>, or check post caps in the <a href="/tools/platform-limits">post limits checker</a>.</li>
            <li><strong>Hosted option:</strong> Social SDK is a library you run in your own server; teams waiting on hosted OAuth apps and token refresh can join the <a href="/cloud">Social SDK Cloud early-access waitlist</a>.</li>
          </ul>
          <p>
            Provider descriptions and LinkedIn, TikTok, and YouTube docs below were read on
            ${fetched}; Meta's Instagram publishing doc was read on ${metaFetched} (or see each
            linked guide for its fetch date). We don't list prices: they change often, so check
            each pricing page.
          </p>

          <h2 id="three-options">The three options</h2>
          <table>
            <caption>Summary: native platform APIs for one or two owned networks, unified APIs for fast multi-tenant launch, and open-source libraries for owning your apps and tokens behind one interface.</caption>
            <thead><tr><th>Best for</th><th>Option</th><th>What it means for you</th></tr></thead>
            <tbody>
              <tr><td>Native platform APIs for 1-2 networks you own</td><td>Native platform APIs</td><td>Your own developer app on each network, its own review, tokens, limits, and billing. No intermediary, most control, most work.</td></tr>
              <tr><td>Unified social media APIs for shipping many customer networks fast</td><td>Unified social media API</td><td>One provider, one API key, one request shape. The provider stores account connections and usually the platform apps, and passes on each network's rules.</td></tr>
              <tr><td>Open-source libraries for one TypeScript interface with your own apps</td><td>Open-source library</td><td>One interface in your code over the native APIs, with your own apps and tokens. Some libraries can also call a unified provider behind the same interface.</td></tr>
            </tbody>
          </table>
          <p>
            Most teams pick on two questions: who should own the platform apps and their review,
            and how many networks do you need on day one. One or two networks you control
            usually means native APIs. Many networks for many customers, fast, usually means a
            unified API.
          </p>

          <h2 id="how-to-post">How do I post to multiple social networks from TypeScript?</h2>
          <p>
            Install <code>@opencoredev/social-sdk</code> on your Node.js 22.12+ or Bun server,
            configure one backend per network (direct adapter or managed provider), and pass all
            account targets to one <code>social.posts.publish</code> call.
          </p>
          <ol>
            <li>Install <code>@opencoredev/social-sdk</code> and verify your first call locally with the <a href="/docs/getting-started/mock-quickstart">mock backend</a> before registering platform apps.</li>
            <li>Register developer apps for the direct networks you need (or obtain an API key from a supported <a href="/docs/backends">managed provider backend</a>) and keep tokens on your server.</li>
            <li>Check text and media limits per platform with the <a href="/tools/platform-limits">post limits checker</a> or split long posts with the <a href="/tools/thread-splitter">thread splitter</a>.</li>
            <li>Configure a <a href="/docs/concepts/idempotency">durable idempotency store</a>, call <code>social.posts.publish</code> with an <code>idempotencyKey</code>, and inspect each per-destination outcome (<code>published</code>, <code>accepted</code>, <code>processing</code>, <code>scheduled</code>, <code>failed</code>, or <code>unknown</code>) before retrying.</li>
          </ol>

          <h2 id="native">Native platform APIs: what each one requires</h2>
          <p>
            Every network runs its own API with its own access rules. Before your code can post
            for anyone outside your own test accounts, expect some form of app review on most of
            them.
          </p>
          <table>
            <thead><tr><th>Platform</th><th>What you need to post, and the main limit</th></tr></thead>
            <tbody>
              <tr><td><a href="/guides/x-api-pricing">X</a></td><td>A developer app and an OAuth 2.0 user token with <code>tweet.write</code>. Pay-per-use credits; no general free tier.</td></tr>
              <tr><td><a href="/guides/bluesky-api">Bluesky</a></td><td>No developer account or key. Log in as the account (app password or OAuth). About 1,666 new records an hour per account.</td></tr>
              <tr><td><a href="/guides/threads-api">Threads</a></td><td>A Meta app with <code>threads_content_publish</code>, App Review for users outside your app's roles. 250 API posts per profile per 24 hours.</td></tr>
              <tr><td><a href="/docs/platforms/instagram">Instagram</a></td><td>A professional (Business or Creator) account and a Meta app. 100 API-published posts per account in a moving 24 hours; a carousel counts as one.</td></tr>
              <tr><td><a href="/guides/facebook-page-access-token">Facebook Pages</a></td><td>A Meta app with <code>pages_manage_posts</code>, <code>pages_read_engagement</code>, and <code>pages_show_list</code>, plus a Page access token fetched from <code>/me/accounts</code> (<a href="/docs/platforms/facebook">Facebook adapter docs</a>).</td></tr>
              <tr><td><a href="/docs/platforms/linkedin">LinkedIn</a></td><td><code>w_member_social</code> to post as a member, or <code>w_organization_social</code> plus an admin or poster role on the Page.</td></tr>
              <tr><td><a href="/docs/platforms/tiktok">TikTok</a></td><td>A TikTok app with <code>video.publish</code>. Until TikTok audits the app, everything it posts is private.</td></tr>
              <tr><td><a href="/docs/platforms/youtube">YouTube</a></td><td>A Google Cloud project and an OAuth token with <code>youtube.upload</code>. 100 <code>videos.insert</code> calls a day by default.</td></tr>
            </tbody>
          </table>
          <p>
            Sources: <a href="${instagramPublishing}">Instagram content publishing</a> (updated
            20 October 2026, read ${metaFetched}), <a href="${linkedinPosts}">LinkedIn Posts API</a>,
            <a href="${tiktokPosting}">TikTok Content Posting API</a>, and
            <a href="${youtubeQuota}">YouTube quota costs</a> (read ${fetched}). The X, Bluesky,
            Threads, and Facebook Pages rows summarise our guides to those APIs, which cite their
            sources and dates. The <a href="/tools/platform-limits">post limits checker</a> puts
            every platform's text, image, and video limits in one table and checks a post against
            them.
          </p>
          <p>
            Native APIs also differ in shape. Instagram and Threads publish in two steps (create
            a container, then publish it), TikTok asks the creator to confirm privacy and consent
            first, YouTube uploads are resumable, and Bluesky writes a record to the account's
            repository. That is most of the work a unified API or a library hides.
          </p>

          <h2 id="unified">Unified social media APIs</h2>
          <p>
            A unified API provider stores your users' account connections and, for most
            networks, registers the platform apps and passes their reviews. Some ask you to bring
            your own developer app for certain networks, so check each provider's docs per
            platform. You send one request and the provider fans it out. The trade-off is a
            dependency: the provider's coverage, limits, and pricing become yours. Social SDK
            supports Zernio, Post for Me, PostFast, Postiz, and Buffer as optional backends
            (Zernio, PostFast, and Postiz also sponsor Social SDK). Below is how providers
            describe themselves on their own sites (read ${fetched}):
          </p>
          <table>
            <caption>Overview by fit: Ayrshare for broad 14-network SaaS profiles, Zernio for agent marketing infrastructure, Post for Me for unified developer posting, Outstand for agent schedulers, Upload-Post for video-heavy multi-network posting, bundle.social for publishing plus DMs, Blotato for MCP agent workflows, Rizamo for agents that also answer comments and messages, and Postiz or Mixpost for self-hosted schedulers.</caption>
            <thead><tr><th>Best for</th><th>Provider</th><th>Model and focus</th></tr></thead>
            <tbody>
              <tr><td>Ayrshare for 14-network SaaS profiles and linking URLs</td><td><a href="https://www.ayrshare.com">Ayrshare</a></td><td>Hosted unified API for publishing, scheduling, analytics, and MCP; bills per active social profile; requires your own X app (<a href="/guides/ayrshare-alternatives">Ayrshare alternatives</a>).</td></tr>
              <tr><td>Zernio for agent marketing infrastructure behind one key</td><td><a href="https://zernio.com">Zernio</a></td><td>Hosted API and MCP server covering social, ads, inbox, WhatsApp, SMS, and calls (getlate.dev redirects there). Supported Social SDK backend.</td></tr>
              <tr><td>Post for Me for multi-network posting across 9 platforms</td><td><a href="https://www.postforme.dev">Post for Me</a></td><td>Hosted developer API to post and schedule across TikTok, Instagram, Facebook, X, LinkedIn, YouTube, Threads, Pinterest, and Bluesky. Supported Social SDK backend.</td></tr>
              <tr><td>Outstand for AI agent schedulers and analytics dashboards</td><td><a href="https://www.outstand.so">Outstand</a></td><td>Hosted unified API posting to X, LinkedIn, Instagram, and 11 more platforms, aimed at agents, schedulers, and analytics dashboards.</td></tr>
              <tr><td>Upload-Post for one-call posting across TikTok, Instagram, YouTube, and more</td><td><a href="https://www.upload-post.com">Upload-Post</a></td><td>Hosted posting API with Python and JavaScript SDKs covering TikTok, Instagram, YouTube, and 19 more platforms.</td></tr>
              <tr><td>bundle.social for unified publishing plus Meta DMs and TikTok comments</td><td><a href="https://bundle.social">bundle.social</a></td><td>Hosted unified API for publishing, analytics, comments, Instagram and Facebook DMs, and TikTok comments.</td></tr>
              <tr><td>Blotato for AI agent publishing across 11 platforms with MCP</td><td><a href="https://www.blotato.com">Blotato</a></td><td>Hosted social media API and MCP server aimed at AI agents, ChatGPT, and Claude.</td></tr>
              <tr><td>Rizamo for AI agents that publish, measure, and answer comments and messages</td><td><a href="https://rizamo.com">Rizamo</a></td><td>Hosted social media API and remote MCP server for AI agents, free for 2 connected accounts, with a webhook when anything changes.</td></tr>
              <tr><td>Postiz for a self-hosted or cloud open-source scheduler with API</td><td><a href="https://postiz.com">Postiz</a></td><td>Open-source (AGPL-3.0) scheduling platform you can self-host or use on Postiz Cloud. Supported Social SDK backend.</td></tr>
              <tr><td>PostFast for scheduled multi-platform posting with an API</td><td><a href="https://postfa.st">PostFast</a></td><td>Hosted scheduling platform with a developer API across major networks. Supported Social SDK backend.</td></tr>
              <tr><td>Buffer for teams already scheduling in Buffer with GraphQL access</td><td><a href="/guides/buffer-api">Buffer</a></td><td>Hosted scheduler with a GraphQL API. Supported Social SDK backend.</td></tr>
              <tr><td>Mixpost for self-hosted Laravel social media management</td><td><a href="https://mixpost.app">Mixpost</a></td><td>Self-hosted scheduler; MIT Lite edition covers Facebook Pages, X, and Mastodon, while the API and MCP live in paid Pro and Enterprise editions.</td></tr>
            </tbody>
          </table>
          <p>
            Enterprise suites such as Hootsuite and Sprout Social also offer APIs for teams
            already standardized on their dashboards.
          </p>

          <h2 id="libraries">Open-source libraries</h2>
          <p>
            A library keeps you on the native APIs but saves you writing each client. Per-platform
            libraries cover one network well: <code>twitter-api-v2</code> for X,
            <code>@atproto/api</code> for Bluesky, and <code>googleapis</code> for YouTube.
            Meta's Graph API (Instagram, Threads, Facebook) is plain HTTPS, so most teams call it
            with <code>fetch</code>.
          </p>
          <p>
            <a href="/">Social SDK</a> (OpenCore's server-only <code>@opencoredev/social-sdk</code>,
            distinct from Discord Social SDK and social.plus) is an open-source (MIT) TypeScript
            library that puts many networks behind one <code>posts.publish</code> call. In the
            published 0.6.0 npm release, it ships direct adapters for eight platforms (X,
            Bluesky, Threads, Instagram, Facebook Pages, LinkedIn, TikTok, and YouTube), so the
            platform apps and tokens stay yours, and it can also run the same call through
            optional managed backends (Zernio, Post for Me, PostFast, Postiz, and Buffer). It
            includes an app-owned <code>SocialScheduler</code> in
            <code>@opencoredev/social-sdk/server</code> that uses a store you provide and runs
            when your app calls <code>runDue()</code>, with no background worker or hosted
            service. A completed <code>publish</code> returns one typed outcome per destination,
            including <code>unknown</code> when a write may or may not have landed, so your code
            can check before it retries instead of posting twice.
          </p>

          <h2 id="example">Posting to two networks from TypeScript</h2>
          <p>
            This posts the same text to X and Bluesky with Social SDK's direct adapters. A
            managed backend uses the same <code>publish</code> call shape, but its accounts are
            the provider's account references and each provider adds its own requirements (the
            backend pages list them), so moving between them is a mapping step, not a rewrite.
          </p>
          <pre><code>npm install @opencoredev/social-sdk</code></pre>
          ${code(sdkExample)}
          <p>
            We type-checked this against <code>@opencoredev/social-sdk</code> 0.6.0 from npm and
            ran it on ${fetched} on Node.js 24 and Bun with a stub <code>fetch</code>. It made one
            <code>POST https://api.x.com/2/tweets</code> and one
            <code>com.atproto.repo.createRecord</code> call to <code>bsky.social</code>, and
            printed <code>x published</code> and <code>bluesky published</code>. To try it with no
            keys at all, use the <a href="/docs/getting-started/mock-quickstart">mock backend</a>.
            The <a href="/docs/platforms">platforms overview</a> adds Threads to the same call,
            and <a href="/docs/backends">hosted backend docs</a> compare the providers. To call it
            from a web app, follow the <a href="/docs/integrations/nextjs">Next.js</a>,
            <a href="/docs/integrations/hono">Hono</a>,
            <a href="/docs/integrations/express">Express</a>, or
            <a href="/docs/integrations/tanstack-start">TanStack Start</a> recipe; to send posts
            later, use <a href="/docs/integrations/inngest">Inngest</a> or
            <a href="/docs/integrations/trigger-dev">Trigger.dev</a>.
          </p>

          <h2 id="choose">How to choose</h2>
          <ul>
            <li><strong>One or two networks, your own accounts:</strong> the native API, or a per-platform library.</li>
            <li><strong>Many networks for your customers, shipped this week:</strong> a unified API, after checking its platform list and how account connections work.</li>
            <li><strong>Many networks, but you want to own the apps and tokens:</strong> an open-source multi-platform library.</li>
            <li><strong>Your team already schedules in a tool:</strong> that scheduler's API.</li>
            <li><strong>Not sure yet:</strong> a library that supports both direct adapters and managed backends lets you start on one and move later.</li>
          </ul>

          <h2 id="faq">Common questions</h2>
          <dl class="faq">
${faqHtml}
          </dl>

          <h2 id="sources">Sources</h2>
          <p>Provider home pages and platform docs read on ${fetched} (Instagram read on ${metaFetched}):</p>
          <ul>
            <li><a href="${instagramPublishing}">Instagram content publishing</a> (updated 20 October 2026, read ${metaFetched}): professional accounts, the 100-post 24-hour limit</li>
            <li><a href="${linkedinPosts}">LinkedIn Posts API</a>: <code>w_member_social</code>, <code>w_organization_social</code>, Page roles</li>
            <li><a href="${tiktokPosting}">TikTok Content Posting API: get started</a>: <code>video.publish</code>, private posting until audit</li>
            <li><a href="${youtubeQuota}">YouTube Data API quota costs</a>: the default 100 <code>videos.insert</code> calls a day</li>
            <li>Provider home pages linked in <a href="#unified">Unified social media APIs</a>: how each provider describes its product</li>
            <li>Our <a href="/guides/x-api-pricing">X API pricing</a>, <a href="/guides/bluesky-api">Bluesky API</a>, <a href="/guides/threads-api">Threads API</a>, and <a href="/guides/facebook-page-access-token">Facebook Page access token</a> guides, for those rows</li>
          </ul>`,
};
