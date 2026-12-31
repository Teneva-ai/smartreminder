'use strict';

const { noticeHooks } = require('./agent-adapters');
const transport = require('./hook-launcher')({
  directory: 'agent-notices', source: 'AgentNotices.swift', prefix: 'sr-msg-', socket: 'notice.sock', shared: true,
});

// The notice socket never accepts a complete card, filesystem path, host,
// deadline, decision, voice route or native responder. Interpret its input
// with the same adapter as an ordinary hook, including language and settings.
const keys = ['v', 'token', 'agent', 'event', 'sessionId', 'project', 'name', 'lang', 'preview'];
const types = ['idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
  'auth_storage_failure', 'quota_auto_resume_disabled', 'permission_prompt'];
const text = (value, limit) => typeof value === 'string' && value.length <= limit && !value.includes('\0');

function parseFrame(frame) {
  if (frame?.v !== 1 || typeof frame.agent !== 'string' || typeof frame.event !== 'string') return;
  const { agent, event, sessionId, project, name, lang, preview } = frame;
  if (!Object.values(noticeHooks(agent)).includes(event) ||
      !text(sessionId, 128) || !/^[a-zA-Z0-9_.:-]*$/.test(sessionId) ||
      !text(project, 255) || project.includes('/') || !text(name, 100) ||
      (lang !== undefined && lang !== 'en' && lang !== 'zh') || !text(preview, 400)) return;
  let input;
  if (event === 'stop') {
    if (Object.keys(frame).some(k => !keys.includes(k) && k !== 'active') ||
        (frame.active !== undefined && typeof frame.active !== 'boolean')) return;
    input = { last_assistant_message: preview, stop_hook_active: frame.active };
  } else if (event === 'notification') {
    const { type, title } = frame;
    if (Object.keys(frame).some(k => !keys.includes(k) && k !== 'type' && k !== 'title') ||
        !types.includes(type) || !text(title, 256) ||
        (['permission_prompt', 'elicitation_url_dialog'].includes(type) && preview)) return;
    input = { notification_type: type, title, message: preview };
  } else return;
  return { agent, event, input, sessionId, project, name, lang };
}

module.exports = { ...transport, parseFrame };
