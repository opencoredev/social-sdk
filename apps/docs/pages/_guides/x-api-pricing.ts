// The X API pricing guide. Prices, credits, and limits quote X's developer docs
// at docs.x.com with the date they were read, and never promise a price. The
// Social SDK example type-checks against the published npm package and was run
// against a stubbed fetch.
import { escapeHtml } from "../_blog/render";
import type { Guide } from "./guides";

const fetched = "10 December 2026";

const tested = "10 December 2026";

const docs = "https://docs.x.com";

const pricing = `${docs}/x-api/getting-started/pricing`;

const freeCredits = `${docs}/x-api/getting-started/free-credits`;

const rateLimits = `${docs}/x-api/fundamentals/rate-limits`;

const usage = `${docs}/x-api/fundamentals/post-cap`;

const changelog = `${docs}/changelog`;

const activity = `${docs}/x-api/activity/introduction`;

const createPostRef = `${docs}/x-api/posts/create-post`;

const enterpriseForm = `${docs}/forms/enterprise-api-interest`;

const gettingAccess = `${docs}/x-api/getting-started/getting-access`;

const errors = `${docs}/x-api/fundamentals/response-codes-and-errors`;

const createPost = `curl -X POST "https://api.x.com/2/tweets" \\
  -H "Authorization: Bearer <USER_ACCESS_TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{"text": "Hello from the X API"}'
# {"data": {"id": "1850000000000000001", "text": "Hello from the X API"}}`;

const usageCall = `curl "https://api.x.com/2/usage/tweets" \\
  -H "Authorization: Bearer <APP_BEARER_TOKEN>"`;

const sdkExample = `import { createSocial, connectedAccountRef } from "@opencoredev/social-sdk";
import { x } from "@opencoredev/social-sdk/x";

const userId = process.env["X_USER_ID"];
const accessToken = process.env["X_ACCESS_TOKEN"];
if (!userId || !accessToken) throw new Error("Set X_USER_ID and X_ACCESS_TOKEN");

// accessToken is an OAuth 2.0 user token with tweet.write; userId is that user's numeric ID.
const social = createSocial({ backend: x({ auth: { userId, accessToken } }) });
const account = connectedAccountRef({ backend: "default", platform: "x", accountId: userId });

// A text-only post is billed as Post: Create. Adding a URL to the text moves it to
// the Post: Create (with URL) rate.
const result = await social.posts.publish({
  targets: [{ account }],
  content: { text: "Shipped a new release today. Notes are pinned on our profile." },
});

for (const outcome of result.outcomes) {
  if (outcome.state === "published") console.log("published", outcome.post.postId);
  // unknown: the request went out but the result is unclear. Check the account's
  // posts before sending again; a blind retry can post (and bill) twice.
  else if (outcome.state === "unknown") console.log("check before retrying", outcome.diagnostic);
  else console.log(outcome.state, outcome);
}`;

const code = (source: string) => `<pre><code>${escapeHtml(source)}</code></pre>`;

