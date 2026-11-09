import { Actor, log } from 'apify';

import { collectListingsFromNodes, isValidMappedRecord, mapSearchItem, mergeDetailIntoRecord } from './mapping.js';
import { createMobileDeClient, MobileDeApiError } from './mobile-de-api.js';
import { getProxyGroups, hasCustomProxyUrls, isProxyRequested } from './proxy-config.js';
import {
    buildBaseSearchUrlCandidates,
    DEFAULT_SEARCH_URL,
    getListingFilterMismatchReason,
    getServerFilterMismatches,
    withPageNumber,
} from './search-filters.js';

const MAX_RESULTS_WANTED = 2000;
const MAX_PAGES = 50;
const DEFAULT_MAX_PAGES = 50;
const DEFAULT_RESULTS_WANTED = 20;
const RESULTS_PER_PAGE = 20;
const RUN_TIMEOUT_BUFFER_MS = 30000;
const DETAIL_CONCURRENCY = 3;
const MAX_CONSECUTIVE_PAGE_FAILURES = 2;
const LEGACY_FILTER_INPUTS = [
    'make',
    'model',
    'year',
    'price',
    'country',
    'location',
    'latitude',
    'longitude',
    'radius_km',
];

const toText = (value) => {
    if (typeof value === 'string' && value.trim()) return value.trim();
    return undefined;
};

const toPositiveInt = (value, fallback) => {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : fallback;
};

const clampInt = (value, minimum, maximum) => Math.min(Math.max(value, minimum), maximum);

const toListingId = (value) => {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : undefined;
};

const sleep = (ms) =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

const getRemainingRunTimeMs = () => {
    const timeoutAtMs = Actor.getEnv().timeoutAt?.getTime();
    return Number.isFinite(timeoutAtMs) ? timeoutAtMs - Date.now() : Number.POSITIVE_INFINITY;
};

const persistSoftWarning = async (payload) => {
    try {
        await Actor.setValue('SOFT_WARNING', payload);
    } catch (error) {
        log.warning(`Failed to persist SOFT_WARNING: ${error.message}`);
    }
};

