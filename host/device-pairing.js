'use strict';

// The service knows the local board pairing, never the account key or its
// passphrase. Only a verified USB attachment can carry an opaque envelope.
const crypto = require('node:crypto');
const challenge = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const sealed = value => typeof value === 'string' && /^01[0-9a-f]{152}$/.test(value);
const digest = (key, data) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(data).digest();

function pairCode(key, id, request) {
  const number = digest(key, `sr-pair-v1:${id}:${request}`).readUIntBE(0, 3);
  return String(number % 1000000).padStart(6, '0');
}

function hostProof(link, hello) {
  hello.multiMac = 1;
  const { id, nonce } = link.macProbe || {};
  const key = id && link.hub.pairings().get(id)?.key;
  if (!key || !challenge(nonce)) return;
  hello.macChallenge = nonce;
  hello.macAuth = digest(key, `sr-host-v1:${id}:${nonce}:${hello.pairNonce}`).toString('hex');
}

function resetTransfer(link) {
  link.keyTransfer?.cancel();
  delete link.keySession;
}

function updateSession(link, msg, nonce) {
  if (!link.verifiedKey || msg.multiMac !== 1 || msg.macState !== 'active' ||
      !challenge(nonce) || typeof msg.hubKeySaved !== 'boolean') return resetTransfer(link);
  if (link.keySession?.nonce !== nonce || link.keySession.saved !== msg.hubKeySaved) {
    // Changed challenge during consent means reboot or replacement. A valid
    // result consumes the previous one before requesting another hello.
    resetTransfer(link);
    link.keySession = { nonce, token: crypto.randomUUID(), saved: msg.hubKeySaved };
  }
}

function transfer(link, body, response, timeout = 62000) {
  const { op, sealed: data = '' } = body;
  const session = link.keySession;
  const key = link.verifiedKey;
  if (response.destroyed || link.kind !== 'usb' || !link.hub.usbPaired(link) || !session || session.token !== body.attachment ||
      link.info.id !== body.deviceId || link.keyTransfer) return { error: 'attachment-changed' };
  if (!['save', 'replace', 'erase', 'read'].includes(op) || (op === 'save') === session.saved ||
      (op === 'save' || op === 'replace' ? !sealed(data) : data !== '')) return { error: 'invalid-operation' };
  const id = crypto.randomBytes(16).toString('hex');
  const prefix = `${body.deviceId}:${session.nonce}:${id}:${op}:`;
  const auth = digest(key, 'sr-key-v1:' + prefix + data).toString('hex');
  return new Promise(resolve => {
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      response.off('close', cancel);
      delete link.keyTransfer;
      delete link.keySession;
      resolve(result);
    };
    const cancel = () => {
      if (done) return;
      finish({ error: 'attachment-changed' });
      if (!link.closed) link.send({ t: 'hub-key-cancel', id });
    };
    const timer = setTimeout(cancel, timeout);
    response.once('close', cancel);
    link.keyTransfer = { cancel, receive(msg) {
      if (done || msg.id !== id) return;
      const { status, proof, sealed: result = '' } = msg;
      if (link.keySession !== session || !link.hub.usbPaired(link) || link.verifiedKey !== key ||
          !['ok', 'denied', 'storage', 'changed', 'busy', 'timeout'].includes(status) ||
          (status === 'ok' && op === 'read' ? !sealed(result) : result !== '') ||
          typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof) ||
          !crypto.timingSafeEqual(Buffer.from(proof, 'hex'), digest(key, 'sr-key-result-v1:' + prefix + status + ':' + result)))
        return cancel();
      finish(status === 'ok' ? { ok: true, ...(result ? { sealed: result } : {}) } : { error: status });
    } };
    link.send({ t: 'hub-key', id, challenge: session.nonce, op, auth, ...(data ? { sealed: data } : {}) });
  });
}

module.exports = { challenge, pairCode, hostProof, resetTransfer, updateSession, transfer };
