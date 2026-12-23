---
"@opencoredev/social-sdk": patch
---

Start each scheduler lease when the runner claims the job. Keep extra account fields out of references, publish outcomes and serialized errors. Release YouTube upload abort listeners after each read or request and stop reading stalled error responses on timeout or cancellation.

Preserve the original Zernio post identity during recovery so an in-progress creation cannot be retried with a new key. When a read runs out of time after HTTP 429, report only retry delays supplied by the provider.
