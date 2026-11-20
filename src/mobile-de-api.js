import { log } from 'apify';
import { Impit } from 'impit';

// The JSON endpoints /consumer/api/search/{srp,vip} were retired in November 2026
// and now answer 403 for every client. Listings are rendered into the SSR page
// as an RSC payload, so the actor reads the page and extracts that payload.
const RETRYABLE_KINDS = new Set(['rate_limited', 'server_error', 'network', 'timeout']);
const ATTEMPTS_PER_REQUEST = 3;
const DETAIL_FAILURE_LIMIT = 6;
const RESULTS_PER_PAGE = 20;
const MAX_PAGES = 50;

const NAVIGATION_HEADERS = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
    'Upgrade-Insecure-Requests': '1',
};

const sleep = (ms) =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

const toFiniteNumber = (value) => {
    if (value === null || value === undefined || value === '') return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

export class MobileDeApiError extends Error {
    constructor(message, { kind = 'unknown', status, attempts, code } = {}) {
        super(message);
        this.name = 'MobileDeApiError';
        this.kind = kind;
        this.status = status;
        this.attempts = attempts;
        this.code = code;
    }
}

const makeTimeoutError = () =>
    new MobileDeApiError('Actor timeout is approaching; stopping before the platform aborts the run.', {
        kind: 'timeout',
        code: 'ACTOR_TIMEOUT_APPROACHING',
    });

const backoffMs = (attempt) => {
    const base = 1000 * 2 ** (attempt - 1);
    return Math.min(base + Math.floor(Math.random() * 500), 8000);
};

/**
 * Next.js streams the server payload as `self.__next_f.push([1,"..."])` chunks.
 * Decoding every argument and joining them yields the RSC flight text that
 * contains the listing objects.
 */
export const decodeNextFlight = (html) => {
    if (typeof html !== 'string' || !html) return '';
    const chunkRe = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
    let flight = '';
    for (const match of html.matchAll(chunkRe)) {
        try {
            flight += JSON.parse(match[1]);
        } catch {
            // A truncated chunk cannot be recovered; skip it.
        }
    }
    return flight;
};

const extractObjectAt = (text, start) => {
    if (start < 0 || text[start] !== '{') return undefined;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
        const char = text[index];
        if (inString) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') inString = false;
            continue;
        }
        if (char === '"') {
            inString = true;
        } else if (char === '{') {
            depth += 1;
        } else if (char === '}') {
            depth -= 1;
            if (depth === 0) {
                try {
                    return JSON.parse(text.slice(start, index + 1));
                } catch {
                    return undefined;
                }
            }
        }
    }
    return undefined;
};

const findObjects = (flight, marker, predicate) => {
    const found = [];
    let index = flight.indexOf(marker);
    while (index >= 0) {
        const start = index + marker.length;
        if (flight[start] === '{') {
            const parsed = extractObjectAt(flight, start);
            if (parsed && predicate(parsed)) found.push(parsed);
        }
        index = flight.indexOf(marker, index + marker.length);
    }
    return found;
};

// RSC stores long text in a referenced row: "htmlDescription":"$76" -> "\n76:T<len>,<text>".
const resolveFlightText = (flight, value) => {
    const reference = typeof value === 'string' ? value.match(/^\$([0-9a-f]+)$/i) : undefined;
    if (!reference) return value;
    const needle = `${reference[1]}:T`;
    let row = flight.indexOf(needle);
    while (row > 0 && flight[row - 1] !== '\n') row = flight.indexOf(needle, row + 1);
    if (row < 0) return undefined;
    const comma = flight.indexOf(',', row + needle.length);
    if (comma < 0) return undefined;
    let end = flight.length;
    const nextRow = /\n[0-9a-f]+:/gi;
    nextRow.lastIndex = comma + 1;
    const next = nextRow.exec(flight);
    if (next) end = next.index;
    return flight.slice(comma + 1, end).trim();
};

