'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createActivityMonitor, deliverNotice } = require('./event-model');
const { createAdapter, namedHooks } = require('./agent-adapters');

// Native Antigravity hooks are named definitions, not Claude's {hooks: ...} format.
const events = namedHooks('antigravity');
const key = 'smartreminder';

function definition(command, timeout) {
  return Object.fromEntries(Object.entries(events).map(([event, kind]) => {
    const handler = { type: 'command', command: command('antigravity', kind), timeout: kind === 'pretool' ? timeout : 10 };
    return [event, [event.endsWith('ToolUse') ? { matcher: '*', hooks: [handler] } : handler]];
  }));
}

// Call only after checking ownership. A plain reinstall repairs missing events
// in the selected mode. An explicit mode switch edits just the command text.
function configuredDefinition(existing, command, timeout, enable, prefix, mode, t, matches) {
  const handler = (group, event) => event.endsWith('ToolUse') ?
    group[event][0].hooks[0] : group[event][0];
  const keys = Object.keys(events).filter(event => existing?.[event]);
  const fast = mode ? mode === '--fast-progress' :
    keys.some(event => handler(existing, event).command.startsWith(prefix));
  const selected = (agent, kind) => (fast && kind !== 'stop' ? prefix : '') + command(agent, kind);
  if (mode && existing) {
    const copy = structuredClone(existing);
    for (const event of keys) {
      const hook = handler(copy, event);
      const original = hook.command.startsWith(prefix) ? hook.command.slice(prefix.length) : hook.command;
      if (!matches(original, 'antigravity', events[event]))
        throw Error(t('Antigravity hook belongs to another installation', 'Antigravity hook 属于另一安装目录'));
      hook.command = (fast && events[event] !== 'stop' ? prefix : '') + original;
    }
    return copy;
  }
  const group = definition(selected, timeout);
  if (!enable && existing?.enabled === false) group.enabled = false;
  return group;
}

// Do not claim a same-name user definition. Accept partial installs for repair.
function owned(settings, matches, complete = false) {
  const group = settings?.[key];
  if (!group || typeof group !== 'object' || Array.isArray(group)) return false;
  const entries = Object.entries(group).filter(([event]) => event !== 'enabled');
  if (!entries.length || (complete && (group.enabled === false || entries.length !== Object.keys(events).length))) return false;
  return entries.every(([event, rules]) => {
    if (!Object.hasOwn(events, event) || !Array.isArray(rules) || rules.length !== 1) return false;
    const tool = event.endsWith('ToolUse');
    if (tool && (rules[0]?.matcher !== '*' || rules[0]?.hooks?.length !== 1)) return false;
    const handler = tool ? rules[0].hooks[0] : rules[0];
    return matches(handler) && handler.command.endsWith(' --event ' + events[event]);
  });
}

// A user may have added handlers to our group after installation.
function removeHooks(settings, matches) {
  const group = settings?.[key];
  if (!group || typeof group !== 'object' || Array.isArray(group)) return 0;
  let removed = 0;
  for (const [event, kind] of Object.entries(events)) {
    if (!Array.isArray(group[event])) continue;
    const keep = handler => !matches(handler) || !handler.command.endsWith(' --event ' + kind);
    const before = removed;
    const remaining = group[event].flatMap(rule => {
      if (!event.endsWith('ToolUse')) {
        if (keep(rule)) return [rule];
        removed++;
        return [];
      }
      if (!Array.isArray(rule?.hooks)) return [rule];
      const hooks = rule.hooks.filter(keep);
      if (hooks.length === rule.hooks.length) return [rule];
      removed += rule.hooks.length - hooks.length;
      return hooks.length ? [{ ...rule, hooks }] : [];
    });
    if (removed === before) continue;
    if (remaining.length) group[event] = remaining;
    else delete group[event];
  }
  if (removed && Object.keys(group).every(name => name === 'enabled')) delete settings[key];
  return removed;
}

const sensitive = /password|passwd|secret|api[_-]?key|token|authorization|bearer\s|private key|cookie|:\/\/[^/\s]+@|\b(?:sk-|ghp_|github_pat_|AIza)[\w-]{10,}/i;
function preview(value) {
  if (typeof value !== 'string' || sensitive.test(value)) return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 400 ? text.slice(0, 399) + '…' : text;
}

