// Multi-tenant SaaS social media API guide: compares direct multi-tenant OAuth,
// pluggable managed backends, and Social SDK Cloud (early-access waitlist only)
// for teams adding social capabilities to customer workspaces. Third-party facts
// quote each vendor's public page with the date read; no invented prices or
// unreleased Cloud pricing. Zernio, PostFast, Postiz, Post for Me, and Buffer
// are supported backends and partners, never rivals. The Social SDK sample
// type-checks and runs offline against published @opencoredev/social-sdk@0.6.0.
import { escapeHtml } from "../_blog/render";
import type { Guide } from "./guides";

const fetched = "8 December 2026";

const ayrshareSaas = "https://www.ayrshare.com/use-cases/saas-platforms";

const ayrsharePricing = "https://www.ayrshare.com/pricing";

const ayrshareXKeys =
  "https://www.ayrshare.com/docs/dashboard/connect-social-accounts/x-twitter-byo-keys";

const bundleSaas = "https://bundle.social/social-media-api-for-saas";

const postForMeSaas = "https://postforme.dev/solutions/saas-products";

const bufferLimits = "https://developers.buffer.com/guides/api-limits.md";

const postizDocs = "https://docs.postiz.com/public-api/introduction";

const zernioOpenApi = "https://zernio.com/openapi.yaml";

const postfastDocs = "https://postfa.st/docs";

const metaThreads = "https://developers.facebook.com/documentation/threads/get-started";

const metaInstagram =
  "https://developers.facebook.com/documentation/instagram-platform/content-publishing";

const tiktokPosting = "https://developers.tiktok.com/doc/content-posting-api-get-started";

const linkedinPosts =
  "https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api";

const xPricing = "https://docs.x.com/x-api/getting-started/pricing";

const multiTenantExample = `import {
  SocialError,
  connectedAccountRef,
  createSocial,
  type AuthorizationPolicy,
  type ConnectedAccountRef,
} from "@opencoredev/social-sdk";
import {
  ConnectionManager,
  MemoryConnectionStore,
  type ConnectionGrant,
  type ConnectionProvider,
} from "@opencoredev/social-sdk/server";
import { MemoryIdempotencyStore, mockBackend } from "@opencoredev/social-sdk/testing";

const callbackUrl = "https://app.example.com/api/social/callback";
const grants: ConnectionGrant[] = [];

// 1. Run the OAuth connect flow per tenant and principal on the server.
const manager = new ConnectionManager({ store: new MemoryConnectionStore() });
const provider: ConnectionProvider = {
  async start({ state }) {
    return { authorizationUrl: \`https://provider.example/oauth?state=\${state}\` };
  },
  async complete() {
    return [
      {
        ref: connectedAccountRef({ backend: "mock", platform: "x", accountId: "acct_acme_x" }),
        displayName: "@acme",
      },
    ];
  },
};

const started = await manager.begin({
  backend: "mock",
  tenantId: "tenant_acme",
  principalId: "user_1",
  platforms: ["x"],
  capabilities: ["posts.publish"],
  redirectUri: callbackUrl,
  allowedRedirectUris: [callbackUrl],
  provider,
});

const discovered = await manager.discover({
  attemptId: started.attempt.id,
  tenantId: "tenant_acme",
  principalId: "user_1",
  callbackUrl: \`\${callbackUrl}?code=demo&state=\${started.attempt.state}\`,
  returnedState: started.attempt.state,
  allowedRedirectUris: [callbackUrl],
  provider,
});

const committed = await manager.select({
  attemptId: started.attempt.id,
  tenantId: "tenant_acme",
  principalId: "user_1",
  selectedAccountIds: discovered.map((item) => item.ref.accountId),
});
grants.push(...committed);

const targetAccount = committed[0]?.account;
if (!targetAccount) throw new Error("Expected at least one selected account");

// 2. Enforce tenant, principal, and operation grants on every facade call.
// Shared workspaces can replace the principalId equality check with a server-side membership lookup.
const sameAccount = (a: ConnectedAccountRef, b: ConnectedAccountRef): boolean =>
  a.backend === b.backend && a.platform === b.platform && a.accountId === b.accountId;

const policy: AuthorizationPolicy = {
  async authorizeTargets({ operation, accounts, context }) {
    const tenantId = context.authorization?.tenantId;
    const principalId = context.authorization?.principalId;
    return accounts.map((account) => ({
      account,
      allowed:
        tenantId !== undefined &&
        principalId !== undefined &&
        grants.some(
          (grant) =>
            grant.tenantId === tenantId &&
            grant.principalId === principalId &&
            grant.capabilities.includes(operation) &&
            sameAccount(grant.account, account),
        ),
    }));
  },
};

const social = createSocial({
  backends: { mock: mockBackend({ scenario: "immediate-text-success" }) },
  authorization: policy,
  idempotencyStore: new MemoryIdempotencyStore(),
});

// Authorized owner in tenant_acme succeeds and gets one outcome per destination.
const result = await social.posts.publish(
  {
    targets: [{ account: targetAccount }],
    content: { text: "Release notes for v2 are live." },
    idempotencyKey: "draft_42",
  },
  { authorization: { tenantId: "tenant_acme", principalId: "user_1" } },
);
console.log("tenant_acme/user_1:", result.outcomes[0]?.state);

// Both another user in the same tenant and another tenant are denied.
for (const caller of [
  { tenantId: "tenant_acme", principalId: "user_2" },
  { tenantId: "tenant_other", principalId: "user_9" },
]) {
  try {
    await social.posts.publish(
      {
        targets: [{ account: targetAccount }],
        content: { text: "Unauthorized attempt." },
        idempotencyKey: \`draft_\${caller.principalId}\`,
      },
      { authorization: caller },
    );
    throw new Error("Expected unauthorized error");
  } catch (error) {
    if (error instanceof SocialError) {
      console.log(\`\${caller.tenantId}/\${caller.principalId}:\`, error.code);
    } else {
      throw error;
    }
  }
}`;

