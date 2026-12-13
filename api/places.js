const placeCache = new Map();

async function geocode(query, limit) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ format: 'jsonv2', limit: String(limit), q: query, 'accept-language': 'en' }).toString();
  if (/^\d+$/.test(query.trim())) url.searchParams.set('countrycodes', 'in');
  const response = await fetch(url, { headers: { 'User-Agent': 'ParaSightAI/0.2 (https://doomsdayhackathon.vercel.app)', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Area lookup is temporarily unavailable.');
  return response.json();
}

function distanceKm(aLat, aLon, bLat, bLon) {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(bLat - aLat), dLon = rad(bLon - aLon);
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

async function directPlacesFallback(body) {
  if (body?.action === 'suggest') {
    const query = String(body.query || '').trim();
    if (query.length < 3) return { suggestions: [] };
    const results = await geocode(query, 5);
    return { suggestions: results.map(item => ({ label: item.display_name || query, lat: Number(item.lat), lon: Number(item.lon) })) };
  }

  let lat, lon, centerName;
  if (body?.coordinates && Number.isFinite(Number(body.coordinates.lat)) && Number.isFinite(Number(body.coordinates.lon))) {
    lat = Number(body.coordinates.lat);
    lon = Number(body.coordinates.lon);
    centerName = String(body.label || 'Your approximate location').slice(0, 180);
  } else {
    const query = String(body?.query || '').trim();
    if (!query) throw new Error('Enter an area or use your location.');
    const [match] = await geocode(query, 1);
    if (!match) throw new Error('No matching area found. Try a nearby town or district.');
    lat = Number(match.lat);
    lon = Number(match.lon);
    centerName = String(match.display_name || query).split(',').slice(0, 3).join(', ');
  }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('That location is not valid.');

  const cacheKey = `${lat.toFixed(3)}:${lon.toFixed(3)}`;
  const cached = placeCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return { ...cached.data, centerName };

  const url = new URL('https://photon.komoot.io/api/');
  const params = new URLSearchParams({ q: 'clinic', lat: String(lat), lon: String(lon), zoom: '15', limit: '50', lang: 'en', location_bias_scale: '0.2' });
  for (const tag of ['amenity:clinic', 'amenity:hospital', 'amenity:doctors', 'healthcare:clinic', 'healthcare:hospital', 'healthcare:doctor', 'healthcare:laboratory', 'healthcare:diagnostic_centre']) params.append('osm_tag', tag);
  url.search = params.toString();
  const response = await fetch(url, { headers: { 'User-Agent': 'ParaSightAI/0.2 (https://doomsdayhackathon.vercel.app)', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Nearby clinic search is unavailable. Please try again shortly.');
  const features = (await response.json()).features || [];
  const supported = new Set(['clinic', 'hospital', 'doctor', 'doctors', 'laboratory', 'diagnostic_centre']);
  const seen = new Set();
  const places = [];
  for (const feature of features) {
    const props = feature.properties || {};
    const coords = feature.geometry?.coordinates || [];
    if (coords.length < 2 || !props.name) continue;
    const category = String(props.osm_value || props.type || 'medical facility').replaceAll('_', ' ');
    if (!supported.has(category.replaceAll(' ', '_').toLowerCase())) continue;
    const placeLon = Number(coords[0]), placeLat = Number(coords[1]);
    const distance = distanceKm(lat, lon, placeLat, placeLon);
    if (!Number.isFinite(distance) || distance > 7) continue;
    const name = String(props.name).trim();
    if (supported.has(name.toLowerCase()) || ['healthcare', 'medical centre', 'medical center'].includes(name.toLowerCase())) continue;
    const id = `${props.osm_type || 'osm'}:${props.osm_id || name.toLowerCase()}:${placeLat.toFixed(5)}:${placeLon.toFixed(5)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const address = [props.housenumber, props.street, props.district, props.city, props.state, props.postcode, props.country].filter(Boolean).join(', ');
    places.push({ id, name, type: category, address: address || 'Address not listed in OpenStreetMap', lat: placeLat, lon: placeLon, phone: props.phone || '', hours: props.opening_hours || '', distance: Math.round(distance * 100) / 100 });
  }
  places.sort((a, b) => a.distance - b.distance);
  const data = { center: { lat, lon }, centerName, places, provider: 'openstreetmap' };
  placeCache.set(cacheKey, { data, expires: Date.now() + 60 * 60 * 1000 });
  return data;
}

async function googleNearbySearch(body, apiKey) {
  let lat, lon, centerName;
  if (body?.coordinates && Number.isFinite(Number(body.coordinates.lat)) && Number.isFinite(Number(body.coordinates.lon))) {
    lat = Number(body.coordinates.lat);
    lon = Number(body.coordinates.lon);
    centerName = String(body.label || 'Your approximate location').slice(0, 180);
  } else {
    const query = String(body?.query || '').trim();
    if (!query) throw new Error('Enter an area or use your location.');
    const [match] = await geocode(query, 1);
    if (!match) throw new Error('No matching area found. Try a nearby town or district.');
    lat = Number(match.lat);
    lon = Number(match.lon);
    centerName = String(match.display_name || query).split(',').slice(0, 3).join(', ');
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('That location is not valid.');

  const response = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.formattedAddress,places.primaryType',
    },
    body: JSON.stringify({
      includedTypes: ['medical_clinic', 'hospital', 'doctor', 'medical_lab', 'medical_center'],
      maxResultCount: 20,
      rankPreference: 'DISTANCE',
      languageCode: 'en',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lon }, radius: 7000 } },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error?.message || 'Google Places search failed. Check API setup and billing.');

  const places = (result.places || []).flatMap(place => {
    const latitude = Number(place.location?.latitude), longitude = Number(place.location?.longitude);
    if (!place.id || !place.displayName?.text || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    const distance = distanceKm(lat, lon, latitude, longitude);
    return [{
      id: place.id,
      name: place.displayName.text,
      type: String(place.primaryType || 'medical facility').replaceAll('_', ' '),
      address: place.formattedAddress || 'Address not listed',
      lat: latitude,
      lon: longitude,
      phone: '',
      hours: '',
      distance: Math.round(distance * 100) / 100,
      googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.displayName.text)}&query_place_id=${encodeURIComponent(place.id)}`,
    }];
  }).sort((a, b) => a.distance - b.distance);
  return { center: { lat, lon }, centerName, places, provider: 'google' };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const modelUrl = process.env.MODEL_API_URL?.replace(/\/$/, '');
  const modelKey = process.env.MODEL_API_KEY;
  try {
    const route = req.body?.action === 'suggest' ? 'suggest' : 'search';
    const placesKey = process.env.GOOGLE_PLACES_API_KEY;
    const browserMapKey = process.env.VITE_GOOGLE_MAPS_BROWSER_KEY;
    if (route === 'search' && placesKey && browserMapKey) {
      return res.status(200).json(await googleNearbySearch(req.body, placesKey));
    }
    if (!modelUrl || !modelKey) return res.status(200).json(await directPlacesFallback(req.body));
    let response;
    try {
      response = await fetch(`${modelUrl}/places/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': modelKey },
        body: JSON.stringify({ ...req.body, action: undefined }),
        signal: AbortSignal.timeout(35000),
      });
    } catch {
      return res.status(200).json(await directPlacesFallback(req.body));
    }
    const data = await response.json().catch(() => ({}));
    if (response.status >= 500) {
      try { return res.status(200).json(await directPlacesFallback(req.body)); }
      catch (fallbackError) { return res.status(502).json({ error: fallbackError.message || 'Nearby clinic search is unavailable. Please try again shortly.' }); }
    }
    return res.status(response.status).json({ ...data, provider: data.provider || 'openstreetmap' });
  } catch (error) {
    return res.status(502).json({ error: error.message || 'OpenStreetMap search is unavailable. Please try again.' });
  }
}
