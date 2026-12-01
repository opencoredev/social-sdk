// About, contact, and privacy pages. They share one hand-drawn shell with the
// brand page's look; each page supplies its copy here.
import shell from "./info.html?raw";
import { withOpenCoreSites } from "../../opencore-footer";

type InfoPage = {
  path: string;
  title: string;
  description: string;
  kicker: string;
  heading: string;
  lede: string;
  content: string;
};

const repo = "https://github.com/opencoredev/social-sdk";

export const about: InfoPage = {
  path: "/about",
  title: "Social SDK: open-source TypeScript SDK for social posting",
  description:
    "Social SDK is an MIT-licensed TypeScript SDK for posting to X, Bluesky, Threads, LinkedIn, Instagram, Facebook, TikTok, and YouTube from your own server.",
  kicker: "who makes this, and why",
  heading: "About",
  lede: "Social SDK is an open-source TypeScript library for adding social platform features to your own application. You install it from npm, run it on your server, and keep your own credentials.",
  content: `
        <section>
          <h2>What it is</h2>
          <p>
            One typed client covers publishing, reads, analytics, comments, messages, and webhooks
            across Bluesky, Facebook Pages, Instagram, LinkedIn, Threads, TikTok, X, and YouTube. You can call each
            platform directly, or route work through an optional managed backend such as Zernio,
            Post for Me, PostFast, Postiz, or Buffer. Each destination returns its own outcome, so a post that is still
            processing or whose result is uncertain is never reported as published.
          </p>
          <p>
            A deterministic mock backend lets you build and test an integration without
            credentials or billable provider calls. The package also ships an offline
            <code>social-sdk</code> CLI for adapter discovery, capability checks, and request
            validation.
          </p>
        </section>
        <section>
          <h2>What it is not</h2>
          <p>
            The Social SDK package is not a hosted service. It doesn't need a Social SDK account, database,
            queue, or UI framework, and importing it makes no network request and sends no
            telemetry. Your application decides which platform calls happen, and your server holds
            the tokens.
          </p>
          <p>
            It is also not Discord's Social SDK or the social.plus SDK. Social SDK is OpenCore's
            server-only <code>@opencoredev/social-sdk</code> package: browser code calls a route on
            your server, and the server uses the SDK.
          </p>
        </section>
        <section>
          <h2>Who builds it</h2>
          <p>
            The project is maintained by <a href="https://github.com/opencoredev">OpenCore</a> and
            developed in the open on <a href="${repo}">GitHub</a> under the MIT license. Releases go
            to npm as
            <a href="https://www.npmjs.com/package/@opencoredev/social-sdk"
              ><code>@opencoredev/social-sdk</code></a
            >
            through Changesets, with npm provenance. Contributions are welcome. The
            <a href="/docs/contributing">contributing guide</a> covers the checks each change must
            pass.
          </p>
        </section>
        <section>
          <h2>Where to go next</h2>
          <ul>
            <li><a href="/docs/getting-started/installation">Install the package</a></li>
            <li><a href="/docs/getting-started/mock-quickstart">Run the mock quickstart</a></li>
            <li><a href="/docs/platforms">Compare platforms</a></li>
            <li><a href="/guides">Read the platform API guides</a></li>
            <li><a href="/blog">Read the blog</a></li>
            <li><a href="/contact">Contact the maintainers</a></li>
          </ul>
        </section>`,
};

