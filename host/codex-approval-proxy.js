'use strict';

// Mirror native App Server requests on the menu and ESP32 without changing Codex's UI.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const readline = require('node:readline');
const { localize, sendAgentEvent, ensureDaemon, loadConfig, describeSession, questionCard, formCard } = require('./smartreminder');
const { createAdapter } = require('./agent-adapters');

const { desktopBridge, validText } = require('./voice-desktop');

const approvalTypes = {
  'item/commandExecution/requestApproval': () => localize('Run command', '执行命令'),
  'item/fileChange/requestApproval': () => localize('Change files', '修改文件'),
};

function approvalCard(message) {
  const title = Object.hasOwn(approvalTypes, message.method) ? approvalTypes[message.method]() : null;
  if (!title || (typeof message.id !== 'number' && typeof message.id !== 'string')) return null;
  const params = message.params || {};
  // The device has two choices. Leave prompts with other required choices in Codex.
  if (!approvalChoices(message)) return null;
  const network = params.networkApprovalContext;
  const reason = params.reason || (network?.host ? `${localize('Network access: ', '访问网络：')}${network.host}` : params.command);
  return {
    agent: 'codex', title,
    ...describeSession({ thread_id: params.threadId, cwd: params.cwd }, 'codex'),
    reason: typeof reason === 'string' ? reason.slice(0, 300) : '',
    ...(typeof params.command === 'string' && params.command !== reason ? { detail: params.command.slice(0, 500) } : {}),
  };
}

function approvalChoices(message) {
  const choices = message.params?.availableDecisions;
  if (!Array.isArray(choices) || !choices.length) return { allow: 'accept', deny: 'decline' };
  const deny = choices.includes('decline') ? 'decline' : choices.includes('cancel') ? 'cancel' : null;
  return choices.includes('accept') && deny ? { allow: 'accept', deny } : null;
}

function onlyKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function singleLine(value) {
  return typeof value === 'string' && value.trim() && value === value.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value);
}

function readableSummary(summary) {
  return summary.length <= 500 && !/[\p{Cf}\p{Cs}\p{Cc}]/u.test(summary.replaceAll('\n', ''));
}

// Boards display "reason" and the bell limits it to 500 characters. Grant
// only a profile that fits in full, including the scope and every resource.
function permissionRequest({ permissions, environmentId, reason }) {
  if (!onlyKeys(permissions, ['network', 'fileSystem'])) return;
  const { network, fileSystem } = permissions;
  const lines = [localize('Permission for this turn only', '权限申请 · 仅本轮')];
  if (environmentId != null) {
    if (!singleLine(environmentId)) return;
    lines.push(localize('Environment  ', '环境  ') + environmentId);
  }
  const header = lines.length;
  if (network != null) {
    if (!onlyKeys(network, ['enabled']) || network.enabled !== true) return;
    lines.push(localize('Network access', '允许联网'));
  }
  if (fileSystem != null) {
    if (!onlyKeys(fileSystem, ['read', 'write', 'entries', 'globScanMaxDepth']) || fileSystem.globScanMaxDepth != null) return;
    const add = (access, resource) => {
      if (!['read', 'write'].includes(access) || !singleLine(resource) || resource === '/' ||
          !path.posix.isAbsolute(resource) || path.posix.normalize(resource) !== resource) return false;
      lines.push((access === 'write' ? localize('Write  ', '写入  ') : localize('Read  ', '读取  ')) + resource);
      return true;
    };
    for (const access of ['read', 'write']) {
      const paths = fileSystem[access] ?? [];
      if (!Array.isArray(paths) || !paths.every(resource => add(access, resource))) return;
    }
    const entries = fileSystem.entries ?? [];
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      if (!onlyKeys(entry, ['access', 'path']) || !onlyKeys(entry.path, ['type', 'path']) ||
          entry.path.type !== 'path' || !add(entry.access, entry.path.path)) return;
    }
  }
  if (lines.length === header) return;
  if (reason != null && typeof reason !== 'string') return;
  if (reason) lines.push(reason);
  const summary = lines.join('\n');
  if (!readableSummary(summary)) return;
  return {
    card: { title: localize('Permission request', '权限申请'), reason: summary },
    respond: ({ action }) => ({ permissions: action === 'allow' ? permissions : {}, scope: 'turn' }),
  };
}

