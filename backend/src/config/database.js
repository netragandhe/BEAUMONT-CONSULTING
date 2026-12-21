'use strict';

const knex = require('knex');
const env = require('./environment');
const knexfile = require('../database/knexfile');

let instance = null;

/** Shared Knex instance. One per process. */
function getDb() {
  if (!instance) {
    const config = knexfile[env.nodeEnv] || knexfile.development;
    instance = knex(config);
  }
  return instance;
}

async function closeDb() {
  if (instance) {
    await instance.destroy();
    instance = null;
  }
}

module.exports = { getDb, closeDb };