export const contact: InfoPage = {
  path: "/contact",
  title: "Contact Social SDK: GitHub issues, security, and help",
  description:
    "Reach the Social SDK maintainers on GitHub. Open an issue for bugs, questions, or feature requests, and learn how to report a security problem safely.",
  kicker: "how to reach us",
  heading: "Contact",
  lede: "Social SDK is maintained in the open, so almost every conversation happens on GitHub where others can find the answer later.",
  content: `
        <section>
          <h2>Bugs, questions, and feature requests</h2>
          <p>
            Open an issue at <a href="${repo}/issues">github.com/opencoredev/social-sdk/issues</a>.
            The issue form asks for a summary, the affected area, and a minimal reproduction. A
            reproduction that uses the mock backend gets the fastest answer.
          </p>
          <p>
            Search existing issues first. The <a href="/docs/reference/faq">FAQ</a> and
            <a href="/docs/reference/errors">error reference</a> cover the common ones.
          </p>
        </section>
        <section>
          <h2>Security reports</h2>
          <p>
            Never post access tokens, OAuth codes, webhook secrets, signed URLs, or private account
            data in a public issue. If a report needs private details, open an issue that describes
            the problem without them and ask for a private channel. The
            <a href="/docs/reference/security">security reference</a> explains how the SDK handles
            credentials.
          </p>
        </section>
        <section>
          <h2>Platform and provider problems</h2>
          <p>
            Social SDK doesn't issue platform credentials, approve app reviews, or run the managed
            backends. Questions about API access, rate limits, or account eligibility belong with
            the platform (for example X, Meta, TikTok, or Google) or with Zernio, Post for Me, PostFast, Postiz, or Buffer.
          </p>
          <p>
            Social SDK Cloud is the exception: it runs its own OAuth apps under the name Social SDK
            Cloud. For questions about those apps, connected accounts, or deleting your data, email
            <a href="mailto:leo@social-sdk.dev">leo@social-sdk.dev</a>.
          </p>
        </section>
        <section>
          <h2>Elsewhere</h2>
          <ul>
            <li>Updates on X: <a href="https://x.com/leodev">@leodev</a></li>
            <li>
              Package:
              <a href="https://www.npmjs.com/package/@opencoredev/social-sdk"
                >npmjs.com/package/@opencoredev/social-sdk</a
              >
            </li>
            <li>Source: <a href="${repo}">github.com/opencoredev/social-sdk</a></li>
            <li><a href="/about">About the project</a> and <a href="/privacy">privacy</a></li>
          </ul>
        </section>`,
};

