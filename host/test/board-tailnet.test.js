'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { boardMailbox } = require('../tailnet');
const { envelope } = require('../../experiments/waveshare-microlink/pair');

const paired = { id: '123456ABCDEF', key: '12'.repeat(32) };
const source = '100.64.0.1', target = '100.64.0.2';
const sign = data => crypto.createHmac('sha256', Buffer.from(paired.key, 'hex')).update(data).digest();

test('Mac enrollment is sealed to a verified USB pairing and board challenge', () => {
  const board = { id: paired.id, board: 'waveshare-amoled-2.16', usbPairVerified: true,
    tailnetEnabled: false, tailnetChallenge: 'ab'.repeat(12) };
  const token = '34'.repeat(32), noise = '56'.repeat(32);
  for (const invalid of [{ id: '000000000000' }, { usbPairVerified: false }, { tailnetEnabled: true }, { tailnetChallenge: '' }])
    assert.throws(() => envelope({ ...board, ...invalid }, paired, token, noise));
  const { enable, disable } = envelope(board, paired, token, noise);
  const data = Buffer.from(enable.sealed, 'hex');
  assert.equal(data.length, 92);
  assert.ok(!enable.sealed.includes(token));
  const cipher = crypto.createDecipheriv('aes-256-gcm', sign('sr-enroll-v1:' + board.id), data.subarray(0,12));
  cipher.setAuthTag(data.subarray(-16));
  assert.equal(Buffer.concat([cipher.update(data.subarray(12,-16)), cipher.final()]).toString('hex'), token + noise);
  assert.equal(disable.remove, sign('sr-remove-v1:' + board.id + ':' + board.tailnetChallenge).toString('hex'));
});

test('paired board gets queued notifications and returns authenticated receipts across address changes', () => {
  const id = crypto.randomUUID(), other = crypto.randomUUID();
  const notes = [{ id, title: '测试', unread: true, voiceReply: true, t: 'approval', detail: 'a'.repeat(8000) }];
  const reads = [];
  let devices = [paired];
  const poll = boardMailbox({ pairings: () => devices, recentNotifications: () => notes,
    markNotificationsRead: ids => reads.push(...ids) });
  function request(from, ack = '', read = '') {
    const nonce = crypto.randomBytes(32).toString('hex');
    const data = [nonce, ack, read].join(':');
    const message = data + ':' + sign(['sr-poll-v1', from, target, data].join(':')).toString('hex');
    assert.equal(poll(target, from, message), undefined);
    assert.equal(poll(from, target, message.slice(0,-1) + '!'), undefined);
    const reply = poll(from, target, message);
    assert.equal(poll(from, target, message), undefined);
    const payload = reply.slice(65);
    assert.equal(reply.slice(0,64), sign(['sr-reply-v1', from, target, nonce, payload].join(':')).toString('hex'));
    return JSON.parse(payload);
  }
  const card = request(source, id, other);
  assert.deepEqual(card, { id, t:'notify', title:'测试' });
  assert.deepEqual(request(source), card);
  assert.deepEqual(reads, []);
  assert.deepEqual(request('100.64.0.3', id, id), {});
  assert.deepEqual(reads, [id]);
  devices = [];
  assert.equal(poll(source, target, 'ab'.repeat(32) + ':::' + 'cd'.repeat(32)), undefined);
});
