'use strict';

// Private host events. No frame sent to a board or a peer carries a responder.
// A source is created by an adapter, never deserialized from user input.
const { randomUUID } = require('node:crypto');

function createSource(agent, channel, scope) {
  const source = Object.freeze({ agent, channel, scope });
  const instance = randomUUID();
  let sequence = 0;
  function event(type, context, payload) {
    return { v: 1, type, eventId: instance + '.' + ++sequence, source, context, payload,
      receivedAt: Date.now(), sequence };
  }
  return {
    activity: (context, phase, reminder) => event('activity', context, { phase, reminder }),
    notice: (context, card) => event('notice', context, card),
    // Keep the original values and return path in the caller's closure. The
    // reference identifies this instance, not a conversation or a menu group.
    request(context, intent, actions, prompt, timeoutSec) {
      const allowed = intent === 'approval' ? ['allow', 'deny', 'handoff'] :
        intent === 'choice' ? ['choose', 'answerText', 'answerVoice', 'handoff'] :
        intent === 'form' ? ['choose', 'handoff'] : ['handoff'];
      const permitted = Object.freeze(actions.filter(action => allowed.includes(action)));
      const request = event('request', context, { intent, actions: permitted, prompt, timeoutSec });
      const requestRef = request.eventId;
      let open = true;
      return {
        request,
        close(action, reason) {
          if (!open) return;
          open = false;
          return event('close', context, { requestRef, reason,
            action: permitted.includes(action) ? action : 'handoff' });
        },
      };
    },
  };
}

// Hooks post these cards to the service. Monitors in the daemon deliver
// directly without another HTTP hop. Neither path can open an approval.
function deliverNotice(event, send) {
  if (event?.v !== 1 || event.type !== 'notice' || !event.source || event.payload?.agent !== event.source.agent) return;
  return send(event.payload);
}

// Only an activity may schedule a tentative notice. The native request owner
// handles decisions separately. Neither the timer nor the card can grant one.
function createActivityMonitor(source, onNotice, schedule = setTimeout, cancel = clearTimeout) {
  const pending = new Map();
  // Only adapters with an actual invocation ID can opt in. In particular a
  // legacy tool name or step number can be reused on the next call.
  const recent = new Map();
  function remove(key) {
    const entry = pending.get(key);
    if (entry) {
      pending.delete(key);
      cancel(entry.timer);
    }
  }
  function clear(session) {
    if (!session) recent.clear();
    for (const [key, entry] of pending) if (!session || entry.session === session) remove(key);
  }
  function receive(event) {
    if (event.v !== 1) return;
    if (event.type === 'notice') return onNotice(event);
    if (event.type !== 'activity') return;
    const { context, payload: { phase, reminder } } = event;
    const { host, sessionId, toolId } = context;
    const session = JSON.stringify([event.source.scope, host, sessionId]);
    const model = JSON.stringify([session]);
    const key = toolId ? JSON.stringify([session, toolId]) : model;
    if (toolId && context.stableToolId) {
      for (const [id, entry] of recent) {
        if (entry.expires > event.receivedAt) break;
        recent.delete(id);
      }
      const last = recent.get(key);
      if (last && (phase === 'tool.start' || last.phase === 'tool.end' && !pending.has(key))) return;
      recent.delete(key);
      if (recent.size >= 4096) recent.delete(recent.keys().next().value);
      recent.set(key, { phase, session, expires: event.receivedAt + 60000 });
    }
    // A fresh model invocation may reuse tool IDs from an earlier one.
    if (phase === 'model.start') {
      for (const [id, entry] of recent) if (entry.session === session) recent.delete(id);
    }
    if (phase === 'turn.end' || phase === 'model.start') clear(session);
    else remove(model);
    remove(key);
    if (!reminder) return;
    if (pending.size >= 512 && context.stableToolId) return;
    if (pending.size >= 512) remove(pending.keys().next().value);
    const entry = { session };
    entry.timer = schedule(() => {
      // A stale callback must not remove a replacement or ring after disable.
      if (pending.get(key) !== entry) return;
      pending.delete(key);
      onNotice(source.notice(context, reminder.card));
    }, reminder.delay);
    entry.timer.unref();
    pending.set(key, entry);
  }
  return { receive, clear };
}

module.exports = { createSource, createActivityMonitor, deliverNotice };
