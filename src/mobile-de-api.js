import { log } from 'apify';
import { Impit } from 'impit';

export const SEARCH_PATH = '/consumer/api/search/srp';
export const DETAIL_PATH = '/consumer/api/search/vip';

// These hosts returned the same JSON payload in live probing. The search
// hosts suchen.mobile.de and m.mobile.de answer the same paths with an Akamai
// 403, so they are not part of the ladder.
export const API_HOSTS = ['www.mobile.de', 'api.mobile.de', 'consumer.mobile.de'];

export const HEADER_PROFILES = [
    { name: 'consumer-webapp', client: 'de.mobile.consumer-webapp', browserContext: true },
    { name: 'consumer-app', client: 'de.mobile.consumer-app', browserContext: true },
    { name: 'mobile-webapp', client: 'de.mobile.webapp', browserContext: false },
    { name: 'no-client-header', client: undefined, browserContext: false },
];

export const BROWSER_PROFILES = ['chrome', 'chrome151', 'chrome142', 'chrome136', 'ios18', 'firefox144', 'firefox135'];

const BASE_HEADERS = {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
};

const RETRYABLE_KINDS = new Set(['rate_limited', 'server_error', 'network', 'timeout']);
const ROTATE_KINDS = new Set(['blocked', 'challenge', 'rate_limited', 'server_error', 'network', 'timeout']);
const SEARCH_STRATEGY_LIMIT = 10;
const DETAIL_STRATEGY_LIMIT = 8;
const ATTEMPTS_PER_STRATEGY = 2;
const DETAIL_FAILURE_LIMIT = 6;

const sleep = (ms) =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

const toFiniteNumber = (value) => {
    if (value === null || value === undefined || value === '') return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

const toText = (value) => {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return undefined;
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

const tryParseJson = (text) => {
    if (typeof text !== 'string' || !text.trim()) return undefined;
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
};

export const readApiError = (payload) => {
    if (!payload || typeof payload !== 'object') return undefined;
    if (Array.isArray(payload.errors) && payload.errors.length) {
        const details = [];
        for (const entry of payload.errors) {
            for (const part of [
                toText(entry?.key),
                toText(entry?.message),
                ...(Array.isArray(entry?.args) ? entry.args.map((arg) => toText(arg)) : [toText(entry?.args)]),
            ]) {
                if (part && !details.includes(part)) details.push(part);
            }
        }
        return details.length ? details.join(', ') : 'API returned an error payload';
    }
    const singleError = payload.error;
    if (typeof singleError === 'string' && singleError.trim()) return singleError.trim();
    if (singleError && typeof singleError === 'object') {
        return toText(singleError.message) || toText(singleError.key) || 'API returned an error payload';
    }
    return undefined;
};

const normalizeSearchResults = (value, fallbackFilters) => {
    let items;
    if (Array.isArray(value.items)) items = value.items;
    else if (Array.isArray(value.listings)) items = value.listings;
    else if (Array.isArray(value.ads)) items = value.ads;
    if (!items) return undefined;

    const page = toFiniteNumber(value.page ?? value.currentPage ?? value.pageNumber);
    const numPages = toFiniteNumber(value.numPages ?? value.totalPages ?? value.maxPages);
    let hasNextPage = typeof value.hasNextPage === 'boolean' ? value.hasNextPage : undefined;
    if (hasNextPage === undefined && page !== undefined && numPages !== undefined) {
        hasNextPage = page < numPages;
    }

    const filters = [value.filters, fallbackFilters].find((entry) => entry && typeof entry === 'object');

    return {
        items,
        page,
        numPages,
        hasNextPage,
        searchId: toText(value.searchId),
        total: toFiniteNumber(value.numResultsTotal ?? value.total ?? value.totalResults ?? value.numResults),
        filters,
    };
};

export const extractSearchResults = (payload) => {
    if (!payload || typeof payload !== 'object') return undefined;
    const candidates = [
        payload.searchResults,
        payload.searchResult,
        payload.srp?.data?.searchResults,
        payload.data?.srp?.data?.searchResults,
        payload.data?.searchResults,
        payload.data,
        payload.results,
        payload,
    ];
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') continue;
        // Mobile.de echoes the applied filters next to searchResults, not inside it.
        const normalized = normalizeSearchResults(candidate, payload.filters);
        if (normalized) return normalized;
    }
    return undefined;
};

export const extractDetailAd = (payload) => {
    if (!payload || typeof payload !== 'object') return undefined;
    const candidates = [payload.ad, payload.listing, payload.data?.ad, payload.data?.listing, payload.data, payload];
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object') continue;
        const hasIdentity = toText(candidate.id) || toText(candidate.title);
        const hasDetailFields =
            Array.isArray(candidate.galleryImages) ||
            Array.isArray(candidate.attributes) ||
            typeof candidate.htmlDescription === 'string';
        if (hasIdentity && hasDetailFields) return candidate;
    }
    return undefined;
};

