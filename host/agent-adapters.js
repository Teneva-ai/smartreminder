'use strict';

// Only built-in adapters choose a channel. These descriptors are never read
// from an HTTP body, native payload or device frame.
const { createSource } = require('./event-model');

const stop = { name: 'Stop', required: true, fastNotice: true };
const permission = { name: 'PermissionRequest', required: true, intent: 'approval' };
const registry = {
  codex: {
    hooks: { stop, permission },
    desktop: ['approval', 'choice', 'form', 'nativeOnly'],
    'desktop-question': ['choice'],
  },
  claude: {
    hooks: {
      permission,
      question: { name: 'PreToolUse', matcher: 'AskUserQuestion', intent: 'choice' },
      elicitation: { name: 'Elicitation', intent: 'form', enabled: cfg => cfg.elicitation },
      notification: { name: 'Notification', fastNotice: true, matcher: cfg =>
        'idle_prompt|agent_needs_input|auth_storage_failure|quota_auto_resume_disabled' +
        (cfg.elicitation ? '' : '|elicitation_dialog|elicitation_url_dialog') },
      stop,
    },
  },
  dsh: {
    hooks: {
      pretool: { name: 'PreToolUse', required: true, intent: 'approval', matcher: cfg =>
        cfg.dshMatcher || 'bash|shell|write|edit|apply_patch|Bash|Shell|Write|Edit|MultiEdit' },
      question: { name: 'PreToolUse', matcher: 'AskUserQuestion|ask_user_question' },
      notification: { name: 'Notification', fastNotice: true, matcher: 'agent_needs_input|elicitation_dialog|elicitation_url_dialog' },
      stop,
    },
  },
  workbuddy: { hooks: { stop }, audit: [] },
  antigravity: {
    hooks: {
      beforemodel: { name: 'PreInvocation' }, aftermodel: { name: 'PostInvocation' },
      pretool: { name: 'PreToolUse', intent: 'approval' }, posttool: { name: 'PostToolUse' },
      stop: { name: 'Stop', required: true },
    },
    activity: true,
  },
};
const agents = Object.freeze(Object.keys(registry));

// Only known notice formats may skip Node. A new hook must explicitly opt in.
function noticeHooks(agent) {
  if (!Object.hasOwn(registry, agent)) return {};
  return Object.fromEntries(Object.entries(registry[agent].hooks)
    .filter(([, spec]) => spec.fastNotice && !spec.intent).map(([kind, spec]) => [spec.name, kind]));
}

function requiredHooks(agent) {
  return Object.values(registry[agent].hooks).filter(hook => hook.required).map(hook => hook.name);
}

// Codex preserves trusted commands and Antigravity owns a named definition.
// Neither uses the general matcher-based configuration writer.
function namedHooks(agent) {
  return Object.fromEntries(Object.entries(registry[agent].hooks).map(([kind, spec]) => [spec.name, kind]));
}

function hookGroups(agent, command, approvalTimeout, cfg = {}) {
  const groups = {};
  for (const [kind, spec] of Object.entries(registry[agent].hooks)) {
    const rules = groups[spec.name] ??= [];
    // Keep the empty group so a downgrade removes only our old Elicitation entry.
    if (spec.enabled && !spec.enabled(cfg)) continue;
    const matcher = typeof spec.matcher === 'function' ? spec.matcher(cfg) : spec.matcher;
    const hook = { type: 'command', command: command(agent, kind), timeout: spec.intent ? approvalTimeout : 10 };
    rules.push({ ...(matcher ? { matcher } : {}), hooks: [hook] });
  }
  return groups;
}

function createAdapter(agent, channel, scope = agent) {
  if (!Object.hasOwn(registry, agent)) throw Error('Unknown agent');
  const spec = registry[agent];
  const intents = channel === 'hook' ? Object.values(spec.hooks).map(hook => hook.intent).filter(Boolean)
    : Object.hasOwn(spec, channel) && spec[channel];
  if (!Array.isArray(intents)) throw Error('Unknown agent channel');
  return bindSource(agent, channel, scope, intents, spec.activity && channel === 'hook');
}

