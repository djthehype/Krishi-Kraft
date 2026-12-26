// District centres for the paddy belt of Punjab and Haryana (approximate district headquarters).
// Used to (a) name the district a satellite detection falls in and (b) offer a location picker.
// "Nearest district centre" is an approximation, not an administrative-boundary lookup.

export const DISTRICTS = [
  // Punjab
  ['Punjab', 'Amritsar', 31.634, 74.872], ['Punjab', 'Tarn Taran', 31.451, 74.928],
  ['Punjab', 'Gurdaspur', 32.041, 75.405], ['Punjab', 'Pathankot', 32.274, 75.652],
  ['Punjab', 'Hoshiarpur', 31.532, 75.917], ['Punjab', 'Jalandhar', 31.326, 75.576],
  ['Punjab', 'Kapurthala', 31.38, 75.381], ['Punjab', 'Shahid Bhagat Singh Nagar', 31.125, 76.116],
  ['Punjab', 'Ludhiana', 30.901, 75.857], ['Punjab', 'Fatehgarh Sahib', 30.644, 76.394],
  ['Punjab', 'Patiala', 30.34, 76.387], ['Punjab', 'Sangrur', 30.245, 75.842],
  ['Punjab', 'Barnala', 30.381, 75.549], ['Punjab', 'Bathinda', 30.211, 74.945],
  ['Punjab', 'Mansa', 29.988, 75.402], ['Punjab', 'Moga', 30.816, 75.171],
  ['Punjab', 'Ferozepur', 30.925, 74.614], ['Punjab', 'Fazilka', 30.403, 74.028],
  ['Punjab', 'Faridkot', 30.676, 74.757], ['Punjab', 'Sri Muktsar Sahib', 30.474, 74.516],
  ['Punjab', 'Rupnagar', 30.966, 76.533], ['Punjab', 'SAS Nagar', 30.705, 76.717],
  // Haryana
  ['Haryana', 'Ambala', 30.378, 76.776], ['Haryana', 'Panchkula', 30.695, 76.86],
  ['Haryana', 'Yamunanagar', 30.13, 77.289], ['Haryana', 'Kurukshetra', 29.969, 76.878],
  ['Haryana', 'Karnal', 29.686, 76.989], ['Haryana', 'Kaithal', 29.801, 76.399],
  ['Haryana', 'Panipat', 29.391, 76.968], ['Haryana', 'Jind', 29.316, 76.314],
  ['Haryana', 'Fatehabad', 29.515, 75.455], ['Haryana', 'Sirsa', 29.534, 75.029],
  ['Haryana', 'Hisar', 29.149, 75.722], ['Haryana', 'Sonipat', 28.995, 77.019],
  ['Haryana', 'Rohtak', 28.895, 76.606], ['Haryana', 'Bhiwani', 28.793, 76.139],
].map(([state, name, lat, lng]) => ({ state, name, lat, lng }));

/** Bounding box (west, south, east, north) covering Punjab and Haryana, for the FIRMS area query. */
export const REGION_BBOX = { west: 73.8, south: 27.6, east: 77.7, north: 32.6 };

/** Detections farther than this from every district centre are treated as outside the region. */
export const MAX_DISTRICT_DISTANCE_KM = 40;

export function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** The closest district centre, or null when the point is farther than MAX_DISTRICT_DISTANCE_KM from all. */
export function nearestDistrict(lat, lng) {
  let best = null;
  for (const d of DISTRICTS) {
    const km = distanceKm(lat, lng, d.lat, d.lng);
    if (!best || km < best.km) best = { ...d, km };
  }
  return best && best.km <= MAX_DISTRICT_DISTANCE_KM ? best : null;
}

export const findDistrict = (name) =>
  DISTRICTS.find((d) => d.name.toLowerCase() === String(name).toLowerCase()) ?? null;
