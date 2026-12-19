const fs = require('fs');
const path = require('path');
const { pool } = require('../src/db');

async function migrate() {
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const migrationsDir = path.resolve(__dirname, 'migrations');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schemaSql);

    if (fs.existsSync(migrationsDir)) {
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

      for (const file of files) {
        const migrationSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query(migrationSql);
        console.log('Applied migration:', file);
      }
    }

    await client.query('COMMIT');

    const { rows: extRows } = await client.query('SELECT PostGIS_version() AS version');
    const { rows: tableRows } = await client.query(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN ('grid_cells', 'cell_parameters', 'plant_scores', 'historical_plants')
      ORDER BY tablename
    `);
    const { rows: colRows } = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'cell_parameters'
        AND column_name IN ('major_city_distance_km', 'water_type')
      ORDER BY column_name
    `);

    console.log('Migration applied successfully.');
    console.log('PostGIS version:', extRows[0].version);
    console.log('Verified tables:', tableRows.map((r) => r.tablename).join(', '));
    console.log('Verified cell_parameters patch columns:', colRows.map((r) => r.column_name).join(', '));
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