// Stop has no response text. Only use a fresh, final visible model message from
// the exact local conversation. Never follow a supplied path outside its logs.
function finalMessage(input) {
  const home = os.homedir();
  const { transcriptPath: file, conversationId: id } = input;
  if (typeof file !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return '';
  // The desktop app can supply transcript_full.jsonl instead of transcript.jsonl.
  const name = path.basename(file);
  if (!['transcript.jsonl', 'transcript_full.jsonl'].includes(name) ||
      !['antigravity', 'antigravity-cli', 'antigravity-ide'].some(app =>
        file === path.join(home, '.gemini', app, 'brain', id, '.system_generated/logs', name))) return '';
  let fd;
  try {
    if (fs.realpathSync(file) !== path.join(fs.realpathSync(home), path.relative(home, file))) return '';
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return '';
    const tail = Buffer.alloc(Math.min(stat.size, 65536));
    const n = fs.readSync(fd, tail, 0, tail.length, stat.size - tail.length);
    const lines = tail.toString('utf8', 0, n).trimEnd().split('\n');
    if (stat.size > tail.length && lines.length === 1) return '';
    const last = JSON.parse(lines.at(-1));
    if (last.type === 'PLANNER_RESPONSE' && last.status === 'DONE' && last.source === 'MODEL' &&
        !last.tool_calls?.length && typeof last.content === 'string' && Math.abs(Date.now() - Date.parse(last.created_at)) < 60000) {
      const text = last.content.trim();
      if (text.length > 400 && /[?？]$/.test(text) && !sensitive.test(text)) return preview('…' + text.slice(-399));
      return preview(text);
    }
  } catch { /* Missing, rotated, incomplete or unsupported transcript. */ }
  finally { if (fd !== undefined) fs.closeSync(fd); }
  return '';
}

function approval(input, t) {
  const { name, args } = input.toolCall || {};
  if (name !== 'run_command' || !args || typeof args.CommandLine !== 'string' || !args.CommandLine.trim()) return;
  // Only offer a decision when both boards can show the whole operation.
  if (Object.keys(args).some(k => !['CommandLine', 'WaitMsBeforeAsync', 'IsDaemon', 'BypassSandbox',
    'NotificationTimeoutSeconds', 'toolSummary'].includes(k))) return;
  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd)) return;
  const text = input.cwd + '\n' + args.CommandLine;
  if (sensitive.test(text) || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input.cwd + args.CommandLine)) return;
  const reason = [t('Antigravity command', 'Antigravity 命令'),
    args.BypassSandbox && t('Outside sandbox', '沙箱外执行'), args.IsDaemon && t('Background', '后台运行'), text].filter(Boolean).join('\n');
  if (Buffer.byteLength(reason) > 480) return;
  return { title: 'Antigravity · run_command', reason };
}

// An opt-in approval can replace the native prompt. Bind the response to
// this one local invocation even if another process takes over the port.
function decisionTag(token, nonce, info, decision) {
  return crypto.createHmac('sha256', Buffer.from(token, 'hex'))
    .update(JSON.stringify(['antigravity-v1', nonce, info, decision])).digest('hex');
}

function verifiedDecision(token, nonce, info, reply) {
  if (!/^[a-f0-9]{64}$/.test(token) || !['allow', 'deny'].includes(reply?.decision) ||
      typeof reply.tag !== 'string' || !/^[a-f0-9]{64}$/.test(reply.tag)) return;
  const tag = decisionTag(token, nonce, info, reply.decision);
  if (crypto.timingSafeEqual(Buffer.from(tag, 'hex'), Buffer.from(reply.tag, 'hex'))) return reply.decision;
}

function blocker(error, t) {
  if (typeof error !== 'string' || !error.trim()) return;
  if (/quota|rate.?limit|resource.exhausted|429|配额|限流/i.test(error)) return t('Quota or rate limit reached', '已达到配额或速率限制');
  if (/authenticat|unauthorized|sign.?in|log.?in|oauth|401|登录|认证/i.test(error)) return t('Check sign-in', '请检查登录状态');
  if (/permission|denied|forbidden|approval|blocked|sandbox|403|拒绝|权限|审批/i.test(error)) return t('Check permissions', '请检查权限');
  if (/timeout|timed out|unavailable|disconnected|超时|断开/i.test(error)) return t('Timeout or disconnection', '超时或连接中断');
}

