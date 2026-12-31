'use strict';

const { commandAdapter } = require('./agent-adapters');

// Session lookup and I/O stay in the host. The desktop bridge also uses the
// same question and form renderers, with its own responder and eligibility.
module.exports = function commandHooks(localize, clip) {
  function describeTool(input) {
    const name = input.tool_name || 'tool';
    const ti = input.tool_input || {};
    let detail = ti.command || ti.file_path || ti.path || ti.url || ti.pattern || ti.description || '';
    if (!detail && Object.keys(ti).length) detail = JSON.stringify(ti);
    const reason = input.permission_message || input.approval_message || ti.description || input.message || '';
    return { title: name, detail: clip(detail, 900), reason: clip(reason, 300) };
  }

  function questionCard(questions, canAnswer = true, { allowOptionalOther = false } = {}) {
    const list = Array.isArray(questions) ? questions.filter(q => q && typeof q.question === 'string') : [];
    const first = list[0];
    const options = Array.isArray(first?.options) ? first.options.map(option => option?.label) : [];
    const choices = canAnswer && list.length === 1 && questions.length === 1 &&
      (allowOptionalOther || !first.isOther) && !first.isSecret && !first.multiSelect &&
      options.length === 2 && options.every(label => typeof label === 'string' && label.trim()) && options[0] !== options[1]
      ? options : null;
    const reason = list.map(q => {
      if (q.isSecret) return localize("Enter the answer securely on your computer.", '请在电脑上安全输入答案。');
      const labels = Array.isArray(q.options) ? q.options.filter(option => typeof option?.label === 'string') : [];
      return [q.question, ...labels.map((option, index) => `${index + 1}. ${option.label}${option.description ? ` · ${option.description}` : ''}`)].join('\n');
    }).join('\n\n');
    return { card: { title: localize("Answer requested", '等待回答'), reason: clip(reason || localize("Review the question on your computer.", '请在电脑上查看问题。'), 1200), interaction: true,
      ...(choices ? { choices: choices.map(label => clip(label, 80)) } : {}) }, question: first, choices };
  }

  function formCard(mode, message, schema) {
    const card = { title: localize("Form requested", '等待填写'), interaction: true,
      reason: mode === 'url' ? localize("Complete verification in your browser.", '请在电脑上打开浏览器完成验证。') : clip(message || localize("Review the form on your computer.", '请在电脑上查看表单。'), 700) };
    if (mode !== 'form' || schema?.type !== 'object' || !schema.properties) return { card };
    const fields = Object.entries(schema.properties);
    const details = fields.map(([name, field]) => `${field?.title || name}${field?.description ? ` · ${field.description}` : ''}`);
    card.reason = clip([card.reason, ...details].join('\n'), 900);
    if (fields.length !== 1) return { card };
    const [name, field] = fields[0];
    if (Array.isArray(schema.required) && schema.required.some(required => required !== name)) return { card };
    // Only an ordinary boolean or a two-value enum can be reproduced without a desktop form.
    const titled = Array.isArray(field?.oneOf) ? field.oneOf : [];
    const binaryBoolean = field?.type === 'boolean';
    const values = binaryBoolean ? [false, true] : field?.type === 'string' ? (field.enum || titled.map(option => option?.const)) : null;
    if (!Array.isArray(values) || values.length !== 2 || values[0] === values[1] ||
        !values.every(value => binaryBoolean || (typeof value === 'string' && value.trim()))) return { card };
    const labels = binaryBoolean ? localize(['No', 'Yes'], ['否', '是']) : values.map((value, index) =>
      String(field.enum ? field.enumNames?.[index] || value : titled[index]?.title || value));
    if (!labels.every(label => label.trim()) || labels[0] === labels[1]) return { card };
    card.choices = labels.map(label => clip(label, 80));
    card.reason = clip(`${card.reason}\n1. ${labels[0]}\n2. ${labels[1]}`, 1000);
    // Also keep the exported helper's old binary decision API.
    return { card, content: index => ({ [name]: values[index === 1 || index === 'allow' ? 1 : 0] }) };
  }

  function normalizeHook(agent, event, input, session, cfg) {
    const adapter = commandAdapter(agent, event);
    if (!adapter) return;
    const context = { host: session.host, sessionId: session.sessionId };
    const card = fields => ({ agent, ...session, ...fields });
    // Long detail is private to the authenticated local inbox. It is
    // intentionally absent from the event and the board/peer payload.
    const notice = (fields, desktopDetail) => ({ event: adapter.notice(context, card(fields)), desktopDetail });
    const request = (intent, fields, respond) =>
      adapter.request(context, intent, card(fields), cfg.approvalTimeoutSec,
        answer => ({ hookSpecificOutput: respond(answer) }));

    if (event === 'question' || event === 'elicitation') {
      const form = event === 'elicitation';
      if (!form && input.tool_input?.answers && Object.keys(input.tool_input.answers).length) return;
      const prompt = form ? formCard(input.mode, input.message, input.requested_schema) :
        questionCard(input.tool_input?.questions, adapter.supports('choice'));
      if (!prompt.card.choices) return notice({ ...prompt.card, kind: 'input' });
      if (form) return request('form', prompt.card, ({ index }) => ({
        hookEventName: 'Elicitation', action: 'accept', content: prompt.content(index),
      }));
      return request('choice', prompt.card, ({ index }) => ({
        hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: {
          ...input.tool_input, answers: { [prompt.question.question]: prompt.choices[index] },
        },
      }));
    }

    if (event === 'permission' || event === 'pretool') {
      return request('approval', describeTool(input), ({ action }) => {
        const message = action === 'deny' ? 'Denied from SmartReminder' : 'Approved from SmartReminder';
        if (event === 'permission') return { hookEventName: 'PermissionRequest',
          decision: action === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message } };
        return { hookEventName: 'PreToolUse', permissionDecision: action, permissionDecisionReason: message };
      });
    }

    if (event === 'stop') {
      if (!cfg.notify.stop || input.stop_hook_active) return;
      return notice({ kind: 'done', title: localize('Task complete', '任务完成'),
        detail: clip(input.last_assistant_message || '', 400) }, String(input.last_assistant_message || ''));
    }

    if (event === 'notification') {
      const type = input.notification_type || input.matcher || '';
      if (type === 'permission_prompt' || !cfg.notify.idle) return; // PermissionRequest owns approvals
      const needsInput = ['agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
        'auth_storage_failure', 'quota_auto_resume_disabled'].includes(type);
      const detail = type === 'elicitation_url_dialog' ? localize('Complete verification in your browser.',
        '请在电脑上打开浏览器完成验证。') : String(input.message || '');
      const preview = clip(detail, 400);
      return notice({ kind: needsInput ? 'input' : type === 'idle_prompt' ? 'idle' : 'info',
        title: type === 'idle_prompt' ? localize('Input requested', '等待你的输入') : (input.title || localize('Notification', '通知')),
        detail: preview, ...(needsInput ? { reason: preview } : {}) }, detail);
    }
  }

  return { describeTool, questionCard, formCard, normalizeHook };
};
