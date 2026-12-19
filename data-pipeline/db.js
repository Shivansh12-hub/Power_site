const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

const localEnv = path.resolve(__dirname, '.env');
const backendEnv = path.resolve(__dirname, '../backend/.env');

if (fs.existsSync(localEnv)) {
  dotenv.config({ path: localEnv });
} else if (fs.existsSync(backendEnv)) {
  dotenv.config({ path: backendEnv });
}

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'powersite',
  user: process.env.PGUSER || 'powersite',
  password: process.env.PGPASSWORD || 'powersite_dev',
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, options = {}, retries = 1, retryDelayMs = 1500) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, options);
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      return await response.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(retryDelayMs);
      }
    }
  }
  throw lastErr;
}

module.exports = {
  pool,
  sleep,
  fetchWithRetry,
};
