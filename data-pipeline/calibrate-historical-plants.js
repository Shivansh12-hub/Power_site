const fs = require('fs');
const path = require('path');
const { pool, sleep, fetchWithRetry } = require('./db');

const API_URL = process.env.SCORE_POINT_API_URL || 'http://127.0.0.1:3001/api/score-point';
const DEFAULT_OUT_DIR = path.resolve(__dirname, '../data-pipeline-py/data/wri');
const DEFAULT_JSONL = path.join(DEFAULT_OUT_DIR, 'calibration_results.jsonl');
const DEFAULT_SUMMARY = path.join(DEFAULT_OUT_DIR, 'calibration_summary.json');

function parseArgs(argv) {
  const opts = {
    concurrency: Number(process.env.CALIBRATION_CONCURRENCY || 4),
    limit: null,
    fresh: false,
    outFile: DEFAULT_JSONL,
    summaryFile: DEFAULT_SUMMARY,
    types: null,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fresh') opts.fresh = true;
    else if (arg === '--limit' && argv[i + 1]) opts.limit = Number(argv[++i]);
    else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Number(argv[++i]);
    else if (arg === '--types' && argv[i + 1]) opts.types = argv[++i].split(',').map((s) => s.trim().toLowerCase());
    else if (arg === '--out' && argv[i + 1]) opts.outFile = path.resolve(argv[++i]);
    else if (arg === '--summary' && argv[i + 1]) opts.summaryFile = path.resolve(argv[++i]);
  }
  return opts;
}

function summarizeResults(records) {
  const byType = {};
  for (const type of ['solar', 'wind', 'hydro', 'nuclear']) {
    const rows = records.filter((r) => r.plant_type === type && !r.error);
    const nonExcluded = rows.filter((r) => !r.excluded);
    const excluded = rows.filter((r) => r.excluded);
    const allScores = rows.map((r) => r.target_score).sort((a, b) => a - b);
    const eligibleScores = nonExcluded.map((r) => r.target_score).sort((a, b) => a - b);

    const mean = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null);
    const median = (arr) => {
      if (!arr.length) return null;
      const mid = Math.floor(arr.length / 2);
      return arr.length % 2 === 1 ? arr[mid] : Math.round(((arr[mid - 1] + arr[mid]) / 2) * 100) / 100;
    };

    const sortedWorst = [...rows].sort((a, b) => {
      if (a.excluded !== b.excluded) return a.excluded ? -1 : 1;
      return a.target_score - b.target_score;
    });
    const sortedBest = [...nonExcluded].sort((a, b) => b.target_score - a.target_score);

    const exclusionReasons = {};
    for (const r of excluded) {
      for (const part of String(r.exclusion_reason || '').split(';').map((s) => s.trim()).filter(Boolean)) {
        const key = part.split(' ')[0];
        exclusionReasons[key] = (exclusionReasons[key] || 0) + 1;
      }
    }

    byType[type] = {
      total: rows.length,
      total_mw: Math.round(rows.reduce((s, r) => s + r.capacity_mw, 0) * 10) / 10,
      eligible_count: nonExcluded.length,
      excluded_count: excluded.length,
      mean_score_all: mean(allScores),
      median_score_all: median(allScores),
      mean_score_eligible: mean(eligibleScores),
      median_score_eligible: median(eligibleScores),
      min_eligible: eligibleScores[0] ?? null,
      max_eligible: eligibleScores[eligibleScores.length - 1] ?? null,
      score_gte_70: nonExcluded.filter((r) => r.target_score >= 70).length,
      score_gte_50: nonExcluded.filter((r) => r.target_score >= 50).length,
      score_lt_50_non_excluded: nonExcluded.filter((r) => r.target_score < 50).length,
      exclusion_reason_tags: exclusionReasons,
      top_5: sortedBest.slice(0, 5),
      worst_10: sortedWorst.slice(0, 10),
    };
  }

  const timings = records.filter((r) => r.timing_ms != null).map((r) => r.timing_ms).sort((a, b) => a - b);
  return {
    generated_at: new Date().toISOString(),
    total_evaluated: records.length,
    errors: records.filter((r) => r.error).length,
    unavailable_param_calls: records.filter((r) => (r.unavailable_parameters || []).length > 0).length,
    fallback_param_calls: records.filter((r) =>
      Object.values(r.provenance || {}).includes('live_api_fallback')
    ).length,
    latency_ms: {
      min: timings[0] ?? null,
      median: timings[Math.floor(timings.length / 2)] ?? null,
      p95: timings[Math.floor(timings.length * 0.95)] ?? null,
      max: timings[timings.length - 1] ?? null,
    },
    by_type: byType,
  };
}

