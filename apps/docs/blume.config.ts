import { defineConfig } from "blume";
import { script } from "blume/analytics";

import { headScripts } from "./analytics";
import { staleChunkReloadScript } from "./stale-chunk";
import { platformTabsMarkdown } from "./components/platforms.ts";
import { blogFeeds } from "./pages/_blog/feeds.ts";

export default defineConfig({
  title: "Social SDK",
  description:
    "Typed social platform integrations for TypeScript applications, with direct routes, optional managed backends, and deterministic testing.",
  logo: {
    image: {
      light: "/brand/social-sdk-nav.svg",
      dark: "/brand/social-sdk-nav-cream.svg",
      alt: "Social SDK megaphone mark",
    },
    text: "Social SDK",
    href: "/docs",
  },
  basePath: "/docs",
  banner: {
    content: "Social SDK Cloud, the hosted SDK, is taking early-access signups.",
    link: { href: "/cloud", text: "Join the list" },
    dismissible: true,
    id: "cloud-early-access",
  },
  feedback: false,
  lastModified: "git",
  redirects: [
    { from: "/analytics", to: "/reads#post-metrics", status: 301 },
    { from: "/messaging", to: "/comments#messages", status: 301 },
    { from: "/overview", to: "/", status: 301 },
    { from: "/backends/direct", to: "/backends", status: 301 },
    { from: "/backends/managed", to: "/backends", status: 301 },
    { from: "/backends/upload-post", to: "/backends", status: 301 },
  ],
  content: {
    root: "docs",
    pages: "pages",
  },
  navigation: {
    sidebar: {
      display: "group",
      items: [
        { label: "Overview", root: "/", icon: "home" },
        { label: "Install", root: "/getting-started/installation", icon: "package" },
        { label: "Quickstart", root: "/getting-started/mock-quickstart", icon: "rocket" },
        {
          label: "Choose an integration",
          root: "/getting-started/choose-an-integration",
          icon: "route",
        },
        {
          label: "Platforms",
          icon: "globe-2",
          collapsed: false,
          items: [
            { label: "Compare platforms", root: "/platforms", icon: "table-2" },
            { label: "X", root: "/platforms/x", icon: "/integrations/x.svg" },
            { label: "Threads", root: "/platforms/threads", icon: "/integrations/threads.svg" },
            { label: "Bluesky", root: "/platforms/bluesky", icon: "/integrations/bluesky.svg" },
            { label: "YouTube", root: "/platforms/youtube", icon: "/integrations/youtube.svg" },
            { label: "TikTok", root: "/platforms/tiktok", icon: "/integrations/tiktok.svg" },
            {
              label: "Instagram",
              root: "/platforms/instagram",
              icon: "/integrations/instagram.svg",
            },
            { label: "LinkedIn", root: "/platforms/linkedin", icon: "/integrations/linkedin.svg" },
            { label: "Facebook", root: "/platforms/facebook", icon: "/integrations/facebook.svg" },
            {
              label: "Pinterest",
              root: "/platforms/pinterest",
              icon: "/integrations/pinterest.svg",
            },
          ],
        },
        {
          label: "Managed backends",
          icon: "server",
          collapsed: true,
          items: [
            { label: "Overview", root: "/backends", icon: "layout-grid" },
            { label: "Zernio", root: "/backends/zernio", icon: "/integrations/zernio.svg" },
            {
              label: "Post for Me",
              root: "/backends/post-for-me",
              icon: "/integrations/post-for-me.webp",
            },
            {
              label: "PostFast",
              root: "/backends/postfast",
              icon: "/integrations/postfast.png",
            },
            { label: "Postiz", root: "/backends/postiz", icon: "/integrations/postiz.svg" },
            { label: "Buffer", root: "/backends/buffer", icon: "/integrations/buffer.svg" },
          ],
        },
        {
          label: "Integrations",
          icon: "blocks",
          collapsed: true,
          items: [
            { label: "All integrations", root: "/integrations", icon: "layout-grid" },
            {
              label: "Frameworks",
              icon: "app-window",
              collapsed: true,
              items: [
                {
                  label: "Next.js",
                  root: "/integrations/nextjs",
                  icon: "/integrations/nextjs.svg",
                },
                {
                  label: "TanStack Start",
                  root: "/integrations/tanstack-start",
                  icon: "/integrations/tanstack.svg",
                },
                {
                  label: "Express",
                  root: "/integrations/express",
                  icon: "/integrations/express.svg",
                },
                { label: "Hono", root: "/integrations/hono", icon: "/integrations/hono.svg" },
                { label: "Elysia", root: "/integrations/elysia", icon: "/integrations/elysia.svg" },
                { label: "NestJS", root: "/integrations/nestjs", icon: "/integrations/nestjs.svg" },
              ],
            },
            {
              label: "Databases",
              icon: "database",
              collapsed: true,
              items: [
                { label: "Convex", root: "/integrations/convex", icon: "/integrations/convex.svg" },
                {
                  label: "Supabase",
                  root: "/integrations/supabase",
                  icon: "/integrations/supabase.svg",
                },
                { label: "Neon", root: "/integrations/neon", icon: "/integrations/neon.svg" },
                {
                  label: "SurrealDB",
                  root: "/integrations/surrealdb",
                  icon: "/integrations/surrealdb.svg",
                },
              ],
            },
            {
              label: "Job runners",
              icon: "workflow",
              collapsed: true,
              items: [
                {
                  label: "Trigger.dev",
                  root: "/integrations/trigger-dev",
                  icon: "/integrations/trigger-dev.png",
                },
                {
                  label: "Inngest",
                  root: "/integrations/inngest",
                  icon: "/integrations/inngest.svg",
                },
                {
                  label: "Restate",
                  root: "/integrations/restate",
                  icon: "/integrations/restate.svg",
                },
              ],
            },
          ],
        },
        {
          label: "Guides",
          icon: "book-open",
          items: [
            { label: "Connect accounts", root: "/authentication", icon: "key-round" },
            { label: "Publish content", root: "/publishing", icon: "send" },
            { label: "Read posts and analytics", root: "/reads", icon: "chart-no-axes-combined" },
            { label: "Search posts", root: "/reads/search", icon: "search" },
            { label: "Social graph", root: "/reads/graph", icon: "share-2" },
            { label: "Notifications", root: "/reads/notifications", icon: "bell" },
            { label: "Analytics reports", root: "/reads/reports", icon: "table-2" },
            { label: "Handle comments and messages", root: "/comments", icon: "message-circle" },
            { label: "Process webhooks", root: "/events", icon: "webhook" },
            {
              label: "Mount in your framework",
              root: "/getting-started/framework-recipes",
              icon: "puzzle",
            },
            { label: "Integrate with an agent", root: "/agents/integrate-social-sdk", icon: "bot" },
            { label: "AI agent tools", root: "/agents/ai-tools", icon: "wrench" },
            { label: "MCP server", root: "/agents/mcp-server", icon: "plug" },
            {
              label: "Integration checklist",
              root: "/agents/integration-checklist",
              icon: "list-checks",
            },
          ],
        },
        {
          label: "Concepts",
          icon: "shapes",
          items: [
            { label: "Model", root: "/concepts/integration-model", icon: "boxes" },
            { label: "Architecture", root: "/concepts/architecture", icon: "network" },
            { label: "Accounts", root: "/concepts/accounts", icon: "users" },
            {
              label: "Authorization",
              root: "/concepts/tenant-authorization",
              icon: "shield-check",
            },
            { label: "Outcomes", root: "/concepts/references-and-outcomes", icon: "flag" },
            { label: "Capabilities", root: "/concepts/capabilities", icon: "badge-check" },
            { label: "Content", root: "/concepts/content", icon: "file-text" },
            { label: "Media", root: "/concepts/media", icon: "image" },
            { label: "Idempotency", root: "/concepts/idempotency", icon: "repeat-2" },
            { label: "Native access", root: "/concepts/native-access", icon: "plug-2" },
          ],
        },
        {
          label: "Reference",
          icon: "library",
          items: [
            { label: "API overview", root: "/reference", icon: "book-open" },
            { label: "Capability matrix", root: "/reference/capabilities", icon: "list-checks" },
            { label: "Pagination", root: "/reference/pagination", icon: "arrow-left-right" },
            { label: "CLI", root: "/reference/cli", icon: "terminal" },
            { label: "Errors", root: "/reference/errors", icon: "triangle-alert" },
            { label: "Security", root: "/reference/security", icon: "shield" },
            { label: "Operations", root: "/operations", icon: "activity" },
            { label: "Evidence levels", root: "/testing/evidence-levels", icon: "badge-check" },
            { label: "Contributing", root: "/contributing", icon: "git-pull-request" },
            { label: "FAQ", root: "/reference/faq", icon: "circle-help" },
          ],
        },
      ],
    },
  },
  markdown: {
    code: {
      // Every token in these themes clears 4.5:1 against the code backgrounds in theme.css.
      theme: { light: "github-light-high-contrast", dark: "github-dark-default" },
    },
  },
  theme: {
    accent: { light: "#1c1a17", dark: "#fafafa" },
    mode: "system",
    radius: "md",
    fonts: {
      display: "geist",
      body: "geist",
      mono: "geist-mono",
    },
  },
  seo: {
    x: { handle: "@leodev" },
    // Emitted as the publisher in every docs page's JSON-LD; matches the
    // homepage's SoftwareApplication author.
    organization: {
      name: "OpenCore",
      url: "https://github.com/opencoredev",
      logo: "/brand/social-sdk-mark.png",
      sameAs: ["https://github.com/opencoredev"],
    },
  },
  agents: {
    llmsTxt: true,
    markdownComponents: { PlatformTabs: platformTabsMarkdown },
    mcp: {
      enabled: false,
    },
  },
  // Loaded as a custom script instead of the `posthog()` adapter so the init
  // options (exceptions, replay off, URL stripping) are ours to set.
  // Databuddy's loader comes after it. Blume's `databuddy()` adapter always loads
  // from Databuddy's CDN, and these scripts go through our own domain, so
  // analytics.ts holds a custom loader instead. The stale-chunk reload handler
  // goes first so it listens before any module script runs.
  analytics: [staleChunkReloadScript, ...headScripts].map((content) => script({ content })),
  deployment: {
    site: "https://social-sdk.dev",
  },
  // The blog's RSS feed and sitemap. Its pages live in pages/blog.
  integrations: [blogFeeds],
});
