'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Native Antigravity hooks are named definitions, not Claude's {hooks: ...} format.
const events = {
  PreInvocation: 'beforemodel', PostInvocation: 'aftermodel',
  PreToolUse: 'pretool', PostToolUse: 'posttool', Stop: 'stop',
};
const key = 'smartreminder';

function definition(command, timeout) {
  return Object.fromEntries(Object.entries(events).map(([event, kind]) => {
    const handler = { type: 'command', command: command('antigravity', kind), timeout: kind === 'pretool' ? timeout : 10 };
    return [event, [event.endsWith('ToolUse') ? { matcher: '*', hooks: [handler] } : handler]];
  }));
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
  const tool = ['run_command', 'read_file', 'write_file', 'edit_file', 'search_web', 'manage_task', 'schedule',
    'read_url_content', 'browser_subagent', 'invoke_subagent'].includes(name) ? name :
    name.startsWith('mcp_') || name === 'call_mcp_tool' ? 'MCP' : t('Tool', '工具');
  const wait = name === 'run_command' && Number.isFinite(args?.WaitMsBeforeAsync) ? args.WaitMsBeforeAsync : 0;
  return alert(card(t('May need approval', '可能需要确认'), tool + ' · ' + check), Math.min(120000, Math.max(0, wait)) + 15000);
}

function createMonitor(send, schedule = setTimeout, cancel = clearTimeout) {
  const pending = new Map();
  function remove(key) {
    cancel(pending.get(key)?.timer);
    pending.delete(key);
  }
  function clear(session) {
    for (const [key, value] of pending) if (!session || session === value.session) remove(key);
  }
  function receive({ event, sessionId, host, toolId, info, delay }) {
    if (!Object.values(events).includes(event) || typeof sessionId !== 'string' || !/^[\w-]{1,128}$/.test(sessionId) ||
        typeof host !== 'string' || host.length > 100 || (toolId != null && (typeof toolId !== 'string' || toolId.length > 256))) return;
    const session = JSON.stringify([host, sessionId]);
    const model = JSON.stringify([session]);
    if (event === 'stop' || event === 'beforemodel') clear(session);
    else remove(model);
    const key = toolId ? JSON.stringify([session, toolId]) : model;
    remove(key);
    if (info?.agent !== 'antigravity' || info.sessionId !== sessionId || info.host !== host || JSON.stringify(info).length > 4096) return;
    if (!delay) return send(info);
    if (!Number.isFinite(delay) || delay < 15000 || delay > 135000) return;
    if (pending.size >= 512) remove(pending.keys().next().value);
    const timer = schedule(() => {
      pending.delete(key);
      send(info);
    }, delay);
    timer.unref();
    pending.set(key, { session, timer });
  }
  return { receive, clear };
}

module.exports = { key, definition, owned, removeHooks, approval, decisionTag, verifiedDecision, eventFor, createMonitor };
