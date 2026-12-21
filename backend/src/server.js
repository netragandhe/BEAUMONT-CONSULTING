'use strict';

const env = require('./config/environment');
const { createApp } = require('./app');
const { closeDb } = require('./config/database');

const server = createApp().listen(env.port, () => {
  console.log(`Beaumont API listening on port ${env.port} (${env.nodeEnv})`);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
