import { useMemo, useState } from 'react';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';

const marker = new L.Icon({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -34], shadowSize: [41, 41] });
const searchCache = new Map();

export default function ClinicFinder({ onBook }) {
  const [query, setQuery] = useState('');
  const [center, setCenter] = useState(null);
  const [places, setPlaces] = useState([]);
  const [centerName, setCenterName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mapCenter = useMemo(() => center ? [center.lat, center.lon] : null, [center]);

  async function searchNearby({ searchText, coordinates }) {
    setBusy(true);
    setError('');
    setPlaces([]);
    try {
      const term = (searchText || '').trim();
      if (!coordinates && !term) throw new Error('Enter a city or neighborhood, or use your location.');
      const cacheKey = coordinates ? `xy:${coordinates.lat.toFixed(3)}:${coordinates.lon.toFixed(3)}` : `q:${term.toLowerCase()}`;
      let data = searchCache.get(cacheKey);
      if (!data) {
        const response = await fetch('/api/places', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(coordinates ? { coordinates } : { query: term }), signal: AbortSignal.timeout(40000) });
        data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Nearby facility search failed. Try again shortly.');
        searchCache.set(cacheKey, data);
      }
      setCenter(data.center);
      setCenterName(data.centerName);
      setPlaces(data.places || []);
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

  function useMyLocation() {
    if (!navigator.geolocation) { setError('Location is not available in this browser. Search by city or neighborhood.'); return; }
    setError('');
    navigator.geolocation.getCurrentPosition(
      position => searchNearby({ coordinates: { lat: position.coords.latitude, lon: position.coords.longitude } }),
      () => setError('Location permission was not granted. Search by city or neighborhood instead.'),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  }

  return <div className="clinic-finder">
    <div className="portal-card map-search clinic-search-card">
      <form onSubmit={submitSearch}>
        <label>Search by area or city<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Neighborhood, city, or postal code" autoComplete="off"/></label>
        <button className="button-primary" type="submit" disabled={busy}>{busy ? 'Searching…' : 'Search nearby'}</button>
        <button type="button" className="button-secondary" onClick={useMyLocation} disabled={busy}>Use my location</button>
      </form>
      <p className="clinic-location-note">Location search sends the area you enter, or your coordinates after you choose location access, to OpenStreetMap services. Search only for an area, not a home address.</p>
    </div>
    {error && <p className="clinic-search-error" role="status">{error}</p>}
    {center && <div className="clinic-results-layout">
      <section className="clinic-results-list" aria-label="Nearby medical facilities">
        <div className="clinic-results-heading"><div><span className="section-kicker">OPENSTREETMAP RESULTS</span><h2>Places near {centerName}</h2></div><span>{places.length} found</span></div>
        {busy ? <div className="portal-card"><p className="portal-muted">Searching nearby facilities…</p></div> : places.length ? places.map(place => <article key={place.id} className="portal-card clinic-result-card">
          <div className="clinic-result-mark"><MapPin size={17}/></div><div className="clinic-result-main"><h3>{place.name}</h3><span>{place.type}</span><small>{place.address}</small><small>{place.hours ? `Hours: ${place.hours}` : 'Hours not listed'}</small>{place.phone && <a href={`tel:${place.phone}`}>{place.phone}</a>}</div>
          <div className="clinic-result-actions"><b>{place.distance.toFixed(1)} km</b><a href={`https://www.openstreetmap.org/directions?from=${center.lat},${center.lon}&to=${place.lat},${place.lon}`} target="_blank" rel="noreferrer">Directions</a><button type="button" onClick={() => onBook?.(place)}>Request a visit</button></div>
        </article>) : <div className="portal-card"><p className="portal-muted">No listed facilities were found in this area.</p></div>}
      </section>
      <div className="clinic-map-wrap">
        <MapContainer key={`${center.lat.toFixed(5)}:${center.lon.toFixed(5)}`} center={mapCenter} zoom={13} scrollWheelZoom className="clinic-map">
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"/>
          <Marker position={mapCenter} icon={marker}><Popup>{centerName}</Popup></Marker>
          {places.map(place => <Marker key={place.id} position={[place.lat, place.lon]} icon={marker}><Popup><b>{place.name}</b><br/>{place.type}<br/>{place.distance.toFixed(1)} km away</Popup></Marker>)}
        </MapContainer>
        <div className="clinic-map-attribution"><a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Report a map issue</a> · Always confirm services and hours with the facility.</div>
      </div>
    </div>}
    <p className="clinic-data-note">OpenStreetMap listings can be incomplete or out of date. ParaSight AI does not verify clinics or appointment availability. Contact a facility before travelling.</p>
  </div>;
}
