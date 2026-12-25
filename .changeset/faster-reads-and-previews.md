---
"@opencoredev/social-sdk": patch
---

Reads, post checks and scheduler polls do less work, with the same results. On Node.js 22 with provider calls mocked:

- The first X `posts.prepare` or `posts.publish` in a new process checks its text in about 2.5 ms instead of 21 ms, which matters most in serverless functions.
- Checking a post for Bluesky, X and Threads together takes about 10 µs instead of 117 µs.
- Bluesky and X feed pages, LinkedIn comment pages and `runDue()` scans over a key-value store take about half the CPU time.

The Zernio managed bundle grows by about 0.6% gzipped.
