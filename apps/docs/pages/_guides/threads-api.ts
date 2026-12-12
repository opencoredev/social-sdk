// The Threads API guide. Facts about Meta's API cite Meta's own pages, with the
// date each was read; the Social SDK example type-checks against the published
// npm package and was run against a stubbed fetch.
import { escapeHtml } from "../_blog/render";
import type { Guide } from "./guides";

const fetched = "12 December 2026";

const meta = "https://developers.facebook.com/documentation/threads";

const createContainer = `curl -X POST "https://graph.threads.net/v1.0/<THREADS_USER_ID>/threads" \\
  -d "media_type=TEXT" \\
  --data-urlencode "text=Hello from the Threads API" \\
  -d "access_token=<ACCESS_TOKEN>"
# {"id": "<CONTAINER_ID>"}`;

const checkContainer = `curl "https://graph.threads.net/v1.0/<CONTAINER_ID>?fields=status,error_message&access_token=<ACCESS_TOKEN>"
# {"status": "FINISHED", "id": "<CONTAINER_ID>"}`;

const publishContainer = `curl -X POST "https://graph.threads.net/v1.0/<THREADS_USER_ID>/threads_publish" \\
  -d "creation_id=<CONTAINER_ID>" \\
  -d "access_token=<ACCESS_TOKEN>"
# {"id": "<THREADS_MEDIA_ID>"}`;

const checkQuota = `curl "https://graph.threads.net/v1.0/<THREADS_USER_ID>/threads_publishing_limit?fields=quota_usage,config&access_token=<ACCESS_TOKEN>"
# {"data": [{"quota_usage": 4, "config": {"quota_total": 250, "quota_duration": 86400}}]}`;

const sdkExample = `import { createSocial, connectedAccountRef } from "@opencoredev/social-sdk";
import { threads } from "@opencoredev/social-sdk/threads";

const userId = process.env["THREADS_USER_ID"];
const accessToken = process.env["THREADS_ACCESS_TOKEN"];
if (!userId || !accessToken) throw new Error("Set THREADS_USER_ID and THREADS_ACCESS_TOKEN");

const social = createSocial({ backend: threads({ auth: { userId, accessToken } }) });
const account = connectedAccountRef({ backend: "default", platform: "threads", accountId: userId });

const result = await social.posts.publish({
  targets: [{ account }],
  content: { text: "Posted to Threads from TypeScript" },
});

for (const outcome of result.outcomes) {
  if (outcome.state === "published") console.log("published", outcome.post.postId);
  else if (outcome.state === "processing") console.log("still processing", outcome.backendState);
  else console.log(outcome.state, outcome);
}`;

const code = (source: string) => `<pre><code>${escapeHtml(source)}</code></pre>`;

type FaqItem = { readonly question: string; readonly answerHtml: string };

