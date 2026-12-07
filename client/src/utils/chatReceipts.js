const rank = { unknown: 0, sent: 1, delivered: 2, read: 3 };

// A delayed socket event or history response must never move ticks backwards.
export function mergeReceipt(previous, incoming) {
  if (!previous) return incoming;
  if (!incoming) return previous;
  const higher = (rank[incoming.state] || 0) >= (rank[previous.state] || 0) ? incoming : previous;
  return {
    ...previous, ...higher,
    deliveredCount: incoming.recipientCount == null ? higher.deliveredCount : Math.max(previous.deliveredCount || 0, incoming.deliveredCount || 0),
    readCount: Math.max(previous.readCount || 0, incoming.readCount || 0),
  };
}

export function mergeMessages(previous, incoming) {
  const byId = new Map(previous.map((m) => [m._id, m]));
  for (const m of incoming) {
    const old = byId.get(m._id);
    const readBy = [...new Map([...(old?.readBy || []), ...(m.readBy || [])].map((id) => [String(id?._id || id), id])).values()];
    byId.set(m._id, { ...old, ...m, readBy, receipt: mergeReceipt(old?.receipt, m.receipt) });
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id));
}

export function messageStatus(message, others = []) {
  if (message.receipt) return message.receipt.state;
  // Legacy groups retain their old display, without inventing recipient snapshots.
  return others.length && others.every((o) => message.readBy?.some((id) => String(id?._id || id) === String(o?._id || o))) ? 'read' : 'sent';
}

export function receiptLabel(message, state) {
  const r = message.receipt;
  if (state === 'unknown') return 'Sent; historical delivery and read status unavailable';
  if (r?.legacy && r.recipientCount == null) return state === 'read' ? 'Read by current members; historical delivery status unavailable' : 'Sent; historical delivery status unavailable';
  if (state === 'read') return r?.recipientCount > 1 ? 'Read by all recipients' : 'Read';
  if (state === 'delivered') return r?.recipientCount > 1 ? 'Delivered to all recipients' : 'Delivered';
  return r?.recipientCount > 1 ? `Sent · delivered to ${r.deliveredCount} of ${r.recipientCount}` : 'Sent';
}

/** Batch actual browser receipts, retry network failures, and bound memory. */
export function createDeliveryQueue(send, { schedule = setTimeout, cancel = clearTimeout } = {}) {
  const pending = new Map();
  const done = new Set();
  let timer;
  let running = false;
  let stopped = false;
  let retryMs = 1000;
  const arm = (delay) => { if (!stopped && timer == null) timer = schedule(() => { timer = null; void flush(); }, delay); };
  const remember = (key) => {
    done.add(key);
    if (done.size > 2000) done.delete(done.values().next().value);
  };
  async function flush() {
    if (running || stopped) return;
    if (timer != null) { cancel(timer); timer = null; }
    running = true;
    let failed = false;
    try {
      for (const [conversationId, ids] of pending) {
        const batch = [...ids].slice(0, 100);
        if (!batch.length) continue;
        try {
          await send(conversationId, batch);
          if (stopped) return;
          batch.forEach((id) => { ids.delete(id); remember(`${conversationId}:${id}`); });
        } catch (err) {
          if ([400, 403, 404, 422].includes(err?.status)) {
            // A deleted/ineligible record rejects the whole batch. Salvage the others.
            if (batch.length > 1) for (const id of batch) {
              if (stopped) return;
              try { await send(conversationId, [id]); ids.delete(id); remember(`${conversationId}:${id}`); }
              catch (single) {
                if ([400, 403, 404, 422].includes(single?.status)) ids.delete(id);
                else failed = true;
              }
            }
            else batch.forEach((id) => ids.delete(id));
          }
          else { failed = true; break; }
        }
        if (!ids.size) pending.delete(conversationId);
      }
    } finally {
      running = false;
      retryMs = failed ? Math.min(retryMs * 2, 30000) : 1000;
      if (pending.size) arm(failed ? retryMs : 250);
    }
  }
  return {
    receive(conversationId, messageIds) {
      if (stopped) return;
      let size = [...pending.values()].reduce((n, ids) => n + ids.size, 0);
      for (const id of messageIds) {
        if (size >= 2000) break;
        if (done.has(`${conversationId}:${id}`)) continue;
        if (!pending.has(conversationId)) pending.set(conversationId, new Set());
        const ids = pending.get(conversationId);
        if (!ids.has(id)) { ids.add(id); size++; }
      }
      if (pending.size) arm(250);
    },
    flush,
    stop() { stopped = true; if (timer != null) cancel(timer); pending.clear(); done.clear(); },
  };
}
