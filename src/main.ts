/**
 * MobilityLeaflet: the trips of a file (public/data/trips.hexwkb, written by
 * tools/prepare_trips.mjs) or, with ?cid=<collection>, the moving features of a
 * MobilityAPI collection, drawn over OpenStreetMap with Leaflet. MEOS.js holds
 * every trip as a temporal point and computes its position at the clock; the
 * page moves the clock and draws what MEOS answers.
 */

import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { initMeos, type TGeomPoint } from 'meos.js';
import { positionAt, tgeompointsFromCollection, tgeompointsFromHexWKB } from 'meos.js/viewer';

/* MEOS.js counts a timestamp in microseconds from the start of 2000 UTC */
const EPOCH_MS = Date.UTC(2000, 0, 1);
const toMs = (us: bigint) => EPOCH_MS + Number(us) / 1000;

const statusEl = document.getElementById('status')!;
const clockEl = document.getElementById('clock')!;
const scrub = document.getElementById('scrub') as HTMLInputElement;
const playBtn = document.getElementById('play')!;
const speedSlider = document.getElementById('speed') as HTMLInputElement;

async function loadTrips(): Promise<TGeomPoint[]> {
	const cid = new URLSearchParams(location.search).get('cid');
	if (cid)
		return tgeompointsFromCollection('', cid);
	const url = `${import.meta.env.BASE_URL}data/trips.hexwkb`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${url}: HTTP ${res.status}; run "npm run data" first`);
	return tgeompointsFromHexWKB(await res.text());
}

async function main() {
	statusEl.textContent = 'loading MEOS…';
	await initMeos();
	statusEl.textContent = 'reading trips…';
	const trips = await loadTrips();
	const spans = trips.map(t => [t.startTimestamptz(), t.endTimestamptz()] as const);
	const start = spans.reduce((m, s) => (s[0] < m ? s[0] : m), spans[0][0]);
	const end = spans.reduce((m, s) => (s[1] > m ? s[1] : m), spans[0][1]);
	const length = end - start;
	statusEl.textContent = `${trips.length} trips`;

	const map = L.map('map', { preferCanvas: true });
	L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
		maxZoom: 19,
		attribution: '&copy; OpenStreetMap contributors',
	}).addTo(map);
	/* Leaflet orders a position as latitude, then longitude */
	const firsts = trips.map((t, i) => positionAt(t, spans[i][0]))
		.filter((c): c is [number, number] => c !== null)
		.map(([x, y]) => L.latLng(y, x));
	if (firsts.length)
		map.fitBounds(L.latLngBounds(firsts), { padding: [40, 40] });
	else
		map.setView([0, 0], 2);

	/* One marker per trip, shown while the clock is inside the trip's time */
	const markers = trips.map(() => L.circleMarker([0, 0], {
		radius: 4, weight: 1, color: 'white', fillColor: 'rgb(23, 120, 190)', fillOpacity: 0.9,
	}));

	let clock = start;
	let playing = true;
	let last = performance.now();
	playBtn.addEventListener('click', () => {
		playing = !playing;
		playBtn.textContent = playing ? 'pause' : 'play';
	});
	scrub.addEventListener('input', () => {
		clock = start + (length * BigInt(scrub.value)) / 1000n;
	});

	const frame = (now: number) => {
		if (playing) {
			clock += BigInt(Math.round((now - last) * 1000 * Number(speedSlider.value)));
			if (clock > end) clock = start;
		}
		last = now;
		scrub.value = String(length > 0n ? ((clock - start) * 1000n) / length : 0n);
		clockEl.textContent = new Date(toMs(clock)).toISOString()
			.replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
		trips.forEach((trip, i) => {
			const c = clock >= spans[i][0] && clock <= spans[i][1]
				? positionAt(trip, clock) : null;
			if (c) {
				markers[i].setLatLng([c[1], c[0]]);
				if (!map.hasLayer(markers[i])) markers[i].addTo(map);
			} else if (map.hasLayer(markers[i]))
				markers[i].remove();
		});
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
}

main().catch(err => {
	statusEl.textContent = String(err);
	console.error(err);
});
