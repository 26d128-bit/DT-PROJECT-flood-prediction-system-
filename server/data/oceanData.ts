export interface OceanMonitoringPoint {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  linkedStationIds: string[]; // Nearby coastal, hilly, or remote stations affected by disturbances here
}

export const OCEAN_MONITORING_POINTS: OceanMonitoringPoint[] = [
  {
    id: 'oc-bob-south',
    name: 'Bay of Bengal (South)',
    basin: 'North Indian Ocean',
    lat: 11.2,
    lon: 84.5,
    linkedStationIds: ['coast-chennai', 'coast-nagapattinam', 'hilly-nilgiris', 'remote-kolli', 'remote-masinagudi'],
  },
  {
    id: 'oc-bob-north',
    name: 'Bay of Bengal (North)',
    basin: 'North Indian Ocean',
    lat: 18.8,
    lon: 89.2,
    linkedStationIds: ['coast-sundarbans', 'hilly-meghalaya'],
  },
  {
    id: 'oc-arabian-se',
    name: 'Arabian Sea (Southeast)',
    basin: 'North Indian Ocean',
    lat: 10.5,
    lon: 72.2,
    linkedStationIds: ['coast-kochi', 'hilly-wayanad', 'remote-attappadi'],
  },
  {
    id: 'oc-arabian-nw',
    name: 'Arabian Sea (Central)',
    basin: 'North Indian Ocean',
    lat: 17.5,
    lon: 65.5,
    linkedStationIds: ['coast-kochi', 'hilly-nilgiris'],
  },
  {
    id: 'oc-swio',
    name: 'SW Indian Ocean (Mascarene)',
    basin: 'South Indian Ocean',
    lat: -18.5,
    lon: 60.5,
    linkedStationIds: [],
  },
  {
    id: 'oc-seio',
    name: 'SE Indian Ocean',
    basin: 'South Indian Ocean',
    lat: -14.0,
    lon: 105.0,
    linkedStationIds: [],
  },
  {
    id: 'oc-wpac-phil',
    name: 'Philippine Sea',
    basin: 'Western Pacific',
    lat: 17.5,
    lon: 132.5,
    linkedStationIds: ['coast-tokyo'],
  },
  {
    id: 'oc-wpac-japan',
    name: 'Kuroshio / South of Japan',
    basin: 'Western Pacific',
    lat: 30.5,
    lon: 138.0,
    linkedStationIds: ['coast-tokyo'],
  },
  {
    id: 'oc-scs',
    name: 'South China Sea',
    basin: 'Western Pacific',
    lat: 15.0,
    lon: 114.5,
    linkedStationIds: [],
  },
  {
    id: 'oc-spac-fiji',
    name: 'South Pacific (Fiji / Samoa)',
    basin: 'South Pacific',
    lat: -15.5,
    lon: -175.0,
    linkedStationIds: [],
  },
  {
    id: 'oc-cpac',
    name: 'Central Pacific',
    basin: 'Central Pacific',
    lat: 15.5,
    lon: -152.0,
    linkedStationIds: [],
  },
  {
    id: 'oc-epac',
    name: 'Eastern Pacific (Mexico)',
    basin: 'Eastern Pacific',
    lat: 15.0,
    lon: -108.0,
    linkedStationIds: [],
  },
  {
    id: 'oc-gom',
    name: 'Gulf of Mexico',
    basin: 'North Atlantic',
    lat: 25.0,
    lon: -89.5,
    linkedStationIds: ['coast-miami'],
  },
  {
    id: 'oc-carib',
    name: 'Caribbean Sea',
    basin: 'North Atlantic',
    lat: 16.5,
    lon: -73.0,
    linkedStationIds: ['coast-miami'],
  },
  {
    id: 'oc-natl-mdr',
    name: 'Atlantic Main Dev Region',
    basin: 'North Atlantic',
    lat: 16.0,
    lon: -42.0,
    linkedStationIds: ['coast-miami'],
  },
  {
    id: 'oc-natl-north',
    name: 'North Atlantic Storm Track',
    basin: 'North Atlantic',
    lat: 47.0,
    lon: -32.0,
    linkedStationIds: [],
  },
  {
    id: 'oc-med',
    name: 'Eastern Mediterranean',
    basin: 'Mediterranean',
    lat: 35.0,
    lon: 24.0,
    linkedStationIds: ['hilly-alps'],
  },
  {
    id: 'oc-satl',
    name: 'South Atlantic',
    basin: 'South Atlantic',
    lat: -22.0,
    lon: -28.0,
    linkedStationIds: [],
  },
];

export interface DatasetAttribution {
  id: string;
  name: string;
  role: string;
  accessType: 'live-keyless' | 'free-registration' | 'official-portal';
  licence: string;
  url: string;
  statusNote: string;
}

