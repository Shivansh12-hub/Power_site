/**
 * Additional 30 grid cell definitions spanning diverse Indian subcontinent terrain
 * plus regional estimated defaults for parameters not yet backed by real GIS/API feeds
 * (water, population/city distance, seismic zone, land cover, grid distance, border distance).
 *
 * generate-grid-points.js inserts ONLY grid_cells (leaving cell_parameters empty until
 * fetch-nasa-power.js / fetch-elevation.js populate real metrics and attach remaining estimates).
 */

const ADDITIONAL_GRID_CELLS = [
  // --- Desert / Arid & Semi-Arid Zones (5) ---
  {
    region_name: 'Bikaner Desert, Rajasthan',
    centerLat: 28.1,
    centerLon: 73.1,
    estimates: {
      water_distance_km: 38.0,
      water_type: null,
      population_density: 78.0,
      major_city_distance_km: 25.0, // near Bikaner (>640k)
      seismic_zone: 3,
      land_cover_type: 'barren_desert',
      grid_infra_distance_km: 22.0,
      border_distance_km: 135.0,
    },
  },
  {
    region_name: 'Barmer Basin, Rajasthan',
    centerLat: 25.75,
    centerLon: 71.4,
    estimates: {
      water_distance_km: 52.0,
      water_type: null,
      population_density: 92.0,
      major_city_distance_km: 175.0, // Jodhpur ~175 km
      seismic_zone: 3,
      land_cover_type: 'barren_desert',
      grid_infra_distance_km: 30.0,
      border_distance_km: 85.0,
    },
  },
  {
    region_name: 'Bhadla-Phalodi Corridor, Rajasthan',
    centerLat: 27.55,
    centerLon: 72.1,
    estimates: {
      water_distance_km: 42.0,
      water_type: null,
      population_density: 45.0,
      major_city_distance_km: 165.0, // Jodhpur / Bikaner ~140-165 km
      seismic_zone: 3,
      land_cover_type: 'barren_desert',
      grid_infra_distance_km: 12.0,
      border_distance_km: 145.0,
    },
  },
  {
    region_name: 'Great Rann of Kutch (Khavda), Gujarat',
    centerLat: 23.85,
    centerLon: 69.75,
    estimates: {
      water_distance_km: 22.0,
      water_type: 'coastal',
      population_density: 28.0,
      major_city_distance_km: 290.0, // Rajkot/Jamnagar >220-290 km
      seismic_zone: 5, // Kutch BIS Seismic Zone V
      land_cover_type: 'barren_desert',
      grid_infra_distance_km: 35.0,
      border_distance_km: 55.0,
    },
  },
  {
    region_name: 'Spiti Cold Desert, Himachal Pradesh',
    centerLat: 32.25,
    centerLon: 78.05,
    estimates: {
      water_distance_km: 3.5,
      water_type: 'freshwater',
      population_density: 4.0,
      major_city_distance_km: 210.0,
      seismic_zone: 4,
      land_cover_type: 'barren',
      grid_infra_distance_km: 65.0,
      border_distance_km: 55.0,
    },
  },

  // --- West Coast Belts (5) ---
  {
    region_name: 'Kutch Coast (Mandvi-Mundra), Gujarat',
    centerLat: 22.9,
    centerLon: 69.45,
    estimates: {
      water_distance_km: 6.0,
      water_type: 'coastal',
      population_density: 120.0,
      major_city_distance_km: 110.0, // Jamnagar across Gulf ~90-110 km
      seismic_zone: 5,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 14.0,
      border_distance_km: 145.0,
    },
  },
  {
    region_name: 'Saurashtra Coast (Dwarka-Porbandar), Gujarat',
    centerLat: 21.9,
    centerLon: 69.5,
    estimates: {
      water_distance_km: 7.0,
      water_type: 'coastal',
      population_density: 175.0,
      major_city_distance_km: 105.0, // Jamnagar ~105 km
      seismic_zone: 3,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 15.0,
      border_distance_km: 220.0,
    },
  },
  {
    region_name: 'Konkan Coast (Ratnagiri), Maharashtra',
    centerLat: 17.0,
    centerLon: 73.35,
    estimates: {
      water_distance_km: 4.5,
      water_type: 'coastal',
      population_density: 195.0,
      major_city_distance_km: 115.0, // Kolhapur ~115 km
      seismic_zone: 4, // Koyna-Ratnagiri Zone IV
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 16.0,
      border_distance_km: 1100.0,
    },
  },
  {
    region_name: 'Karwar-Goa Coast, Karnataka',
    centerLat: 14.9,
    centerLon: 74.2,
    estimates: {
      water_distance_km: 6.5,
      water_type: 'coastal',
      population_density: 140.0,
      major_city_distance_km: 110.0, // Hubballi-Dharwad ~110 km
      seismic_zone: 3,
      land_cover_type: 'forest',
      grid_infra_distance_km: 18.0,
      border_distance_km: 1300.0,
    },
  },
  {
    region_name: 'Malabar Coast (Thrissur-Malappuram), Kerala',
    centerLat: 10.75,
    centerLon: 76.05,
    estimates: {
      water_distance_km: 9.0,
      water_type: 'coastal',
      population_density: 920.0,
      major_city_distance_km: 45.0, // Thrissur / Kozhikode
      seismic_zone: 3,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 8.0,
      border_distance_km: 1500.0,
    },
  },

  // --- East Coast Belts (5) ---
  {
    region_name: 'Ramanathapuram Coast, Tamil Nadu',
    centerLat: 9.38,
    centerLon: 78.82,
    estimates: {
      water_distance_km: 7.5,
      water_type: 'coastal',
      population_density: 320.0,
      major_city_distance_km: 95.0, // Madurai ~95 km
      seismic_zone: 2,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 18.0,
      border_distance_km: 1200.0,
    },
  },
  {
    region_name: 'Coromandel Coast (Nagapattinam), Tamil Nadu',
    centerLat: 10.8,
    centerLon: 79.75,
    estimates: {
      water_distance_km: 6.5,
      water_type: 'coastal',
      population_density: 580.0,
      major_city_distance_km: 120.0, // Tiruchirappalli ~120 km
      seismic_zone: 2,
      land_cover_type: 'agricultural',
      grid_infra_distance_km: 14.0,
      border_distance_km: 1300.0,
    },
  },
  {
    region_name: 'Krishna-Godavari Coast (Machilipatnam), Andhra Pradesh',
    centerLat: 16.22,
    centerLon: 81.1,
    estimates: {
      water_distance_km: 6.0,
      water_type: 'coastal',
      population_density: 490.0,
      major_city_distance_km: 62.0, // Vijayawada ~62 km
      seismic_zone: 3,
      land_cover_type: 'agricultural',
      grid_infra_distance_km: 12.0,
      border_distance_km: 1050.0,
    },
  },
  {
    region_name: 'Visakhapatnam-Vizianagaram Coast, Andhra Pradesh',
    centerLat: 18.0,
    centerLon: 83.45,
    estimates: {
      water_distance_km: 8.5,
      water_type: 'coastal',
      population_density: 410.0,
      major_city_distance_km: 35.0, // Visakhapatnam ~35 km
      seismic_zone: 2,
      land_cover_type: 'coastal_scrub_agricultural',
      grid_infra_distance_km: 10.0,
      border_distance_km: 850.0,
    },
  },
  {
    region_name: 'Odisha Coast (Jagatsinghpur-Kendrapara), Odisha',
    centerLat: 20.25,
    centerLon: 86.45,
    estimates: {
      water_distance_km: 9.0,
      water_type: 'coastal',
      population_density: 540.0,
      major_city_distance_km: 65.0, // Cuttack/Bhubaneswar ~65 km
      seismic_zone: 3,
      land_cover_type: 'agricultural',
      grid_infra_distance_km: 15.0,
      border_distance_km: 620.0,
    },
  },

  // --- Himalayan & Mountain Regions (5) ---
  {
    region_name: 'Upper Bhagirathi Valley (Tehri), Uttarakhand',
    centerLat: 30.4,
    centerLon: 78.48,
    estimates: {
      water_distance_km: 1.2,
      water_type: 'freshwater',
      population_density: 165.0,
      major_city_distance_km: 48.0, // Dehradun ~48 km
      seismic_zone: 4,
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 14.0,
      border_distance_km: 115.0,
    },
  },
  {
    region_name: 'Alaknanda-Chamoli Valley, Uttarakhand',
    centerLat: 30.4,
    centerLon: 79.35,
    estimates: {
      water_distance_km: 1.0,
      water_type: 'freshwater',
      population_density: 50.0,
      major_city_distance_km: 130.0, // Dehradun ~130 km
      seismic_zone: 5, // Chamoli Zone V
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 24.0,
      border_distance_km: 65.0,
    },
  },
  {
    region_name: 'Chenab Valley (Kishtwar), Jammu & Kashmir',
    centerLat: 33.32,
    centerLon: 75.78,
    estimates: {
      water_distance_km: 1.4,
      water_type: 'freshwater',
      population_density: 32.0,
      major_city_distance_km: 110.0, // Jammu / Srinagar ~110 km
      seismic_zone: 4,
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 26.0,
      border_distance_km: 95.0,
    },
  },
  {
    region_name: 'Teesta Valley (Mangan, North Sikkim), Sikkim',
    centerLat: 27.55,
    centerLon: 88.55,
    estimates: {
      water_distance_km: 0.9,
      water_type: 'freshwater',
      population_density: 12.0,
      major_city_distance_km: 95.0, // Siliguri ~95 km
      seismic_zone: 4,
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 28.0,
      border_distance_km: 35.0,
    },
  },
  {
    region_name: 'Subansiri-Siang Valley, Arunachal Pradesh',
    centerLat: 28.05,
    centerLon: 94.85,
    estimates: {
      water_distance_km: 1.5,
      water_type: 'freshwater',
      population_density: 16.0,
      major_city_distance_km: 240.0, // Guwahati >240 km
      seismic_zone: 5, // Northeast Zone V
      land_cover_type: 'montane_forest_riverine',
      grid_infra_distance_km: 48.0,
      border_distance_km: 75.0,
    },
  },

  // --- Deccan Plateau & Peninsular Interior (5) ---
  {
    region_name: 'Satara-Koyna Ridgeline, Maharashtra',
    centerLat: 17.55,
    centerLon: 73.95,
    estimates: {
      water_distance_km: 8.0,
      water_type: 'freshwater',
      population_density: 285.0,
      major_city_distance_km: 95.0, // Pune ~95 km
      seismic_zone: 4, // Koyna Zone IV
      land_cover_type: 'scrub',
      grid_infra_distance_km: 12.0,
      border_distance_km: 950.0,
    },
  },
  {
    region_name: 'Vidarbha Plateau (Yavatmal-Wardha), Maharashtra',
    centerLat: 20.4,
    centerLon: 78.45,
    estimates: {
      water_distance_km: 12.0,
      water_type: 'freshwater',
      population_density: 205.0,
      major_city_distance_km: 90.0, // Nagpur ~90 km
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 18.0,
      border_distance_km: 780.0,
    },
  },
  {
    region_name: 'Rayalaseema Plateau (Anantapur), Andhra Pradesh',
    centerLat: 14.68,
    centerLon: 77.6,
    estimates: {
      water_distance_km: 18.0,
      water_type: 'freshwater',
      population_density: 215.0,
      major_city_distance_km: 180.0, // Bengaluru ~180 km
      seismic_zone: 2,
      land_cover_type: 'scrub',
      grid_infra_distance_km: 14.0,
      border_distance_km: 1250.0,
    },
  },
  {
    region_name: 'Chitradurga-Davangere Corridor, Karnataka',
    centerLat: 14.22,
    centerLon: 76.4,
    estimates: {
      water_distance_km: 16.0,
      water_type: 'freshwater',
      population_density: 195.0,
      major_city_distance_km: 185.0, // Bengaluru ~185 km
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 12.0,
      border_distance_km: 1280.0,
    },
  },
  {
    region_name: 'Telangana Plateau (Nalgonda-Mahabubnagar), Telangana',
    centerLat: 16.85,
    centerLon: 78.95,
    estimates: {
      water_distance_km: 14.0,
      water_type: 'freshwater',
      population_density: 260.0,
      major_city_distance_km: 75.0, // Hyderabad ~75 km
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 15.0,
      border_distance_km: 1050.0,
    },
  },

  // --- Central & Indo-Gangetic Plains (4) ---
  {
    region_name: 'Upper Ganga Plain (Bijnor-Muzaffarnagar), Uttar Pradesh',
    centerLat: 29.35,
    centerLon: 78.15,
    estimates: {
      water_distance_km: 4.5,
      water_type: 'freshwater',
      population_density: 820.0,
      major_city_distance_km: 55.0, // Meerut / Haridwar-Dehradun
      seismic_zone: 4,
      land_cover_type: 'agricultural',
      grid_infra_distance_km: 10.0,
      border_distance_km: 195.0,
    },
  },
  {
    region_name: 'Bundelkhand-Jhansi Plain, Uttar Pradesh',
    centerLat: 25.45,
    centerLon: 78.8,
    estimates: {
      water_distance_km: 9.0,
      water_type: 'freshwater',
      population_density: 380.0,
      major_city_distance_km: 30.0, // Jhansi ~505k
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 16.0,
      border_distance_km: 320.0,
    },
  },
  {
    region_name: 'Narmada-Chhindwara Basin, Madhya Pradesh',
    centerLat: 22.45,
    centerLon: 78.85,
    estimates: {
      water_distance_km: 8.5,
      water_type: 'freshwater',
      population_density: 145.0,
      major_city_distance_km: 115.0, // Nagpur / Jabalpur ~115-135 km
      seismic_zone: 3, // Narmada lineament Zone III
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 24.0,
      border_distance_km: 560.0,
    },
  },
  {
    region_name: 'Chhattisgarh Basin (Bilaspur-Korba), Chhattisgarh',
    centerLat: 22.25,
    centerLon: 82.45,
    estimates: {
      water_distance_km: 6.5,
      water_type: 'freshwater',
      population_density: 280.0,
      major_city_distance_km: 45.0, // Bilaspur / Korba
      seismic_zone: 2,
      land_cover_type: 'dry_deciduous_scrub_plateau',
      grid_infra_distance_km: 8.0,
      border_distance_km: 480.0,
    },
  },

  // --- Island Territory (1) ---
  {
    region_name: 'South Andaman Island (Port Blair Belt), Andaman & Nicobar',
    centerLat: 11.62,
    centerLon: 92.68,
    estimates: {
      water_distance_km: 3.5,
      water_type: 'coastal',
      population_density: 85.0,
      major_city_distance_km: 1200.0, // No 500k+ city on islands
      seismic_zone: 5, // Andaman-Nicobar Zone V
      land_cover_type: 'forest',
      grid_infra_distance_km: 45.0,
      border_distance_km: 300.0,
    },
  },
];

const ESTIMATES_BY_REGION = new Map(
  ADDITIONAL_GRID_CELLS.map((cell) => [cell.region_name, cell.estimates])
);

const FALLBACK_ESTIMATES = {
  water_distance_km: 20.0,
  water_type: null,
  population_density: 200.0,
  major_city_distance_km: 100.0,
  seismic_zone: 3,
  land_cover_type: 'scrub',
  grid_infra_distance_km: 25.0,
  border_distance_km: 300.0,
};

function getEstimatesForRegion(regionName) {
  return ESTIMATES_BY_REGION.get(regionName) || FALLBACK_ESTIMATES;
}

module.exports = {
  ADDITIONAL_GRID_CELLS,
  getEstimatesForRegion,
};