// A login or another interactive flow can have an empty schema too.
function needsDesktop(meta) {
  return meta != null && (typeof meta !== 'object' || Array.isArray(meta) ||
    (meta.codex_requires_user_input != null && meta.codex_requires_user_input !== false) ||
    (meta.codex_approval_kind != null && meta.codex_approval_kind !== 'mcp_tool_call') ||
    (meta.codex_request_type != null && meta.codex_request_type !== 'approval_request'));
}

// A simple consent form takes a protocol decision. Never echo persistence
// options, raw tool arguments or authentication metadata back to Codex.
function consentRequest({ mode, serverName, environmentId, message, requestedSchema: schema, _meta: meta }) {
  if (!['form', 'openai/form', 'openaiForm'].includes(mode) || !singleLine(serverName) ||
      typeof message !== 'string' || !message.trim() ||
      !onlyKeys(schema, ['$schema', 'type', 'properties', 'required', 'additionalProperties']) ||
      schema.type !== 'object' || !onlyKeys(schema.properties, []) ||
      (schema.required != null && (!Array.isArray(schema.required) || schema.required.length)) ||
      (schema.additionalProperties !== undefined && schema.additionalProperties !== false)) return;
  const lines = [localize('Permission for this request only', '权限申请 · 仅本次'), serverName];
  if (meta?.codex_approval_kind === 'mcp_tool_call' && !singleLine(meta.tool_name)) return;
  for (const field of [environmentId, meta?.connector_name, meta?.tool_title, meta?.tool_name]) {
    if (field == null) continue;
    if (!singleLine(field)) return;
    if (!lines.includes(field)) lines.push(field);
  }
  // The displayed question can be as short as "Allow access?". Include a
  // named application or origin without forwarding arbitrary tool arguments.
  const params = meta?.tool_params;
  if (meta?.codex_approval_kind === 'mcp_tool_call' && params) {
    for (const key of ['app_name', 'appName', 'bundle_id', 'bundleIdentifier', 'origin']) {
      const target = params[key];
      if (target == null) continue;
      if (!singleLine(target)) return;
      if (key === 'origin') {
        try {
          const url = new URL(target);
          if (!['http:', 'https:'].includes(url.protocol) || url.origin !== target.replace(/\/$/, '')) return;
        } catch { return; }
      }
      if (!lines.includes(target)) lines.push(target);
    }
  }
  lines.push(message);
  const summary = lines.join('\n');
  if (!readableSummary(summary)) return;
  return {
    card: { title: localize('Permission request', '权限申请'), reason: summary },
    respond: ({ action }) => action === 'allow' ? { action: 'accept', content: {} } : { action: 'decline', content: null },
  };
}

function inputRequest(message) {
  const params = message.params || {};
  let request;
  let respond;
  let intent = 'nativeOnly';
  switch (message.method) {
    case 'item/tool/requestUserInput': {
      const questionId = params.questions?.[0]?.id;
      // Codex adds an optional free-text choice alongside the provided options.
      request = questionCard(params.questions, typeof questionId === 'string' && !!questionId, { allowOptionalOther: true });
      const q = request.question;
      const labels = Array.isArray(q?.options) ? q.options.map(option => option?.label) : [];
      // Keep descriptions with the option in Details. Only the unmodified label
      // is a valid RPC answer. Legacy clients still get the numbered summary.
      const options = labels.map((label, i) => {
        const description = q.options[i]?.description;
        return typeof label === 'string' && typeof description === 'string' && description.trim()
          ? label + '\n' + description : label;
      });
      const freeform = fitsTextQuestion(q?.question, q?.options);
      if (params.questions?.length === 1 && typeof questionId === 'string' && questionId &&
          typeof q?.question === 'string' && q.question.trim() && !q.isSecret && !q.multiSelect &&
          (freeform || (selectable(labels) && fitsPicker(q.question, options)))) {
        // This synchronous RPC accepts answer strings only. Keep native binary decisions
        // available to older firmware and the Mac menu.
        request.card.questionOptions = options;
        request.card.question = q.question;
        if (freeform || q.isOther === true) request.card.questionText = true;
      }
      if (request.card.questionOptions || request.choices) {
        intent = 'choice';
        respond = ({ index, text }) => ({ answers: { [questionId]: { answers: [text ?? labels[index]] } } });
      }
      break;
    }
    case 'mcpServer/elicitation/request': {
      if (needsDesktop(params._meta)) {
        request = { card: { title: localize('Continue in Codex', '回到 Codex'), interaction: true,
          reason: localize('Complete this request on your computer.', '请在电脑上完成此请求。') } };
        break;
      }
      request = consentRequest(params);
      if (request) {
        intent = 'approval';
        respond = request.respond;
        break;
      }
      request = formCard(params.mode, params.message, params.requestedSchema);
      if (request.content) {
        intent = 'form';
        respond = ({ index }) => ({ action: 'accept', content: request.content(index) });
      }
      break;
    }
    case 'item/permissions/requestApproval': {
      request = permissionRequest(params);
      if (request) {
        intent = 'approval';
        respond = request.respond;
        break;
      }
      request = { card: { title: localize('Approve on computer', '请在电脑上审批'), interaction: true,
        reason: localize('Review all requested permissions in Codex.', '请在 Codex 核对完整权限后处理。') } };
      break;
    }
    case 'applyPatchApproval':
    case 'execCommandApproval':
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval':
      request = { card: { title: localize('Approve on computer', '请在电脑上审批'), interaction: true,
        reason: typeof params.reason === 'string' ? params.reason.slice(0, 600) : localize('Review this request on your computer.', '有一条审批需要在电脑上处理。') } };
      break;
    default: return null;
  }
  return { card: { agent: 'codex', ...describeSession({ thread_id: params.threadId, cwd: params.cwd }, 'codex'), ...request.card }, intent, respond };
}

