
## 2. Rate-limit (429) messages

These are sent by `express-rate-limit` itself, so they never pass through `errorHandler`. All are defined in [rateLimit.js](../server/src/middleware/rateLimit.js). They are recorded in the SOC by `captureRateLimited` ([error.js](../server/src/middleware/error.js)). Behind a proxy, a wrong `TRUST_PROXY` makes every user share one IP address and hit these limits together.

| Limiter | Window / default limit | Message | Line | How to fix |
|---|---|---|---|---|
| `apiLimiter` | 15 min / 1000 | Too many requests, please slow down | [L8](../server/src/middleware/rateLimit.js#L8) | Global limit on all `/api`. Check `TRUST_PROXY`; look for a client polling in a loop. |
| `locationLimiter` | 1 min / `LOCATION_RATE_LIMIT` or 60 | Location updates are arriving too fast | [L21](../server/src/middleware/rateLimit.js#L21) | Bus driver app sends GPS too often. |
| `routingLimiter` | 1 min / `ROUTING_RATE_LIMIT` or 10 | Too many route generations. Wait a minute and try again. | [L32](../server/src/middleware/rateLimit.js#L32) | Wait. |
| `trackerLimiter` | 1 min / `TRACKER_RATE_LIMIT` or 1200 | Too many tracker requests | [L42](../server/src/middleware/rateLimit.js#L42) | Vehicle tracker webhook too chatty. |
| `authLimiter` | 15 min / 20 | Too many failed sign-in attempts from this network. Try again later. | [L50](../server/src/middleware/rateLimit.js#L50) | Wait; check `TRUST_PROXY`. |
| `loginLimiter` | 15 min / 20 (300 or `LOGIN_CAPTCHA_RATE_LIMIT` in web CAPTCHA mode) | Too many failed sign-in attempts from this network. Try again later. | [L65](../server/src/middleware/rateLimit.js#L65) | Wait; check `TRUST_PROXY`. |
| `refreshLimiter` | 15 min / `REFRESH_RATE_LIMIT` or 100 | Too many session-refresh attempts. Please sign in again. | [L81](../server/src/middleware/rateLimit.js#L81) | A client is stuck in a refresh loop; sign in again and look for the loop. |
| `writeLimiter` | 1 min / 40 | You are posting too fast. Please wait a moment. | [L90](../server/src/middleware/rateLimit.js#L90) | Wait. |
| `uploadLimiter` | 10 min / 30 | Upload limit reached. Try again later. | [L98](../server/src/middleware/rateLimit.js#L98) | Wait. |
| `reauthLimiter` | 15 min / 10 | Too many password confirmations. Try again in a few minutes. | [L109](../server/src/middleware/rateLimit.js#L109) | Wait. |
| `superAdminWriteLimiter` | 15 min / 60 | Too many administrative changes. Please wait a few minutes. | [L119](../server/src/middleware/rateLimit.js#L119) | Wait. |
| `smsTestLimiter` | 15 min / `SMS_TEST_RATE_LIMIT` or 5 | Too many SMS tests. Wait a few minutes and try again. | [L130](../server/src/middleware/rateLimit.js#L130) | Wait. |
| `socRunLimiter` | 15 min / `SOC_RUN_RATE_LIMIT` or 60 | Too many diagnostic runs. Wait a few minutes and try again. | [L139](../server/src/middleware/rateLimit.js#L139) | Wait. |
| `clientErrorLimiter` | 10 min / 30 | Too many error reports. | [L149](../server/src/middleware/rateLimit.js#L149) | A page is crashing in a loop; fix that page. |
| `passwordResetLimiter` | 15 min / 5 | Too many password reset requests. Try again in a few minutes. | [L158](../server/src/middleware/rateLimit.js#L158) | Wait. |
| `verifyLimiter` | 10 min / 120 | Too many verification attempts. Please wait a moment. | [L167](../server/src/middleware/rateLimit.js#L167) | Gate-pass code checks; wait. |
| `gateScanLimiter` | 1 min / `GATE_SCAN_RATE_LIMIT` or 600 | Scans are arriving too fast. Wait a few seconds and scan again. | [L179](../server/src/middleware/rateLimit.js#L179) | Wait; check the scanner is not repeating. |
| `otpLimiter` | 10 min / 30 | Too many OTP requests. Please wait a few minutes. | [L190](../server/src/middleware/rateLimit.js#L190) | Wait. |
| `returnLocationLimiter` | 10 min / 20 | Too many location checks. Please wait a few minutes and try again. | [L200](../server/src/middleware/rateLimit.js#L200) | Wait. |
| `passwordResetSubmitLimiter` | 15 min / 10 | Too many attempts. Request a new reset link and try again later. | [L210](../server/src/middleware/rateLimit.js#L210) | Wait. |
| `skillWalletWriteLimiter` | 1 min / `SKILL_WALLET_WRITE_LIMIT` or 60 (per user) | You are making changes too fast. Please wait a moment. | [L229](../server/src/middleware/rateLimit.js#L229) | Wait. |
| `skillWalletUploadLimiter` | 10 min / `SKILL_WALLET_UPLOAD_LIMIT` or 20 (per user) | Upload limit reached. Try again in a few minutes. | [L230](../server/src/middleware/rateLimit.js#L230) | Wait. |
| `skillWalletInviteLimiter` | 10 min / `SKILL_WALLET_INVITE_LIMIT` or 20 (per user) | Too many invitations. Try again in a few minutes. | [L231](../server/src/middleware/rateLimit.js#L231) | Wait. |
| `skillWalletCommentLimiter` | 5 min / `SKILL_WALLET_COMMENT_LIMIT` or 20 (per user) | You are commenting too fast. Please wait a moment. | [L232](../server/src/middleware/rateLimit.js#L232) | Wait. |
| `skillWalletContactLimiter` | 60 min / `SKILL_WALLET_CONTACT_LIMIT` or 10 (per user) | Too many contact requests. Try again later. | [L233](../server/src/middleware/rateLimit.js#L233) | Wait. |
| `skillWalletPublicLimiter` | 1 min / `SKILL_WALLET_PUBLIC_LIMIT` or 300 | Too many requests, please slow down | [L235](../server/src/middleware/rateLimit.js#L235) | Public portfolio pages; wait. |
| `aiMinuteLimiter` | 1 min / `AI_RATE_LIMIT_PER_MINUTE` or 10 | You are asking questions too quickly. Please wait a moment and try again. | [L256](../server/src/middleware/rateLimit.js#L256) | Wait; tune `AI_*` limits in env. |
| `aiHourLimiter` | 60 min / `AI_RATE_LIMIT_PER_HOUR` or 60 | You have reached the hourly limit for the Study Assistant. Please try again later. | [L257](../server/src/middleware/rateLimit.js#L257) | Wait; tune `AI_*` limits in env. |
