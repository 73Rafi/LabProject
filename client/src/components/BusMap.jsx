import { useEffect, useRef, useState } from 'react';
import { Bus, LocateFixed, MapPin } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './BusMap.css';
import { useLang } from '../lib/i18n.jsx';

// Static artwork only. Route/driver text is always assigned with textContent.
const BUS_ICON = L.divIcon({
  className: 'bus-map-marker',
  html: '<span class="bus-map-pin"><svg xmlns="http://www.w3.org/2000/svg" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="16" rx="3"/><path d="M5 10h14M8 3v7M16 3v7M7 19v2M17 19v2M2 7v4M22 7v4"/><path d="M8 15h.01M16 15h.01"/></svg></span>',
  iconSize: [52, 60],
  iconAnchor: [26, 56],
  tooltipAnchor: [0, -58],
});

export function validBusPosition(latitude, longitude) {
  return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

/** Updates the existing marker on each GPS fix without reloading the map tiles. */
export default function BusMap({ latitude, longitude, label, recent = false, unavailable = false }) {
  const { L: text } = useLang();
  const container = useRef(null);
  const instance = useRef(null);
  const latest = useRef({ latitude, longitude });
  latest.current = { latitude, longitude };
  const followRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const [tileError, setTileError] = useState(false);
  const hasPosition = validBusPosition(latitude, longitude);

  useEffect(() => {
    if (!hasPosition || !container.current) return undefined;
    const point = [latest.current.latitude, latest.current.longitude];
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const map = L.map(container.current, { zoomControl: false, scrollWheelZoom: false, maxZoom: 19 }).setView(point, 15);
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      // Send only the app origin, including when the app uses same-origin referrers.
      referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(map);
    tiles.on('tileerror', () => setTileError(true));
    tiles.on('tileload', () => setTileError(false));
    const tooltip = document.createElement('span');
    const marker = L.marker(point, { icon: BUS_ICON, keyboard: true, riseOnHover: true }).bindTooltip(tooltip, { direction: 'top' }).addTo(map);
    instance.current = { map, marker, tooltip, reducedMotion };
    followRef.current = true;
    setFollowing(true);
    map.on('dragstart', () => { followRef.current = false; setFollowing(false); });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer?.observe(container.current);
    return () => {
      observer?.disconnect();
      tiles.off();
      map.remove();
      instance.current = null;
    };
  }, [hasPosition]);

  useEffect(() => {
    if (!hasPosition || !instance.current) return;
    const { map, marker, tooltip, reducedMotion } = instance.current;
    const point = [latitude, longitude];
    marker.setLatLng(point);
    tooltip.textContent = label || text('School bus', 'স্কুল বাস');
    // Leaflet makes the marker focusable; also give it a useful screen reader name.
    marker.getElement()?.setAttribute('aria-label', text('Bus location', 'বাসের অবস্থান'));
    if (followRef.current) map.panTo(point, { animate: !reducedMotion, duration: 0.5 });
  }, [latitude, longitude, hasPosition, label, text]);

  const centerBus = () => {
    if (!instance.current || !hasPosition) return;
    followRef.current = true;
    setFollowing(true);
    const { map, reducedMotion } = instance.current;
    map.setView([latitude, longitude], Math.max(map.getZoom(), 15), { animate: !reducedMotion });
  };

  return <div className="bus-map-frame" data-recent={recent && !unavailable ? 'true' : 'false'}>
    {hasPosition ? <>
      <div ref={container} className="bus-map-canvas" role="region" aria-label={text('Interactive bus location map', 'বাসের অবস্থানের মানচিত্র')} />
      <div className="bus-map-topbar">
        <span className="bus-map-status"><span aria-hidden="true" />{unavailable ? text('Offline · last location', 'অফলাইন · শেষ অবস্থান') : recent ? text('Live location', 'লাইভ অবস্থান') : text('Last shared location', 'শেষ শেয়ার করা অবস্থান')}</span>
        <button type="button" className="bus-map-center" onClick={centerBus} aria-pressed={following} title={text('Center on bus', 'বাসের অবস্থানে ফিরে যান')}><LocateFixed className="size-4" /><span>{following ? text('Following bus', 'বাস দেখা হচ্ছে') : text('Find bus', 'বাসে ফিরে যান')}</span></button>
      </div>
      {tileError && <div className="bus-map-tile-error" role="status"><MapPin className="size-4 shrink-0" />{text('Map tiles could not load. Check your connection or open the larger map below.', 'ম্যাপ লোড হচ্ছে না। সংযোগ দেখুন অথবা নিচের বড় ম্যাপ খুলুন।')}</div>}
    </> : <div className="bus-map-waiting">
      <span className="bus-map-waiting-icon"><Bus className="size-9" strokeWidth={1.6} /></span>
      <p className="mt-4 font-bold text-navy">{text('Waiting for bus location', 'বাসের অবস্থানের অপেক্ষায়')}</p>
      <p className="mt-1 max-w-64 text-center text-sm text-muted">{text('The bus will appear here when GPS sharing starts.', 'GPS শেয়ার চালু হলে এখানেই বাস দেখা যাবে।')}</p>
    </div>}
  </div>;
}
