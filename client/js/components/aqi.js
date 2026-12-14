/**
 * aqi.js — "Air Quality" dashboard widget.
 *
 * Steps:
 *  1. Ask the browser for the user's location (Geolocation API).
 *  2. Turn lat/lon into a city name (free BigDataCloud reverse-geocode).
 *  3. Ask OUR server for pollutant levels (the server holds the OpenWeather key).
 *  4. Convert each pollutant to a US-EPA AQI value and show the worst one
 *     on a circular SVG gauge.
 */
import { api } from '../core/api.js';
import { $, esc, icon, setHTML } from '../core/ui.js';

/*
 * EPA breakpoint tables: [concLow, concHigh, aqiLow, aqiHigh].
 * PM values are µg/m³ (PM2.5 uses the 2024 EPA table), CO is ppm, the gases are ppb.
 */
const BREAKPOINTS = {
  pm25: [[0, 9.0, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]],
  pm10: [[0, 54, 0, 50], [55, 154, 51, 100], [155, 254, 101, 150], [255, 354, 151, 200], [355, 424, 201, 300], [425, 604, 301, 500]],
  o3:   [[0, 54, 0, 50], [55, 70, 51, 100], [71, 85, 101, 150], [86, 105, 151, 200], [106, 200, 201, 300]],
  co:   [[0, 4.4, 0, 50], [4.5, 9.4, 51, 100], [9.5, 12.4, 101, 150], [12.5, 15.4, 151, 200], [15.5, 30.4, 201, 300], [30.5, 50.4, 301, 500]],
  so2:  [[0, 35, 0, 50], [36, 75, 51, 100], [76, 185, 101, 150], [186, 304, 151, 200], [305, 604, 201, 300], [605, 1004, 301, 500]],
  no2:  [[0, 53, 0, 50], [54, 100, 51, 100], [101, 360, 101, 150], [361, 649, 151, 200], [650, 1249, 201, 300], [1250, 2049, 301, 500]],
};

/**
 * Linear interpolation inside the matching breakpoint row:
 *   AQI = (Ihigh − Ilow) / (Chigh − Clow) × (C − Clow) + Ilow
 */
export function pollutantAQI(concentration, table) {
  if (concentration == null || Number.isNaN(concentration)) return null;
  const row = table.find(([, cHigh]) => concentration <= cHigh);
  if (!row) return 500; // above the scale
  const [cLow, cHigh, iLow, iHigh] = row;
  const c = Math.max(concentration, cLow); // values that fall in the small gap between rows
  return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
}

/** OpenWeather gives everything in µg/m³ → convert gases to ppb / ppm first. */
export function overallAQI(c) {
  const values = [
    pollutantAQI(c.pm2_5, BREAKPOINTS.pm25),
    pollutantAQI(c.pm10, BREAKPOINTS.pm10),
    pollutantAQI(c.o3 / 1.96, BREAKPOINTS.o3),      // µg/m³ → ppb
    pollutantAQI(c.co / 1145, BREAKPOINTS.co),      // µg/m³ → ppm
    pollutantAQI(c.so2 / 2.62, BREAKPOINTS.so2),    // µg/m³ → ppb
    pollutantAQI(c.no2 / 1.88, BREAKPOINTS.no2),    // µg/m³ → ppb
  ].filter((v) => v !== null);
  return values.length ? Math.max(...values) : null; // the worst pollutant decides
}

export function aqiCategory(aqi) {
  if (aqi <= 50) return { color: '#009966', label: 'Good' };
  if (aqi <= 100) return { color: '#e6b800', label: 'Moderate' };
  if (aqi <= 150) return { color: '#ff9933', label: 'Unhealthy for SG' };
  if (aqi <= 200) return { color: '#cc0033', label: 'Unhealthy' };
  if (aqi <= 300) return { color: '#660099', label: 'Very Unhealthy' };
  return { color: '#7e0023', label: 'Hazardous' };
}

/* ---------------- Rendering ---------------- */

const RADIUS = 80;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Circular gauge: the coloured arc length = AQI / 500 of the circle. */
function gaugeHTML(aqi, color) {
  return `
    <div class="aqi-gauge">
      <svg viewBox="0 0 200 200">
        <circle class="aqi-track" cx="100" cy="100" r="${RADIUS}"></circle>
        <circle class="aqi-arc" cx="100" cy="100" r="${RADIUS}" stroke="${color}"
                stroke-dasharray="${CIRCUMFERENCE}" stroke-dashoffset="${CIRCUMFERENCE}"
                data-offset="${CIRCUMFERENCE * (1 - Math.min(aqi, 500) / 500)}"></circle>
      </svg>
      <div class="aqi-center"><strong>${aqi}</strong><span>AQI</span></div>
    </div>`;
}

function shell(place, body, spinning = false) {
  return `
    <div class="card-header">
      <div class="flex items-center gap-sm" style="min-width:0">
        <span class="icon-tile sm aqi-tile">${icon('map-pin')}</span>
        <div style="min-width:0">
          <p class="eyebrow">Air Quality</p>
          <p class="bold small truncate">${esc(place)}</p>
        </div>
      </div>
      <button class="icon-btn" id="aqi-refresh" title="Refresh" ${spinning ? 'disabled' : ''}>
        ${icon('refresh-cw', spinning ? 'animate-spin' : '')}
      </button>
    </div>
    <div class="aqi-body">${body}</div>`;
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) reject(new Error('Geolocation is not supported by your browser'));
    else navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Unable to retrieve your location. Please allow location access.')), { timeout: 15000 });
  });
}

async function cityName(lat, lon) {
  try {
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
    const geo = await res.json();
    return geo.city || geo.locality || 'Your location';
  } catch {
    return 'Your location';
  }
}

async function load(box) {
  setHTML(box, shell('Locating…', '<div class="loader-block"><span class="spinner"></span><p>Locating you…</p></div>', true));
  try {
    const { coords } = await getPosition();
    const lat = coords.latitude.toFixed(4);
    const lon = coords.longitude.toFixed(4);

    const [place, air] = await Promise.all([cityName(lat, lon), api.get(`/analytics/air-quality?lat=${lat}&lon=${lon}`)]);
    const { components } = air.data;
    const aqi = overallAQI(components);
    if (aqi === null) throw new Error('No air quality data available for this location.');
    const { color, label } = aqiCategory(aqi);

    setHTML(box, shell(place, `
      ${gaugeHTML(aqi, color)}
      <span class="aqi-label" style="--aqi:${color}">${label}</span>
      <p class="tiny faint semibold">PM2.5 ${Math.round(components.pm2_5 ?? 0)} µg/m³ · PM10 ${Math.round(components.pm10 ?? 0)} µg/m³</p>`));

    // Next frame: set the real offset so the CSS transition draws the arc
    requestAnimationFrame(() => {
      const arc = $('.aqi-arc', box);
      arc.style.strokeDashoffset = arc.dataset.offset;
    });
  } catch (err) {
    setHTML(box, shell('Location unavailable', `
      ${icon('locate-off', 'faint')}
      <p class="small muted" style="max-width:220px">${esc(err.message || 'No data available')}</p>
      <button class="btn btn-soft btn-sm btn-pill" id="aqi-retry">${icon('refresh-cw')} Try again</button>`));
  }
}

/** Mount the widget into the given container element. */
export function initAQIWidget(box) {
  box.addEventListener('click', (e) => {
    if (e.target.closest('#aqi-refresh, #aqi-retry')) load(box);
  });
  load(box);
}