function report(event, details) {
  const home = process.env.AGENTREMINDER_HOME || path.join(os.homedir(), '.agentreminder');
  try {
    fs.mkdirSync(home, { recursive: true });
    fs.appendFileSync(path.join(home, 'codex-bridge.log'),
      JSON.stringify({ at: new Date().toISOString(), event, ...details }) + '\n', { mode: 0o600 });
  } catch (_) { /* diagnostic logging must not interrupt approvals */ }
}

function selectable(options) {
  return Array.isArray(options) && options.length >= 2 && options.length <= 16 &&
    options.every(label => typeof label === 'string' && label.trim() && !label.includes('\0')) &&
    new Set(options).size === options.length && Buffer.byteLength(JSON.stringify(options)) <= 3000;
}

function fitsPicker(title, options) {
  return !title.includes('\0') && Buffer.byteLength(title) <= 2000 && selectable(options) &&
    Buffer.byteLength(JSON.stringify([title, options])) <= 6000;
}

function fitsTextQuestion(title, options) {
  return (options == null || (Array.isArray(options) && !options.length)) && validText(title) &&
    Buffer.byteLength(JSON.stringify([title, []])) <= 6000;
}

async function notifyQuestion(event) {
  if (!(await ensureDaemon())) throw new Error('daemon unavailable');
  await sendAgentEvent(event);
}

class ApprovalBridge {
  constructor({ toDesktop, toServer, askDevice, notify, makeCard = approvalCard, trace = () => {} }) {
    this.toDesktop = toDesktop;
    this.toServer = toServer;
    const scope = randomUUID();
    this.rpc = createAdapter('codex', 'desktop', scope);
    this.asyncQuestions = createAdapter('codex', 'desktop-question', scope);
    this.askDevice = askDevice
      ? (event, signal, desktopOnly) => askDevice(event.payload.prompt, signal, desktopOnly)
      : requestDevice;
    this.notify = notify ? event => notify(event.payload) : notifyQuestion;
    this.makeCard = makeCard;
    this.trace = trace;
    this.pending = new Map();
    this.answered = new Set();
    this.questionItems = new Set();
    this.questions = new Map();
    this.steers = new Map();
  }

  mirror(source, context, intent, card, respond) {
    const owner = source.request(context, intent, card, loadConfig().approvalTimeoutSec, respond);
    const controller = new AbortController();
    return { ...owner, signal: controller.signal, abort() {
      owner.cancel('native');
      controller.abort();
    } };
  }

  rememberAnswer(id) {
    if (typeof id !== 'number' && typeof id !== 'string') return;
    this.answered.add(id);
    if (this.answered.size > 256) this.answered.delete(this.answered.values().next().value);
  }

  stopMirroring(id) {
    this.pending.get(id)?.abort();
    this.pending.delete(id);
  }

