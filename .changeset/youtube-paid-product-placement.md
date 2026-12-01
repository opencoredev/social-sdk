---
"@opencoredev/social-sdk": minor
---

Direct YouTube uploads accept `paidProductPlacement` and send it as `paidProductPlacementDetails.hasPaidProductPlacement`; leaving it unset sends nothing, which YouTube treats as undeclared since 16 November 2026.
