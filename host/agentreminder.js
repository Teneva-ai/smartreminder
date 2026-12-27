#!/usr/bin/env node
'use strict';

// Installed hooks (including trusted Codex commands) and scripts can still
// refer to this exact filename. Run the same CLI in this process.
const host = require('./smartreminder');
module.exports = host;
if (require.main === module) host.launch();
