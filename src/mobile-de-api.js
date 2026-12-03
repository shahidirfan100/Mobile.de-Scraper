import { Actor, log } from 'apify';
import { chromium } from 'playwright';

// Mobile.de renders listings into the Next.js RSC payload embedded in the
// search page. The page is guarded by Akamai Bot Manager, which answers plain
// HTTP clients with a 403 and only releases the page to a real browser.
const RETRYABLE_KINDS = new Set(['rate_limited', 'server_error', 'network', 'timeout']);
const ATTEMPTS_PER_REQUEST = 5;
const RESULTS_PER_PAGE = 20;
const MAX_PAGES = 50;
const RENDER_WAIT_MS = 15000;
const CHALLENGE_GRACE_MS = 7000;

const SEARCH_MARKER = '"listings":[';
const BLOCK_MARKER = /Zugriff verweigert|Access denied/i;
const CHALLENGE_MARKER = /sec-if-cpt-container|\/wbr[0-9A-Za-z]{5,}\//i;

const STEALTH_INIT_SCRIPT = `
Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
window.chrome = window.chrome || { runtime: {} };
Object.defineProperty(navigator, 'languages', { get: () => ['de-DE', 'de', 'en-US', 'en'] });
`;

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
    const base = 500 * 2 ** (attempt - 1);
    return Math.min(base + Math.floor(Math.random() * 300), 4000);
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

const evaluateResponse = ({ status, text, retryAfterMs, validate }) => {
    const data = extractSearchResultsFromHtml(text);
    if (data) {
        if (validate) {
            const problems = validate(data);
            if (problems.length) {
                return { failure: { kind: 'invalid_body', status, reason: problems.join('; ') } };
            }
        }
        return { data };
    }

    if (status === 429) return { failure: { kind: 'rate_limited', status, retryAfterMs } };
    if (status >= 500) return { failure: { kind: 'server_error', status } };
    if (status === 401 || status === 403 || BLOCK_MARKER.test(text || '') || CHALLENGE_MARKER.test(text || '')) {
        return { failure: { kind: 'blocked', status } };
    }
    if (status >= 400) return { failure: { kind: 'http_error', status } };
    return { failure: { kind: 'invalid_body', status, reason: 'page did not contain listing data' } };
};

const describeFailure = (failure) => {
    if (!failure) return 'unknown failure';
    if (failure.kind === 'blocked') {
        return `HTTP ${failure.status}. Mobile.de blocked the request; retry the run or configure a proxy.`;
    }
    if (failure.kind === 'invalid_body') return failure.reason || 'page did not contain listing data';
    return `${failure.kind}${failure.status ? ` (HTTP ${failure.status})` : ''}${failure.reason ? `: ${failure.reason}` : ''}`;
};

const parseProxyUrl = (proxyUrl) => {
    const parsed = new URL(proxyUrl);
    return {
        server: `${parsed.protocol}//${parsed.host}`,
        username: decodeURIComponent(parsed.username) || undefined,
        password: decodeURIComponent(parsed.password) || undefined,
    };
};

const toUserAgent = (version) => {
    const major = String(version || '140').split('.')[0];
    return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
};

// Akamai's interstitial challenge releases the page after pointer activity.
const passBehavioralChallenge = async (activePage) => {
    try {
        const button = activePage.locator('#progress-button');
        if (await button.isVisible({ timeout: 300 }).catch(() => false)) {
            const box = await button.boundingBox();
            if (box) {
                await activePage.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
                await activePage.mouse.down();
                await sleep(1500);
                await activePage.mouse.up();
            }
        } else {
            await activePage.mouse.move(200 + Math.random() * 500, 180 + Math.random() * 400, { steps: 4 });
        }
    } catch {
        // The challenge page can navigate mid-interaction; the next poll retries.
    }
};