export const privacy: InfoPage = {
  path: "/privacy",
  title: "Privacy, what social-sdk.dev collects and why",
  description:
    "What social-sdk.dev and the Cloud waitlist record, what the CLI's opt-out usage events hold, and how Social SDK Cloud handles data. The SDK collects nothing.",
  kicker: "last updated 8 November 2026",
  heading: "Privacy",
  lede: "This page covers the social-sdk.dev website, the Social SDK package you install from npm, and Social SDK Cloud, our hosted service in early development. The SDK library collects nothing and sends nothing on its own. The bundled CLI sends anonymous usage counts, which you can turn off.",
  content: `
        <section>
          <h2>The SDK package</h2>
          <p>
            Importing <code>@opencoredev/social-sdk</code> makes no network request and sends no
            telemetry. Every call to a platform or managed backend is one your application makes
            with its own credentials. When you run the package on your own server, we never see
            your tokens, posts, or account data.
          </p>
          <p>
            The <code>social-sdk</code> command-line tool that ships with the package, including
            <code>social-sdk mcp</code>, sends one anonymous event per command: the command name,
            the built-in adapter name, the SDK version, the runtime, and the operating system and
            CPU architecture, keyed by a random ID stored on your machine. It never sends
            arguments, file contents, credentials, account IDs, or post content. It shows a notice
            before the first event, is off in CI, and stops with
            <code>social-sdk telemetry disable</code>, <code>SOCIAL_SDK_TELEMETRY_DISABLED=1</code>,
            or <code>DO_NOT_TRACK=1</code>. The <a href="/docs/reference/telemetry">CLI telemetry
            reference</a> lists every field.
          </p>
        </section>
        <section>
          <h2>What the website records</h2>
          <p>
            The site uses a product analytics service to learn which documentation helps people.
            Requests go through our own address, <code>y.social-sdk.dev</code>, and are stored in
            the service's US cloud. Analytics start after the page has loaded and record:
          </p>
          <ul>
            <li>pages viewed and left, with the referring page</li>
            <li>JavaScript errors that happen on the page</li>
            <li>
              which platform, integration, install, and quickstart pages you open, so we know
              which guides to improve
            </li>
          </ul>
          <p>
            Query strings are removed from every URL and referrer before an event is sent. This
            service doesn't capture clicks automatically, and we don't identify visitors, so it
            keeps no named profile for you. It stores a random visitor ID in a cookie and local storage
            to tie your page views together.
          </p>
          <p>
            The site also uses <a href="https://www.databuddy.cc">Databuddy</a>, a second analytics
            service. Its scripts and events go through our own domain, under
            <code>social-sdk.dev/_p/</code>, which forwards them to Databuddy along with your IP
            address so it can estimate your location. It records:
          </p>
          <ul>
            <li>pages viewed, with the referring page and query strings removed</li>
            <li>page load speed measurements (Web Vitals)</li>
            <li>JavaScript errors that happen on the page</li>
            <li>clicks on links that leave this site, and repeated or unresponsive clicks</li>
            <li>
              session replays of how the page was used, with page text and every form input masked
              before they leave your browser
            </li>
          </ul>
          <p>
            Databuddy sets no cookies. It keeps a random visitor ID in local storage and session
            details in session storage, and we don't identify visitors to it either. It doesn't
            run at all when your browser sends Do Not Track or Global Privacy Control. Its
            <a href="https://www.databuddy.cc/privacy">privacy policy</a> covers how it processes
            and stores this data.
          </p>
        </section>
        <section>
          <h2>Other storage and hosting</h2>
          <p>
            Your light or dark theme choice is saved in local storage as <code>blume-theme</code>.
            The site is hosted on Vercel, which processes standard request data such as your IP
            address and user agent to serve pages. There are no accounts, ads, or third-party ad
            trackers on the site. The only form is the Social SDK Cloud early-access form, covered
            next.
          </p>
        </section>
        <section id="cloud-waitlist">
          <h2>The Social SDK Cloud early-access list</h2>
          <p>
            When you join the list on the <a href="/cloud">Social SDK Cloud page</a>, we store the
            email address you enter, your answers about platforms, connected accounts, and what you
            use today, the page on this site that linked you to the form, and when you signed up.
            The list is kept in a Postgres database run by Neon in the United States, connected
            through Vercel, and only the maintainers can read it.
          </p>
          <p>
            We use it only to contact you about Social SDK Cloud and to decide which platforms to
            build first. We don't add you to a newsletter, and we don't sell or share the list. Both
            analytics services get a signup event with your platform and account answers, never
            your email, and Databuddy's session replays mask the form's fields like every other
            input.
          </p>
          <p>
            To keep bots off the list, the form checks that your email's domain can receive mail,
            and counts signup attempts per network for an hour. The count is stored under a keyed
            hash of your IP address, never the address itself. Counts older than a day are deleted
            the next time anyone uses the form. We also count blocked attempts per hour and
            reason, with nothing that identifies the visitor. With each entry we keep how long
            the page was open before the form was sent, and we mark entries that look automated
            (for example a link in an answer, or a form sent within seconds of opening the page)
            so we can review them.
          </p>
          <p>
            We keep your entry until you ask us to remove it or we close the list. To be removed,
            email <a href="mailto:leo@social-sdk.dev">leo@social-sdk.dev</a> from the address you
            signed up with, and we delete it within 7 days.
          </p>
        </section>
        <section>
          <h2>What we don't do</h2>
          <p>
            We don't sell visitor data, share it with advertisers, or combine it with other
            sources. Analytics are used only to improve the documentation and the site.
          </p>
        </section>
        <section>
          <h2>Social SDK Cloud</h2>
          <p>
            Social SDK Cloud is a hosted version of Social SDK. It is in early development and not
            open yet: you can join its <a href="/cloud">early-access list</a>, and no accounts are
            connected to it. When an app built on it asks
            you to connect a social account, you sign in on the platform's own page and approve an
            app named Social SDK Cloud. This section and the ones after it set the rules the service
            follows from the first connected account.
          </p>
          <p>For a connected account, Social SDK Cloud stores:</p>
          <ul>
            <li>the access and refresh tokens the platform issues, encrypted at rest</li>
            <li>
              the account's platform ID, username, and display name, so the app can show which
              account is connected
            </li>
            <li>
              the posts, replies, messages, and media the app asks it to send for you, while they
              are being delivered
            </li>
            <li>
              a record of each delivery: the destination, the time, the result, and the platform's
              post ID or link
            </li>
          </ul>
          <p>
            For developers who use the service, it also stores an account email and API key
            metadata. Paid access isn't available yet; this page will say how billing data is
            handled before it is.
          </p>
        </section>
        <section>
          <h2>How Social SDK Cloud uses that data</h2>
          <p>
            Only to do what the app you connected asks, on the account you connected, and to show
            you and that app the results. We don't read your account for any other purpose, sell
            the data, use it for advertising, or use it to train AI models.
          </p>
          <ul>
            <li><b>Tokens</b> are kept until you disconnect the account or revoke access on the platform.</li>
            <li><b>Account details</b> (ID, username, display name) are refreshed from the platform or deleted within 30 days.</li>
            <li><b>Post content and media</b> are deleted once delivery finishes, and within 7 days at most.</li>
            <li><b>Delivery records</b> are deleted after 30 days.</li>
          </ul>
          <p>
            Social SDK Cloud runs on Cloudflare, which stores its data. Each platform you post to receives
            the content you send it and handles it under its own privacy policy.
          </p>
        </section>
        <section>
          <h2>Disconnecting and deleting your data</h2>
          <p>
            Disconnect the account in the app you connected it through, or remove Social SDK Cloud
            from the connected apps in the platform's own settings. When an account is disconnected
            or its access is revoked, we delete everything stored for it, including its tokens,
            account details, queued content, and delivery records, within 7 days.
          </p>
          <p>
            To have everything tied to an account deleted, email
            <a href="mailto:leo@social-sdk.dev">leo@social-sdk.dev</a> with the platform and the
            username. We delete it within 7 days and confirm by email. Deleting our copy doesn't
            remove anything already published: posts stay on the platform until you delete them
            there.
          </p>
        </section>
        <section>
          <h2>Google and YouTube</h2>
          <p>
            Social SDK Cloud uses YouTube API Services. By connecting a YouTube account, you agree
            to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, and Google
            handles your data under the
            <a href="https://policies.google.com/privacy">Google Privacy Policy</a>. You can revoke
            Social SDK Cloud's access at any time in your
            <a href="https://myaccount.google.com/connections">Google account connections</a>.
          </p>
          <p>
            Social SDK Cloud's use and transfer to any other app of information received from
            Google APIs will adhere to the
            <a href="https://developers.google.com/terms/api-services-user-data-policy"
              >Google API Services User Data Policy</a
            >, including the Limited Use requirements.
          </p>
        </section>
        <section>
          <h2>Children</h2>
          <p>
            The site and Social SDK Cloud are not directed at children under 13, and we don't
            knowingly collect their data. If you think a child's data reached us, email us and we
            will delete it.
          </p>
        </section>
        <section>
          <h2>Your choices</h2>
          <p>
            Blocking <code>y.social-sdk.dev</code> and <code>social-sdk.dev/_p/</code>, or turning
            on Do Not Track or Global Privacy Control for Databuddy, stops the analytics without
            breaking the site. To ask about data tied to your visits or to request its
            deletion, email <a href="mailto:leo@social-sdk.dev">leo@social-sdk.dev</a>, or open an
            issue at <a href="${repo}/issues">github.com/opencoredev/social-sdk/issues</a> without
            including personal details and we'll arrange a private reply. The
            <a href="/terms">terms</a> cover how the site, the package, and Social SDK Cloud may be
            used.
          </p>
        </section>`,
};