const code = (source: string) => `<pre><code>${escapeHtml(source)}</code></pre>`;

export type FaqItem = {
  readonly question: string;
  readonly answer: string;
};

export const socialMediaApiForSaasFaq: readonly FaqItem[] = [
  {
    question: "What is the easiest way to add social media capabilities to a SaaS app?",
    answer:
      "Start with a managed backend behind Social SDK if you need to ship before clearing Meta and TikTok App Review, or use Social SDK direct adapters with ConnectionManager and AuthorizationPolicy if you already have platform apps and want zero per-profile vendor fees. Both routes run on npm 0.6.0 today and keep the same TypeScript publish and outcome contract.",
  },
  {
    question: "How do I prevent one SaaS tenant from posting to another tenant's social account?",
    answer:
      "Configure an AuthorizationPolicy in createSocial and read tenantId and principalId from your authenticated server session, never from the request body. Every facade call checks that policy against your server-owned ConnectionGrant records before dispatch and throws unauthorized if any target account is denied.",
  },
  {
    question: "Can I offer white-label social OAuth without paying per-profile API fees?",
    answer:
      "Yes. With Social SDK direct adapters on npm 0.6.0, customers authorize your own platform OAuth apps directly, so your product name appears on the consent screen and no middleware vendor charges per connected profile. You still register developer apps, pass platform reviews, and pay any fees a network charges directly, such as X API credits.",
  },
  {
    question: "Do I have to pass Meta and TikTok App Review before launching?",
    answer:
      "Only when you call Meta or TikTok directly through your own developer apps. If you route those networks through a supported managed backend such as Zernio, PostFast, Postiz Cloud, Post for Me, or Buffer behind Social SDK, the provider owns the platform apps while your codebase keeps one TypeScript interface.",
  },
  {
    question: "Is Social SDK Cloud live today for hosted multi-tenant OAuth?",
    answer:
      "No. Social SDK Cloud is in early development and only accepting early-access waitlist signups at /cloud, with no live hosted OAuth apps, hosted token refresh, or published pricing yet. Use direct adapters or a supported managed backend in npm 0.6.0 for production apps today.",
  },
];

