const fs = require('fs');
const path = require('path');
const { Pool } = require('@neondatabase/serverless');

let pool = null;
let schemaPromise = null;

function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

function getPool() {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL.trim()
    });
  }
  return pool;
}

async function ensureSchema() {
  if (!isDbConfigured()) {
    return false;
  }

  if (!schemaPromise) {
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    schemaPromise = getPool()
      .query(schemaSql)
      .then(() => true)
      .catch((err) => {
        schemaPromise = null;
        throw err;
      });
  }

  return schemaPromise;
}

async function query(text, params = []) {
  await ensureSchema();
  return getPool().query(text, params);
}

module.exports = {
  query,
  isDbConfigured,
  ensureSchema
};