  observeQuestions(message) {
    const { method, params } = message || {};
    if (!this.questions.size || !params?.threadId) return;
    const inputs = method === 'turn/steer' ? params.input :
      params.item?.type === 'userMessage' ? params.item.content : null;
    const answered = new Set();
    if (Array.isArray(inputs)) for (const entry of inputs) {
      if (entry?.type !== 'text') continue;
      const text = typeof entry.text === 'string' ? entry.text.trim() : '';
      const match = text?.match(/^<send_user_message_question_reply>\s*([\s\S]+?)\s*<\/send_user_message_question_reply>$/);
      const replies = match && parse(match[1]);
      if (Array.isArray(replies)) for (const reply of replies) answered.add(reply?.questionItemId);
    }
    const answeredTurn = method === 'turn/steer' ? params.expectedTurnId : params.turnId;
    for (const [id, pending] of this.questions) {
      if (pending.threadId !== params.threadId) continue;
      const matched = answered.has(pending.questionItemId) && (!answeredTurn || answeredTurn === pending.turnId);
      if (matched || method === 'thread/closed' || method === 'turn/start' ||
          (method === 'turn/completed' && params.turn?.id === pending.turnId) ||
          (method === 'turn/started' && params.turn?.id !== pending.turnId)) {
        pending.owner.abort();
        this.questions.delete(id);
      }
    }
  }

  async askQuestion(threadId, turnId, item, index, desktopOnly) {
    const { title: question, options: choices } = item.questions[index];
    const options = [...(choices ?? [])];
    const questionItemId = JSON.stringify(['request_user_input_async', item.id, index]);
    const key = JSON.stringify([threadId, turnId, questionItemId]);
    if (this.questions.has(key)) return;
    const info = { agent: 'codex', ...describeSession({ thread_id: threadId }, 'codex'),
      title: localize('Answer requested', '等待回答'), interaction: true,
      reason: [question, ...options.map((label, i) => `${i + 1}. ${label}`)].join('\n'),
      question, questionOptions: [...options], questionText: true, questionVoice: !desktopOnly };
    const context = { sessionId: threadId, turnId, itemId: item.id, questionIndex: index };
    const owner = this.mirror(this.asyncQuestions, context, 'choice', info, result => {
      const text = value => ({ type: 'text', text: value, text_elements: [] });
      if (result.action === 'choose' || result.action === 'answerText') {
        const answer = result.action === 'answerText' ? result.text : options[result.index];
        const body = JSON.stringify([{ questionItemId, question, answer }]).replaceAll('<', '\\u003c');
        return [text('<send_user_message_question_reply>\n' + body + '\n</send_user_message_question_reply>\n')];
      }
      if (result.action === 'answerVoice' && result.audio.length <= 640060 &&
          /^UklGR[A-Za-z0-9+/]+=*$/.test(result.audio) && loadConfig().codexVoiceReplies === true) {
        return [text('Voice reply to ' + JSON.stringify({ questionItemId, question })),
          { type: 'audio', url: 'data:audio/wav;base64,' + result.audio }];
      }
    });
    this.questions.set(key, { threadId, turnId, questionItemId, owner });
    try {
      const result = await this.askDevice(owner.event, owner.signal, desktopOnly);
      if (this.questions.get(key)?.owner !== owner) return;
      const input = owner.respond(result);
      if (!input) return;
      // Only the writer that emitted this question can steer its still-active turn.
      const id = 'smartreminder-question-' + randomUUID();
      this.steers.set(id, { turnId, info });
      this.toServer(JSON.stringify({ id, method: 'turn/steer', params: { threadId, expectedTurnId: turnId, input } }));
    } catch (error) {
      owner.cancel('unavailable');
      if (!owner.signal.aborted) this.trace('question-error', { code: error.code || error.name });
    } finally {
      if (this.questions.get(key)?.owner === owner) this.questions.delete(key);
    }
  }

