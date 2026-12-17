// Thread splitting and Social SDK publishSequence snippet generation for
// /tools/thread-splitter. Reuses the SDK's own X weighted counter and Bluesky
// / Threads grapheme + UTF-8 byte counters from text-count.ts and limits from
// platforms.ts so the page and the SDK cannot disagree.
import { platformSpecs } from "./platforms";
import {
  graphemeCount,
  isValidXText,
  threadsLength,
  utf8Bytes,
  xWeightedLength,
} from "./text-count";

export const THREAD_TARGETS = ["all", "x", "bluesky", "threads"] as const;

export type ThreadTarget = (typeof THREAD_TARGETS)[number];

export type ThreadPlatformId = "x" | "bluesky" | "threads";

export const NUMBERING_STYLES = ["slash", "parens", "none"] as const;

export type NumberingStyle = (typeof NUMBERING_STYLES)[number];

export function isThreadTarget(value: string): value is ThreadTarget {
  return THREAD_TARGETS.some((item) => item === value);
}

export function isNumberingStyle(value: string): value is NumberingStyle {
  return NUMBERING_STYLES.some((item) => item === value);
}

function readLimit(id: ThreadPlatformId) {
  const spec = platformSpecs.find((item) => item.id === id);

  if (spec === undefined) throw new Error(`Missing platform spec for ${id}.`);

  if (spec.text.kind === "graphemes") {
    return { limit: spec.text.limit, maxBytes: spec.text.maxBytes };
  }

  return { limit: spec.text.limit, maxBytes: undefined };
}

const xSpecLimit = readLimit("x").limit;

const blueskySpecLimit = readLimit("bluesky");

const threadsSpecLimit = readLimit("threads").limit;

export const THREAD_LIMITS = {
  xWeighted: xSpecLimit,
  blueskyGraphemes: blueskySpecLimit.limit,
  blueskyBytes: blueskySpecLimit.maxBytes ?? 3000,
  threadsGraphemes: threadsSpecLimit,
} as const;

export type PostMetrics = {
  readonly xWeighted: number;
  readonly xLimit: number;
  readonly blueskyGraphemes: number;
  readonly blueskyLimit: number;
  readonly blueskyBytes: number;
  readonly blueskyMaxBytes: number;
  readonly threadsGraphemes: number;
  readonly threadsLimit: number;
  readonly fits: boolean;
};

export type SplitPost = {
  readonly index: number;
  readonly total: number;
  readonly text: string;
  readonly hardBroken: boolean;
  readonly oversizedUrl: boolean;
  readonly metrics: PostMetrics;
};

export type SplitResult = {
  readonly target: ThreadTarget;
  readonly numbering: NumberingStyle;
  readonly posts: readonly SplitPost[];
  readonly hasOverflow: boolean;
};

let graphemeSegmenter: Intl.Segmenter | undefined;

function toGraphemes(text: string): string[] {
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });

  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

export function measureForTarget(text: string, target: ThreadTarget): PostMetrics {
  const { weighted: xWeighted } = xWeightedLength(text);
  const blueskyGraphemes = graphemeCount(text);
  const blueskyBytes = utf8Bytes(text);
  const threadsGraphemes = threadsLength(text);

  const fitsX =
    text.length === 0 ? true : xWeighted <= THREAD_LIMITS.xWeighted && isValidXText(text);

  const fitsBluesky =
    blueskyGraphemes <= THREAD_LIMITS.blueskyGraphemes &&
    blueskyBytes <= THREAD_LIMITS.blueskyBytes;

  const fitsThreads = threadsGraphemes <= THREAD_LIMITS.threadsGraphemes;

  const fits =
    target === "x"
      ? fitsX
      : target === "bluesky"
        ? fitsBluesky
        : target === "threads"
          ? fitsThreads
          : fitsX && fitsBluesky && fitsThreads;

  return {
    xWeighted,
    xLimit: THREAD_LIMITS.xWeighted,
    blueskyGraphemes,
    blueskyLimit: THREAD_LIMITS.blueskyGraphemes,
    blueskyBytes,
    blueskyMaxBytes: THREAD_LIMITS.blueskyBytes,
    threadsGraphemes,
    threadsLimit: THREAD_LIMITS.threadsGraphemes,
    fits,
  };
}