async function evaluatePlant(plant) {
  const payload = await fetchWithRetry(
    API_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: plant.lat, lon: plant.lon }),
      signal: AbortSignal.timeout(60000),
    },
    2,
    2000
  );

  const typeResult = payload.scores?.[plant.plant_type] || {};
  return {
    id: plant.id,
    name: plant.name,
    plant_type: plant.plant_type,
    lat: plant.lat,
    lon: plant.lon,
    capacity_mw: plant.capacity_mw,
    commissioning_year: plant.commissioning_year,
    source: plant.source,
    target_score: Number(typeResult.score ?? 0),
    excluded: Boolean(typeResult.excluded),
    exclusion_reason: typeResult.exclusion_reason || null,
    breakdown: typeResult.breakdown || {},
    all_scores: {
      solar: payload.scores?.solar?.excluded ? -1 : payload.scores?.solar?.score,
      wind: payload.scores?.wind?.excluded ? -1 : payload.scores?.wind?.score,
      hydro: payload.scores?.hydro?.excluded ? -1 : payload.scores?.hydro?.score,
      nuclear: payload.scores?.nuclear?.excluded ? -1 : payload.scores?.nuclear?.score,
    },
    parameters: payload.parameters || {},
    provenance: payload.provenance || {},
    unavailable_parameters: payload.unavailable_parameters || [],
    grid_diag: payload.details?.diagnostics?.grid_infra || null,
    water_diag: payload.details?.diagnostics?.water || null,
    city_diag: payload.details?.diagnostics?.nearest_city || null,
    timing_ms: payload.timing?.total_ms ?? null,
    error: null,
  };
}

async function main() {
  const opts = parseArgs(process.argv);
  fs.mkdirSync(path.dirname(opts.outFile), { recursive: true });

  const { rows: allPlants } = await pool.query(`
    SELECT id, name, plant_type, lat, lon, capacity_mw, commissioning_year, source
    FROM historical_plants
    ORDER BY CASE plant_type WHEN 'nuclear' THEN 1 WHEN 'wind' THEN 2 WHEN 'hydro' THEN 3 WHEN 'solar' THEN 4 ELSE 5 END,
             capacity_mw DESC,
             id ASC
  `);

  let filtered = opts.types
    ? allPlants.filter((p) => opts.types.includes(p.plant_type))
    : allPlants;
  if (opts.limit) {
    filtered = filtered.slice(0, opts.limit);
  }

  const completedById = new Map();
  if (!opts.fresh && fs.existsSync(opts.outFile)) {
    const lines = fs.readFileSync(opts.outFile, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      try {
        const rec = JSON.parse(line);
        if (rec && rec.id != null && !rec.error) {
          completedById.set(rec.id, rec);
        }
      } catch {
        // Ignore truncated last line if crashed mid-write
      }
    }
  } else if (opts.fresh && fs.existsSync(opts.outFile)) {
    fs.unlinkSync(opts.outFile);
  }

  const pending = filtered.filter((p) => !completedById.has(p.id));
  console.log(
    `Loaded ${filtered.length} historical_plants (cached=${completedById.size}, pending=${pending.length}, concurrency=${opts.concurrency})`
  );

  const startedAt = Date.now();
  let nextIdx = 0;
  let doneCount = 0;
  const newRecords = [];
  const stream = fs.createWriteStream(opts.outFile, { flags: 'a', encoding: 'utf8' });

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= pending.length) return;
      const plant = pending[idx];
      let record;
      try {
        record = await evaluatePlant(plant);
      } catch (err) {
        record = {
          id: plant.id,
          name: plant.name,
          plant_type: plant.plant_type,
          lat: plant.lat,
          lon: plant.lon,
          capacity_mw: plant.capacity_mw,
          commissioning_year: plant.commissioning_year,
          source: plant.source,
          target_score: 0,
          excluded: false,
          exclusion_reason: null,
          error: err.message,
        };
      }
      newRecords.push(record);
      stream.write(`${JSON.stringify(record)}\n`);
      doneCount += 1;

      if (doneCount % 25 === 0 || doneCount === pending.length || plant.plant_type === 'nuclear') {
        const elapsedSec = (Date.now() - startedAt) / 1000;
        const rate = doneCount / Math.max(elapsedSec, 0.1);
        const etaSec = Math.round((pending.length - doneCount) / Math.max(rate, 0.01));
        const tag = record.error
          ? `ERR=${record.error}`
          : `${record.plant_type.toUpperCase()} score=${record.excluded ? 'EXCL' : record.target_score} (${record.timing_ms}ms)`;
        console.log(
          `[${completedById.size + doneCount}/${filtered.length}] #${plant.id} ${plant.name} -> ${tag} | ${rate.toFixed(2)}/s ETA=${etaSec}s`
        );
      }
      await sleep(50);
    }
  }

  const workers = Array.from({ length: Math.max(1, opts.concurrency) }, () => worker());
  await Promise.all(workers);
  await new Promise((resolve) => stream.end(resolve));

  const mergedMap = new Map(completedById);
  for (const r of newRecords) mergedMap.set(r.id, r);
  const allRecords = filtered.map((p) => mergedMap.get(p.id)).filter(Boolean);

  const summary = summarizeResults(allRecords);
  fs.writeFileSync(opts.summaryFile, JSON.stringify(summary, null, 2), 'utf8');

  console.log('\n=== Calibration Summary ===');
  console.log(JSON.stringify(summary.latency_ms));
  console.log('Unavailable calls:', summary.unavailable_param_calls, '| Fallback solar calls:', summary.fallback_param_calls, '| Errors:', summary.errors);
  for (const [type, st] of Object.entries(summary.by_type)) {
    console.log(
      `  ${type.toUpperCase().padEnd(7)}: total=${st.total} eligible=${st.eligible_count} excluded=${st.excluded_count} ` +
      `| mean(all)=${st.mean_score_all} mean(elig)=${st.mean_score_eligible} median(elig)=${st.median_score_eligible} min..max=${st.min_eligible}..${st.max_eligible}`
    );
  }
  await pool.end();
}

main().catch((err) => {
  console.error('Calibration run failed:', err);
  process.exit(1);
});