export const xApiPricing: Guide = {
  slug: "x-api-pricing",
  title: "X (Twitter) API pricing 2026: costs, free tier, limits",
  description:
    "X (Twitter) API pricing on pay-per-use credits: what a tweet and a read cost, monthly examples, free tier, Basic, Pro and Enterprise plans, rate limits.",
  summary:
    "X (formerly Twitter) API pricing on pay-per-use credits: what a post and a read cost, the URL surcharge, monthly cost examples, webhook event billing, free credits for new accounts, what happened to the Basic, Pro, and Enterprise plans, spending limits, posting rate limits, and a TypeScript example.",
  heading: "X (Twitter) API pricing, explained",
  lede: "The X API, formerly the Twitter API, has no subscription tiers for new developers. Since February 2026 it bills pay-per-use: you buy credits in the Developer Console and each billable request deducts from them. On X's pricing page, read 10 December 2026, creating a post costs $0.015, or $0.20 if the post contains a URL, and reading a post costs $0.005. New accounts can earn up to $70 in free credits, but there is no general free tier. X says Public Utility Apps keep free access.",
  published: "2026-10-29",
  updated: "2026-12-10",
  content: `
          <p>
            Prices on this page are quoted from X's documentation as read on ${fetched}. X says
            its prices are subject to change, and the current rates are always in the
            <a href="https://console.x.com">Developer Console</a>. Check there before you budget.
          </p>

          <h2 id="how-it-works">How X API pricing works</h2>
          <p>
            X describes its pricing as pay-per-usage with no subscriptions, contracts, or minimum
            spend (<a href="${pricing}">pricing</a>). The model has four parts:
          </p>
          <ul>
            <li>
              <strong>Credits.</strong> You buy credits up front in the Developer Console, and
              requests deduct from the balance in real time. When the balance runs out, requests
              fail until you add more. The balance can dip slightly negative, and requests stay
              blocked until it is covered.
            </li>
            <li>
              <strong>Per-resource reads, per-request writes.</strong> Reads are charged for each
              resource returned, so a search that returns 100 posts is 100 post reads. Writes are
              charged per request.
            </li>
            <li>
              <strong>Daily deduplication.</strong> The same resource fetched again within one
              UTC day is charged once. X calls this a soft guarantee that can fail in edge cases
              such as outages.
            </li>
            <li>
              <strong>Only successful requests bill.</strong> X's usage FAQ says failed requests
              are not charged; only successful responses that return data are
              (<a href="${usage}">usage and billing</a>).
            </li>
          </ul>
          <p>
            Pay-per-use accounts are capped at 3 million post reads per monthly billing cycle.
            Above that, X points you to an Enterprise plan with custom pricing.
          </p>

          <h2 id="posting-costs">What posting costs</h2>
          <p>Write prices from X's pricing page, charged per request:</p>
          <table>
            <thead><tr><th>Action</th><th>Price per request</th></tr></thead>
            <tbody>
              <tr><td>Post: Create</td><td>$0.015</td></tr>
              <tr><td>Post: Create (with URL)</td><td>$0.200</td></tr>
              <tr><td>Post: Create (summoned reply)</td><td>$0.010</td></tr>
              <tr><td>Media Metadata (for example, alt text)</td><td>$0.005</td></tr>
              <tr><td>DM Interaction: Create</td><td>$0.015</td></tr>
              <tr><td>User Interaction: Create</td><td>$0.015</td></tr>
              <tr><td>Interaction: Delete</td><td>$0.010</td></tr>
            </tbody>
          </table>
          <p>
            The table lists the actions a posting app uses. X's pricing page also prices list,
            bookmark, privacy, post-count, and trends requests, at $0.005 to $0.010 per request.
          </p>
          <p>
            The URL surcharge drives most posting budgets: a post with a link costs over 13
            times a plain post. At these rates, an account that posts 10 times a day for 30 days
            spends $4.50 on 300 plain posts, or $60 if every post carries a link. If links
            matter, put them in fewer posts, or in a reply only when the
            <a href="#replies">reply rules</a> allow it.
          </p>

          <h2 id="read-costs">What reading costs</h2>
          <table>
            <thead><tr><th>Resource</th><th>Price per resource</th></tr></thead>
            <tbody>
              <tr><td>Posts: Read</td><td>$0.005</td></tr>
              <tr><td>User: Read</td><td>$0.010</td></tr>
              <tr><td>Following/Followers: Read</td><td>$0.010</td></tr>
              <tr><td>DM Event: Read</td><td>$0.010</td></tr>
              <tr><td>Like, Mute, or Block: Read</td><td>$0.001</td></tr>
              <tr><td>Owned Reads (your own data)</td><td>$0.001</td></tr>
            </tbody>
          </table>
          <p>
            Owned Reads apply when the developer app's owner reads their own account: their
            posts, mentions, likes, bookmarks, followers, following, and lists, on endpoints such
            as <code>GET /2/users/{id}/tweets</code> where <code>{id}</code> is the
            authenticated owner. That makes a dashboard of your own account five times cheaper
            per post than reading someone else's timeline. Reading posts from other accounts is
            the expensive part of most X apps. The 3 million cap counts post reads from X's
            tracked endpoints, your own timeline and mentions included
            (<a href="${usage}">usage and billing</a>).
          </p>

          <h2 id="monthly-cost">What the X API costs per month</h2>
          <p>
            There is no monthly fee: a month costs whatever your requests add up to. Some
            examples at the rates above, for one 30-day month:
          </p>
          <table>
            <thead><tr><th>Usage</th><th>Monthly cost</th></tr></thead>
            <tbody>
              <tr><td>10 plain posts a day (300 posts)</td><td>$4.50</td></tr>
              <tr><td>10 posts a day, each with a link (300 posts)</td><td>$60.00</td></tr>
              <tr><td>Reading 10,000 different posts from other accounts</td><td>$50.00</td></tr>
              <tr><td>Reading 10,000 of your own posts, mentions, or likes (Owned Reads)</td><td>$10.00</td></tr>
            </tbody>
          </table>
          <p>
            Repeat reads of the same post within one UTC day are normally charged once (X calls
            this a soft guarantee that can fail in edge cases), and the same post read on a new
            day is charged again. A new account may also
            get <a href="#free-tier">free credits</a> that cover part of its first months.
          </p>
          <p>
            To try your own numbers, the <a href="/tools/api-cost-calculator">social media API
            cost calculator</a> starts from these rates and lets you change every one.
          </p>

          <h2 id="webhooks">Are X API webhooks billed?</h2>
          <p>
            Yes. Events delivered through the X Activity API are billed per event, with the
            same once-per-UTC-day deduplication as other resources
            (<a href="${activity}">X Activity API</a>, <a href="${pricing}">pricing</a>). Some
            per-event prices:
          </p>
          <table>
            <thead><tr><th>Event</th><th>Price per event</th></tr></thead>
            <tbody>
              <tr><td><code>post.create</code></td><td>$0.005</td></tr>
              <tr><td><code>follow.follow</code>, <code>follow.unfollow</code></td><td>$0.010</td></tr>
              <tr><td><code>dm.received</code>, <code>chat.received</code></td><td>$0.010</td></tr>
              <tr><td><code>dm.sent</code>, <code>chat.sent</code></td><td>Not billed</td></tr>
            </tbody>
          </table>
          <p>
            X's pages disagree on <code>post.delete</code>: the pricing table lists it as not
            billed, while the Activity API page bills every delivered post event, deletes
            included. Check the Developer Console before you budget for it.
          </p>

          <h2 id="free-tier">Is there a free X API tier?</h2>
          <p>
            Not for new developers. X's pricing page describes only pay-per-use credits and
            Enterprise. When X launched pay-per-use on 6 February 2026,
            it gave recently active Legacy Free tier users a one-time $10 voucher, said Public
            Utility Apps keep free access, and said Basic and Pro subscribers could opt in to
            pay-per-use (<a href="${changelog}">changelog</a>). Guides that still describe a
            free tier with a monthly post allowance predate that change.
          </p>
          <p>What new accounts get instead is free credits (<a href="${freeCredits}">free credits</a>):</p>
          <ul>
            <li>
              <strong>$20</strong> once an account with its first eligible credit or debit card
              completes its first credit purchase. Adding a card alone stopped qualifying on 13
              October 2026, and prepaid cards don't qualify.
            </li>
            <li>
              <strong>A match of the first successful auto-recharge, up to $50.</strong> It's
              granted when the recharge actually charges the card, not when you switch it on.
            </li>
          </ul>
          <p>
            Each is once per account and once per physical card. Free credits are spent before
            purchased ones and expire three months after they are granted. X says these
            incentives are still rolling out, so an account may not receive them yet. X also
            gives back xAI API credits on spend: 10% from $200 in a billing cycle, 15% from
            $500, and 20% from $1,000, once you link an xAI team to the developer account.
          </p>

          <h2 id="tiers">What happened to the Basic, Pro, and Enterprise plans?</h2>
          <p>
            X's pricing page offers pay-per-use credits and, above its read cap, a custom
            Enterprise plan. It lists no Basic, Pro, or Premium API plan and no price for one
            (<a href="${pricing}">pricing</a>, <a href="${changelog}">changelog</a>).
          </p>
          <table>
            <thead><tr><th>Plan</th><th>On X's pricing page (${fetched})</th><th>What X's docs say</th></tr></thead>
            <tbody>
              <tr><td>Pay-per-use</td><td>Yes, the default</td><td>Prepaid credits, priced per request or per resource as above. Capped at 3 million post reads per billing cycle.</td></tr>
              <tr><td>Legacy Free</td><td>No free tier listed</td><td>At the pay-per-use launch on 6 February 2026, recently active Legacy Free users got a one-time $10 voucher. Public Utility Apps keep free access.</td></tr>
              <tr><td>Basic and Pro</td><td>Not listed, no price</td><td>The February 2026 launch note said Basic and Pro plans remain available and existing subscribers can opt in to pay-per-use.</td></tr>
              <tr><td>Enterprise</td><td>Yes, custom pricing</td><td>Custom pricing that X doesn't publish. You apply through the <a href="${enterpriseForm}">Enterprise access form</a> with company details, use case, and expected data volume. It's X's answer to the 3 million post-read cap, and some features, such as Filtered Stream Webhooks, are Enterprise-only.</td></tr>
            </tbody>
          </table>
          <p>
            <strong>X Premium is not an API plan.</strong> It's the paid subscription on an X
            account. It changes what that account can post through the API, for example videos
            up to 6 hours and 16 GB instead of 20 minutes and 512 MB, but X says those limits
            follow the posting user's status, not your developer plan
            (<a href="${createPostRef}">create a post</a>). The pricing page has no Premium
            rate: API usage is billed to your developer account's credits at the same rates.
          </p>

          <h2 id="get-started">How do I start using the X API on pay-per-use?</h2>
          <p>Sign in to the Developer Console, create an app, and buy credits; requests deduct from the balance as soon as you have one.</p>
          <ol>
            <li>Sign in at <a href="https://console.x.com">console.x.com</a> with your X account and accept the Developer Agreement and Policy.</li>
            <li>Create an app and save its credentials, which X shows only once. New apps use OAuth 2.0, because X has disabled OAuth 1.0a for them (<a href="${gettingAccess}">getting access</a>).</li>
            <li>Add a payment method and buy credits. An eligible new account may also earn <a href="#free-tier">free credits</a>, which X says are still rolling out.</li>
            <li>Set a spending limit for the billing cycle before you send real traffic.</li>
            <li>Turn on auto-recharge if you want automatic top-ups.</li>
          </ol>

          <h2 id="controls">Keeping the bill under control</h2>
          <ul>
            <li>
              <strong>Spending limit.</strong> Set a maximum spend per billing cycle in the
              Developer Console. Requests are blocked once it's reached, which is safer than an
              open balance while you develop.
            </li>
            <li>
              <strong>Auto-recharge.</strong> Tops up when the balance falls below a threshold.
              It fires at most once per 5 minutes and doesn't run at a zero or negative balance,
              so a burst of traffic can still hit "out of credits" if the recharge amount is
              small.
            </li>
            <li>
              <strong>Spend-pace forecast.</strong> Since 2 December 2026 the Developer
              Console's Credits page forecasts spend. Once 24 hours of the billing cycle have
              passed, it shows your daily burn rate and projected spend for the cycle. It also
              warns when your current pace will reach your spending limit before the cycle ends,
              and, while auto-recharge is off, flags a balance that covers 14 days or fewer at
              your current burn rate.
            </li>
            <li>
              <strong>Handle 402 separately from 429.</strong> When credits run out, requests
              fail with HTTP 402 Payment Required, and since 2 December 2026 the error body
              includes a <code>billing_url</code> pointing at the console
              (<a href="${errors}">response codes and errors</a>). Stop and alert on a 402
              instead of retrying it like a rate limit.
            </li>
            <li><strong>Usage endpoint.</strong> Read daily post consumption from your code:</li>
          </ul>
          ${code(usageCall)}
          <ul>
            <li>
              <strong>Don't retry writes blindly.</strong> If a create request times out after
              it was sent, the post may exist. Sending it again can publish a duplicate and pay
              for it twice. Check the account's recent posts first.
            </li>
          </ul>

          <h2 id="limits">Posting rate limits</h2>
          <p>
            Billing and rate limits are separate: credits decide what you pay, rate limits decide
            how fast you can go. Limits from X's rate limit tables (<a href="${rateLimits}">rate limits</a>):
          </p>
          <table>
            <thead><tr><th>Endpoint</th><th>Limit</th></tr></thead>
            <tbody>
              <tr><td>Create a post (<code>POST /2/tweets</code>)</td><td>10,000 per 24 hours per app; 100 per 15 minutes per user</td></tr>
              <tr><td>Delete a post (<code>DELETE /2/tweets/:id</code>)</td><td>50 per 15 minutes per user</td></tr>
              <tr><td>Recent search (<code>GET /2/tweets/search/recent</code>)</td><td>450 per 15 minutes per app; 300 per 15 minutes per user</td></tr>
              <tr><td>User's posts (<code>GET /2/users/:id/tweets</code>)</td><td>10,000 per 15 minutes per app; 900 per 15 minutes per user</td></tr>
            </tbody>
          </table>
          <p>
            Requests over a limit get HTTP 429. Since 1 December 2026 the response includes a
            <code>retry-after</code> header with the seconds to wait, covering the 15-minute and
            24-hour windows; <code>x-rate-limit-reset</code> still gives the 15-minute reset as
            a Unix timestamp.
          </p>

          <h2 id="replies">Reply, like, and follow rules</h2>
          <p>Two 2026 policy changes limit what pay-per-use apps can automate (<a href="${changelog}">changelog</a>):</p>
          <ul>
            <li>
              Since 23 February 2026, programmatic replies through <code>POST /2/tweets</code>
              are allowed only when the original post's author "summoned" your account, by
              mentioning it or quoting one of its posts. Further restrictions apply to
              programmatic mentions and quotes. Enterprise access is not affected.
            </li>
            <li>
              With the price update effective 20 April 2026, following, likes, and quote posts
              through the API were removed from all self-serve tiers.
            </li>
          </ul>

          <h2 id="example">Making a post</h2>
          <p>
            Posting needs a user-context token. Create an app in the Developer Console, enable
            OAuth 2.0, and get a user access token with the <code>tweet.write</code> scope (plus
            <code>tweet.read</code> and <code>users.read</code>). An app-only bearer token can
            read public data but can't post. One create call:
          </p>
          ${code(createPost)}

          <h2 id="social-sdk">Posting to X from TypeScript with Social SDK</h2>
          <p>
            <a href="/">Social SDK</a> is an open-source TypeScript library with an X adapter.
            It uses your own X app and tokens, so X bills your developer account directly at the
            rates above. The adapter checks X's weighted 280-character count before sending,
            uploads media, and returns a typed outcome for each post. When the result of a
            create request is unclear, the outcome is <code>unknown</code> rather than a retry;
            <a href="/docs/publishing">publishing</a> explains how to reconcile it.
          </p>
          <pre><code>npm install @opencoredev/social-sdk</code></pre>
          ${code(sdkExample)}
          <p>
            We type-checked this example against <code>@opencoredev/social-sdk</code> 0.6.0 from
            npm and ran it on ${tested} with a stub <code>fetch</code> standing in for
            <code>api.x.com</code>. It made one <code>POST /2/tweets</code> call with the user
            token and printed the new post ID. When the stub returned no post ID, it printed the
            "check before retrying" branch instead. It runs on Node.js 22.12 or later and Bun.
          </p>
          <p>
            The <a href="/docs/platforms/x">X platform page</a> covers the OAuth 2.0 connection
            flow, images, video, replies, search, and the filtered stream. The same client can
            post to X, Bluesky, and Threads in one call; the
            <a href="/docs/platforms">platforms overview</a> shows how. To build and test
            without spending credits, start with the
            <a href="/docs/getting-started/mock-quickstart">mock quickstart</a>, which runs
            against a mock backend.
          </p>

          <h2 id="faq">Common questions</h2>
          <dl class="faq">
            <dt>Is the Twitter API the same as the X API?</dt>
            <dd>
              Yes. Twitter became X in 2023, and the Twitter API became the X API. The v2
              endpoints keep their names, such as <code>POST /2/tweets</code> to create a post,
              and are documented at docs.x.com with pay-per-use billing.
            </dd>
            <dt>How much does the X API cost per month?</dt>
            <dd>
              There is no fixed monthly price. Prepaid credits pay for each write request and
              each resource a read returns, so 300 plain posts in a month cost $4.50 and 300 posts with links cost $60. See
              <a href="#monthly-cost">monthly examples</a>.
            </dd>
            <dt>How much does it cost to post a tweet with the API?</dt>
            <dd>
              $0.015 per post on X's pricing page as read on ${fetched}, or $0.20 if the post
              contains a URL. A summoned reply is $0.010.
            </dd>
            <dt>Is the X API free?</dt>
            <dd>
              Not in general. New developers pay per use with credits. New accounts can earn up to $70 in
              free credits that expire after three months, and X says Public Utility Apps keep
              free access.
            </dd>
            <dt>Do Basic and Pro plans still exist?</dt>
            <dd>
              X's February 2026 launch note said Basic and Pro plans remain available and that
              existing subscribers can opt in to pay-per-use. X's current pricing documentation
              describes only pay-per-use and Enterprise, with no Basic or Pro price.
            </dd>
            <dt>How much does the X API Enterprise plan cost?</dt>
            <dd>
              X doesn't publish Enterprise prices. You apply through its Enterprise access form,
              and pricing is set per contract. Pay-per-use covers posting; Enterprise is for read
              volume above the 3 million post-read cap and for Enterprise-only features.
            </dd>
            <dt>Does X Premium include API access?</dt>
            <dd>
              No. X Premium is a subscription for an X account, not a developer plan, and API
              usage is billed to your developer account's credits either way. Premium does
              raise what that account can post, such as longer and larger videos.
            </dd>
            <dt>Am I charged for failed requests?</dt>
            <dd>
              X's usage FAQ says no: only successful responses that return data are billed. A
              request that timed out may still have succeeded, though, so check before you
              repeat a write.
            </dd>
            <dt>How do I stop a runaway bill?</dt>
            <dd>
              Set a spending limit per billing cycle in the Developer Console and watch
              <code>/2/usage/tweets</code>. Requests stop when the limit is reached.
            </dd>
          </dl>

          <h2 id="sources">Sources</h2>
          <p>Read on ${fetched}:</p>
          <ul>
            <li><a href="${pricing}">X API pay-per-usage pricing and credits</a>: read and write prices, Owned Reads, deduplication, the 3 million post-read cap, auto-recharge, spending limits, xAI credits</li>
            <li><a href="${freeCredits}">Free credit incentives</a>: the $20 and up-to-$50 credits, eligibility, expiry</li>
            <li><a href="${activity}">X Activity API</a>: webhook event delivery, billed per event</li>
            <li><a href="${usage}">Usage and billing</a>: tracked endpoints and the failed-request FAQ</li>
            <li><a href="${rateLimits}">Rate limits</a>: per-app and per-user limits for posting, deleting, search, and timelines</li>
            <li><a href="${gettingAccess}">Getting access</a>: Developer Console, apps, credentials, and OAuth 1.0a disabled for new apps</li>
            <li><a href="${enterpriseForm}">Enterprise access form</a>: how to apply for Enterprise</li>
            <li><a href="${errors}">Response codes and errors</a>: 402 credits-depleted and 429 error details</li>
            <li><a href="${createPostRef}">Create a post</a>: video duration and size limits for default and X Premium accounts</li>
            <li><a href="${changelog}">Changelog</a>: pay-per-use launch (6 February 2026), reply restrictions (23 February 2026), price update and Owned Reads (16 April 2026, effective 20 April), free credits (2 October 2026), <code>retry-after</code> on 429 (1 December 2026), spend-pace forecasting and structured 402 and 429 errors (2 December 2026)</li>
          </ul>`,
};
