---
"@opencoredev/social-sdk": patch
---

`social-sdk mcp` now validates and plans requests against the caller's account, so `social_validate` and `social_plan_publish` accept real account IDs on direct adapters such as Pinterest, Facebook, Instagram and Threads instead of reporting an account mismatch.
