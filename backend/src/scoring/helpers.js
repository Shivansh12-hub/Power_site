function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Min-max scaling where higher values are better.
 * Returns 0 if value is missing/non-finite.
 */
function scaleLinear(value, minVal, maxVal) {
  if (!isFiniteNumber(value) || maxVal <= minVal) return 0;
  return clamp01((value - minVal) / (maxVal - minVal));
}

/**
 * Inverse min-max scaling where lower values are better.
 * Returns 0 if value is missing/non-finite.
 */
function scaleInverse(value, idealMax, worstMin) {
  if (!isFiniteNumber(value) || worstMin <= idealMax) return 0;
  return clamp01((worstMin - value) / (worstMin - idealMax));
}

/**
 * Maps land_cover_type strings to [0, 1] suitability multipliers.
 * Missing or unavailable land cover defaults conservatively to 0 (no free points).
 */
function scoreLandCover(landCoverType, exactFactors) {
  if (typeof landCoverType !== 'string' || landCoverType.trim() === '') {
    return 0;
  }
  const normalized = landCoverType.trim().toLowerCase();
  if (normalized === 'unavailable') {
    return 0;
  }
  if (Object.prototype.hasOwnProperty.call(exactFactors, normalized)) {
    return exactFactors[normalized];
  }
  if (/urban|built|water|wetland|snow/.test(normalized)) {
    return exactFactors.urban ?? 0;
  }
  if (/forest|wood/.test(normalized)) {
    return exactFactors.forest ?? 0.15;
  }
  if (/barren|desert/.test(normalized)) {
    return exactFactors.barren ?? 0.95;
  }
  if (/agri|crop/.test(normalized)) {
    return exactFactors.agricultural ?? 0.7;
  }
  if (/scrub|shrub|grass/.test(normalized)) {
    return exactFactors.scrub ?? 0.8;
  }
  return 0.5;
}

function buildResult(rawBreakdown) {
  const breakdown = {};
  let total = 0;
  for (const [key, val] of Object.entries(rawBreakdown)) {
    const rounded = round2(val);
    breakdown[key] = rounded;
    total += rounded;
  }
  return {
    score: Math.max(0, Math.min(100, round2(total))),
    breakdown,
    excluded: false,
    exclusion_reason: null,
  };
}

function buildExcluded(reason) {
  return {
    score: 0,
    breakdown: {},
    excluded: true,
    exclusion_reason: reason,
  };
}

module.exports = {
  isFiniteNumber,
  clamp01,
  round2,
  scaleLinear,
  scaleInverse,
  scoreLandCover,
  buildResult,
  buildExcluded,
};