export const extractSearchResultsFromHtml = (html) => {
    const flight = decodeNextFlight(html);
    if (!flight) return undefined;
    const [searchResults] = findObjects(flight, '"searchResults":', (value) => Array.isArray(value.listings));
    if (!searchResults) return undefined;

    const page = toFiniteNumber(searchResults.pageNumber) ?? 1;
    const total = toFiniteNumber(searchResults.numResultsTotal);
    const numPages =
        total === undefined ? undefined : Math.min(MAX_PAGES, Math.max(1, Math.ceil(total / RESULTS_PER_PAGE)));

    return {
        items: searchResults.listings,
        page,
        numPages,
        hasNextPage: numPages === undefined ? undefined : page < numPages,
        searchId: typeof searchResults.searchId === 'string' ? searchResults.searchId : undefined,
        total,
        // The SSR page does not echo the applied filters.
        filters: undefined,
    };
};

export const extractDetailAdFromHtml = (html) => {
    const flight = decodeNextFlight(html);
    if (!flight) return undefined;
    const [listing] = findObjects(
        flight,
        '"listing":',
        (value) => Array.isArray(value.images) && Array.isArray(value.attributes),
    );
    if (!listing) return undefined;

    return {
        ...listing,
        contactInfo: listing.contact,
        galleryImages: listing.images.map((image) => ({ src: image?.uri })).filter((image) => image.src),
        ogImage: listing.images[0]?.uri ? { src: listing.images[0].uri } : undefined,
        htmlDescription: resolveFlightText(flight, listing.htmlDescription),
    };
};

const evaluateResponse = ({ response, text, kind, validate }) => {
    if (response.status === 429) {
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        return {
            failure: {
                kind: 'rate_limited',
                status: 429,
                retryAfterMs: Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 10000) : undefined,
            },
        };
    }
    if (response.status >= 500) return { failure: { kind: 'server_error', status: response.status } };
    if (response.status === 401 || response.status === 403) return { failure: { kind: 'blocked', status: response.status } };
    if (!response.ok) return { failure: { kind: 'http_error', status: response.status } };

    const data =
        kind === 'detail' ? extractDetailAdFromHtml(text) : extractSearchResultsFromHtml(text);
    if (!data) {
        return { failure: { kind: 'invalid_body', status: response.status, reason: 'page did not contain listing data' } };
    }

    if (validate) {
        const problems = validate(data);
        if (problems.length) {
            return { failure: { kind: 'invalid_body', status: response.status, reason: problems.join('; ') } };
        }
    }
    return { data };
};

const describeFailure = (failure) => {
    if (!failure) return 'unknown failure';
    if (failure.kind === 'blocked') {
        return `HTTP ${failure.status}. Mobile.de blocks direct requests; select the Apify UNBLOCKER proxy.`;
    }
    if (failure.kind === 'invalid_body') return failure.reason || 'page did not contain listing data';
    return `${failure.kind}${failure.status ? ` (HTTP ${failure.status})` : ''}${failure.reason ? `: ${failure.reason}` : ''}`;
};