// Older, manually configured CLI commands may use a custom --agent name or
// an event alias. Only the process that owns stdin/stdout can use this path.
// It never registers a new integration, picker, desktop writer or voice flow.
function commandAdapter(agent, kind) {
  if (agent === 'antigravity') return; // separate native parser and verified command responder
  const hooks = Object.hasOwn(registry, agent) && registry[agent].hooks;
  if (hooks && Object.hasOwn(hooks, kind)) {
    const { intent } = hooks[kind];
    return bindSource(agent, 'hook', agent, intent ? [intent] : []);
  }
  if (agent === 'workbuddy') return;
  if (!['permission', 'pretool', 'elicitation', 'question', 'notification', 'stop'].includes(kind)) return;
  const intents = kind === 'permission' || kind === 'pretool' ? ['approval'] : kind === 'elicitation' ? ['form'] : [];
  return bindSource(agent, 'legacy-command', agent, intents);
}

function bindSource(agent, channel, scope, intents, activity = false) {
  const source = createSource(agent, channel, scope);
  return {
    ...(activity ? { activity: source.activity } : {}),
    supports: intent => intents.includes(intent),
    notice(context, card) {
      return source.notice(context, { ...card, agent });
    },
    request(context, intent, prompt, timeoutSec, responder) {
      if (!intents.includes(intent)) throw Error('Unsupported request for agent channel');
      if (intent !== 'nativeOnly' && typeof responder !== 'function') throw Error('Missing native responder');
      const policy = replyPolicy(channel, intent, prompt);
      const owner = source.request(context, intent, policy.actions, { ...prompt, agent }, timeoutSec);
      // The event contains only a display prompt. Original values and the
      // native response writer stay with this particular invocation.
      return {
        event: owner.request,
        cancel: reason => owner.close('handoff', reason),
        respond(reply) {
          const answer = decodeReply(policy, reply);
          const closed = owner.close(answer?.action, answer ? 'decided' : 'native');
          if (closed && closed.payload.action !== 'handoff') return responder(answer);
        },
      };
    },
  };
}

// Snapshot the mapping at registration. Editing a display card later cannot
// add a picker, change the number of valid indices or grant a new action.
function replyPolicy(channel, intent, prompt) {
  const { choices, questionOptions, questionVoice, questionText } = prompt;
  if (intent === 'approval' || intent === 'nativeOnly') {
    if (choices || questionOptions || questionVoice || questionText) throw Error('Unexpected question controls');
    return { intent, actions: intent === 'approval' ? ['allow', 'deny', 'handoff'] : ['handoff'] };
  }
  const picker = intent === 'choice' && ['desktop', 'desktop-question'].includes(channel) && Array.isArray(questionOptions);
  const count = picker ? questionOptions.length : 0;
  const binary = channel !== 'desktop-question' && Array.isArray(choices) && choices.length === 2;
  const voice = picker && count >= 2 && channel === 'desktop-question' && questionVoice === true;
  const text = picker && questionText === true;
  if (questionOptions !== undefined && (!picker || (count < 2 && !(text && count === 0)) || count > 16)) throw Error('Invalid picker');
  if (choices !== undefined && (!binary || (picker && count !== 2))) throw Error('Invalid binary choices');
  if ((!picker && !binary) || (questionVoice && !voice) || (questionText && !text)) throw Error('Invalid question controls');
  const actions = count || binary ? ['choose'] : [];
  if (text) actions.push('answerText');
  if (voice) actions.push('answerVoice');
  actions.push('handoff');
  return { intent, binary, count, voice, text, actions };
}

// Interpret the old binary transport only in the context of a live request.
// A numbered pick is never a permission decision, even for index 0 or 1.
function decodeReply({ intent, binary, count, voice, text }, reply) {
  if (!reply || intent === 'nativeOnly') return;
  const { decision, index, audio } = reply;
  if (reply.text !== undefined) {
    if (text && index === undefined && decision == null && audio === undefined && require('./voice-desktop').validText(reply.text))
      return { action: 'answerText', text: reply.text };
    return;
  }
  if (audio !== undefined) {
    if (voice && index === undefined && decision == null && typeof audio === 'string')
      return { action: 'answerVoice', audio };
    return;
  }
  if (index !== undefined) {
    if (intent === 'choice' && decision == null && Number.isInteger(index) && index >= 0 && index < count)
      return { action: 'choose', index };
    return;
  }
  if (decision !== 'allow' && decision !== 'deny') return;
  if (intent === 'approval') return { action: decision };
  if (binary) return { action: 'choose', index: decision === 'allow' ? 1 : 0 };
}

module.exports = { agents, requiredHooks, namedHooks, noticeHooks, hookGroups, createAdapter, commandAdapter };
