const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');
const { pool } = require('./db');
const apiRouter = require('./routes/api');

const app = express();
const PORT = Number(process.env.PORT || 3001);
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';

app.use(
  cors({
    origin: FRONTEND_ORIGIN,
  })
);
app.use(express.json());

app.get('/test-db-connection', async (_req, res) => {
  try {
    const result = await pool.query('SELECT PostGIS_version() AS postgis_version');
    res.json({
      status: 'ok',
      postgis_version: result.rows[0].postgis_version,
    });
  } catch (err) {
    console.error('Database connection test failed:', err.message);
    res.status(500).json({
      status: 'error',
      message: 'Failed to query PostGIS',
      detail: err.message,
    });
  }
});

app.use('/api', apiRouter);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`PowerSite backend listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
