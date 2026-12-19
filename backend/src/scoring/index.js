const scoreSolar = require('./solar');
const scoreWind = require('./wind');
const scoreHydro = require('./hydro');
const scoreNuclear = require('./nuclear');

const scorers = {
  solar: scoreSolar,
  wind: scoreWind,
  hydro: scoreHydro,
  nuclear: scoreNuclear,
};

function scoreAll(params) {
  return {
    solar: scoreSolar(params),
    wind: scoreWind(params),
    hydro: scoreHydro(params),
    nuclear: scoreNuclear(params),
  };
}

module.exports = {
  scoreSolar,
  scoreWind,
  scoreHydro,
  scoreNuclear,
  scorers,
  scoreAll,
};
