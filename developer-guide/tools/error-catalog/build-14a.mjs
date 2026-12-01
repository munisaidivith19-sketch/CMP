import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync(new URL('./catalog.json', import.meta.url),'utf8'));
const head = `# 14a. Full server error catalogue (generated)

This appendix to [Chapter 14](14-errors-troubleshooting.md) lists **every error the server can send to a user** that is written in the source code:

- every \`new ApiError(status, message)\` (and the three other error classes \`TransitionError\`, \`DiagnosticError\`, \`RoutingError\`) in \`server/src\` and \`server/ai\`;
- every direct \`res.status(4xx/5xx).json({ message })\`;
- every express-validator form message (\`.withMessage(...)\` and \`param(name, 'message')\`) in the route files.

It was generated from the code on disk on 2026-11-30: ${c.raw} throw sites, merged into **${c.total} distinct errors** (same file + status + message), plus **${c.vtotal} distinct form-validation messages**. Seed scripts and tests are excluded.

## How to read these tables

| Column | Meaning |
|---|---|
| Status | The HTTP status code. An expression (for example \`pass.actualExit ? 409 : 422\`) means the status is chosen at run time. |
| Code | The machine-readable \`code\` field in the JSON body, when there is one. Clients branch on these (see Chapter 14, section 2.4). |
| Message | The \`message\` field exactly as the user sees it. \`{name}\` marks a value filled in at run time. *Italic \`(dynamic: …)\`* means the text comes from a variable or expression; open the source line to read it. |
| Where thrown | First source line (click to open). "(+N more)" means the same error is thrown at N other lines in the same file. |
| Meaning | What the status means in this project. |
| How to fix | Where to look first. For codes with special handling, the advice is written per code. For the rest, it is derived from the status and the message wording, so always confirm by reading the source line. |

**All errors use the same JSON shape:** \`{ "message": "...", "errors"?: [{ "field", "message" }], ...extra }\`. See Chapter 14, section 2.

**To regenerate this file** after code changes, re-run the extractor described in Chapter 14, section 3.3, or search the code yourself:

\`\`\`bash
grep -rn "new ApiError(" server/src server/ai
grep -rn "withMessage(" server/src/routes
\`\`\`

## Contents

1. [Errors by module](#1-errors-by-module)
2. [Rate-limit (429) messages](#2-rate-limit-429-messages)
3. [Form-validation (422) messages by route file](#3-form-validation-422-messages-by-route-file)

## 1. Errors by module
`;
const rl = fs.readFileSync(new URL('./ratelimit.md', import.meta.url),'utf8');
const vhead = `
## 3. Form-validation (422) messages by route file

These come from express-validator rules attached to routes. When any rule fails, [validate.js](../server/src/middleware/validate.js) answers **422** with \`message\` = the first failing rule's text and \`errors\` = every failing field as \`{ field, message }\`. The fix is always: correct the named field on the client (or relax the rule if the rule is wrong). "Uses" counts how many rules in that file share the same text.
`;
fs.writeFileSync(process.argv[2], head + c.md + rl + vhead + c.vmd);