  async remindQuestions({ threadId, turnId, item } = {}) {
    // Async questions arrive as messages without an RPC to answer or cancel.
    if (item?.type !== 'agentMessage' || !item.id || typeof threadId !== 'string' ||
        !Array.isArray(item.questions)) return;
    const questions = item.questions.filter(q => typeof q?.title === 'string' && q.title.trim());
    if (!questions.length) return;
    const key = JSON.stringify([threadId, turnId, item.id]);
    if (this.questionItems.has(key)) return;
    this.questionItems.add(key);
    if (this.questionItems.size > 256) this.questionItems.delete(this.questionItems.values().next().value);
    const answerable = item.delivery === 'async' && typeof turnId === 'string' && turnId && threadId &&
      typeof item.id === 'string' && questions.length === item.questions.length &&
      questions.every(q => !q.isSecret && !q.multiSelect &&
        (fitsPicker(q.title, q.options) || fitsTextQuestion(q.title, q.options)));
    // A group containing free text has always produced one nonblocking device
    // notification. Only the Mac inbox can offer individual answers to that group.
    const desktopOnly = questions.some(q => !q.options?.length);
    const replies = answerable ? questions.map((_, index) =>
      this.askQuestion(threadId, turnId, item, index, desktopOnly)) : [];
    try {
      if (!answerable || desktopOnly) {
        const { card } = questionCard(questions.map(q => ({
          question: q.title, isSecret: q.isSecret,
          options: Array.isArray(q.options) ? q.options.map(label => ({ label })) : [],
        })), false);
        const info = { agent: 'codex', ...describeSession({ thread_id: threadId }, 'codex'),
          kind: 'input', title: localize('Answer in Codex', '请在 Codex 中回答'), reason: card.reason };
        const notice = this.asyncQuestions.notice({ sessionId: threadId, turnId, itemId: item.id }, info);
        await this.notify(notice);
      }
      this.trace('async-question', { count: questions.length });
    } catch (error) {
      if (!answerable) this.questionItems.delete(key);
      this.trace('async-question-error', { code: error.code || error.name });
    }
    await Promise.all(replies);
  }

  fromServer(line) {
    const message = parse(line);
    if (this.voice?.response(message)) return;
    if (!message?.method && this.steers.has(message?.id)) {
      const { turnId, info } = this.steers.get(message.id);
      this.steers.delete(message.id);
      const ok = !message.error && message.result?.turnId === turnId;
      this.trace('question-response', { ok });
      if (!ok) void sendAgentEvent(this.asyncQuestions.notice({ sessionId: info.sessionId, turnId }, {
        agent: 'codex', sessionId: info.sessionId, conversation: info.conversation, kind: 'input',
        title: localize('Check answer in Codex', '请在 Codex 核对回复'), reason: info.question,
      })).catch(() => {});
      return;
    }
    this.observeQuestions(message);
    this.voice?.observe(message);
    // Codex's original approval is sent immediately, even if the device is offline.
    this.toDesktop(line);
    if (!message) return;
    if (message.method === 'item/completed') {
      if (message.params?.item?.questions) void this.remindQuestions(message.params);
      return;
    }
    if (message.method === 'serverRequest/resolved') {
      this.rememberAnswer(message.params?.requestId);
      this.stopMirroring(message.params?.requestId);
      return;
    }
    const id = message.id;
    if ((typeof id !== 'number' && typeof id !== 'string') || this.pending.has(id)) return;
    // Responses to desktop-originated RPCs use a separate ID namespace.
    if (message.method) this.answered.delete(id);
    if (Object.hasOwn(approvalTypes, message.method)) {
      const choices = message.params?.availableDecisions;
      this.trace('native-request', { id, method: message.method,
        choices: Array.isArray(choices) ? choices.map(item => typeof item === 'string' ? item : 'structured') : null });
    }
    let card = this.makeCard(message);
    let intent = 'approval';
    let respond;
    if (card) {
      const choices = approvalChoices(message);
      if (choices) respond = ({ action }) => ({ decision: choices[action] });
      else intent = 'nativeOnly';
    } else {
      const input = inputRequest(message);
      card = input?.card;
      intent = input?.intent;
      respond = input?.respond;
    }
    if (!card) return;
    if (message.method === 'mcpServer/elicitation/request' || message.method === 'item/permissions/requestApproval') {
      this.trace('permission-route', { method: message.method, route: !respond ? 'desktop' : card.interaction ? 'choice' : 'approval' });
    }
    const { threadId, turnId, itemId } = message.params || {};
    const owner = this.mirror(this.rpc, { sessionId: threadId, turnId, itemId, requestId: id }, intent, card, respond);
    this.pending.set(id, owner);
    this.settleFromDevice(id, owner);
  }

  async settleFromDevice(id, owner) {
    try {
      const result = await this.askDevice(owner.event, owner.signal);
      if (this.pending.get(id) !== owner) return;
      this.trace('device-response', { id, decision: result?.decision || null, reason: result?.reason || null });
      const response = owner.respond(result);
      if (!response) return;
      this.rememberAnswer(id);
      this.toServer(JSON.stringify({ id, result: response }));
    } catch (error) {
      owner.cancel('unavailable');
      if (!owner.signal.aborted) this.trace('device-error', { id, code: error.code || error.name });
      // The native approval stays available when the device goes offline.
    } finally {
      if (this.pending.get(id) === owner) this.pending.delete(id);
    }
  }