const buildHeaders = (profile) => {
    const headers = { ...BASE_HEADERS };
    if (profile.client) headers['x-mobile-client'] = profile.client;
    if (profile.browserContext) {
        headers.Origin = 'https://www.mobile.de';
        headers.Referer = 'https://www.mobile.de/';
    }
    return headers;
};

export const buildApiUrl = (host, path, searchUrl) => `https://${host}${path}?url=${encodeURIComponent(searchUrl)}`;

const parseRetryAfterMs = (response) => {
    const raw = response?.headers?.get?.('retry-after');
    if (!raw) return undefined;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 10000);
    const dateMs = Date.parse(raw);
    if (Number.isFinite(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 0), 10000);
    return undefined;
};

const backoffMs = (attempt) => {
    const base = 400 * 2 ** (attempt - 1);
    return Math.min(base + Math.floor(Math.random() * 300), 6000);
};

const buildStrategyLadder = (kind, preferredKey) => {
    const ladder = [];
    const seen = new Set();
    const push = (host, header, browser) => {
        const key = `${host}|${header.name}|${browser}`;
        if (seen.has(key)) return;
        seen.add(key);
        ladder.push({ host, header, browser, key });
    };

    for (const browser of BROWSER_PROFILES.slice(0, 5)) {
        push(API_HOSTS[0], HEADER_PROFILES[0], browser);
    }
    push(API_HOSTS[0], HEADER_PROFILES[1], BROWSER_PROFILES[1]);
    push(API_HOSTS[1], HEADER_PROFILES[0], BROWSER_PROFILES[0]);
    push(API_HOSTS[2], HEADER_PROFILES[0], BROWSER_PROFILES[0]);
    push(API_HOSTS[0], HEADER_PROFILES[2], BROWSER_PROFILES[2]);
    push(API_HOSTS[0], HEADER_PROFILES[3], BROWSER_PROFILES[3]);
    push(API_HOSTS[1], HEADER_PROFILES[1], BROWSER_PROFILES[4]);
    push(API_HOSTS[2], HEADER_PROFILES[2], BROWSER_PROFILES[5]);

    const limit = kind === 'detail' ? DETAIL_STRATEGY_LIMIT : SEARCH_STRATEGY_LIMIT;
    const limited = ladder.slice(0, limit);
    if (!preferredKey) return limited;

    const preferredIndex = limited.findIndex((entry) => entry.key === preferredKey);
    if (preferredIndex <= 0) return limited;
    const [preferred] = limited.splice(preferredIndex, 1);
    return [preferred, ...limited];
};

const failureMessage = (failure, strategy) => {
    const status = failure.status ? `HTTP ${failure.status}` : failure.kind;
    const reason = failure.reason ? ` (${failure.reason})` : '';
    return `${status}${reason} on ${strategy.host} with ${strategy.browser}`;
};

const evaluateResponse = ({ response, text, kind, validate }) => {
    if (response.status === 429) {
        return {
            failure: { kind: 'rate_limited', status: 429, retryAfterMs: parseRetryAfterMs(response) },
        };
    }
    if (response.status >= 500) {
        return { failure: { kind: 'server_error', status: response.status } };
    }
    if (response.status === 401 || response.status === 403) {
        return { failure: { kind: 'blocked', status: response.status } };
    }
    if (!response.ok) {
        const payload = tryParseJson(text);
        return {
            failure: {
                kind: 'http_error',
                status: response.status,
                reason: readApiError(payload),
            },
        };
    }

    const payload = tryParseJson(text);
    if (!payload) {
        // A 200 with HTML is an SPA fallback or an Akamai challenge page. The
        // current session is tainted, so the next strategy must start fresh.
        return { failure: { kind: 'challenge', status: response.status, reason: 'response was not JSON' } };
    }

    const apiError = readApiError(payload);
    if (apiError) {
        return { failure: { kind: 'invalid_body', status: response.status, reason: apiError } };
    }

    const data = kind === 'detail' ? extractDetailAd(payload) : extractSearchResults(payload);
    if (!data) {
        const expected = kind === 'detail' ? 'listing detail' : 'search results';
        return {
            failure: {
                kind: 'invalid_body',
                status: response.status,
                reason: `response did not contain ${expected}`,
            },
        };
    }

    if (validate) {
        const problems = validate(data);
        if (problems.length) {
            return {
                failure: { kind: 'invalid_body', status: response.status, reason: problems.join('; ') },
            };
        }
    }

    return { data };
};