export const createMobileDeClient = ({
    proxyConfiguration,
    fetchHtml,
    requestTimeoutMs = 60000,
    remainingRunTimeMs = () => Number.POSITIVE_INFINITY,
    minRemainingRunTimeMs = 30000,
} = {}) => {
    let browserPromise;
    let context;
    let page;

    const getPage = async () => {
        if (page) return page;
        if (!browserPromise) {
            browserPromise = (async () => {
                const proxyUrl = proxyConfiguration ? await proxyConfiguration.newUrl() : undefined;
                const executablePath = process.env.APIFY_CHROME_EXECUTABLE_PATH || undefined;
                const browser = await chromium.launch({
                    headless: false,
                    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
                    ...(proxyUrl ? { proxy: parseProxyUrl(proxyUrl) } : {}),
                    ignoreDefaultArgs: ['--enable-automation'],
                    args: ['--disable-blink-features=AutomationControlled'],
                });
                context = await browser.newContext({
                    locale: 'de-DE',
                    timezoneId: 'Europe/Berlin',
                    viewport: { width: 1366, height: 900 },
                    userAgent: toUserAgent(browser.version()),
                });
                await context.addInitScript(STEALTH_INIT_SCRIPT);
                // Images, media and fonts are not needed for the embedded payload.
                await context.route('**/*', (route) => {
                    const type = route.request().resourceType();
                    if (type === 'image' || type === 'media' || type === 'font') return route.abort();
                    return route.continue();
                });
                return browser;
            })();
        }
        await browserPromise;
        page = await context.newPage();
        page.setDefaultTimeout(requestTimeoutMs);
        page.setDefaultNavigationTimeout(requestTimeoutMs);
        return page;
    };

    const renderPage = async (url) => {
        const activePage = await getPage();
        let response;
        try {
            response = await activePage.goto(url, { waitUntil: 'domcontentloaded', timeout: requestTimeoutMs });
        } catch (error) {
            const timedOut = /timeout|timed out/i.test(error?.message || '');
            return { failure: { kind: timedOut ? 'timeout' : 'network', reason: error?.message } };
        }

        const startedAt = Date.now();
        const deadline = startedAt + RENDER_WAIT_MS;
        // The challenge page navigates itself away, so reading can throw mid-transition.
        const readHtml = () => activePage.content().catch(() => undefined);
        let html = await readHtml();
        while (Date.now() < deadline) {
            if (html && decodeNextFlight(html).includes(SEARCH_MARKER)) break;
            if (html && BLOCK_MARKER.test(html)) break;
            if (html && CHALLENGE_MARKER.test(html)) {
                // A stale challenge means the IP is burned; retry with a fresh session.
                if (Date.now() - startedAt > CHALLENGE_GRACE_MS) break;
                if (html.includes('sec-if-cpt-container')) await passBehavioralChallenge(activePage);
            }
            await sleep(250);
            html = await readHtml();
        }
        if (!html) {
            return { failure: { kind: 'network', reason: 'page did not settle after navigation' } };
        }

        const retryAfter = Number(response?.headers?.()['retry-after']);
        return {
            status: response?.status() ?? 200,
            text: html,
            retryAfterMs: Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 10000) : undefined,
        };
    };

    const performRequest = async ({ url, validate }) => {
        const rendered = fetchHtml ? await fetchHtml(url) : await renderPage(url);
        if (rendered.failure) return rendered;
        const result = evaluateResponse({ ...rendered, validate });
        if (result.failure && (result.failure.kind === 'invalid_body' || result.failure.kind === 'blocked')) {
            const flight = decodeNextFlight(rendered.text || '');
            const title = (rendered.text || '').match(/<title[^>]*>([^<]*)/i)?.[1] || 'unknown';
            log.warning(
                `Unrecognized Mobile.de page | status=${rendered.status} | html=${rendered.text?.length ?? 0} | flight=${flight.length} | title=${title}`,
            );
            await Actor.setValue('LAST_FAILED_PAGE', {
                url,
                status: rendered.status,
                title,
                html: rendered.text,
            }).catch(() => undefined);
        }
        return result;
    };

    const resetSession = async () => {
        const browser = await browserPromise?.catch(() => undefined);
        page = undefined;
        context = undefined;
        browserPromise = undefined;
        await browser?.close().catch(() => undefined);
    };

    const runRequest = async ({ url, validate }) => {
        let lastFailure;
        let attempts = 0;
        for (let attempt = 1; attempt <= ATTEMPTS_PER_REQUEST; attempt += 1) {
            if (remainingRunTimeMs() <= minRemainingRunTimeMs) throw makeTimeoutError();
            attempts = attempt;
            if (attempt > 1 && proxyConfiguration) await resetSession();
            const result = await performRequest({ url, validate });
            if (result.data) return result.data;

            lastFailure = result.failure;
            const retryable =
                RETRYABLE_KINDS.has(result.failure.kind) || (result.failure.kind === 'blocked' && proxyConfiguration);
            if (!retryable || attempt === ATTEMPTS_PER_REQUEST) break;
            log.debug(
                `Retrying search request | attempt ${attempt} | ${result.failure.kind}${result.failure.status ? ` ${result.failure.status}` : ''}`,
            );
            await sleep(result.failure.retryAfterMs ?? backoffMs(attempt));
        }
        throw new MobileDeApiError(`Unable to fetch Mobile.de search page: ${describeFailure(lastFailure)}`, {
            kind: lastFailure?.kind,
            status: lastFailure?.status,
            attempts,
        });
    };

    return {
        fetchSearch: ({ searchUrl, validate }) => runRequest({ url: searchUrl, validate }),
        close: async () => {
            await resetSession();
        },
    };
};
