import { Impit } from 'impit';

const GEOCODE_TIMEOUT_MS = 15000;
const GERMANY_BOUNDS = {
    minLatitude: 47.2,
    maxLatitude: 55.1,
    minLongitude: 5.8,
    maxLongitude: 15.1,
};

const GEOCODE_HEADERS = {
    Accept: 'application/json',
    'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
    'User-Agent': 'MobileDeVehicleScraper/2.0 (Apify Actor; https://apify.com/shahidirfan)',
};

const toFiniteNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

export const isValidCoordinate = ({ latitude, longitude }) =>
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

const isInsideGermany = ({ latitude, longitude }) =>
    latitude >= GERMANY_BOUNDS.minLatitude &&
    latitude <= GERMANY_BOUNDS.maxLatitude &&
    longitude >= GERMANY_BOUNDS.minLongitude &&
    longitude <= GERMANY_BOUNDS.maxLongitude;

const buildLabel = (parts) => {
    const unique = [...new Set(parts.map((part) => String(part || '').trim()).filter(Boolean))];
    return unique.length ? unique.join(', ') : undefined;
};

const parseNominatim = (data) => {
    if (!Array.isArray(data) || !data.length) return undefined;
    const first = data[0];
    const latitude = toFiniteNumber(first?.lat);
    const longitude = toFiniteNumber(first?.lon);
    if (latitude === undefined || longitude === undefined) return undefined;
    if (first?.address?.country_code && String(first.address.country_code).toUpperCase() !== 'DE') {
        return undefined;
    }
    const address = first?.address || {};
    const label = buildLabel([
        address.postcode,
        address.city || address.town || address.village || address.municipality,
        address.state,
    ]);
    return { latitude, longitude, label: label || first.display_name?.split(',').slice(0, 3).join(', ') };
};

const parsePhoton = (data) => {
    if (!Array.isArray(data?.features) || !data.features.length) return undefined;
    const feature = data.features[0];
    const coordinates = feature?.geometry?.coordinates;
    const longitude = toFiniteNumber(coordinates?.[0]);
    const latitude = toFiniteNumber(coordinates?.[1]);
    if (latitude === undefined || longitude === undefined) return undefined;
    const properties = feature?.properties || {};
    if (properties.countrycode && String(properties.countrycode).toUpperCase() !== 'DE') return undefined;
    const label = buildLabel([properties.postcode, properties.city || properties.name, properties.state]);
    return { latitude, longitude, label };
};

const fetchJson = async (client, url) => {
    const response = await client.fetch(url, { headers: GEOCODE_HEADERS, timeout: GEOCODE_TIMEOUT_MS });
    if (!response.ok) return undefined;
    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
};

export const resolveLocationCoordinates = async (rawLocation) => {
    const location = typeof rawLocation === 'string' ? rawLocation.trim() : '';
    if (!location) throw new Error('location must contain a German city or postal code.');

    const client = new Impit({ browser: 'chrome', timeout: GEOCODE_TIMEOUT_MS });
    const query = encodeURIComponent(location);
    const candidates = [
        {
            url: `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=de&addressdetails=1&q=${query}`,
            parse: parseNominatim,
        },
        {
            url: `https://photon.komoot.io/api/?limit=1&lang=de&q=${query}`,
            parse: parsePhoton,
        },
    ];

    for (const candidate of candidates) {
        try {
            const data = await fetchJson(client, candidate.url);
            const parsed = candidate.parse(data);
            if (!parsed || !isValidCoordinate(parsed) || !isInsideGermany(parsed)) continue;
            return { ...parsed, source: new URL(candidate.url).hostname };
        } catch {
            // Try the next geocoder.
        }
    }

    throw new Error(
        `Could not resolve location "${location}" to a German radius search. Provide latitude and longitude, or use a startUrl that already contains ll and rd.`,
    );
};
