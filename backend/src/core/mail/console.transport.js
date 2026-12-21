'use strict';

const env = require('../../config/environment');

const MAX_OUTBOX = 100;
const outbox = [];

/** Console transport for development and test environments. */
async function send(message) {
  const entry = { ...message, sentAt: new Date().toISOString() };
  if (env.isTest) {
    outbox.push(entry);
    if (outbox.length > MAX_OUTBOX) outbox.shift();
    return { transport: 'console', accepted: [message.to] };
  }
  console.log(`[mail:console] to=${message.to} subject=${JSON.stringify(message.subject)}\n${message.text}`);
  return { transport: 'console', accepted: [message.to] };
}

const getOutbox = () => [...outbox];
const clearOutbox = () => { outbox.length = 0; };

module.exports = { name: 'console', send, getOutbox, clearOutbox };
