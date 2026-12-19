---
"@opencoredev/social-sdk": patch
---

Keep Instagram carousels complete, preserve confirmed posts and retry identities, and prevent delayed updates from reversing a cancellation. Retrying a job whose slot was reassigned now reports invalid input. Custom schedule stores must reserve the slot for the retry before reactivating the job.