export const createMobileDeClient = ({
    proxyConfiguration,
    usesUnblocker = false,
    escalateProxy,
    sessionPrefix,
    requestTimeoutMs = 240000,
    remainingRunTimeMs = () => Number.POSITIVE_INFINITY,
    minRemainingRunTimeMs = 30000,
} = {}) => {
    let client;
    let activeProxyConfiguration = proxyConfiguration;
    let activeUsesUnblocker = usesUnblocker;
    let escalated = false;
    let detailFailureStreak = 0;

    const getClient = async () => {
        if (client) return client;
        let proxyUrl;
        if (activeProxyConfiguration) {
            // Impit verifies TLS; the unblocker terminates TLS with its own certificate.
            proxyUrl = await activeProxyConfiguration.newUrl(
                activeUsesUnblocker ? undefined : `${sessionPrefix}_session`,
            );
            if (typeof proxyUrl !== 'string' || !proxyUrl.trim()) {
                throw new Error('The configured proxy did not return a usable request session.');
            }
        }
        client = new Impit({
            ...(proxyUrl ? { proxyUrl } : {}),
            ...(activeUsesUnblocker ? { ignoreTlsErrors: true } : {}),
            timeout: requestTimeoutMs,
        });
        return client;
    };

    const performRequest = async ({ url, kind, validate }) => {
        let response;
        try {
            response = await (await getClient()).fetch(url, {
                headers: NAVIGATION_HEADERS,
                timeout: requestTimeoutMs,
            });
        } catch (error) {
            const timedOut = /timeout|timed out/i.test(error?.message || '');
            return { failure: { kind: timedOut ? 'timeout' : 'network', reason: error?.message } };
        }

        let text;
        try {
            text = await response.text();
        } catch (error) {
            return { failure: { kind: 'network', reason: error?.message } };
        }
        return evaluateResponse({ response, text, kind, validate });
    };

    const runRequest = async ({ kind, url, validate }) => {
        let lastFailure;
        let attempts = 0;
        for (let attempt = 1; attempt <= ATTEMPTS_PER_REQUEST; attempt += 1) {
            if (remainingRunTimeMs() <= minRemainingRunTimeMs) throw makeTimeoutError();
            attempts = attempt;
            const result = await performRequest({ url, kind, validate });
            if (result.data) return result.data;

            lastFailure = result.failure;
            if (!RETRYABLE_KINDS.has(result.failure.kind) || attempt === ATTEMPTS_PER_REQUEST) break;
            log.debug(
                `Retrying ${kind} request | attempt ${attempt} | ${result.failure.kind}${result.failure.status ? ` ${result.failure.status}` : ''}`,
            );
            await sleep(result.failure.retryAfterMs ?? backoffMs(attempt));
        }
        throw new MobileDeApiError(`Unable to fetch Mobile.de ${kind} page: ${describeFailure(lastFailure)}`, {
            kind: lastFailure?.kind,
            status: lastFailure?.status,
            attempts,
        });
    };

    const request = async (args) => {
        try {
            return await runRequest(args);
        } catch (error) {
            if (error?.code === 'ACTOR_TIMEOUT_APPROACHING') throw error;
            const canEscalate =
                Boolean(escalateProxy) &&
                !escalated &&
                !activeProxyConfiguration &&
                error instanceof MobileDeApiError &&
                error.kind === 'blocked' &&
                remainingRunTimeMs() > minRemainingRunTimeMs;
            if (!canEscalate) throw error;

            escalated = true;
            let escalation;
            try {
                escalation = await escalateProxy(error);
            } catch (escalationError) {
                log.warning(`Proxy escalation failed | ${escalationError.message}`);
                throw error;
            }
            if (!escalation?.proxyConfiguration) throw error;

            activeProxyConfiguration = escalation.proxyConfiguration;
            activeUsesUnblocker = Boolean(escalation.usesUnblocker);
            client = undefined;
            return runRequest(args);
        }
    };

    return {
        fetchSearch: ({ searchUrl, validate }) => request({ kind: 'search', url: searchUrl, validate }),
        fetchDetail: async ({ listingUrl }) => {
            if (detailFailureStreak >= DETAIL_FAILURE_LIMIT) return undefined;
            try {
                const detail = await request({ kind: 'detail', url: listingUrl });
                detailFailureStreak = 0;
                return detail;
            } catch (error) {
                if (error?.code === 'ACTOR_TIMEOUT_APPROACHING') throw error;
                detailFailureStreak += 1;
                if (detailFailureStreak === DETAIL_FAILURE_LIMIT) {
                    log.warning('Detail requests keep failing; skipping the remaining detail fetches for this run.');
                }
                log.debug(`Detail enrichment skipped | ${error.message}`);
                return undefined;
            }
        },
    };
};
