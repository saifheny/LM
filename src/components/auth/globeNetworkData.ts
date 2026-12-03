export interface GlobeCityNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface GlobeNetworkArc {
  from: GlobeCityNode;
  to: GlobeCityNode;
  altitude: number;
  speed: number;
  phase: number;
}

/**
 * Verified onshore major global cities (all inside Natural Earth 1:110m landmass geometry)
 * so every transmission node and data-transfer arc begins and ends cleanly on land.
 */
export const GLOBAL_NETWORK_CITIES: Record<string, GlobeCityNode> = {
  newYork: { id: 'newYork', name: 'New York', lat: 40.71, lon: -74.01 },
  sanFrancisco: { id: 'sanFrancisco', name: 'San Francisco', lat: 37.77, lon: -122.42 },
  saoPaulo: { id: 'saoPaulo', name: 'Sao Paulo', lat: -23.55, lon: -46.63 },
  london: { id: 'london', name: 'London', lat: 51.51, lon: -0.13 },
  paris: { id: 'paris', name: 'Paris', lat: 48.86, lon: 2.35 },
  berlin: { id: 'berlin', name: 'Berlin', lat: 52.52, lon: 13.4 },
  cairo: { id: 'cairo', name: 'Cairo', lat: 30.04, lon: 31.24 },
  riyadh: { id: 'riyadh', name: 'Riyadh', lat: 24.71, lon: 46.67 },
  moscow: { id: 'moscow', name: 'Moscow', lat: 55.76, lon: 37.62 },
  nairobi: { id: 'nairobi', name: 'Nairobi', lat: -1.29, lon: 36.82 },
  johannesburg: { id: 'johannesburg', name: 'Johannesburg', lat: -26.2, lon: 28.05 },
  mumbai: { id: 'mumbai', name: 'Mumbai', lat: 19.08, lon: 72.88 },
  bangkok: { id: 'bangkok', name: 'Bangkok', lat: 13.75, lon: 100.5 },
  singapore: { id: 'singapore', name: 'Singapore', lat: 1.35, lon: 103.82 },
  beijing: { id: 'beijing', name: 'Beijing', lat: 39.9, lon: 116.4 },
  tokyo: { id: 'tokyo', name: 'Tokyo', lat: 35.68, lon: 139.69 },
  sydney: { id: 'sydney', name: 'Sydney', lat: -33.87, lon: 151.21 },
};

const C = GLOBAL_NETWORK_CITIES;

/**
 * Connected intercontinental data-transfer backbone connecting neighboring and transoceanic hubs.
 */
export const GLOBAL_NETWORK_ARCS: GlobeNetworkArc[] = [
  { from: C.sanFrancisco, to: C.newYork, altitude: 1.15, speed: 0.28, phase: 0.05 },
  { from: C.newYork, to: C.london, altitude: 1.21, speed: 0.24, phase: 0.19 },
  { from: C.newYork, to: C.saoPaulo, altitude: 1.24, speed: 0.21, phase: 0.42 },
  { from: C.london, to: C.paris, altitude: 1.07, speed: 0.34, phase: 0.11 },
  { from: C.paris, to: C.berlin, altitude: 1.08, speed: 0.32, phase: 0.54 },
  { from: C.berlin, to: C.moscow, altitude: 1.12, speed: 0.27, phase: 0.28 },
  { from: C.london, to: C.cairo, altitude: 1.17, speed: 0.25, phase: 0.67 },
  { from: C.cairo, to: C.riyadh, altitude: 1.1, speed: 0.31, phase: 0.14 },
  { from: C.cairo, to: C.nairobi, altitude: 1.16, speed: 0.26, phase: 0.48 },
  { from: C.nairobi, to: C.johannesburg, altitude: 1.14, speed: 0.27, phase: 0.79 },
  { from: C.riyadh, to: C.mumbai, altitude: 1.14, speed: 0.28, phase: 0.36 },
  { from: C.moscow, to: C.beijing, altitude: 1.21, speed: 0.22, phase: 0.61 },
  { from: C.mumbai, to: C.bangkok, altitude: 1.14, speed: 0.27, phase: 0.23 },
  { from: C.bangkok, to: C.singapore, altitude: 1.09, speed: 0.31, phase: 0.73 },
  { from: C.beijing, to: C.tokyo, altitude: 1.11, speed: 0.3, phase: 0.16 },
  { from: C.singapore, to: C.sydney, altitude: 1.22, speed: 0.22, phase: 0.52 },
];
