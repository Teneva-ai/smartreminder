'use strict';

// Preserve the existing pilot's paths, credentials format and shell prefix.
module.exports = require('./hook-launcher')({
  directory: 'antigravity-progress', source: 'AntigravityProgress.swift', prefix: 'sr-agy-', socket: 'progress.sock',
});
