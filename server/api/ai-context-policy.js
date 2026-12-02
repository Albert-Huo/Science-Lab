'use strict';
const { readFileSync, statSync } = require('node:fs');
const { createAiPolicy } = require('./ai-policy');

const MAX_CATALOG_BYTES = 8n * 1024n * 1024n;

function createContextPolicy(bundledCatalog, model, contextFile) {
  let current = createAiPolicy(bundledCatalog, model);
  if (!contextFile) return current;

  let attemptedVersion = '';
  let statError = '';
  function refresh() {
    let stat;
    try {
      stat = statSync(contextFile, { bigint: true });
      statError = '';
    } catch (error) {
      if (error.code !== 'ENOENT' && statError !== error.code) {
        console.warn('AI context file unavailable:', error.code);
      }
      statError = error.code;
      return;
    }

    const version = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    if (version === attemptedVersion) return;
    attemptedVersion = version;
    try {
      if (!stat.isFile() || stat.size > MAX_CATALOG_BYTES) throw new RangeError('invalid catalog file');
      const candidate = JSON.parse(readFileSync(contextFile, 'utf8'));
      current = createAiPolicy(candidate, model);
    } catch (error) {
      console.warn('AI context rejected; previous catalog remains active:', error.code || error.name);
    }
  }

  refresh();
  return body => {
    refresh();
    return current(body);
  };
}

module.exports = { createContextPolicy };
