const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'powersite',
  user: process.env.PGUSER || 'powersite',
  password: process.env.PGPASSWORD || 'powersite_dev',
});

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
};
