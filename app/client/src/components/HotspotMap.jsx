import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatDay } from '../api.js';

// Punjab + Haryana (south-west and north-east corners).
const REGION = [[28.5, 74.0], [31.9, 77.3]];

const colourFor = (frp) => (frp == null ? '#d98e04' : frp < 5 ? '#e8b64c' : frp < 15 ? '#e07a1f' : frp < 30 ? '#c9341c' : '#7a1010');
const radiusFor = (frp) => 3 + Math.min(frp ?? 3, 50) / 10;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FRP_LEGEND = [
  { label: 'under 5 MW', colour: '#e8b64c' },
  { label: '5 to 15 MW', colour: '#e07a1f' },
  { label: '15 to 30 MW', colour: '#c9341c' },
  { label: '30 MW and above', colour: '#7a1010' },
];

export default function HotspotMap({ points, focus }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  // Create the map once; destroy it on unmount.
  useEffect(() => {
    const map = L.map(elRef.current, { preferCanvas: true, scrollWheelZoom: false }).fitBounds(REGION);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 14,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  // Redraw markers whenever the data changes.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    points.forEach((p) => {
      L.circleMarker([p.lat, p.lng], {
        radius: radiusFor(p.frp), color: colourFor(p.frp), weight: 1, fillColor: colourFor(p.frp), fillOpacity: 0.65,
      })
        .bindPopup(
          `<strong>${esc(p.district)}, ${esc(p.state)}</strong><br>${esc(formatDay(p.date))}<br>` +
          `Fire power: ${p.frp == null ? 'n/a' : `${esc(p.frp)} MW`}<br><span style="color:#55604f">${p.source === 'sample' ? 'Sample data' : 'NASA FIRMS'}</span>`,
        )
        .addTo(layer);
    });
  }, [points]);

  // Zoom to the selected district, or back to the whole region.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (focus) map.setView([focus.lat, focus.lng], 9);
    else map.fitBounds(REGION);
  }, [focus]);

  return <div ref={elRef} className="map" role="region" aria-label="Map of fire detections in Punjab and Haryana" data-points={points.length} />;
}