export const OCEAN_DATA_SOURCES: DatasetAttribution[] = [
  {
    id: 'open-meteo-marine',
    name: 'Open-Meteo Marine & Weather API',
    role: 'Live sea surface temperature, currents, waves, sea level MSL, pressure, winds, precipitation & moisture transport',
    accessType: 'live-keyless',
    licence: 'CC BY 4.0 (free non-commercial API, no key)',
    url: 'https://open-meteo.com/en/docs/marine-weather-api',
    statusNote: 'Connected live',
  },
  {
    id: 'open-meteo-flood',
    name: 'Open-Meteo Flood API (GloFAS)',
    role: 'River discharge & 4-day catchment flood forecast for hilly and remote regions',
    accessType: 'live-keyless',
    licence: 'CC BY 4.0 / Copernicus GloFAS open data',
    url: 'https://open-meteo.com/en/docs/flood-api',
    statusNote: 'Connected live',
  },
  {
    id: 'gdacs-tc',
    name: 'GDACS Tropical Cyclone Feed (UN/EU)',
    role: 'Real global cyclone positions, alert levels, wind polygons & forecast uncertainty cones',
    accessType: 'live-keyless',
    licence: 'Public humanitarian open feed (UN/EC JRC)',
    url: 'https://www.gdacs.org/',
    statusNote: 'Connected live',
  },
  {
    id: 'noaa-nhc',
    name: 'NOAA National Hurricane Center',
    role: 'Active tropical cyclone advisories (Atlantic & Eastern Pacific)',
    accessType: 'live-keyless',
    licence: 'Public domain (US NOAA)',
    url: 'https://www.nhc.noaa.gov/',
    statusNote: 'Connected live',
  },
  {
    id: 'nasa-gpm',
    name: 'NASA GPM IMERG / GIBS',
    role: 'Satellite precipitation tile overlays & historical rain validation',
    accessType: 'live-keyless',
    licence: 'NASA Open Data (Earthdata free registration for raw HDF5/NetCDF)',
    url: 'https://gpm.nasa.gov/data/imerg',
    statusNote: 'GIBS WMTS overlay available',
  },
  {
    id: 'noaa-ibtracs',
    name: 'NOAA IBTrACS',
    role: 'Historical global tropical cyclone best-track archive',
    accessType: 'official-portal',
    licence: 'Public domain (NOAA NCEI)',
    url: 'https://www.ncei.noaa.gov/products/international-best-track-archive',
    statusNote: 'Reference portal linked',
  },
  {
    id: 'ecmwf-wmo',
    name: 'ECMWF WMO Core Open Data',
    role: 'Global atmospheric forecasts & ensemble cyclone trajectory reference',
    accessType: 'official-portal',
    licence: 'CC BY 4.0 (open WMO Core subset)',
    url: 'https://www.ecmwf.int/en/forecasts/datasets/open-data',
    statusNote: 'Reference portal linked',
  },
  {
    id: 'copernicus-marine',
    name: 'Copernicus Marine Service (CMEMS)',
    role: 'High-resolution ocean temperature, currents & sea-level anomaly archive',
    accessType: 'free-registration',
    licence: 'Open & free with Copernicus account registration',
    url: 'https://marine.copernicus.eu/',
    statusNote: 'Optional free registration',
  },
  {
    id: 'imd-incois',
    name: 'IMD & INCOIS (Official Warnings)',
    role: 'Authoritative Indian cyclone, storm surge & coastal flood warnings',
    accessType: 'official-portal',
    licence: 'Official government meteorological service',
    url: 'https://mausam.imd.gov.in/',
    statusNote: 'Authoritative warning source',
  },
];

export function detectOceanBasin(lat: number, lon: number): string {
  if (lat >= 0 && lon >= 45 && lon <= 100) return 'North Indian Ocean';
  if (lat < 0 && lon >= 20 && lon <= 125) return 'South Indian Ocean';
  if (lat >= 0 && lon > 100 && lon <= 180) return 'Western Pacific';
  if (lat < 0 && (lon > 125 || lon < -120)) return 'South Pacific';
  if (lat >= 0 && lon > -180 && lon <= -140) return 'Central Pacific';
  if (lat >= 0 && lon > -140 && lon < -80 && lat < 25) return 'Eastern Pacific';
  if (lat >= 30 && lon >= -6 && lon <= 38) return 'Mediterranean';
  if (lat >= 0 && lon >= -100 && lon <= 0) return 'North Atlantic';
  if (lat < 0 && lon >= -70 && lon < 20) return 'South Atlantic';
  return 'Global Ocean';
}