export const terms: InfoPage = {
  path: "/terms",
  title: "Terms of service for Social SDK and Social SDK Cloud",
  description:
    "The terms for social-sdk.dev, the MIT-licensed Social SDK package, and Social SDK Cloud: platform rules, acceptable use, your content, and liability.",
  kicker: "last updated 8 November 2026",
  heading: "Terms",
  lede: "These terms cover the social-sdk.dev website, the open-source Social SDK package, and Social SDK Cloud. If anything here is unclear, email leo@social-sdk.dev.",
  content: `
        <section>
          <h2>Who we are</h2>
          <p>
            Social SDK is maintained by <a href="https://github.com/opencoredev">OpenCore</a>. In
            these terms, "we" means the Social SDK maintainers, and "you" means the person or
            organization using the site, the package, or Social SDK Cloud. If you use them for an
            organization, you confirm you can accept these terms on its behalf.
          </p>
        </section>
        <section>
          <h2>The open-source package</h2>
          <p>
            <code>@opencoredev/social-sdk</code> is released under the
            <a href="${repo}/blob/main/LICENSE">MIT license</a>. That license, not these terms,
            governs how you use, copy, and change the code. Running the package on your own server
            doesn't create an account with us or send us any data.
          </p>
        </section>
        <section>
          <h2>Social SDK Cloud</h2>
          <p>
            Social SDK Cloud is a hosted service that connects apps to social platforms through
            OAuth apps we operate under the name Social SDK Cloud. It is in early development and
            not open yet. You can join the <a href="/cloud">early-access list</a>; access is by
            invitation, and its features, platforms, and limits can change before it is generally
            available.
          </p>
          <p>
            You must be at least 13 to use it. Keep your API keys secret: you are responsible for
            everything done with your keys and your account.
          </p>
        </section>
        <section>
          <h2>Each platform's rules apply</h2>
          <p>
            Everything sent through Social SDK Cloud is also subject to the rules of the platform it
            goes to, including the
            <a href="https://developer.x.com/en/developer-terms/agreement-and-policy"
              >X Developer Agreement and Policy</a
            >, the <a href="https://developers.facebook.com/terms/">Meta Platform Terms</a>, the
            <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, the
            <a href="https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en"
              >TikTok Developer Terms</a
            >, the <a href="https://www.linkedin.com/legal/l/api-terms-of-use">LinkedIn API Terms</a
            >, the
            <a href="https://discord.com/developers/docs/policies-and-agreements/developer-terms-of-service"
              >Discord Developer Terms</a
            >, and the
            <a href="https://policy.pinterest.com/en/developer-guidelines"
              >Pinterest Developer Guidelines</a
            >. By connecting a YouTube account, you agree to be bound by the YouTube Terms of
            Service.
          </p>
          <p>
            If an app you build lets other people connect their accounts, you must tell them what
            the app will do with each account and get their consent before it acts.
          </p>
        </section>
        <section>
          <h2>Acceptable use</h2>
          <p>Don't use Social SDK Cloud to:</p>
          <ul>
            <li>send spam or unsolicited bulk messages</li>
            <li>
              inflate engagement artificially, such as fake likes, follows, or coordinated posting
              across accounts
            </li>
            <li>post the same content across many accounts to get around a platform's limits</li>
            <li>scrape, collect, or resell platform data</li>
            <li>act on an account you aren't authorized to use</li>
            <li>post illegal content, harassment, or content that infringes someone else's rights</li>
            <li>probe, overload, or work around the service's own limits</li>
          </ul>
          <p>
            We may suspend or remove access that breaks these rules or puts our platform apps at
            risk. We'll tell you why, unless the law or a platform prevents it.
          </p>
        </section>
        <section>
          <h2>Billing</h2>
          <p>
            Paid access to Social SDK Cloud isn't available yet. Before it is, we'll add its prices
            and billing terms to this page and email account holders. Nothing is charged until
            then.
          </p>
        </section>
        <section>
          <h2>Results and availability</h2>
          <p>
            Platforms decide whether a post is published. We report each destination's result as
            the platform gives it, including results that are still processing or unclear, and we
            can't promise that a platform will accept any post, message, or account. A platform can
            change or withdraw API access at any time, and we may have to change or drop support
            for it.
          </p>
        </section>
        <section>
          <h2>Your content</h2>
          <p>
            You own what you send through the service. You give us permission to store, process,
            and transmit it only as needed to deliver it and report the result. The
            <a href="/privacy">privacy page</a> explains what we keep and for how long.
          </p>
        </section>
        <section>
          <h2>No warranty, limited liability</h2>
          <p>
            The site, the package, and Social SDK Cloud are provided as is, without warranties of
            any kind. To the extent the law allows, we aren't liable for indirect or consequential
            losses, lost profits, or lost data, and our total liability for any claim about Social
            SDK Cloud is limited to what you paid us in the 12 months before the claim.
          </p>
        </section>
        <section>
          <h2>Ending and changes</h2>
          <p>
            You can stop using Social SDK Cloud and ask us to delete your account at any time. We
            may end your access, or the service, with notice.
          </p>
          <p>
            We post changes to these terms on this page and update the date at the top. For a
            material change that affects Social SDK Cloud accounts, we email account holders at
            least 14 days before it takes effect.
          </p>
        </section>
        <section>
          <h2>Contact</h2>
          <p>
            Email <a href="mailto:leo@social-sdk.dev">leo@social-sdk.dev</a>, or open an issue at
            <a href="${repo}/issues">github.com/opencoredev/social-sdk/issues</a>. The
            <a href="/contact">contact page</a> lists other routes.
          </p>
        </section>`,
};

