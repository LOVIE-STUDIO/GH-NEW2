// EDQ-BUILD-FIXTRUEEVENTS-1210-972
// Structured place-correction primitives. The bounding boxes below are a
// deterministic sanity gate only; continent is always derived from the country
// code through src/core/continents.ts, never inferred from these boxes.
// Bounding-box source: public-domain Natural Earth extraction mirrored by
// sandstrom/country-bounding-boxes (primary-area boxes; overseas territories can
// be outside them). The blind-evidence rule remains the authority; these boxes
// only reject impossible country/coordinate combinations.

import { continentForCountryCode } from "./continents";

export type StructuredCorrectionPlace = {
  display_name: string;
  country: string;
  latitude: number;
  longitude: number;
};

export type StoredCorrectionPlaceFacts = {
  display_name?: string | null;
  country?: string | null;
  continent?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type PlaceSanityFailure =
  | "invalid_structured_place"
  | "invalid_place_coordinates"
  | "place_same_as_stored"
  | "unknown_place_country"
  | "place_country_inconsistent";

type CountryBoundingBoxEntry = [
  countryName: string,
  bounds: [minLon: number, minLat: number, maxLon: number, maxLat: number],
];

const COUNTRY_BOUNDING_BOXES: Record<string, CountryBoundingBoxEntry> = {
  "AE": ["United Arab Emirates", [51.58, 22.5, 56.4, 26.06]],
  "AF": ["Afghanistan", [60.53, 29.32, 75.16, 38.49]],
  "AL": ["Albania", [19.3, 39.62, 21.02, 42.69]],
  "AM": ["Armenia", [43.58, 38.74, 46.51, 41.25]],
  "AO": ["Angola", [11.64, -17.93, 24.08, -4.44]],
  "AQ": ["Antarctica", [-180, -90, 180, -63.27]],
  "AR": ["Argentina", [-73.42, -55.25, -53.63, -21.83]],
  "AT": ["Austria", [9.48, 46.43, 16.98, 49.04]],
  "AU": ["Australia", [113.34, -43.63, 153.57, -10.67]],
  "AZ": ["Azerbaijan", [44.79, 38.27, 50.39, 41.86]],
  "BA": ["Bosnia and Herzegovina", [15.75, 42.65, 19.6, 45.23]],
  "BD": ["Bangladesh", [88.08, 20.67, 92.67, 26.45]],
  "BE": ["Belgium", [2.51, 49.53, 6.16, 51.48]],
  "BF": ["Burkina Faso", [-5.47, 9.61, 2.18, 15.12]],
  "BG": ["Bulgaria", [22.38, 41.23, 28.56, 44.23]],
  "BI": ["Burundi", [29.02, -4.5, 30.75, -2.35]],
  "BJ": ["Benin", [0.77, 6.14, 3.8, 12.24]],
  "BN": ["Brunei", [114.2, 4.01, 115.45, 5.45]],
  "BO": ["Bolivia", [-69.59, -22.87, -57.5, -9.76]],
  "BR": ["Brazil", [-73.99, -33.77, -34.73, 5.24]],
  "BS": ["Bahamas", [-78.98, 23.71, -77, 27.04]],
  "BT": ["Bhutan", [88.81, 26.72, 92.1, 28.3]],
  "BW": ["Botswana", [19.9, -26.83, 29.43, -17.66]],
  "BY": ["Belarus", [23.2, 51.32, 32.69, 56.17]],
  "BZ": ["Belize", [-89.23, 15.89, -88.11, 18.5]],
  "CA": ["Canada", [-141, 41.68, -52.65, 73.23]],
  "CD": ["Congo (Kinshasa)", [12.18, -13.26, 31.17, 5.26]],
  "CF": ["Central African Republic", [14.46, 2.27, 27.37, 11.14]],
  "CG": ["Congo (Brazzaville)", [11.09, -5.04, 18.45, 3.73]],
  "CH": ["Switzerland", [6.02, 45.78, 10.44, 47.83]],
  "CI": ["Ivory Coast", [-8.6, 4.34, -2.56, 10.52]],
  "CL": ["Chile", [-75.64, -55.61, -66.96, -17.58]],
  "CM": ["Cameroon", [8.49, 1.73, 16.01, 12.86]],
  "CN": ["China", [73.68, 18.2, 135.03, 53.46]],
  "CO": ["Colombia", [-78.99, -4.3, -66.88, 12.44]],
  "CR": ["Costa Rica", [-85.94, 8.23, -82.55, 11.22]],
  "CU": ["Cuba", [-84.97, 19.86, -74.18, 23.19]],
  "CY": ["Cyprus", [32.26, 34.57, 34, 35.17]],
  "CZ": ["Czech Republic", [12.24, 48.56, 18.85, 51.12]],
  "DE": ["Germany", [5.99, 47.3, 15.02, 54.98]],
  "DJ": ["Djibouti", [41.66, 10.93, 43.32, 12.7]],
  "DK": ["Denmark", [8.09, 54.8, 12.69, 57.73]],
  "DO": ["Dominican Republic", [-71.95, 17.6, -68.32, 19.88]],
  "DZ": ["Algeria", [-8.68, 19.06, 12, 37.12]],
  "EC": ["Ecuador", [-80.97, -4.96, -75.23, 1.38]],
  "EE": ["Estonia", [23.34, 57.47, 28.13, 59.61]],
  "EG": ["Egypt", [24.7, 22, 36.87, 31.59]],
  "ER": ["Eritrea", [36.32, 12.46, 43.08, 18]],
  "ES": ["Spain", [-9.39, 35.95, 3.04, 43.75]],
  "ET": ["Ethiopia", [32.95, 3.42, 47.79, 14.96]],
  "FI": ["Finland", [20.65, 59.85, 31.52, 70.16]],
  "FJ": ["Fiji", [-180, -18.29, 180, -16.02]],
  "FK": ["Falkland Islands", [-61.2, -52.3, -57.75, -51.1]],
  "FR": ["France", [-5, 42.5, 9.56, 51.15]],
  "GA": ["Gabon", [8.8, -3.98, 14.43, 2.33]],
  "GB": ["United Kingdom", [-7.57, 49.96, 1.68, 58.64]],
  "GE": ["Georgia", [39.96, 41.06, 46.64, 43.55]],
  "GH": ["Ghana", [-3.24, 4.71, 1.06, 11.1]],
  "GL": ["Greenland", [-73.3, 60.04, -12.21, 83.65]],
  "GM": ["Gambia", [-16.84, 13.13, -13.84, 13.88]],
  "GN": ["Guinea", [-15.13, 7.31, -7.83, 12.59]],
  "GQ": ["Equatorial Guinea", [9.31, 1.01, 11.29, 2.28]],
  "GR": ["Greece", [20.15, 34.92, 26.6, 41.83]],
  "GT": ["Guatemala", [-92.23, 13.74, -88.23, 17.82]],
  "GW": ["Guinea Bissau", [-16.68, 11.04, -13.7, 12.63]],
  "GY": ["Guyana", [-61.41, 1.27, -56.54, 8.37]],
  "HN": ["Honduras", [-89.35, 12.98, -83.15, 16.01]],
  "HR": ["Croatia", [13.66, 42.48, 19.39, 46.5]],
  "HT": ["Haiti", [-74.46, 18.03, -71.62, 19.92]],
  "HU": ["Hungary", [16.2, 45.76, 22.71, 48.62]],
  "ID": ["Indonesia", [95.29, -10.36, 141.03, 5.48]],
  "IE": ["Ireland", [-9.98, 51.67, -6.03, 55.13]],
  "IL": ["Israel", [34.27, 29.5, 35.84, 33.28]],
  "IN": ["India", [68.18, 7.97, 97.4, 35.49]],
  "IQ": ["Iraq", [38.79, 29.1, 48.57, 37.39]],
  "IR": ["Iran", [44.11, 25.08, 63.32, 39.71]],
  "IS": ["Iceland", [-24.33, 63.5, -13.61, 66.53]],
  "IT": ["Italy", [6.75, 36.62, 18.48, 47.12]],
  "JM": ["Jamaica", [-78.34, 17.7, -76.2, 18.52]],
  "JO": ["Jordan", [34.92, 29.2, 39.2, 33.38]],
  "JP": ["Japan", [129.41, 31.03, 145.54, 45.55]],
  "KE": ["Kenya", [33.89, -4.68, 41.86, 5.51]],
  "KG": ["Kyrgyzstan", [69.46, 39.28, 80.26, 43.3]],
  "KH": ["Cambodia", [102.35, 10.49, 107.61, 14.57]],
  "KP": ["North Korea", [124.27, 37.67, 130.78, 42.99]],
  "KR": ["South Korea", [126.12, 34.39, 129.47, 38.61]],
  "KW": ["Kuwait", [46.57, 28.53, 48.42, 30.06]],
  "KZ": ["Kazakhstan", [46.47, 40.66, 87.36, 55.39]],
  "LA": ["Laos", [100.12, 13.88, 107.56, 22.46]],
  "LB": ["Lebanon", [35.13, 33.09, 36.61, 34.64]],
  "LK": ["Sri Lanka", [79.7, 5.97, 81.79, 9.82]],
  "LR": ["Liberia", [-11.44, 4.36, -7.54, 8.54]],
  "LS": ["Lesotho", [27, -30.65, 29.33, -28.65]],
  "LT": ["Lithuania", [21.06, 53.91, 26.59, 56.37]],
  "LU": ["Luxembourg", [5.67, 49.44, 6.24, 50.13]],
  "LV": ["Latvia", [21.06, 55.62, 28.18, 57.97]],
  "LY": ["Libya", [9.32, 19.58, 25.16, 33.14]],
  "MA": ["Morocco", [-17.02, 21.42, -1.12, 35.76]],
  "MD": ["Moldova", [26.62, 45.49, 30.02, 48.47]],
  "ME": ["Montenegro", [18.45, 41.88, 20.34, 43.52]],
  "MG": ["Madagascar", [43.25, -25.6, 50.48, -12.04]],
  "MK": ["Macedonia", [20.46, 40.84, 22.95, 42.32]],
  "ML": ["Mali", [-12.17, 10.1, 4.27, 24.97]],
  "MM": ["Myanmar", [92.3, 9.93, 101.18, 28.34]],
  "MN": ["Mongolia", [87.75, 41.6, 119.77, 52.05]],
  "MR": ["Mauritania", [-17.06, 14.62, -4.92, 27.4]],
  "MW": ["Malawi", [32.69, -16.8, 35.77, -9.23]],
  "MX": ["Mexico", [-117.13, 14.54, -86.81, 32.72]],
  "MY": ["Malaysia", [100.09, 0.77, 119.18, 6.93]],
  "MZ": ["Mozambique", [30.18, -26.74, 40.78, -10.32]],
  "NA": ["Namibia", [11.73, -29.05, 25.08, -16.94]],
  "NC": ["New Caledonia", [164.03, -22.4, 167.12, -20.11]],
  "NE": ["Niger", [0.3, 11.66, 15.9, 23.47]],
  "NG": ["Nigeria", [2.69, 4.24, 14.58, 13.87]],
  "NI": ["Nicaragua", [-87.67, 10.73, -83.15, 15.02]],
  "NL": ["Netherlands", [3.31, 50.8, 7.09, 53.51]],
  "NO": ["Norway", [4.99, 58.08, 31.29, 70.92]],
  "NP": ["Nepal", [80.09, 26.4, 88.17, 30.42]],
  "NZ": ["New Zealand", [166.51, -46.64, 178.52, -34.45]],
  "OM": ["Oman", [52, 16.65, 59.81, 26.4]],
  "PA": ["Panama", [-82.97, 7.22, -77.24, 9.61]],
  "PE": ["Peru", [-81.41, -18.35, -68.67, -0.06]],
  "PG": ["Papua New Guinea", [141, -10.65, 156.02, -2.5]],
  "PH": ["Philippines", [117.17, 5.58, 126.54, 18.51]],
  "PK": ["Pakistan", [60.87, 23.69, 77.84, 37.13]],
  "PL": ["Poland", [14.07, 49.03, 24.03, 54.85]],
  "PR": ["Puerto Rico", [-67.24, 17.95, -65.59, 18.52]],
  "PS": ["West Bank", [34.93, 31.35, 35.55, 32.53]],
  "PT": ["Portugal", [-9.53, 36.84, -6.39, 42.28]],
  "PY": ["Paraguay", [-62.69, -27.55, -54.29, -19.34]],
  "QA": ["Qatar", [50.74, 24.56, 51.61, 26.11]],
  "RO": ["Romania", [20.22, 43.69, 29.63, 48.22]],
  "RS": ["Serbia", [18.83, 42.25, 22.99, 46.17]],
  "RU": ["Russia", [-180, 41.15, 180, 81.25]],
  "RW": ["Rwanda", [29.02, -2.92, 30.82, -1.13]],
  "SA": ["Saudi Arabia", [34.63, 16.35, 55.67, 32.16]],
  "SB": ["Solomon Islands", [156.49, -10.83, 162.4, -6.6]],
  "SD": ["Sudan", [21.94, 8.62, 38.41, 22]],
  "SE": ["Sweden", [11.03, 55.36, 23.9, 69.11]],
  "SI": ["Slovenia", [13.7, 45.45, 16.56, 46.85]],
  "SK": ["Slovakia", [16.88, 47.76, 22.56, 49.57]],
  "SL": ["Sierra Leone", [-13.25, 6.79, -10.23, 10.05]],
  "SN": ["Senegal", [-17.63, 12.33, -11.47, 16.6]],
  "SO": ["Somalia", [40.98, -1.68, 51.13, 12.02]],
  "SR": ["Suriname", [-58.04, 1.82, -53.96, 6.03]],
  "SS": ["South Sudan", [23.89, 3.51, 35.3, 12.25]],
  "SV": ["El Salvador", [-90.1, 13.15, -87.72, 14.42]],
  "SY": ["Syria", [35.7, 32.31, 42.35, 37.23]],
  "SZ": ["Swaziland", [30.68, -27.29, 32.07, -25.66]],
  "TD": ["Chad", [13.54, 7.42, 23.89, 23.41]],
  "TF": ["French Southern Territories", [68.72, -49.78, 70.56, -48.63]],
  "TG": ["Togo", [-0.05, 5.93, 1.87, 11.02]],
  "TH": ["Thailand", [97.38, 5.69, 105.59, 20.42]],
  "TJ": ["Tajikistan", [67.44, 36.74, 74.98, 40.96]],
  "TL": ["East Timor", [124.97, -9.39, 127.34, -8.27]],
  "TM": ["Turkmenistan", [52.5, 35.27, 66.55, 42.75]],
  "TN": ["Tunisia", [7.52, 30.31, 11.49, 37.35]],
  "TR": ["Turkey", [26.04, 35.82, 44.79, 42.14]],
  "TT": ["Trinidad and Tobago", [-61.95, 10, -60.9, 10.89]],
  "TW": ["Taiwan", [120.11, 21.97, 121.95, 25.3]],
  "TZ": ["Tanzania", [29.34, -11.72, 40.32, -0.95]],
  "UA": ["Ukraine", [22.09, 44.36, 40.08, 52.34]],
  "UG": ["Uganda", [29.58, -1.44, 35.04, 4.25]],
  "US": ["United States", [-125, 25, -66.96, 49.5]],
  "UY": ["Uruguay", [-58.43, -34.95, -53.21, -30.11]],
  "UZ": ["Uzbekistan", [55.93, 37.14, 73.06, 45.59]],
  "VE": ["Venezuela", [-73.3, 0.72, -59.76, 12.16]],
  "VN": ["Vietnam", [102.17, 8.6, 109.34, 23.35]],
  "VU": ["Vanuatu", [166.63, -16.6, 167.84, -14.63]],
  "YE": ["Yemen", [42.6, 12.59, 53.11, 19]],
  "ZA": ["South Africa", [16.34, -34.82, 32.83, -22.09]],
  "ZM": ["Zambia", [21.89, -17.96, 33.49, -8.24]],
  "ZW": ["Zimbabwe", [25.26, -22.27, 32.85, -15.51]],
}

const COUNTRY_ALIASES: Record<string, string> = {
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  uk: "GB",
  britain: "GB",
  "great britain": "GB",
  usa: "US",
  "u s a": "US",
  "united states of america": "US",
  america: "US",
  "czech republic": "CZ",
  "south korea": "KR",
  "north korea": "KP",
  russia: "RU",
  vietnam: "VN",
  iran: "IR",
  syria: "SY",
  laos: "LA",
  bolivia: "BO",
  venezuela: "VE",
  moldova: "MD",
  tanzania: "TZ",
  "vatican city": "VA",
  "north macedonia": "MK",
  "cape verde": "CV",
  "ivory coast": "CI",
  "cote d ivoire": "CI",
  "east timor": "TL",
  burma: "MM",
  eswatini: "SZ",
  swaziland: "SZ",
  "the bahamas": "BS",
  bahamas: "BS",
  gambia: "GM",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function normalizeSpaces(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizePlaceKey(value: string | null | undefined): string {
  return normalizeSpaces(String(value ?? "")).toLowerCase();
}

function normalizeCountryKey(value: string): string {
  return normalizeSpaces(value.toLowerCase().replace(/[‘’'.(),-]/g, " ").replace(/\s+/g, " "));
}

function parseCoordinate(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function coordinatesInRange(latitude: number, longitude: number): boolean {
  return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export function parseStructuredCorrectionPlace(value: unknown): StructuredCorrectionPlace | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.join("|") !== ["country", "display_name", "latitude", "longitude"].join("|")) return null;
  if (typeof value.display_name !== "string" || typeof value.country !== "string") return null;
  const displayName = normalizeSpaces(value.display_name);
  const country = normalizeSpaces(value.country);
  const latitude = parseCoordinate(value.latitude);
  const longitude = parseCoordinate(value.longitude);
  if (displayName === "" || country === "" || latitude === null || longitude === null) return null;
  if (!coordinatesInRange(latitude, longitude)) return null;
  return { display_name: displayName, country, latitude, longitude };
}

export function structuredPlaceEquals(a: unknown, b: unknown): boolean {
  const pa = parseStructuredCorrectionPlace(a);
  const pb = parseStructuredCorrectionPlace(b);
  if (!pa || !pb) return false;
  return normalizePlaceKey(pa.display_name) === normalizePlaceKey(pb.display_name)
    && normalizePlaceKey(pa.country) === normalizePlaceKey(pb.country)
    && pa.latitude === pb.latitude
    && pa.longitude === pb.longitude;
}

function storedCoordinate(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function placeMatchesStored(
  place: StructuredCorrectionPlace,
  stored: StoredCorrectionPlaceFacts | null | undefined,
): boolean {
  const lat = storedCoordinate(stored?.latitude);
  const lon = storedCoordinate(stored?.longitude);
  if (lat === null || lon === null) return false;
  return normalizePlaceKey(place.display_name) === normalizePlaceKey(stored?.display_name)
    && normalizePlaceKey(place.country) === normalizePlaceKey(stored?.country)
    && place.latitude === lat
    && place.longitude === lon;
}

export function iso2ForCountryName(country: string): string | null {
  const key = normalizeCountryKey(country);
  if (key === "") return null;
  if (COUNTRY_ALIASES[key]) return COUNTRY_ALIASES[key];
  for (const [iso2, [name]] of Object.entries(COUNTRY_BOUNDING_BOXES)) {
    if (normalizeCountryKey(name) === key) return iso2;
  }
  return null;
}

export function continentForCountryName(country: string, latitude: number, longitude: number): string {
  const iso2 = iso2ForCountryName(country);
  if (!iso2) return "unknown";
  return continentForCountryCode(iso2, latitude, longitude);
}

function pointInsideBounds(latitude: number, longitude: number, bounds: [number, number, number, number]): boolean {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  return longitude >= minLon && longitude <= maxLon && latitude >= minLat && latitude <= maxLat;
}

function coordinateFieldsInvalid(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const latitude = parseCoordinate(value.latitude);
  const longitude = parseCoordinate(value.longitude);
  return latitude === null || longitude === null || !coordinatesInRange(latitude, longitude);
}

export function validateCorrectionPlace(
  value: unknown,
  stored: StoredCorrectionPlaceFacts | null | undefined,
): { ok: true; place: StructuredCorrectionPlace } | { ok: false; reason: PlaceSanityFailure } {
  const place = parseStructuredCorrectionPlace(value);
  if (!place) {
    return { ok: false, reason: coordinateFieldsInvalid(value) ? "invalid_place_coordinates" : "invalid_structured_place" };
  }
  const iso2 = iso2ForCountryName(place.country);
  const entry = iso2 ? COUNTRY_BOUNDING_BOXES[iso2] : undefined;
  if (!iso2 || !entry) return { ok: false, reason: "unknown_place_country" };
  if (!pointInsideBounds(place.latitude, place.longitude, entry[1])) {
    return { ok: false, reason: "place_country_inconsistent" };
  }
  const storedLat = storedCoordinate(stored?.latitude);
  const storedLon = storedCoordinate(stored?.longitude);
  if (storedLat !== null && storedLon !== null && place.latitude === storedLat && place.longitude === storedLon) {
    return { ok: false, reason: "place_same_as_stored" };
  }
  return { ok: true, place };
}
