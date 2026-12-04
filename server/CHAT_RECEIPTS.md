# Chat receipts and notification contract (version 1)

Implemented in the shared server and web client. Android/iOS UI and receipt
acknowledgments are not changed. No bulk data migration is required to read
existing records; new messages automatically get a recipient snapshot.

## Status

- `sent`: the message exists in MongoDB; neither a socket broadcast, a history
  GET nor an accepted push proves delivery.
- `delivered`: every intended recipient has explicitly acknowledged this message
  on at least one authorized device, or has read it.
- `read`: every intended recipient has acknowledged reading it.
- `unknown`: a legacy group message has no reliable historical recipient set.

New messages snapshot recipients excluding the sender. Adding a member never
changes that snapshot. A removed recipient may leave an old group message
incomplete and cannot acknowledge or fetch it while outside the group.
Acknowledgments are per account, not per device. First recorded timestamps come
from MongoDB and are never overwritten by duplicate or later acknowledgments.
Legacy `readBy` proves read/delivery, but its original timestamps remain null.

History, single-message lookup, send/edit responses and live messages include:

```js
receipt: {
  version: 1,
  legacy: false,
  state: 'sent', // sent | delivered | read | unknown
  sentAt: 'ISO date',
  deliveredAt: null, // time all targets were delivered, if known
  readAt: null,      // time all targets were read, if known
  recipientCount: 2, // null for legacy groups
  deliveredCount: 0, // null for legacy groups
  readCount: 0
}
```

Existing `readBy` remains compatible. Private per-account timestamps and the
recipient snapshot are not returned. History/lookup also return `receiptEligible`
for the requesting account; newly added group members cannot acknowledge older
messages whose snapshot excludes them.

## REST (authenticated)

- `POST /api/chat/conversations/:id/delivered` with
  `{ "messageIds": ["message object ID"] }`. Accepts 1–100 IDs, deduplicated.
  Returns `{ conversationId, receipts: [{ messageId, receipt }] }`.
  Checks current membership, private-chat scope, conversation ownership of every
  message, and recipient eligibility. Invalid/unauthorized mixed batches write
  nothing. Database failures can leave partial progress; retrying is safe.
- `PATCH /api/chat/conversations/:id/read` with optional
  `{ "throughMessageId": "message object ID" }`. Marks eligible messages up to
  that message in `(createdAt, _id)` order. Without it, legacy clients mark the
  thread through its latest message at request time. Response stays
  `{ message: "Marked as read" }`.
- `GET /api/chat/conversations/:id/messages/:msgId` returns the exact message,
  with the same authorization and envelope filtering as history. Does not
  create a delivery/read receipt. Response uses `Cache-Control: no-store`.
- History accepts `before` (ISO timestamp) plus optional `beforeId` to page
  through equal-timestamp messages without skipping any. Older clients may
  continue supplying only `before`.

Receipt writes have a dedicated per-account REST rate limit. Unread totals are
derived from persisted message read state, not the old denormalized counters;
this avoids send/read races on standalone MongoDB as well as replica sets.

## Socket.IO

- Server `chat:receipt`: `{ conversationId, messageId, receipt }`, sent after a
  receipt changes to the sender's and acknowledging account's current sockets,
  provided they remain members. Merge monotonically: never downgrade ticks due
  to out-of-order events. Refetch history after reconnect.
  Legacy messages additionally include `readBy` (existing recorded evidence)
  so old group history can update without fabricating a recipient snapshot.
- Server `chat:unread`: `{ conversationId, unreadCount }` to the reading
  account's sockets; refresh unread badges.
- Client `chat:read`: `{ conversationId, throughMessageId? }`; acknowledgment
  remains `{ ok: boolean }`. Uses the same rules as REST.
- Legacy server `chat:read` remains for unbounded reads with no unread messages.
  It is not emitted for bounded reads because old clients interpret it as
  marking everything read. Old clients obtain bounded-read results on their
  next history fetch; new clients listen to `chat:receipt`.

## Web behavior

- Receiving a socket message explicitly queues delivery even outside the chat
  page. Rendering fetched history queues delivery too; the GET alone does not.
- Queue batches up to 100 IDs, deduplicates and retries transient failures.
  Signing out stops the queue. Reconnect retries pending receipts and refreshes
  open chat history, including messages missed while disconnected.
- Read acknowledgment is bounded to the latest rendered message and requires
  a focused, visible thread scrolled to the latest messages with search closed.
  An unreadable/decrypting latest message is not marked read. Previews do not
  mark messages read.
- One grey tick means sent; two grey ticks delivered; two blue ticks read.
  Tooltips explain group progress and unknown legacy delivery state.

## Push and encrypted preview preparation

FCM and the existing Expo chat path include `version: "1"`, `type: "chat"`,
`conversationId`, `messageId`, and `link: "/chat/<conversationId>"`. FCM also keeps
the existing `category: "chat"`. E2EE pushes keep `body: "New message"`; no
ciphertext, private keys or unwrapped message keys are placed in push data.
Future clients fetch the exact message while authenticated, then acknowledge
delivery. Only opening/reading the thread should acknowledge reading.

Non-revoked devices can retrieve their original historical wraps even after
90 days of inactivity; only recently active devices receive wraps on new
messages. Revoked devices' wraps are filtered out of history/lookup. Newly
registered devices cannot decrypt historical messages without their own wrap.
APNs, Web Push and OS-level notification preview rendering are not implemented.

## Local verification

Run chat and push server tests with `TEST_MONGO_URI` pointing to a disposable
local database ending in `_test`; the harness clears that database. Never run
them against the deployed database. Client checks: `npm test --prefix client`
and `npm run build --prefix client` from the repository root.

Optional browser smoke test: from `server`, run
`node scripts/check-chat-web.mjs` after building the client. It uses only
`cmp_chat_browser_test` on localhost, creates two temporary accounts, launches
headless Chromium, verifies ticks/reload/reconnect, then cleans up. Playwright
must be installed in the temporary `cmp-chat-browser` folder, or set
`CHAT_PLAYWRIGHT_PATH` to its `index.mjs`. It is not a production dependency.
