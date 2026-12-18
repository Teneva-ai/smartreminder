'use strict';

// The validation client runs on the paired Mac. The board gets only a
// separately revocable session and the Noise public key, sealed for this pairing.
const crypto = require('node:crypto');
const hex = /^[0-9a-f]{64}$/;

function envelope(board, paired, token, noise) {
  if (!board || board.board !== 'waveshare-amoled-2.16' || board.usbPairVerified !== true ||
      !/^[A-F0-9]{12}$/.test(board.id) || board.id !== paired?.id || !hex.test(paired.key) ||
      !/^[0-9a-f]{24}$/.test(board.tailnetChallenge) || board.tailnetEnabled !== false ||
      !hex.test(token) || !hex.test(noise)) throw Error('Connect one paired Waveshare over USB first');
  const sign = text => crypto.createHmac('sha256', Buffer.from(paired.key, 'hex')).update(text).digest();
  const iv = Buffer.from(board.tailnetChallenge, 'hex');
  const cipher = crypto.createCipheriv('aes-256-gcm', sign('sr-enroll-v1:' + board.id), iv);
  const bytes = cipher.update(Buffer.from(token + noise, 'hex'));
  const sealed = Buffer.concat([iv, bytes, cipher.final(), cipher.getAuthTag()]).toString('hex');
  const remove = sign('sr-remove-v1:' + board.id + ':' + board.tailnetChallenge).toString('hex');
  return { enable: { t: 'tailnet-config', sealed }, disable: { t: 'tailnet-config', remove } };
}

module.exports = { envelope };