export const socialMediaApiForSaasFaqJsonLd = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: socialMediaApiForSaasFaq.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
}).replaceAll("<", "\\u003c")}</script>`;

const faqHtml = socialMediaApiForSaasFaq
  .map(
    (item) =>
      `<dt>${escapeHtml(item.question)}</dt>\n            <dd>${escapeHtml(item.answer)}</dd>`,
  )
  .join("\n            ");

export const socialMediaApiForSaas: Guide = {
  slug: "social-media-api-for-saas",
  title: "Social media API for SaaS: multi-tenant guide",
  description:
    "Compare three ways to add social media posting to a multi-tenant SaaS: direct OAuth, managed backends, and Social SDK Cloud, with tested TypeScript.",
  summary:
    "How to let SaaS customers connect social accounts and publish safely across tenants: direct OAuth, pluggable managed backends, and Social SDK Cloud compared.",
  heading: "Add social media capabilities to your SaaS users: multi-tenant guide",
  lede: "To add social posting for SaaS users, pick between direct multi-tenant OAuth (your apps, zero per-profile vendor fees) and a pluggable managed backend behind one TypeScript client (faster launch without waiting on Meta or TikTok App Review). Both ship in npm 0.6.0 today.",
  published: "2026-12-08",
  updated: "2026-12-08",
  content: `
          <ul>
            <li><strong>Direct multi-tenant OAuth (live on npm 0.6.0):</strong> Users authorize your own apps via <code>ConnectionManager</code> and <code>AuthorizationPolicy</code>, storing tokens in your own database (with tokens encrypted at rest when you configure <code>createEncryptedCredentialStore</code> with a credential envelope store).</li>
            <li><strong>Pluggable managed backends (live on npm 0.6.0):</strong> Route through Zernio, PostFast, Postiz, Post for Me, or Buffer behind the same SDK client so you skip app reviews without vendor lock-in.</li>
            <li><strong>Social SDK Cloud (early-access waitlist only):</strong> Hosted OAuth apps, token refresh, and scheduling from OpenCore are in development; <a href="/cloud">join the Social SDK Cloud early-access list</a> if you do not want to run OAuth yourself.</li>
          </ul>

          <p>
            Multi-tenant social features fail in predictable ways: one workspace posting to another tenant's account, duplicate posts on network retries, and vendor bills that grow every time a customer connects a profile. Before picking an approach, check the <a href="/docs/authentication">connect-account lifecycle docs</a>, the <a href="/docs/concepts/tenant-authorization">tenant authorization policy guide</a>, the <a href="/docs/backends">pluggable managed backends reference</a>, and the <a href="/tools/api-cost-calculator">social media API cost calculator</a>. If you are already evaluating hosted providers, see the <a href="/guides/ayrshare-alternatives">Ayrshare alternatives comparison</a>.
          </p>

          <h2 id="architectures">Compare the architectures for multi-tenant SaaS</h2>
          <p>
            Every multi-tenant SaaS social integration comes down to who owns the platform OAuth apps, where tokens sit, and how costs scale as customers connect accounts.
          </p>
          <table>
            <caption>Best for: Direct multi-tenant OAuth for white-label SaaS avoiding per-profile fees; pluggable managed backends for fast launches without Meta or TikTok App Review; standalone hosted APIs for turnkey connect UIs; Social SDK Cloud for teams waiting on OpenCore-hosted OAuth.</caption>
            <thead>
              <tr>
                <th>Architecture</th>
                <th>Best for</th>
                <th>Platform apps &amp; reviews</th>
                <th>Token storage &amp; tenant isolation</th>
                <th>Cost model</th>
                <th>Status (${fetched})</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Direct multi-tenant OAuth</strong><br /><code>@opencoredev/social-sdk@0.6.0</code></td>
                <td>Direct multi-tenant OAuth for teams that want white-label consent screens and zero per-profile vendor fees</td>
                <td>You register your own apps and pass Meta, TikTok, and LinkedIn reviews</td>
                <td>Your database (Postgres, SQLite, Redis, Supabase, Convex, Neon, SurrealDB) with <code>AuthorizationPolicy</code> and <code>createEncryptedCredentialStore</code></td>
                <td>MIT open-source library; you pay only direct platform charges (such as X pay-per-use credits)</td>
                <td>Live today on npm <code>0.6.0</code></td>
              </tr>
              <tr>
                <td><strong>Pluggable managed backends</strong><br />Zernio, PostFast, Postiz, Post for Me, Buffer</td>
                <td>Managed backends behind Social SDK for SaaS teams skipping Meta and TikTok App Review without locking code to one vendor</td>
                <td>Managed provider owns platform apps (except self-hosted Postiz, where you register your own apps)</td>
                <td>Provider holds tokens; your server maps provider accounts to tenants via <code>AuthorizationPolicy</code></td>
                <td>MIT SDK plus the partner backend's own plan directly</td>
                <td>Live today on npm <code>0.6.0</code></td>
              </tr>
              <tr>
                <td><strong>Standalone hosted SaaS APIs</strong><br />Ayrshare, bundle.social</td>
                <td>Standalone hosted APIs for teams that want a vendor-hosted connect URL and single vendor support</td>
                <td>Vendor owns most platform apps (Ayrshare still requires your own X app since March 31, 2026)</td>
                <td>Vendor isolates profiles (for example Ayrshare <code>Profile-Key</code>); your server enforces caller ownership</td>
                <td>Vendor SaaS subscription, per-profile or tiered plans</td>
                <td>Live third-party services</td>
              </tr>
              <tr>
                <td><strong>Social SDK Cloud</strong></td>
                <td>Social SDK Cloud for teams waiting on OpenCore-hosted OAuth apps, encrypted refresh, and scheduling</td>
                <td>Planned hosted platform apps run by OpenCore</td>
                <td>Planned encrypted refresh and server-side isolation</td>
                <td>Not published yet</td>
                <td>Early-access waitlist only at <code>/cloud</code></td>
              </tr>
            </tbody>
          </table>

          <h2 id="direct-oauth">Option 1: Direct multi-tenant OAuth (live on npm 0.6.0)</h2>
          <p>
            Direct adapters give your SaaS true white-label OAuth: customers see your product name on every consent screen, credentials stay in your own database (encrypted at rest when you configure <code>createEncryptedCredentialStore</code>), and adding a thousand customer accounts adds zero middleware fees.
          </p>
          <p>
            Published <code>@opencoredev/social-sdk@0.6.0</code> ships eight direct adapters: Bluesky, Facebook Pages, Instagram, LinkedIn, Threads, TikTok, X, and YouTube. (Pinterest is implemented on the repository's <code>main</code> branch and is not exported in npm <code>0.6.0</code> yet.) Under <code>@opencoredev/social-sdk/server</code>, the package includes:
          </p>
          <ul>
            <li><strong>OAuth lifecycle and web routes.</strong> <code>ConnectionManager</code> and framework-neutral <code>createOAuthConnectHandlers</code> handle <code>begin</code>, <code>callback</code>, <code>select</code>, and <code>disconnect</code>, keeping PKCE verifiers and secret provider state on the server and correlating attempts through an HttpOnly <code>__Host-</code> cookie.</li>
            <li><strong>Server-enforced tenant grants.</strong> Pass an <code>AuthorizationPolicy</code> to <code>createSocial</code> so every publish, read, comment, message, and analytics call checks your server-owned <code>ConnectionGrant</code> table (tenant, principal or workspace membership, and operation) before dispatch. Without a policy, the client skips authorization checks.</li>
            <li><strong>Durable stores and application-configured encryption.</strong> <code>createSqlStores</code> (Postgres and SQLite) and <code>createRedisStores</code> persist connection attempts, grants, idempotency claims, and credentials, but store credentials in plaintext by default in <code>0.6.0</code>. To encrypt credentials at rest with AES-256-GCM, construct a <code>DurableCredentialStore</code> on <code>stores.driver</code> with an envelope codec backed by <code>parseEncryptedCredentialEnvelope</code>, then wrap that envelope store with <code>createEncryptedCredentialStore</code> and your application key resolver (see the durable storage section of the authentication docs). Step-by-step storage recipes cover <a href="/docs/integrations/supabase">Supabase Postgres</a>, <a href="/docs/integrations/convex">Convex tables</a>, <a href="/docs/integrations/neon">Neon Postgres</a>, and <a href="/docs/integrations/surrealdb">SurrealDB live queries</a>.</li>
            <li><strong>App-owned scheduling and retries.</strong> <code>SocialScheduler</code> and <code>OutcomeReconciler</code> run inside your own job runner, with guides for <a href="/docs/integrations/trigger-dev">Trigger.dev tasks</a>, <a href="/docs/integrations/inngest">Inngest durable steps</a>, and <a href="/docs/integrations/restate">Restate objects</a>.</li>
          </ul>
          <p>
            <strong>Honest tradeoff:</strong> You own every developer app and approval queue. Threads and Instagram require Meta App Review for external users, TikTok requires an audit before posts are public, LinkedIn Page posting requires Community Management API access, and X bills API calls from prepaid credits. Model monthly platform costs against per-profile APIs with the cost calculator linked above.
          </p>

          <h2 id="managed-backends">Option 2: Pluggable managed backends (live on npm 0.6.0)</h2>
          <p>
            If your product needs to launch this week instead of waiting on Meta and TikTok reviews, route the same Social SDK client through a supported managed backend: <a href="/docs/backends/zernio">Zernio backend</a>, <a href="/docs/backends/postfast">PostFast backend</a>, <a href="/docs/backends/postiz">Postiz backend</a>, <a href="/docs/backends/post-for-me">Post for Me backend</a>, or <a href="/docs/backends/buffer">Buffer backend</a>. Zernio, PostFast, and Postiz sponsor Social SDK and are supported partner backends; every adapter follows the same typed outcome and authorization rules.
          </p>
          <ul>
            <li><strong>Hosted connect links and managed apps.</strong> Zernio (<code>zernioNative.createConnection</code>), PostFast (<code>native.createConnectLink</code>), Postiz Cloud (<code>native.createConnectLink</code>), and Post for Me (<code>native.createConnection</code>) hold the social platform apps and offer hosted connect links so customers can link accounts without your team passing platform reviews first. Postiz can also be self-hosted (AGPL-3.0) with your own apps. Buffer fits teams whose users already manage channels in Buffer, via an API key or Buffer OAuth app (Buffer Free API-key limits are 150 requests per 15 minutes, 600 per 24 hours, and 1,000 per channel per 30 days, up to 3,000, checked ${fetched} against <a href="${bufferLimits}">Buffer API limits</a>; Postiz Cloud limits create-post calls to 100 per hour, checked against <a href="${postizDocs}">Postiz API docs</a>).</li>
            <li><strong>Mix routes in one client.</strong> You can register multiple backends under <code>createSocial({ backends })</code>, for example routing Bluesky directly while sending Meta and TikTok through a managed backend, using the same <code>social.posts.publish</code> call and <code>AuthorizationPolicy</code>.</li>
            <li><strong>Honest migration boundary.</strong> Keeping one SDK interface avoids rewriting your publishing logic, error handling, and tenant authorization later, but moving a customer from one backend to another still requires that customer to reconnect their accounts because OAuth tokens and provider IDs do not transfer between vendors.</li>
          </ul>

          <h2 id="social-sdk-cloud">Option 3: Social SDK Cloud (early-access waitlist only)</h2>
          <p>
            Some teams want the Social SDK programming model without registering OAuth apps or operating encrypted token refresh themselves. Social SDK Cloud is OpenCore's planned hosted service for platform apps, token refresh, scheduling, and retries. It is <strong>not open yet</strong>, has no live hosted OAuth endpoints, and has no published pricing. Join the early-access list on <code>/cloud</code> to hear when it opens, and use direct adapters or a supported managed backend in npm <code>0.6.0</code> for anything shipping today.
          </p>

          <h2 id="how-to">How do you add multi-tenant social posting to a SaaS app?</h2>
          <p>
            Resolve the tenant from your authenticated server session, connect accounts per tenant through <code>ConnectionManager</code> (or a managed backend), enforce grants with an <code>AuthorizationPolicy</code>, and publish with a durable <code>idempotencyKey</code>.
          </p>
          <ol>
            <li><strong>Authenticate on the server.</strong> Derive <code>tenantId</code> and <code>principalId</code> from your verified session cookie or token, never from a browser request body.</li>
            <li><strong>Connect and discover accounts.</strong> Call <code>manager.begin</code> with explicit <code>capabilities</code>, handle the OAuth redirect with <code>manager.discover</code>, and commit the user's chosen accounts with <code>manager.select</code> so browser-supplied IDs cannot forge grants.</li>
            <li><strong>Attach an <code>AuthorizationPolicy</code>.</strong> Pass a policy to <code>createSocial</code> that checks your server-owned <code>ConnectionGrant</code> rows (tenant, principal or workspace role, and operation) on every call and rejects unauthorized requests with <code>unauthorized</code>.</li>
            <li><strong>Publish with idempotency and inspect outcomes.</strong> Pass your draft ID as <code>idempotencyKey</code> with a durable <code>idempotencyStore</code>, then handle each destination's state (<code>published</code>, <code>accepted</code>, <code>processing</code>, <code>scheduled</code>, <code>failed</code>, <code>not-submitted</code>, <code>cancelled</code>, or <code>unknown</code>) individually.</li>
            <li><strong>Schedule from your own runner.</strong> Drive future posts and uncertain-delivery reconciliation from Trigger.dev, Inngest, Restate, or cron using <code>SocialScheduler</code> and <code>OutcomeReconciler</code>.</li>
          </ol>

          <p>
            The runnable example below runs offline with <code>mockBackend</code> against published <code>@opencoredev/social-sdk@0.6.0</code> (type-checked with <code>tsc --strict</code>). In production, replace <code>MemoryConnectionStore</code> and <code>MemoryIdempotencyStore</code> with <code>createSqlStores</code> or <code>createRedisStores</code>. Both drivers persist credentials in plaintext by default in <code>0.6.0</code>, so configure a <code>DurableCredentialStore</code> on <code>stores.driver</code> with an envelope codec using <code>parseEncryptedCredentialEnvelope</code> before wrapping it with <code>createEncryptedCredentialStore</code> and your application encryption key.
          </p>
          ${code(multiTenantExample)}

          <h2 id="faq">Common questions</h2>
          <dl class="faq">
            ${faqHtml}
          </dl>

          <h2 id="sources">Sources</h2>
          <p>Platform and vendor documentation checked on ${fetched}:</p>
          <ul>
            <li><a href="${metaThreads}">Meta Threads API: Get started</a> and <a href="${metaInstagram}">Meta Instagram Platform: Content publishing</a>: App Review and permission requirements for external users</li>
            <li><a href="${tiktokPosting}">TikTok Content Posting API: Get started</a>: audit requirement before posts are publicly visible</li>
            <li><a href="${linkedinPosts}">LinkedIn Posts API</a>: Community Management API access for member and Page publishing</li>
            <li><a href="${xPricing}">X API pay-per-usage pricing and credits</a>: prepaid credit billing for X API writes and reads</li>
            <li><a href="${zernioOpenApi}">Zernio OpenAPI specification</a> and <a href="${postfastDocs}">PostFast API documentation</a>: hosted connect links and managed workspace accounts</li>
            <li><a href="${postizDocs}">Postiz Public API overview</a>: connect links, Postiz Cloud 100 create-post requests/hour limit, and self-hosted <code>API_LIMIT</code></li>
            <li><a href="${postForMeSaas}">Post for Me: Social Media Integration API for SaaS Products</a>: managed multi-platform publishing and OAuth flows</li>
            <li><a href="${bufferLimits}">Buffer API limits</a>: per-plan API-key request limits and OAuth app rate-limit scaling</li>
            <li><a href="${ayrshareSaas}">Ayrshare for SaaS platforms</a>, <a href="${ayrsharePricing}">Ayrshare pricing</a>, and <a href="${ayrshareXKeys}">Ayrshare: set up your own X API key</a>: User Profiles, <code>Profile-Key</code> isolation, per-profile billing, and the March 31, 2026 own X app requirement</li>
            <li><a href="${bundleSaas}">bundle.social: Social Media API for SaaS</a>: hosted publishing workflows and plan structure</li>
          </ul>`,
};