const progressTools = ['read_file', 'write_file', 'edit_file', 'search_web', 'manage_task',
  'schedule', 'read_url_content', 'browser_subagent', 'invoke_subagent'];

function isProgress(event, tool) {
  return event === 'beforemodel' || event === 'aftermodel' ||
    (event === 'pretool' || event === 'posttool') &&
    (progressTools.includes(tool) || event === 'posttool' && tool === 'run_command');
}

// Reduce untrusted hook input before it crosses loopback. In particular, do
// not forward lastUserInput, thinking, raw errors, tool output or MCP arguments.
function eventFor(input, event, session, config, t) {
  if (!Object.hasOwn(events, input?.hookEventName) || events[input.hookEventName] !== event ||
      typeof input.conversationId !== 'string' || !/^[\w-]{1,128}$/.test(input.conversationId)) return;
  const base = { agent: 'antigravity', ...session };
  const check = t('Check Antigravity', '请查看 Antigravity');
  const card = (title, detail = check, kind = 'input') => ({ ...base, kind, title, detail,
    ...(kind === 'input' ? { reason: detail } : {}) });
  const result = { event, sessionId: base.sessionId, host: base.host };
  const alert = (info, delay = 0) => config.notify.idle ? { ...result, info, delay } : result;
  if (event === 'stop') {
    const reason = input.terminationReason;
    if (reason === 'USER_CANCELED') return result;
    if (reason === 'ERROR' || input.error) return alert(card(blocker(input.error, t) || t('Agent error', '任务出错')));
    if (typeof reason === 'string' && reason.startsWith('MAX_')) return alert(card(t('Execution limit reached', '已达到执行上限')));
    if (reason !== 'NO_TOOL_CALL' && reason !== 'INJECTED_RESPONSE') return alert(card(t('Agent stopped', '任务已停止')));
    const message = config.notify.stop || config.notify.idle ? finalMessage(input) : '';
    if (/[?？]$/.test(message)) return alert(card(t('Reply in Antigravity', '请回到 Antigravity 回答'), message));
    if (!config.notify.stop || (input.rootConversationId && input.rootConversationId !== input.conversationId)) return result;
    return { ...result, info: input.fullyIdle === false
      ? card(t('Turn ended', '本轮结束'), t('Background work continues', '后台任务仍在运行'), 'info')
      : card(t('Task complete', '任务完成'), message || 'Antigravity', 'done') };
  }
  if (event === 'beforemodel' || event === 'aftermodel') {
    return alert(card(t('No progress reported', '暂未收到新进展')), event === 'beforemodel' ? 120000 : 30000);
  }
  const { name, args, id } = input.toolCall || {};
  const toolId = typeof id === 'string' && id.length && id.length <= 256 ? id :
    Number.isSafeInteger(input.stepIdx) ? '#' + input.stepIdx : undefined;
  if (typeof name !== 'string' || !name) return;
  result.toolId = toolId || name.slice(0, 128);
  if (event === 'posttool') {
    const issue = blocker(input.error, t);
    if (issue) return alert(card(issue));
    if (typeof input.error === 'string' && input.error.trim()) return alert(card(t('Tool failed', '工具执行失败'), check, 'info'));
    return result;
  }
  if (['ask_question', 'ask_user_question', 'AskUserQuestion', 'request_user_input'].includes(name)) {
    const questions = Array.isArray(args?.questions) ? args.questions : [];
    const detail = questions.slice(0, 6).map(q => {
      const options = Array.isArray(q?.options) ? q.options.slice(0, 12).map(o => preview(o?.label ?? o)).filter(Boolean) : [];
      const prompt = preview(q?.question);
      if (!prompt) return '';
      return [prompt, q.is_multi_select && t('Select multiple', '多选'), ...options].filter(Boolean).join(' / ');
    }).filter(Boolean).join(' · ');
    return alert(card(t('Reply in Antigravity', '请回到 Antigravity 回答'), preview(detail) || preview(args?.question) || check));
  }
  if (['notify_user', 'request_review', 'request_approval', 'request_permission'].includes(name)) {
    const review = name !== 'notify_user' || args?.PathsToReview?.length || args?.paths_to_review?.length ||
      args?.BlockedOnUser || args?.blocked_on_user;
    return alert(card(review ? t('Review in Antigravity', '请回到 Antigravity 审核') : t('Notification', '通知'),
      preview(args?.Message ?? args?.message) || check, review ? 'input' : 'info'));
  }
  // A long call can also be normal work. Do not assert that a prompt exists.
  const tool = name === 'run_command' || progressTools.includes(name) ? name :
    name.startsWith('mcp_') || name === 'call_mcp_tool' ? 'MCP' : t('Tool', '工具');
  const wait = name === 'run_command' && Number.isFinite(args?.WaitMsBeforeAsync) ? args.WaitMsBeforeAsync : 0;
  return alert(card(t('May need approval', '可能需要确认'), tool + ' · ' + check), Math.min(120000, Math.max(0, wait)) + 15000);
}