const mapWithConcurrency = async (items, concurrency, worker) => {
    const results = new Array(items.length);
    let nextIndex = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (nextIndex < items.length) {
            const index = nextIndex;
            nextIndex += 1;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
};

const makeSessionPrefix = () => {
    const seed = Actor.getEnv().actorRunId || Math.random().toString(36).slice(2, 12);
    return `md${String(seed)
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(0, 14)}`;
};

await Actor.main(async () => {
    const input = (await Actor.getInput()) || {};
    const startUrl = toText(input.startUrl);

    const legacyFilterInputs = LEGACY_FILTER_INPUTS.filter((key) => {
        const value = input[key];
        return value !== undefined && value !== null && String(value).trim() !== '';
    });
    if (legacyFilterInputs.length) {
        log.warning(
            `Ignoring legacy filter input(s) ${legacyFilterInputs.join(', ')}; apply filters on Mobile.de and put them in startUrl.`,
        );
    }

    const resultsWanted = clampInt(toPositiveInt(input.results_wanted, DEFAULT_RESULTS_WANTED), 1, MAX_RESULTS_WANTED);
    const configuredMaxPages = clampInt(toPositiveInt(input.max_pages, DEFAULT_MAX_PAGES), 1, MAX_PAGES);
    const minimumPages = Math.ceil(resultsWanted / RESULTS_PER_PAGE);
    const maxPages = Math.min(MAX_PAGES, Math.max(configuredMaxPages, minimumPages));
    const fetchDetails = input.fetch_details === true;

    if (!startUrl) {
        log.info('No startUrl was supplied; using the documented default Mobile.de search.');
    }

    let baseUrl;
    try {
        const [{ url }] = buildBaseSearchUrlCandidates({ startUrl: startUrl || DEFAULT_SEARCH_URL });
        baseUrl = url;
    } catch (error) {
        throw new Error(`Invalid search input: ${error.message}`);
    }

    const customProxyUrlsConfigured = hasCustomProxyUrls(input.proxyConfiguration);
    const proxyRequested = isProxyRequested(input.proxyConfiguration);
    const shouldIgnoreApifyProxyLocally = !Actor.isAtHome() && proxyRequested && !customProxyUrlsConfigured;
    const effectiveProxyConfig = shouldIgnoreApifyProxyLocally ? undefined : input.proxyConfiguration;

    if (proxyRequested && shouldIgnoreApifyProxyLocally) {
        log.debug('Local run detected; using a direct connection.');
    }

    let proxyConfiguration;
    if (effectiveProxyConfig && (proxyRequested || customProxyUrlsConfigured)) {
        try {
            proxyConfiguration = await Actor.createProxyConfiguration(effectiveProxyConfig);
        } catch (error) {
            const message = customProxyUrlsConfigured
                ? 'The configured custom proxy could not be initialized.'
                : 'The configured Apify Proxy could not be initialized; check proxy access and credentials.';
            throw new Error(`${message} ${error.message}`, { cause: error });
        }
    }

    const usesUnblocker = getProxyGroups(effectiveProxyConfig).includes('UNBLOCKER');

    // When the run has no proxy and Mobile.de blocks the caller's IP, retry the
    // exhausted request ladder through Apify Proxy once instead of failing.
    const escalateProxy = async () => {
        if (!Actor.isAtHome()) return undefined;
        for (const group of ['RESIDENTIAL', 'DATACENTER']) {
            let candidate;
            try {
                candidate = await Actor.createProxyConfiguration({
                    useApifyProxy: true,
                    groups: [group],
                    countryCode: 'DE',
                    checkAccess: true,
                });
            } catch (error) {
                log.debug(`Apify ${group} proxy is unavailable | ${error.message}`);
                continue;
            }
            if (!candidate) continue;
            try {
                await candidate.newUrl('probe');
            } catch (error) {
                log.debug(`Apify ${group} proxy could not open a session | ${error.message}`);
                continue;
            }
            log.warning(`Direct Mobile.de requests were blocked; continuing with the Apify ${group} proxy.`);
            return { proxyConfiguration: candidate, usesUnblocker: group === 'RESIDENTIAL' };
        }
        return undefined;
    };

    const client = createMobileDeClient({
        proxyConfiguration,
        usesUnblocker,
        escalateProxy,
        sessionPrefix: makeSessionPrefix(),
        remainingRunTimeMs: getRemainingRunTimeMs,
        minRemainingRunTimeMs: RUN_TIMEOUT_BUFFER_MS,
    });

    log.info(
        `Start run | target=${resultsWanted} | max_pages=${maxPages} | details=${fetchDetails} | proxy=${proxyConfiguration ? 'enabled' : 'direct'} | source=${startUrl ? 'search-url' : 'default'}`,
    );

    const seenListingIds = new Set();
    let totalSaved = 0;
    let pagesFetched = 0;
    let duplicateCount = 0;
    let filteredOutCount = 0;
    let invalidCount = 0;
    let detailsFetched = 0;
    let detailsFailed = 0;
    let emptyPageCount = 0;
    let stopReason = 'not_started';
    let lastFailure;
    const failedPages = [];
    let consecutivePageFailures = 0;
    const runWarnings = [];

    const enrichPage = async (records) => {
        if (!fetchDetails || !records.length) return records;
        let pageDetailFailures = 0;
        const prepared = records.map((record) => ({ ...record, detail_fetched: false }));

        const enriched = await mapWithConcurrency(prepared, DETAIL_CONCURRENCY, async (record) => {
            if (getRemainingRunTimeMs() <= RUN_TIMEOUT_BUFFER_MS) return record;
            if (!record.url) return record;
            try {
                const detail = await client.fetchDetail({ listingUrl: record.url });
                if (!detail) {
                    pageDetailFailures += 1;
                    return record;
                }
                const merged = mergeDetailIntoRecord(record, detail);
                if (merged.detail_fetched) detailsFetched += 1;
                return merged;
            } catch {
                pageDetailFailures += 1;
                return record;
            }
        });

        detailsFailed += pageDetailFailures;
        if (pageDetailFailures) {
            log.warning(
                `Detail data was unavailable for ${pageDetailFailures} of ${records.length} listings on this page; search data was kept.`,
            );
        }
        return enriched;
    };

    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber += 1) {
        if (totalSaved >= resultsWanted) {
            stopReason = 'result_target_reached';
            break;
        }
        if (getRemainingRunTimeMs() <= RUN_TIMEOUT_BUFFER_MS) {
            stopReason = 'actor_timeout';
            runWarnings.push('The actor stopped before the platform timeout.');
            break;
        }

        const searchUrl = pageNumber === 1 ? baseUrl : withPageNumber(baseUrl, pageNumber);
        let searchResults;
        try {
            searchResults = await client.fetchSearch({
                searchUrl,
                validate: (results) => getServerFilterMismatches({ searchResults: results, searchUrl }),
            });
        } catch (error) {
            if (error instanceof MobileDeApiError && error.code === 'ACTOR_TIMEOUT_APPROACHING') {
                stopReason = 'actor_timeout';
                runWarnings.push(error.message);
                break;
            }
            lastFailure = error;
            failedPages.push(pageNumber);
            consecutivePageFailures += 1;
            runWarnings.push(`Page ${pageNumber} request failed: ${error.message}`);
            log.warning(`Page ${pageNumber} request failed: ${error.message}`);
            if (consecutivePageFailures >= MAX_CONSECUTIVE_PAGE_FAILURES) {
                stopReason = 'page_fetch_failed';
                break;
            }
            // Let a later page use the recovered session or proxy instead of
            // ending a run that already has usable data.
            await sleep(1000 + Math.floor(Math.random() * 1000));
            continue;
        }

        consecutivePageFailures = 0;

        pagesFetched += 1;
        const listings = collectListingsFromNodes(searchResults.items);
        if (!listings.length) {
            emptyPageCount += 1;
            if (searchResults.hasNextPage === false || emptyPageCount >= 3) {
                stopReason = 'no_more_listings';
                break;
            }
            await sleep(500 + Math.floor(Math.random() * 500));
            continue;
        }
        emptyPageCount = 0;

        const pageBatch = [];
        for (const item of listings) {
            if (totalSaved + pageBatch.length >= resultsWanted) break;

            const listingId = toListingId(item?.id);
            if (listingId !== undefined) {
                if (seenListingIds.has(listingId)) {
                    duplicateCount += 1;
                    continue;
                }
                seenListingIds.add(listingId);
            }

            const mismatchReason = getListingFilterMismatchReason(item, searchUrl);
            if (mismatchReason) {
                filteredOutCount += 1;
                continue;
            }

            let mapped;
            try {
                mapped = mapSearchItem({ item, pageNumber, searchId: searchResults.searchId });
            } catch {
                invalidCount += 1;
                continue;
            }

            if (!isValidMappedRecord(mapped)) {
                invalidCount += 1;
                continue;
            }
            pageBatch.push(mapped);
        }

        if (pageBatch.length) {
            const output = await enrichPage(pageBatch);
            await Actor.pushData(output);
            totalSaved += output.length;
            log.info(`Saved ${output.length} listings | total ${totalSaved}/${resultsWanted} | page ${pageNumber}`);
        }

        if (totalSaved >= resultsWanted) {
            stopReason = 'result_target_reached';
            break;
        }
        if (searchResults.hasNextPage === false) {
            stopReason = 'no_more_listings';
            break;
        }
        if (Number.isFinite(searchResults.numPages) && pageNumber >= searchResults.numPages) {
            stopReason = 'no_more_listings';
            break;
        }
        if (pageNumber >= maxPages) {
            stopReason = 'max_pages_reached';
            break;
        }

        await sleep(350 + Math.floor(Math.random() * 450));
    }

    if (stopReason === 'not_started') {
        if (totalSaved >= resultsWanted) stopReason = 'result_target_reached';
        else if (pagesFetched >= maxPages) stopReason = 'max_pages_reached';
        else stopReason = 'completed';
    }

    log.info(
        `Run summary | saved=${totalSaved}/${resultsWanted} | pages=${pagesFetched} | stop_reason=${stopReason} | failed_pages=${failedPages.length} | duplicates=${duplicateCount} | filtered_out=${filteredOutCount} | invalid=${invalidCount} | details_fetched=${detailsFetched} | details_failed=${detailsFailed}`,
    );

    if (!totalSaved) {
        const warningMessage =
            'No listings were extracted. Check the filters in startUrl, broaden the search, or retry later.';
        if (failedPages.length || stopReason === 'page_fetch_failed' || stopReason === 'actor_timeout') {
            throw lastFailure instanceof Error ? lastFailure : new Error(warningMessage);
        }
        log.warning(warningMessage);
        await persistSoftWarning({
            warning: warningMessage,
            warnings: runWarnings.slice(-10),
            inputSummary: {
                hasStartUrl: Boolean(startUrl),
                resultsWanted,
                maxPages,
                fetchDetails,
            },
            generatedAt: new Date().toISOString(),
        });
    } else if (failedPages.length) {
        log.warning(
            `The run finished with partial data because page(s) ${failedPages.join(', ')} could not be fetched.`,
        );
    }
});