/** The parts of the shared shell a page fills. Values are HTML, already escaped. */
export type Shell = {
  meta: string;
  kicker: string;
  heading: string;
  lede: string;
  content: string;
};

/** Fills the shared shell. The shell is scanned once, so inserted values are never re-read. */
export function renderShell(page: Shell): string {
  const fields = new Map([
    ["<!-- @meta -->", page.meta],
    ["@kicker", page.kicker],
    ["@heading", page.heading],
    ["@lede", page.lede],
    ["<!-- @content -->", page.content],
  ]);

  return withOpenCoreSites(
    shell.replace(
      /<!-- @(?:meta|content) -->|@(?:kicker|heading|lede)\b/g,
      (token) => fields.get(token) ?? token,
    ),
  );
}

/** The site's standard head tags for a page at `path`. */
export function siteMeta(page: { path: string; title: string; description: string }): string {
  const url = `https://social-sdk.dev${page.path}`;

  return `<title>${page.title}</title>
    <meta name="description" content="${page.description}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${url}" />
    <meta property="og:site_name" content="Social SDK" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:description" content="${page.description}" />
    <meta property="og:image" content="https://social-sdk.dev/og-home.png" />
    <meta property="og:video" content="https://social-sdk.dev/og/og-video.mp4" />
    <meta property="og:video:secure_url" content="https://social-sdk.dev/og/og-video.mp4" />
    <meta property="og:video:type" content="video/mp4" />
    <meta property="og:video:width" content="2400" />
    <meta property="og:video:height" content="1260" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@leodev" />`;
}

/** Fills the shared shell with one page's copy. */
export function renderInfoPage(page: InfoPage): string {
  return renderShell({ ...page, meta: siteMeta(page) });
}