// Rebuild only the subset understood by eventFor. Never accept caller-supplied
// cards, raw parameters, hosts, scheduling instructions or approval intent.
function progressFor(frame, sessionFor, config, t) {
  const { event, sessionId, project, tool, toolId, lang } = frame;
  if (!['PreInvocation', 'PostInvocation', 'PreToolUse', 'PostToolUse'].includes(event) ||
      typeof sessionId !== 'string' || !/^[\w-]{1,128}$/.test(sessionId) ||
      typeof project !== 'string' || /[\/\x00-\x1f]/.test(project) || project.length > 255 ||
      (lang !== undefined && !['zh', 'en'].includes(lang)) ||
      Object.keys(frame).some(k => !['v', 'token', 'event', 'sessionId', 'project', 'lang', 'tool', 'toolId'].includes(k))) return;
  const input = { hookEventName: event, conversationId: sessionId };
  if (event.endsWith('ToolUse')) {
    if (typeof toolId !== 'string' || !/^[\w.:-]{1,256}$/.test(toolId) || !isProgress(events[event], tool)) return;
    input.toolCall = { name: tool, id: toolId };
  } else if (tool !== undefined || toolId !== undefined) return;
  const translate = lang ? (en, zh) => lang === 'zh' ? zh : en : t;
  return eventFor(input, events[event], sessionFor(sessionId, project, translate), config, translate);
}

const phases = { beforemodel: 'model.start', aftermodel: 'model.end',
  pretool: 'tool.start', posttool: 'tool.end', stop: 'turn.end' };

// The old HTTP envelope and local progress input share this conversion. An
// end edge still cancels its timer when there is no visible card to display.
function normalize(source, { event, sessionId, host, toolId, info, delay }, stableToolId = false) {
  if (typeof event !== 'string' || !Object.hasOwn(phases, event) ||
      typeof sessionId !== 'string' || !/^[\w-]{1,128}$/.test(sessionId) ||
      typeof host !== 'string' || host.length > 100 ||
      (toolId != null && (typeof toolId !== 'string' || toolId.length > 256))) return [];
  const context = { host, sessionId, toolId, stableToolId };
  const visible = info?.agent === 'antigravity' && info.sessionId === sessionId && info.host === host &&
    JSON.stringify(info).length <= 4096;
  const delayed = visible && Number.isFinite(delay) && delay >= 15000 && delay <= 135000;
  const activity = source.activity(context, phases[event], delayed ? { card: info, delay } : undefined);
  return visible && !delay ? [activity, source.notice(context, info)] : [activity];
}

function createMonitor(send, schedule, cancel) {
  const source = createAdapter('antigravity', 'hook');
  const monitor = createActivityMonitor(source, event => deliverNotice(event, send), schedule, cancel);
  return {
    receive(update, stableToolId) {
      let result;
      for (const event of normalize(source, update, stableToolId)) result = monitor.receive(event);
      return result;
    },
    clear: monitor.clear,
  };
}

module.exports = { key, definition, configuredDefinition, owned, removeHooks, approval, decisionTag, verifiedDecision,
  eventFor, isProgress, progressFor, normalize, createMonitor };