const faqItems: readonly FaqItem[] = [
  {
    question: "Is there an official Threads API?",
    answerHtml:
      "Yes. Meta launched the official Threads API in June 2024 and documents it at <code>developers.facebook.com/documentation/threads</code> on both <code>graph.threads.net</code> and <code>graph.threads.com</code>.",
  },
  {
    question: "How do I check my Threads API publishing limit?",
    answerHtml:
      "Call <code>GET /{threads-user-id}/threads_publishing_limit?fields=quota_usage,config</code> with a token that has <code>threads_basic</code> and <code>threads_content_publish</code>. Each profile gets 250 published posts per rolling 24 hours; add <code>reply_quota_usage</code> (1,000/24h) or <code>delete_quota_usage</code> (100/24h) to inspect the other quotas.",
  },
  {
    question: "Can I schedule Threads posts through the API?",
    answerHtml:
      "Not directly. <code>threads_publish</code> takes only the container ID and publishes immediately, and Meta tells scheduling apps to enforce the 250-post daily limit themselves. Schedule in your own job runner (for example with Social SDK's <code>SocialScheduler</code>) or route through a managed backend that handles scheduling.",
  },
  {
    question: "Why does my container stay IN_PROGRESS?",
    answerHtml:
      "Meta is still processing the media. Check the container status once a minute for up to five minutes. <code>ERROR</code> carries an <code>error_message</code> naming the failure, such as an invalid frame rate or a media URL Meta could not download.",
  },
  {
    question: "Can I post for any Threads user while my app is in development?",
    answerHtml:
      "No. Only invited Threads testers under your app roles can grant permissions until each permission passes App Review and the app is published.",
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

export const threadsApiFaqJsonLd = `<script type="application/ld+json">${JSON.stringify({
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

export const threadsApi: Guide = {
  slug: "threads-api",
  title: "Threads API: access, tokens, limits, and posting",
  description:
    "Meta's Threads API end to end: app review, 60-day tokens, two-step container publishing, 250-post daily limit, and a tested TypeScript SDK example.",
  summary:
    "Meta's Threads API end to end: getting access, token lifetimes, the container and publish flow, the daily publishing limits, and a TypeScript example.",
  heading: "The Threads API, explained",
  lede: "The Threads API is Meta's official REST API for Threads. Publishing takes two calls (create a container, then publish it), a profile can publish 250 posts in 24 hours, and your app must pass App Review and be published before users outside its tester roles can grant permissions.",
  published: "2026-10-28",
  updated: "2026-12-12",
  content: `
          <ul>
            <li><strong>Two-step publish:</strong> Create a container with <code>POST /{threads-user-id}/threads</code>, check for <code>FINISHED</code>, then publish with <code>POST /{threads-user-id}/threads_publish</code>.</li>
            <li><strong>Core limits:</strong> <strong>500 characters</strong> and <strong>5 unique links</strong> per post, <strong>2 to 20 items</strong> per carousel, and <strong>250 API posts</strong> or <strong>1,000 replies</strong> per rolling 24 hours.</li>
            <li><strong>TypeScript SDK:</strong> Install <code>@opencoredev/social-sdk</code> (<a href="/docs/getting-started/installation">installation guide</a>), test offline with the <a href="/docs/getting-started/mock-quickstart">mock quickstart</a>, or use the <a href="/docs/platforms/threads">Threads adapter</a> to handle containers and <code>processing</code> states in one call.</li>
          </ul>

          <h2 id="how-to-publish">How do I publish a post with the Threads API?</h2>
          <p>
            Authenticate a Threads user with <code>threads_basic</code> and
            <code>threads_content_publish</code>, create a container, wait for media processing,
            and publish the container ID.
          </p>
          <ol>
            <li>
              Get a Threads user access token with the <code>threads_basic</code> and
              <code>threads_content_publish</code> permissions. Until your app passes App Review
              and is published, only testers you invite can grant them.
            </li>
            <li>
              Create a media container: <code>POST /{threads-user-id}/threads</code> with
              <code>media_type=TEXT</code> and <code>text</code>, or <code>IMAGE</code> or
              <code>VIDEO</code> with a public <code>image_url</code> or <code>video_url</code>.
              The response is a container ID.
            </li>
            <li>
              For an image or video, wait until the container's <code>status</code> is
              <code>FINISHED</code>. Meta suggests about 30 seconds.
            </li>
            <li>
              Publish it: <code>POST /{threads-user-id}/threads_publish</code> with
              <code>creation_id</code> set to the container ID. The response is the new post's ID.
            </li>
          </ol>
          <p>
            A post holds up to 500 characters of text and at most 5 unique links, and a profile can
            publish 250 posts through the API in any rolling 24 hours. The
            <a href="#publish">publishing section</a> has the exact requests.
            <a href="#social-sdk">Social SDK</a> creates the container, checks its status, and
            publishes in one TypeScript call when the media is ready. While Meta is still
            processing it, the call returns <code>processing</code> so you can check again later.
          </p>

          <h2 id="what-it-does">What the Threads API does</h2>
          <p>
            Meta opened the Threads API to all developers on
            <a href="https://developers.facebook.com/blog/post/2024/06/18/the-threads-api-is-finally-here/">18 June 2024</a>.
            Meta describes its purpose narrowly: to let people create and publish content on a
            person's behalf, and to show those posts in your app to the person who created them
            (<a href="${meta}/overview">overview</a>). In practice the API covers:
          </p>
          <ul>
            <li>publishing text, image, video, and carousel posts, plus replies and quote posts</li>
            <li>reading a user's own posts, profile, and replies, and hiding or managing replies</li>
            <li>post and profile insights</li>
            <li>deleting posts, and webhooks</li>
          </ul>
          <p>
            Requests go to <code>graph.threads.net</code> or <code>graph.threads.com</code>; Meta
            accepts both. Calls that read a user's data or publish for them need that user's
            Threads user access token.
          </p>

          <h2 id="access">Getting access</h2>
          <p>
            Create a Meta app and pick the Threads use case. The app gets two IDs and two secrets;
            use the Threads app ID and Threads app secret
            (<a href="${meta}/get-started">get started</a>). Users grant permissions through
            Meta's Authorization Window. The ones you will use most:
          </p>
          <table>
            <thead><tr><th>Permission</th><th>What it unlocks</th></tr></thead>
            <tbody>
              <tr><td><code>threads_basic</code></td><td>Required for every endpoint</td></tr>
              <tr><td><code>threads_content_publish</code></td><td>Creating and publishing posts</td></tr>
              <tr><td><code>threads_manage_replies</code></td><td>POST calls to reply endpoints, such as hiding replies</td></tr>
              <tr><td><code>threads_read_replies</code></td><td>GET calls to reply endpoints</td></tr>
              <tr><td><code>threads_manage_insights</code></td><td>Insights endpoints</td></tr>
              <tr><td><code>threads_delete</code></td><td>Deleting posts</td></tr>
            </tbody>
          </table>
          <p>
            Until your app passes App Review for a permission and is published, only Threads
            testers you invite under App roles can grant it. For
            <code>threads_content_publish</code> that means you can post only for those testers
            (<a href="${meta}/posts">posts</a>). Plan for review time before launch.
          </p>

          <h2 id="tokens">Tokens and how long they last</h2>
          <ol>
            <li>
              The Authorization Window redirects back with an authorization code, valid for one
              hour. Exchange it for a short-lived user token, also valid for one hour.
            </li>
            <li>
              On your server, exchange the short-lived token for a long-lived one with
              <code>GET /access_token?grant_type=th_exchange_token</code> and your Threads app
              secret. Long-lived tokens last 60 days.
            </li>
            <li>
              Refresh a long-lived token with
              <code>GET /refresh_access_token?grant_type=th_refresh_token</code> once it is at
              least 24 hours old and before it expires. A token not refreshed within 60 days
              can't be refreshed again
              (<a href="${meta}/get-started/long-lived-tokens">long-lived tokens</a>).
            </li>
          </ol>
          <p>
            Permission grants are a separate clock. A grant lasts 90 days. Refreshing the token
            extends it for users with public profiles; users with private profiles have to grant
            the permission again (<a href="${meta}/get-started">get started</a>). Keep the app
            secret and every token on the server.
          </p>

          <h2 id="publish">How publishing works</h2>
          <p>
            A post is two calls. First create a media container with
            <code>POST /{threads-user-id}/threads</code>, setting <code>media_type</code> to
            <code>TEXT</code>, <code>IMAGE</code>, or <code>VIDEO</code>. Images and videos are
            passed as public URLs (<code>image_url</code>, <code>video_url</code>), because Meta
            downloads the media itself. To self-disclose AI-generated content, pass
            <code>is_made_with_ai=true</code> when creating the post container (not on
            <code>threads_publish</code>).
          </p>
          ${code(createContainer)}
          <p>
            Meta's examples pass the token as the <code>access_token</code> parameter, so keep
            these requests out of URL and proxy logs. Meta recommends waiting about 30 seconds
            before publishing so it can process the media. Rather than sleeping blindly, read the
            container's status. It moves from <code>IN_PROGRESS</code> to <code>FINISHED</code>,
            or to <code>ERROR</code> with an <code>error_message</code> such as
            <code>FAILED_DOWNLOADING_VIDEO</code>. A container not published within 24 hours
            becomes <code>EXPIRED</code>. Meta suggests checking once a minute for at most five
            minutes (<a href="${meta}/troubleshooting">troubleshooting</a>).
          </p>
          ${code(checkContainer)}
          <p>Then publish the finished container:</p>
          ${code(publishContainer)}
          <p>
            Carousels add a step: create one container per item with
            <code>is_carousel_item=true</code>, then a <code>CAROUSEL</code> container listing
            them in <code>children</code>, then publish that. A carousel holds 2 to 20 images or
            videos and counts as one post. For AI-generated carousels, set
            <code>is_made_with_ai=true</code> on the parent <code>CAROUSEL</code> container only;
            setting it on an <code>is_carousel_item=true</code> child returns an error.
          </p>
          <p>
            One trap: if <code>threads_publish</code> fails or times out, the post may still have
            gone out. Check the container status before retrying. If it is <code>PUBLISHED</code>,
            repeating <code>threads_publish</code> with the same <code>creation_id</code> returns
            the existing post ID instead of publishing again, whereas creating a new container to
            try again would post twice.
          </p>

          <h2 id="limits">Rate limits and media limits</h2>
          <p>
            Publishing limits apply per Threads profile over a moving 24-hour window
            (<a href="${meta}/overview">overview</a>):
          </p>
          <table>
            <thead><tr><th>Limit</th><th>Value</th></tr></thead>
            <tbody>
              <tr><td>Posts published through the API</td><td>250 per 24 hours (a carousel counts as one)</td></tr>
              <tr><td>Replies</td><td>1,000 per 24 hours</td></tr>
              <tr><td>Deletions</td><td>100 per 24 hours</td></tr>
              <tr><td>Location searches</td><td>500 per 24 hours</td></tr>
              <tr><td>API calls per app and user</td><td>4,800 × the account's impressions in the last 24 hours, counting at least 10 impressions</td></tr>
              <tr><td>Text</td><td>500 characters. Meta's docs count emojis by their UTF-8 bytes, but a post of 400 🙂 (1,600 bytes) has published. Social SDK counts graphemes; whether Threads counts a flag or joined emoji as one character has not been tested live</td></tr>
              <tr><td>Links</td><td>5 unique links across <code>text</code> and <code>link_attachment</code>; since 22 December 2025, more than 5 fails container creation with <code>THREADS_API__LINK_LIMIT_EXCEEDED</code>. A Threads post URL in <code>link_attachment</code> quotes that post instead of creating a link card</td></tr>
              <tr><td>Images</td><td>JPEG or PNG, up to 8 MB; Meta scales images narrower than 320 pixels up, larger than 4096 × 4096 down, and 2:1 or wider images down to about 16.8 megapixels</td></tr>
              <tr><td>Video</td><td>MOV or MP4, up to 5 minutes and 1 GB, 23 to 60 fps, max 1920 px width</td></tr>
            </tbody>
          </table>
          <p>
            <code>threads_publish</code> enforces the post limit, so a scheduler that queues more
            than 250 posts for one profile will see failures. Read the live usage before a batch
            with <code>threads_publishing_limit</code>; add <code>reply_quota_usage</code> or
            <code>delete_quota_usage</code> to the fields for the other quotas. Meta can also
            limit an app by the total CPU time its calls use per day, which scales with
            impressions the same way. Check limits across platforms with the
            <a href="/tools/platform-limits">post limits checker</a>, or split a longer draft into
            a numbered thread with the <a href="/tools/thread-splitter">thread splitter</a>.
          </p>
          ${code(checkQuota)}

          <h2 id="social-sdk">Posting to Threads from TypeScript with Social SDK</h2>
          <p>
            <a href="/">Social SDK</a> is an open-source TypeScript library that wraps this flow.
            Its Threads adapter creates the container, checks its status, and publishes it in one
            <code>posts.publish</code> call. It doesn't sleep while Meta processes media: you get
            back <code>published</code> with the post ID, or <code>processing</code> to check again
            later. If a publish call's result can't be confirmed, the outcome is
            <code>unknown</code> and the adapter doesn't replay it, which avoids the double post
            described above.
          </p>
          <pre><code>npm install @opencoredev/social-sdk</code></pre>
          ${code(sdkExample)}
          <p>
            We type-checked this example against <code>@opencoredev/social-sdk</code> 0.6.0 from
            npm and ran it on ${fetched} on Node.js 24 and Bun with a stub <code>fetch</code>
            standing in for Meta. It made the three calls above in order and printed the new post
            ID. It runs on Node.js 22.12 or later and Bun. Running the script again is a new
            publish. To make retries safe, give the client a durable
            <a href="/docs/concepts/idempotency">idempotency store</a> and pass an
            <code>idempotencyKey</code>; without the store, the key doesn't deduplicate
            anything. The token comes from your own OAuth flow; the
            <a href="/docs/authentication">authentication guide</a> covers the SDK's
            <code>threadsOAuth</code> and token refresh helpers.
          </p>
          <p>
            Images, videos, carousels, reply controls, and the persistent store that lets a
            <code>processing</code> post resume after a restart are documented on the Threads
            platform reference linked at the top of this page. The same client can also post to X,
            Bluesky, and the other <a href="/docs/platforms">supported platforms</a> in one call,
            or route through <a href="/docs/backends">managed publishing backends</a> when you want hosted
            account connections and scheduling.
          </p>

          <h2 id="faq">Common questions</h2>
          <dl class="faq">
${faqHtml}
          </dl>

          <h2 id="sources">Sources</h2>
          <p>Meta's pages, read on ${fetched}, with the update date each page showed:</p>
          <ul>
            <li><a href="${meta}/overview">Threads API overview</a> (updated 22 December 2025): purpose, hosts, rate limits, media specifications</li>
            <li><a href="${meta}/posts">Threads posts</a> (updated 9 December 2026): permissions, containers, publishing, carousels, AI disclosure label, link limit, media specifications</li>
            <li><a href="${meta}/get-started">Get started</a> (updated 30 June 2026): app setup, permissions, testers, grants</li>
            <li><a href="${meta}/get-started/long-lived-tokens">Long-lived access tokens</a> (updated 27 March 2025)</li>
            <li><a href="${meta}/troubleshooting">Troubleshooting</a> (updated 14 July 2025): container statuses and quota checks</li>
          </ul>`,
};