  fromDesktop(line) {
    const message = parse(line);
    this.observeQuestions(message);
    this.voice?.observe(message);
    if (message && !message.method && (Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error'))) {
      if (this.answered.has(message.id)) return;
      if (this.pending.has(message.id)) {
        this.rememberAnswer(message.id);
        this.trace('desktop-answer', { id: message.id });
      }
      this.stopMirroring(message.id);
    }
    this.toServer(line);
  }

  close() {
    for (const { owner } of this.questions.values()) owner.abort();
    this.questions.clear();
    this.steers.clear();
    for (const id of this.pending.keys()) this.stopMirroring(id);
  }
}

function parse(line) {
  try { return JSON.parse(line); } catch (_) { return null; }
}

async function requestDevice(event, signal, desktopOnly = false) {
  if (signal.aborted || !(await ensureDaemon()) || signal.aborted) return null;
  let token;
  if (event.payload.prompt.questionOptions) {
    const home = process.env.AGENTREMINDER_HOME || path.join(os.homedir(), '.agentreminder');
    token = fs.readFileSync(path.join(home, 'menu-setup.token'), 'utf8').trim();
  }
  return sendAgentEvent(event, { signal, token, desktopOnly });
}

function isStdioAppServer(args) {
  const index = args.indexOf('app-server');
  const serverArgs = index < 0 ? [] : args.slice(index + 1);
  const management = new Set(['daemon', 'proxy', 'generate-ts', 'generate-json-schema', 'help', '-h', '--help', '--print-startup-config']);
  return index >= 0 && !serverArgs.some(arg => management.has(arg)) &&
    serverArgs.every((arg, position) => arg.startsWith('--listen=') ? arg === '--listen=stdio://' :
      arg !== '--listen' || serverArgs[position + 1] === 'stdio://');
}

function run(args) {
  const realCli = process.env.AGENTREMINDER_CODEX_REAL_CLI;
  if (!realCli || !fs.existsSync(realCli)) throw new Error('Set AGENTREMINDER_CODEX_REAL_CLI to the Codex CLI executable.');
  const mirror = isStdioAppServer(args);
  const env = { ...process.env };
  if (mirror) env.AGENTREMINDER_CODEX_DUAL_APPROVAL = '1';
  const child = spawn(realCli, args, { env, stdio: mirror ? ['pipe', 'pipe', 'inherit'] : 'inherit' });
  child.once('error', error => { console.error(error.message); process.exitCode = 1; });
  child.once('close', code => { process.exitCode = code ?? 1; });
  if (!mirror) return;
  process.title = 'smartreminder-codex';
  report('started', { pid: process.pid });
  // Only a live app-server process counts, not the persistent Dock setting.
  const state = process.env.AGENTREMINDER_HOME || path.join(os.homedir(), '.agentreminder');
  const marker = path.join(state, `codex-bridge-${process.pid}.pid`);
  if (child.pid) {
    try {
      fs.writeFileSync(marker, String(child.pid), { flag: 'wx', mode: 0o600 });
      process.once('exit', () => { try { fs.unlinkSync(marker); } catch {} });
    } catch { /* Status reporting must never interrupt the native request. */ }
  }

  const bridge = new ApprovalBridge({
    toDesktop: line => process.stdout.write(line + '\n'),
    toServer: line => { if (child.stdin.writable) child.stdin.write(line + '\n'); },
    trace: report,
  });
  bridge.voice = desktopBridge(state, bridge.toServer, () => loadConfig().codexVoiceReplies === true, report);
  child.once('close', () => bridge.voice.close());
  const desktop = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const server = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  desktop.on('line', line => bridge.fromDesktop(line));
  server.on('line', line => bridge.fromServer(line));
  desktop.once('close', () => { bridge.close(); child.stdin.end(); });
  child.stdin.on('error', error => { if (error.code !== 'EPIPE') console.error(error.message); });
  child.once('close', () => { bridge.close(); desktop.close(); process.stdin.unref?.(); });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => { bridge.close(); child.kill(signal); });
  }
}

if (require.main === module) {
  try { run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { ApprovalBridge, approvalCard, isStdioAppServer };
