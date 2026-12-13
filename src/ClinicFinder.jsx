import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { MapContainer, Marker, Popup, TileLayer, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';

const marker = new L.Icon({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -34], shadowSize: [41, 41] });
const searchCache = new Map();
let googleMapsScriptPromise;

function loadGoogleMaps(apiKey) {
  if (window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if (googleMapsScriptPromise) return googleMapsScriptPromise;
  googleMapsScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&language=en`;
    script.async = true;
    script.onload = () => window.google?.maps ? resolve(window.google.maps) : reject(new Error('Google Maps did not initialize.'));
    script.onerror = () => reject(new Error('Google Maps could not load. Check the browser API key and allowed website domains.'));
    document.head.appendChild(script);
  });
  return googleMapsScriptPromise;
}

function GoogleClinicMap({ center, centerName, places, onPick, apiKey }) {
  const containerRef = useRef(null);
  const pickRef = useRef(onPick);
  const [map, setMap] = useState(null);
  const [mapError, setMapError] = useState('');
  useEffect(() => { pickRef.current = onPick; }, [onPick]);
  useEffect(() => {
    let disposed = false;
    let clickListener;
    loadGoogleMaps(apiKey).then(maps => {
      if (disposed || !containerRef.current) return;
      const instance = new maps.Map(containerRef.current, { center: { lat: center.lat, lng: center.lon }, zoom: 13, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
      clickListener = instance.addListener('click', event => {
        if (event.latLng) pickRef.current?.({ lat: event.latLng.lat(), lon: event.latLng.lng() });
      });
      setMap(instance);
    }).catch(error => { if (!disposed) setMapError(error.message || 'Google Maps could not load.'); });
    return () => { disposed = true; clickListener?.remove(); setMap(null); };
  }, [apiKey]);
  useEffect(() => {
    if (!map || !window.google?.maps) return;
    const maps = window.google.maps;
    map.setCenter({ lat: center.lat, lng: center.lon });
    const info = new maps.InfoWindow();
    const markers = [new maps.Marker({ map, position: { lat: center.lat, lng: center.lon }, title: centerName })];
    for (const place of places) {
      const markerRef = new maps.Marker({ map, position: { lat: place.lat, lng: place.lon }, title: place.name });
      markerRef.addListener('click', () => {
        const content = document.createElement('div');
        const title = document.createElement('b'); title.textContent = place.name;
        const address = document.createElement('div'); address.textContent = place.address || '';
        content.append(title, address);
        info.setContent(content); info.open({ map, anchor: markerRef });
      });
      markers.push(markerRef);
    }
    return () => markers.forEach(markerRef => markerRef.setMap(null));
  }, [map, center, centerName, places]);
  return <div className="google-clinic-map-shell">{mapError ? <div className="google-map-error" role="status">{mapError}</div> : <div ref={containerRef} className="google-clinic-map" aria-label="Google Map showing nearby clinics"/>}</div>;
}

function MapClickHandler({ onPick }) {
  useMapEvents({ click(event) { onPick(event.latlng); } });
  return null;
}

export default function ClinicFinder({ onBook }) {
  const [query, setQuery] = useState('');
  const [center, setCenter] = useState({ lat: 20.5937, lon: 78.9629 });
  const [places, setPlaces] = useState([]);
  const [provider, setProvider] = useState('openstreetmap');
  const [centerName, setCenterName] = useState('India');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const selectedSuggestion = useRef('');

  const mapCenter = useMemo(() => center ? [center.lat, center.lon] : null, [center]);

  useEffect(() => {
    const term = query.trim();
    if (term && term === selectedSuggestion.current) { setSuggestions([]); return undefined; }
    if (term.length < 3) { setSuggestions([]); return undefined; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/places', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'suggest', query: term }), signal: controller.signal });
        const data = await response.json();
        if (response.ok) setSuggestions(data.suggestions || []);
      } catch { if (!controller.signal.aborted) setSuggestions([]); }
    }, 700);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  async function searchNearby({ searchText, coordinates, label }) {
    setBusy(true);
    setError('');
    setPlaces([]);
    try {
      const term = (searchText || '').trim();
      if (!coordinates && !term) throw new Error('Enter a city or neighborhood, or use your location.');
      const cacheKey = coordinates ? `xy:${coordinates.lat.toFixed(3)}:${coordinates.lon.toFixed(3)}:${label || ""}` : `q:${term.toLowerCase()}`;
      let data = searchCache.get(cacheKey);
      if (!data) {
        const response = await fetch('/api/places', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(coordinates ? { coordinates, label } : { query: term }), signal: AbortSignal.timeout(40000) });
        data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Nearby facility search failed. Try again shortly.');
        if (data.provider !== 'google') searchCache.set(cacheKey, data);
      }
      setCenter(data.center);
      setCenterName(data.centerName);
      setPlaces(data.places || []);
      setProvider(data.provider || 'openstreetmap');
      if (!data.places?.length) setError('No clinics or testing laboratories were listed nearby. Try a wider area.');
    } catch (searchError) {
      setError(searchError.name === 'TimeoutError' ? 'Nearby search timed out. Please try again.' : searchError.message || 'Nearby search failed.');
    } finally {
      setBusy(false);
    }
  }

  function submitSearch(event) {
    event.preventDefault();
    searchNearby({ searchText: query });
  }

  function selectMapPoint(point) {
    const coordinates = { lat: point.lat, lon: point.lon };
    setCenter(coordinates);
    setCenterName('Selected map area');
    searchNearby({ coordinates, label: 'Selected map area' });
  }

  function useMyLocation() {
    if (!navigator.geolocation) { setError('Location is not available in this browser. Search by city or neighborhood.'); return; }
    setError('');
    navigator.geolocation.getCurrentPosition(
      position => { setQuery(''); setSuggestions([]); searchNearby({ coordinates: { lat: position.coords.latitude, lon: position.coords.longitude }, label: 'Your approximate location' }); },
      () => setError('Location permission was not granted. Search by city or neighborhood instead.'),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  }

  return <div className="clinic-finder">
    <div className="portal-card map-search clinic-search-card">
      <form onSubmit={submitSearch}>
        <label className="map-autocomplete">Search by area or city<input value={query} onChange={event => { selectedSuggestion.current='';setQuery(event.target.value); }} placeholder="Neighborhood, city, or postal code" autoComplete="off" role="combobox" aria-expanded={suggestions.length>0} aria-controls="clinic-location-suggestions" onKeyDown={event=>{if(event.key==='Escape')setSuggestions([]);if(event.key==='ArrowDown'&&suggestions.length){event.preventDefault();document.getElementById('clinic-location-suggestions')?.querySelector('button')?.focus()}}}/>{suggestions.length>0&&<div id="clinic-location-suggestions" className="location-suggestions" role="listbox">{suggestions.map(item=><button key={`${item.lat}:${item.lon}`} type="button" role="option" onClick={()=>{selectedSuggestion.current=item.label;setQuery(item.label);setSuggestions([]);searchNearby({coordinates:{lat:item.lat,lon:item.lon},label:item.label})}}>{item.label}</button>)}</div>}</label>
        <button className="button-primary" type="submit" disabled={busy}>{busy ? 'Searching…' : 'Search nearby'}</button>
        <button type="button" className="button-secondary" onClick={useMyLocation} disabled={busy}>Use my location</button>
      </form>
      <p className="clinic-location-note">Search shares the area you enter, or your location after you choose location access, with the map search provider. Use a neighborhood or postal code, not a home address.</p>
    </div>
    {error && <p className="clinic-search-error" role="status">{error}</p>}
    {center && <div className="clinic-results-layout">
      <section className="clinic-results-list" aria-label="Nearby medical facilities">
        <div className="clinic-results-heading"><div><span className="section-kicker">{provider === 'google' ? 'GOOGLE PLACES RESULTS' : 'OPENSTREETMAP RESULTS'}</span><h2>Places near {centerName}</h2></div><span>{places.length} found</span></div>
        {busy ? <div className="portal-card"><p className="portal-muted">Searching nearby facilities…</p></div> : places.length ? places.map(place => <article key={place.id} className="portal-card clinic-result-card">
          <div className="clinic-result-mark"><MapPin size={17}/></div><div className="clinic-result-main"><h3>{place.name}</h3><span>{place.type}</span><small>{place.address}</small>{place.hours ? <small>Hours: {place.hours}</small> : provider !== 'google' && <small>Hours not listed</small>}{place.phone && <a href={`tel:${place.phone}`}>{place.phone}</a>}</div>
          <div className="clinic-result-actions"><b>{place.distance.toFixed(1)} km</b><a href={provider === 'google' ? place.googleMapsUri : `https://www.openstreetmap.org/directions?from=${center.lat},${center.lon}&to=${place.lat},${place.lon}`} target="_blank" rel="noreferrer">Directions</a><button type="button" onClick={() => onBook?.(place)}>Request a visit</button></div>
        </article>) : <div className="portal-card"><p className="portal-muted">No listed facilities were found in this area.</p></div>}
      </section>
      <div className="clinic-map-wrap">
        {provider === 'google' && import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY ? <GoogleClinicMap apiKey={import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY} center={center} centerName={centerName} places={places} onPick={selectMapPoint}/> : provider === 'google' ? <div className="google-map-error">Set VITE_GOOGLE_MAPS_BROWSER_KEY to display Google Places results on a Google map.</div> : <MapContainer key={`${center.lat.toFixed(5)}:${center.lon.toFixed(5)}`} center={mapCenter} zoom={13} scrollWheelZoom className="clinic-map"><MapClickHandler onPick={selectMapPoint}/><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"/><Marker position={mapCenter} icon={marker}><Popup>{centerName}</Popup></Marker>{places.map(place => <Marker key={place.id} position={[place.lat, place.lon]} icon={marker}><Popup><b>{place.name}</b><br/>{place.type}<br/>{place.distance.toFixed(1)} km away</Popup></Marker>)}</MapContainer>}
        {provider === 'google' ? <div className="clinic-map-attribution">Google Maps · Confirm facility services and hours before travelling.</div> : <div className="clinic-map-attribution"><a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Report a map issue</a> · Always confirm services and hours with the facility.</div>}
      </div>
    </div>}
    <p className="clinic-data-note">{provider === 'google' ? 'Google place details and hours can change. Confirm services and availability with the facility before travelling.' : 'OpenStreetMap listings can be incomplete or out of date. ParaSight AI does not verify clinics or appointment availability. Contact a facility before travelling.'}</p>
  </div>;
}
