'use strict';

/**
 * Print the exact MySQL DDL the consulting migrations would run, WITHOUT connecting to any database.
 * For DBA review before anything is applied:   npm run migration:sql > ct_core.mysql.sql
 */

const fs = require('node:fs');
const path = require('node:path');
const knex = require('knex');

const builder = knex({ client: 'mysql2' }); // no connection: SQL generation only
const statements = [];
const recorder = {
  schema: {
    createTable: async (name, cb) => {
      statements.push(...builder.schema.createTable(name, cb).toSQL().map((s) => `${s.sql};`));
    },
    alterTable: async (name, cb) => {
      statements.push(...builder.schema.alterTable(name, cb).toSQL().map((s) => `${s.sql};`));
    },
  },
};

async function main() {
  const dir = path.join(__dirname, '..', 'database', 'migrations');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
    statements.push(`-- ${file}`);
    await require(path.join(dir, file)).up(recorder);
  }
  process.stdout.write(`${statements.join('\n')}\n`);
  await builder.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