export const createMobileDeClient = ({
    proxyConfiguration,
    usesUnblocker = false,
    escalateProxy,
    sessionPrefix,
    requestTimeoutMs = 20000,
    remainingRunTimeMs = () => Number.POSITIVE_INFINITY,
    minRemainingRunTimeMs = 30000,
} = {}) => {
    const clients = new Map();
    const preferred = new Map();
    let activeProxyConfiguration = proxyConfiguration;
    let activeUsesUnblocker = usesUnblocker;
    let proxyUrl;
    let sessionCount = 0;
    let escalated = false;
    let detailFailureStreak = 0;

    const rotateProxySession = async () => {
        clients.clear();
        proxyUrl = undefined;
        if (!activeProxyConfiguration) return;
        sessionCount += 1;
        const sessionId = activeUsesUnblocker ? undefined : `${sessionPrefix}_${sessionCount}`;
        const url = await activeProxyConfiguration.newUrl(sessionId);
        if (typeof url !== 'string' || !url.trim()) {
            throw new Error('The configured proxy did not return a usable request session.');
        }
        proxyUrl = url;
    };

    const getClient = (browser) => {
        const key = `${browser}|${proxyUrl || 'direct'}`;
        const existing = clients.get(key);
        if (existing) return existing;
        const client = new Impit({
            browser,
            ...(proxyUrl ? { proxyUrl } : {}),
            timeout: requestTimeoutMs,
        });
        clients.set(key, client);
        return client;
    };

    const performRequest = async ({ strategy, kind, searchUrl, validate }) => {
        const path = kind === 'detail' ? DETAIL_PATH : SEARCH_PATH;
        const url = buildApiUrl(strategy.host, path, searchUrl);
        let response;
        try {
            response = await getClient(strategy.browser).fetch(url, {
                headers: buildHeaders(strategy.header),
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

    const runLadder = async ({ kind, searchUrl, validate }) => {
        if (activeProxyConfiguration && proxyUrl === undefined) {
            await rotateProxySession();
        }

        const ladder = buildStrategyLadder(kind, preferred.get(kind));
        const attemptsPerStrategy = kind === 'detail' ? 1 : ATTEMPTS_PER_STRATEGY;
        let lastFailure;
        let lastStrategy;
        let attempts = 0;
        let rotateNext = false;

        for (let index = 0; index < ladder.length; index += 1) {
            if (remainingRunTimeMs() <= minRemainingRunTimeMs) throw makeTimeoutError();

            const strategy = ladder[index];
            if (index > 0 && rotateNext) {
                await rotateProxySession();
            }

            for (let attempt = 1; attempt <= attemptsPerStrategy; attempt += 1) {
                if (remainingRunTimeMs() <= minRemainingRunTimeMs) throw makeTimeoutError();
                attempts += 1;
                const result = await performRequest({ strategy, kind, searchUrl, validate });
                if (result.data) {
                    preferred.set(kind, strategy.key);
                    return result.data;
                }

                lastFailure = result.failure;
                lastStrategy = strategy;
                rotateNext = ROTATE_KINDS.has(result.failure.kind);

                if (!RETRYABLE_KINDS.has(result.failure.kind) || attempt >= attemptsPerStrategy) break;

                const waitMs = result.failure.retryAfterMs ?? backoffMs(attempt);
                log.debug(
                    `Retrying ${kind} request | attempt ${attempt} | ${failureMessage(result.failure, strategy)}`,
                );
                await sleep(waitMs);
            }

            if (index < ladder.length - 1) {
                log.debug(`Switching request strategy | ${failureMessage(lastFailure, lastStrategy)}`);
            }
        }

        const message = `Unable to fetch Mobile.de ${kind} data after ${attempts} attempt(s). Last failure: ${failureMessage(
            lastFailure || { kind: 'unknown' },
            lastStrategy || { host: 'unknown', browser: 'unknown' },
        )}`;
        throw new MobileDeApiError(message, {
            kind: lastFailure?.kind,
            status: lastFailure?.status,
            attempts,
        });
    };

    const request = async (args) => {
        try {
            return await runLadder(args);
        } catch (error) {
            if (error?.code === 'ACTOR_TIMEOUT_APPROACHING') throw error;

            const failureKind = error instanceof MobileDeApiError ? error.kind : undefined;
            const canEscalate =
                Boolean(escalateProxy) &&
                !escalated &&
                !activeProxyConfiguration &&
                args.kind === 'search' &&
                ROTATE_KINDS.has(failureKind) &&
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
            clients.clear();
            proxyUrl = undefined;
            preferred.delete(args.kind);
            return runLadder(args);
        }
    };

    return {
        fetchSearch: ({ searchUrl, validate }) => request({ kind: 'search', searchUrl, validate }),
        fetchDetail: async ({ listingUrl }) => {
            if (detailFailureStreak >= DETAIL_FAILURE_LIMIT) return undefined;
            try {
                const detail = await request({ kind: 'detail', searchUrl: listingUrl });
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