export function formatSuffix(index: number, total: number, style: NumberingStyle): string {
  if (style === "none" || total <= 1) return "";

  if (style === "parens") return ` (${index}/${total})`;

  return ` ${index}/${total}`;
}

type RawChunk = {
  readonly text: string;
  readonly hardBroken: boolean;
  readonly oversizedUrl: boolean;
};

function fitsWithReserve(text: string, reserve: string, target: ThreadTarget): boolean {
  return measureForTarget(`${text}${reserve}`, target).fits;
}

function isUrlToken(token: string): boolean {
  return /^[(["'“‘]*https?:\/\/\S+$/i.test(token) || xWeightedLength(token).urls > 0;
}

function splitLongToken(token: string, reserve: string, target: ThreadTarget): RawChunk[] {
  const graphemes = toGraphemes(token);
  const out: RawChunk[] = [];
  let current = "";

  for (const ch of graphemes) {
    const next = `${current}${ch}`;

    if (current.length > 0 && !fitsWithReserve(next, reserve, target)) {
      out.push({ text: current, hardBroken: true, oversizedUrl: false });
      current = ch;
    } else {
      current = next;
    }
  }

  if (current.length > 0) out.push({ text: current, hardBroken: true, oversizedUrl: false });

  return out;
}

function splitByWords(segment: string, reserve: string, target: ThreadTarget): RawChunk[] {
  const words = segment.split(/\s+/).filter((word) => word.length > 0);
  const out: RawChunk[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;

    if (fitsWithReserve(candidate, reserve, target)) {
      current = candidate;
      continue;
    }

    if (current.length > 0) {
      out.push({ text: current, hardBroken: false, oversizedUrl: false });
      current = "";
    }

    if (fitsWithReserve(word, reserve, target)) {
      current = word;
    } else if (isUrlToken(word)) {
      // Never truncate a URL mid-token: keep it intact and let metrics.fits report the overflow.
      out.push({ text: word, hardBroken: false, oversizedUrl: true });
    } else {
      const broken = splitLongToken(word, reserve, target);
      const tail = broken.pop();
      out.push(...broken);

      if (tail !== undefined) {
        if (broken.length > 0) {
          out.push(tail);
        } else {
          current = tail.text;
        }
      }
    }
  }

  if (current.length > 0) out.push({ text: current, hardBroken: false, oversizedUrl: false });

  return out;
}

function splitParagraph(paragraph: string, reserve: string, target: ThreadTarget): RawChunk[] {
  if (fitsWithReserve(paragraph, reserve, target))
    return [{ text: paragraph, hardBroken: false, oversizedUrl: false }];

  // Split on sentence boundaries followed by whitespace so URLs are never split.
  const sentences = paragraph
    .split(/(?<=[.!?]["”’)\]]*)\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (sentences.length <= 1) return splitByWords(paragraph, reserve, target);

  const out: RawChunk[] = [];
  let current = "";

  for (const sentence of sentences) {
    const candidate = current.length === 0 ? sentence : `${current} ${sentence}`;

    if (fitsWithReserve(candidate, reserve, target)) {
      current = candidate;
      continue;
    }

    if (current.length > 0) {
      out.push({ text: current, hardBroken: false, oversizedUrl: false });
      current = "";
    }

    if (fitsWithReserve(sentence, reserve, target)) {
      current = sentence;
    } else {
      out.push(...splitByWords(sentence, reserve, target));
    }
  }

  if (current.length > 0) out.push({ text: current, hardBroken: false, oversizedUrl: false });

  return out;
}

function splitSection(section: string, reserve: string, target: ThreadTarget): RawChunk[] {
  const paragraphs = section
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const out: RawChunk[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const candidate = current.length === 0 ? paragraph : `${current}\n\n${paragraph}`;

    if (fitsWithReserve(candidate, reserve, target)) {
      current = candidate;
      continue;
    }

    if (current.length > 0) {
      out.push({ text: current, hardBroken: false, oversizedUrl: false });
      current = "";
    }

    if (fitsWithReserve(paragraph, reserve, target)) {
      current = paragraph;
    } else {
      out.push(...splitParagraph(paragraph, reserve, target));
    }
  }

  if (current.length > 0) out.push({ text: current, hardBroken: false, oversizedUrl: false });

  return out;
}

function splitRaw(sections: readonly string[], reserve: string, target: ThreadTarget): RawChunk[] {
  const chunks: RawChunk[] = [];

  for (const section of sections) {
    chunks.push(...splitSection(section, reserve, target));
  }

  return chunks;
}

/** Splits input text into thread posts that satisfy the target platform limits. */
export function splitThread(
  input: string,
  options: { readonly target: ThreadTarget; readonly numbering: NumberingStyle },
): SplitResult {
  const normalized = input.replace(/\r\n?/g, "\n").trim();

  if (normalized.length === 0) {
    return { target: options.target, numbering: options.numbering, posts: [], hasOverflow: false };
  }

  // Lines containing only "---" act as explicit thread breaks.
  const sections = normalized
    .split(/^\s*---\s*$/m)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (sections.length === 0) {
    return { target: options.target, numbering: options.numbering, posts: [], hasOverflow: false };
  }

  // If the entire text fits in one post (and has no manual breaks), skip numbering.
  if (sections.length === 1 && measureForTarget(sections[0] ?? "", options.target).fits) {
    const text = sections[0] ?? "";

    return {
      target: options.target,
      numbering: options.numbering,
      posts: [
        {
          index: 1,
          total: 1,
          text,
          hardBroken: false,
          oversizedUrl: false,
          metrics: measureForTarget(text, options.target),
        },
      ],
      hasOverflow: false,
    };
  }

  let chunks: RawChunk[];

  if (options.numbering === "none") {
    chunks = splitRaw(sections, "", options.target);
  } else {
    let assumedTotal = Math.max(2, sections.length);
    chunks = splitRaw(
      sections,
      formatSuffix(assumedTotal, assumedTotal, options.numbering),
      options.target,
    );

    for (let pass = 0; pass < 6 && chunks.length > assumedTotal; pass++) {
      assumedTotal = chunks.length;
      chunks = splitRaw(
        sections,
        formatSuffix(assumedTotal, assumedTotal, options.numbering),
        options.target,
      );
    }
  }

  const total = chunks.length;

  const posts: SplitPost[] = chunks.map((chunk, idx) => {
    const index = idx + 1;
    const text = `${chunk.text}${formatSuffix(index, total, options.numbering)}`;

    return {
      index,
      total,
      text,
      hardBroken: chunk.hardBroken,
      oversizedUrl: chunk.oversizedUrl,
      metrics: measureForTarget(text, options.target),
    };
  });

  const hasOverflow = posts.some((post) => !post.metrics.fits);

  return { target: options.target, numbering: options.numbering, posts, hasOverflow };
}

type BackendSetup = {
  readonly importLine: string;
  readonly backendEntry: string;
  readonly accountVar: string;
  readonly accountDecl: string;
};

const backendSetups: Readonly<Record<ThreadPlatformId, BackendSetup>> = {
  x: {
    importLine: `import { x } from "@opencoredev/social-sdk/x";`,
    backendEntry: `    x: x({ auth: { userId: env("X_USER_ID"), accessToken: env("X_ACCESS_TOKEN") } }),`,
    accountVar: "xAccount",
    accountDecl: `const xAccount = connectedAccountRef({ backend: "x", platform: "x", accountId: env("X_USER_ID") });`,
  },
  bluesky: {
    importLine: `import { bluesky } from "@opencoredev/social-sdk/bluesky";`,
    backendEntry: `    bluesky: bluesky({
      backend: "bluesky",
      auth: {
        service: "https://bsky.social",
        did: env("BLUESKY_DID"),
        accessJwt: env("BLUESKY_ACCESS_JWT"),
      },
    }),`,
    accountVar: "blueskyAccount",
    accountDecl: `const blueskyAccount = connectedAccountRef({ backend: "bluesky", platform: "bluesky", accountId: env("BLUESKY_DID") });`,
  },
  threads: {
    importLine: `import { threads } from "@opencoredev/social-sdk/threads";`,
    backendEntry: `    threads: threads({
      backend: "threads",
      auth: { userId: env("THREADS_USER_ID"), accessToken: env("THREADS_ACCESS_TOKEN") },
    }),`,
    accountVar: "threadsAccount",
    accountDecl: `const threadsAccount = connectedAccountRef({ backend: "threads", platform: "threads", accountId: env("THREADS_USER_ID") });`,
  },
};

function platformsForTarget(target: ThreadTarget): readonly ThreadPlatformId[] {
  if (target === "all") return ["x", "bluesky", "threads"];

  return [target];
}

/** Generates a Social SDK 0.6.0 TypeScript snippet that publishes the split thread. */
export function threadSnippet(posts: readonly SplitPost[], target: ThreadTarget): string {
  const platforms = platformsForTarget(target);
  const setups = platforms.map((id) => backendSetups[id]);

  const sampleTexts =
    posts.length > 0
      ? posts.map((post) => post.text)
      : ["First post in the thread. 1/2", "Second post, chained as a reply. 2/2"];

  const emptyNote =
    posts.length === 0 ? "// Paste text above to replace these placeholder posts.\n" : "";

  const overflowIndexes = posts.flatMap((post) => (post.metrics.fits ? [] : [post.index]));

  const overflowNote =
    overflowIndexes.length > 0
      ? `// Over limit: post ${overflowIndexes.join(", ")} has an intact URL longer than the platform cap; shorten it before publishing.\n`
      : "";

  const threadsScopeNote = platforms.includes("threads")
    ? "// Threads replies require threads_manage_replies in addition to threads_content_publish.\n"
    : "";

  const lines: string[] = [
    `import { createSocial, connectedAccountRef } from "@opencoredev/social-sdk";`,
    ...setups.map((item) => item.importLine),
    "",
    `function env(name: string): string {`,
    `  const value = process.env[name];`,
    `  if (!value) throw new Error(\`Set \${name}\`);`,
    `  return value;`,
    `}`,
    "",
    `const social = createSocial({`,
    `  backends: {`,
    ...setups.map((item) => item.backendEntry),
    `  },`,
    `});`,
    "",
    ...setups.map((item) => item.accountDecl),
    `const targets = [${setups.map((item) => `{ account: ${item.accountVar} }`).join(", ")}];`,
    "",
  ];

  if (sampleTexts.length === 1) {
    const notes = `${emptyNote}${overflowNote}${threadsScopeNote}`.trimEnd();

    if (notes.length > 0) lines.push(notes);
    lines.push(
      `const result = await social.posts.publish({`,
      `  targets,`,
      `  content: { text: ${JSON.stringify(sampleTexts[0] ?? "")} },`,
      `  idempotencyKey: "post-2026-12-07",`,
      `});`,
      "",
      `for (const outcome of result.outcomes) {`,
      `  console.log(outcome.account.platform, outcome.state);`,
      `}`,
    );
  } else {
    const stopFlag = platforms.length > 1 ? "false" : "true";

    const chainComment =
      platforms.length > 1
        ? `// stopOnFailure: false lets healthy destinations keep chaining if one network fails.`
        : `// Chains each post as a reply to the previous published post.`;

    lines.push(
      `${emptyNote}${overflowNote}${threadsScopeNote}const posts = ${JSON.stringify(sampleTexts, null, 2)};`,
      "",
      chainComment,
      `const sequence = await social.posts.publishSequence({`,
      `  items: posts.map((text) => ({ targets, content: { text } })),`,
      `  idempotencyKey: "thread-2026-12-07",`,
      `  replyToPrevious: true,`,
      `  stopOnFailure: ${stopFlag},`,
      `});`,
      "",
      `for (const failure of sequence.failures) {`,
      `  console.error("item failed", failure.index, failure.code, failure.message);`,
      `}`,
      `for (const [index, item] of sequence.items.entries()) {`,
      `  for (const outcome of item.outcomes) {`,
      `    console.log(\`post \${index + 1}\`, outcome.account.platform, outcome.state);`,
      `  }`,
      `}`,
    );
  }

  return `${lines.join("\n")}\n`;
}
