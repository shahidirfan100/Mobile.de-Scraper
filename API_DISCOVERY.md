# Mobile.de API discovery

Discovery date: 2026-10-23. The actor was rebuilt from live requests, not from the previous notes. Every claim below was checked against mobile.de during this discovery.

## Selected sources

| Use            | Endpoint                                                                  | Method | Auth | Response marker                |
| -------------- | ------------------------------------------------------------------------- | ------ | ---- | ------------------------------ |
| Search results | `https://www.mobile.de/consumer/api/search/srp?url=<encoded search URL>`  | GET    | None | `searchResults.items` JSON     |
| Listing detail | `https://www.mobile.de/consumer/api/search/vip?url=<encoded listing URL>` | GET    | None | `ad` JSON with `galleryImages` |

Both endpoints accept a public `suchen.mobile.de` search or listing URL in the `url` query parameter. The listing URL that works with the detail endpoint is `https://suchen.mobile.de/fahrzeuge/details.html?id=<listing id>`.

## Endpoint and host matrix

The search host `www.mobile.de` served JSON. Two sibling hosts served the same payload. Unknown paths returned the single-page app HTML with status 200, so a successful status alone is not proof of data.

| Host               | Path                            | Status | Body           | Decision |
| ------------------ | ------------------------------- | -----: | -------------- | -------- |
| www.mobile.de      | `/consumer/api/search/srp`      |    200 | JSON, 26 items | selected |
| api.mobile.de      | `/consumer/api/search/srp`      |    200 | JSON, 26 items | fallback |
| consumer.mobile.de | `/consumer/api/search/srp`      |    200 | JSON, 26 items | fallback |
| www.mobile.de      | `/consumer/api/search/srp/v2`   |    200 | SPA HTML       | rejected |
| www.mobile.de      | `/consumer/api/v1/search/srp`   |    200 | SPA HTML       | rejected |
| www.mobile.de      | `/consumer/api/search`          |    200 | SPA HTML       | rejected |
| www.mobile.de      | `/consumer/api/search/srp/list` |    200 | SPA HTML       | rejected |
| www.mobile.de      | `/api/search/srp`               |    404 | JSON error     | rejected |
| suchen.mobile.de   | `/consumer/api/search/srp`      |    403 | Akamai HTML    | rejected |
| m.mobile.de        | `/consumer/api/search/srp`      |    403 | Akamai HTML    | rejected |

The same three hosts also served the detail endpoint:

| Host               | Detail endpoint            |   Status |
| ------------------ | -------------------------- | -------: |
| www.mobile.de      | `/consumer/api/search/vip` | 200 JSON |
| api.mobile.de      | `/consumer/api/search/vip` | 200 JSON |
| consumer.mobile.de | `/consumer/api/search/vip` | 200 JSON |
| m.mobile.de        | `/consumer/api/search/vip` |      403 |
| suchen.mobile.de   | `/consumer/api/search/vip` |      403 |

A listing page URL on `www.mobile.de` produced a 502 from the detail endpoint. The canonical `suchen.mobile.de/fahrzeuge/details.html?id=<id>` URL produced the full detail payload, so the actor builds that URL from the listing ID.

## Header findings

`x-mobile-client: de.mobile.consumer-webapp` is the documented client header. It is not the only value that works. These values all returned valid JSON:

- `de.mobile.consumer-webapp`
- `de.mobile.consumer-app`
- `de.mobile.webapp`
- `de.mobile.ios`
- `de.mobile.android`
- `mobile.de`
- no `x-mobile-client` header at all

This is why the actor sends the header for compatibility but does not depend on a single value. A missing or invalid value still returned valid JSON in this test, so the header is not treated as a hard gate.

Adding `Origin: https://www.mobile.de` and `Referer: https://www.mobile.de/`, changing `Accept`, or omitting `Accept-Language` did not change the result. Those requests returned 200 JSON as well. The actor keeps one coherent browser request profile and does not mix mobile user agents with desktop fingerprint headers.

The API response sets a `bm_sz` cookie from Akamai Bot Manager. The actor reuses one client per browser and proxy session so the cookie can persist within a run. The cookie is not required for the first request.

## Impit browser profile results

Every profile below was tested against the search endpoint with the same URL and headers. Results were stable across repeated requests.

| Profile group   | Profiles                                                                               | Result          |
| --------------- | -------------------------------------------------------------------------------------- | --------------- |
| Chrome desktop  | `chrome`, `chrome100`, `chrome124`, `chrome131`, `chrome136`, `chrome142`, `chrome151` | 200 JSON        |
| Firefox desktop | `firefox`, `firefox128`, `firefox135`, `firefox144`                                    | 200 JSON        |
| iOS Safari      | `ios18`                                                                                | 200 JSON        |
| Android style   | `okhttp`, `okhttp4`, `okhttp5`                                                         | 403 Akamai HTML |

The endpoint is not strict about the desktop TLS profile. The okhttp profiles are blocked, so they are excluded from the ladder. This is evidence against an Android app style request for this endpoint.

Profiles used by the actor, in order:

1. `chrome` (current default)
2. `chrome151`
3. `chrome142`
4. `chrome136`
5. `ios18`
6. `firefox144`
7. `firefox135`

The actor starts with `chrome`, reuses that client while requests succeed, and switches profile only after a blocked or failed response.

## Proxy findings

The JSON endpoint worked from the Apify cloud without any proxy. These runs used the deployed actor and `proxyConfiguration: { "useApifyProxy": false }`:

| Run               | Input                                                    | Result                                           | Duration |
| ----------------- | -------------------------------------------------------- | ------------------------------------------------ | -------: |
| Search            | Default search URL, 20 results                           | SUCCEEDED, 20 items                              |    2.7 s |
| Pagination        | BMW, `cn=DE`, 60 results, 3 pages                        | SUCCEEDED, 60 unique items on pages 1 to 3       |    3.4 s |
| Details           | BMW, 2 results, `fetch_details: true`                    | SUCCEEDED, 2 records with `detail_fetched: true` |    2.0 s |
| Search with proxy | Default search URL, 20 results, German residential proxy | SUCCEEDED, 20 items                              |     51 s |

The direct runs were faster than the residential proxy run. The endpoint accepted the Apify datacenter IP in these tests, so a residential or German proxy is not required. The HTML search and listing pages are still blocked by Akamai, which is why the actor uses the JSON sources and not the HTML pages.

The schema default is now `{ "useApifyProxy": false }`. A residential proxy remains available as an optional recovery path for large or repeated collections if Mobile.de starts challenging the caller's IP.

## Pagination

The search URL carries the page inside the encoded `url` parameter:

```text
/consumer/api/search/srp?url=<encoded search URL with pageNumber=3>
```

A top-level `pageNumber` outside the encoded URL is ignored. A response returns `searchResults.page`, `numPages`, `hasNextPage`, and `numResultsTotal`. Page size was 20 to 26 nodes including ad slots. `numPages` was capped at 50.

Verified:

```text
request page 3 -> searchResults.page = 3, 22 nodes
```

The actor compares `searchResults.page` with the requested page and treats a mismatch as a failed page, then retries through the strategy ladder.

## Filter parameters

Live search URLs and response `filters` objects were compared. These parameters work with the search endpoint. The actor preserves all of them from `startUrl`; it does not build filters from input fields.

| Filter     | Mobile.de parameter | Format                                | Verified result                                 |
| ---------- | ------------------- | ------------------------------------- | ----------------------------------------------- |
| Make/model | `ms`                | `<makeId>;<modelId>;;`                | `ms=3500;;;` returned BMW only                  |
| Year       | `fr`                | `YYYY`, `YYYY:YYYY`, `:YYYY`, `YYYY:` | `2020:2022` returned 2020 to 2021 on page 1     |
| Price      | `p`                 | `EUR` or `MIN:MAX`                    | `10000:20000` returned 10777 to 19990           |
| Country    | `cn`                | ISO country code                      | `cn=DE` returned German sellers only            |
| Location   | `ll` plus `rd`      | `lat,lon` plus radius in km           | 50 km around Berlin returned Berlin area cities |

### Location correction

The old actor sent `gn=Berlin`. Live tests showed that `gn` alone is ignored. These attempts did not change the result set:

- `gn=Berlin`
- `gn=10115`
- `zip=10115`
- `zip=10115&rad=50`
- `loc=Berlin`
- `asl=10115`

The working parameters are `ll` and `rd`:

```text
ll=52.532,13.3848&rd=50   -> total 4550, Berlin area cities
ll=52.532,13.3848&rd=10   -> total 1616, Berlin only
ll=52.532,13.3848&rd=100  -> total 5033, wider Berlin area
```

`gn` can be sent with `ll` and `rd` for display, and the response echoes it under `filters.location.address`. It does not filter on its own.

Apply the city, postal code, or radius on Mobile.de and paste the resulting URL. The actor preserves `ll`, `rd`, and `gn` as Mobile.de encoded them. The response `filters.location.latLong` is checked to confirm that the radius was applied.

## Response shapes

Search response:

```json
{
    "filters": {
        "s": "Car",
        "vc": "Car",
        "ms": [{ "make": "3500", "model": "", "modelGroup": "", "modelDescription": "" }],
        "location": { "country": "DE" }
    },
    "searchResults": {
        "searchId": "uuid",
        "numResultsTotal": 123066,
        "page": 1,
        "numPages": 50,
        "hasNextPage": true,
        "items": []
    }
}
```

`filters` is echoed at the top level of the payload, next to `searchResults`, not inside it (verified 2026-11-09). The actor accepts both locations. The echoed shapes used for verification are `ms: [{ make }]`, `location: { country, latLong, address, radius }`, `fr: { min, max }`, and `p: { min, max }`. A single-value price such as `p=20000` is echoed as `{ "min": "20000" }` without `max`, and `fr=2020` is echoed as `{ "min": "2020", "max": "" }`.

`items` can contain plain listings, ad slots, and nested groups such as `page1Ads` with their own `items` array. The actor walks nested nodes and keeps nodes with a numeric `id` and a title.

Listing fields observed in the search response included:

- identity: `id`, `title`, `shortTitle`, `subTitle`, `make`, `model`, `category`, `segment`, `vc`, `type`
- price: `price.gross`, `price.grossAmount`, `price.grossCurrency`, `price.netAmount`, `price.vat`
- vehicle: `attr.fr`, `attr.yc`, `attr.ml`, `attr.pw`, `attr.cc`, `attr.ft`, `attr.tr`, `attr.c`, `attr.ecol`, `attr.door`, `attr.sc`, `attr.gi`, `attr.emc`, `attr.nw`, `attr.cn`, `attr.z`, `attr.loc`
- seller: `sellerId`, `contactInfo.name`, `contactInfo.sellerType`, `contactInfo.typeLocalized`, `contactInfo.contactPhone`, `contactInfo.rating`, `contactInfo.logo`, `contactInfo.country`
- media: `previewImage.src`, `previewImage.srcSet`, `numImages`, `isVideoEnabled`
- extras: `kba.hsn`, `kba.tsn`, `priceRating`, `sealDetails`, `financePlans`, `highlights`, `badges`, `nationalDelivery`, `checkoutLink`, `isNew`, `threeSixty`

The search response contains one preview image per listing. Its `srcSet` holds width variants of the same image, not different photos. The actor deduplicates by image path and normalizes the image rule to `mo-1024`, so one image is counted once.

Detail response:

```json
{
    "ad": {
        "id": 459169843,
        "url": "https://suchen.mobile.de/auto-inserat/...",
        "htmlDescription": "<b>...</b>",
        "attributes": [{ "label": "Mileage", "value": "3,193 km" }],
        "features": ["ABS", "Alloy wheels"],
        "galleryImages": [{ "src": "...", "srcSet": "..." }],
        "contactInfo": {
            "address1": "Dohnaer Strasse 99 - 101",
            "address2": "DE-01219 Dresden",
            "latLong": { "lat": 51.02, "lon": 13.77 },
            "dealerHomepageLink": "https://home.mobile.de/..."
        }
    }
}
```

The detail payload adds the description, 28 to 38 labeled attributes, 38 to 83 equipment features, the full gallery, the dealer address, map coordinates, and the dealer homepage. It does not appear in the search response.

## Failure modes and recovery

The actor was tested against these observed failures:

| Failure                    | Observed                                             | Recovery                                                                                                    |
| -------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Akamai block               | 403 HTML on `suchen.mobile.de` and `m.mobile.de`     | Move to a known JSON host, rotate the session, then escalate to Apify Proxy if direct requests stay blocked |
| SPA fallback               | 200 HTML on unknown paths                            | Reject non-JSON, rotate the session, retry another strategy                                                 |
| Android fingerprint block  | 403 on okhttp profiles                               | Skip okhttp profiles, use verified ones                                                                     |
| Rate limit or server error | 429 or 5xx                                           | Bounded retry with `Retry-After` or backoff                                                                 |
| Network timeout            | Request timeout                                      | Retry once, then switch profile and session                                                                 |
| Filter ignored             | Response `filters` does not echo the request         | Reject the page and retry                                                                                   |
| Wrong page                 | `searchResults.page` differs from the requested page | Reject the page and retry                                                                                   |
| Detail unavailable         | Detail request fails                                 | Keep the search record, log one page-level warning, and skip details after six consecutive detail failures  |

The request ladder is bounded. It tries the primary combination, other verified browser profiles, alternate client headers, and alternate JSON hosts. A fresh proxy session is requested only when a blocked, rate-limited, server, or network failure occurs. A successful combination is remembered and tried first for later pages. When the run has no proxy configured and the whole direct ladder is blocked, the actor creates an Apify Proxy configuration (RESIDENTIAL first, then DATACENTER, country DE) and retries the ladder once. A single failed page no longer ends a run that already has data: the actor moves on to the next page and reports the skipped pages in the summary.

## Rejected approaches

| Approach                                                    | Why rejected                                  |
| ----------------------------------------------------------- | --------------------------------------------- |
| Scrape `suchen.mobile.de` or `m.mobile.de` HTML             | 403 Akamai HTML for direct requests           |
| Scrape `www.mobile.de` listing pages                        | 403 Access denied                             |
| Guess detail endpoints such as `/consumer/api/vehicle/<id>` | All returned SPA HTML, not JSON               |
| Use okhttp profiles for an Android app request              | 403 for every okhttp profile                  |
| Use `gn=Berlin` for location                                | Ignored by the search endpoint                |
| Use `zip` and `rad` for location                            | Ignored by the search endpoint                |
| Parse `__NEXT_DATA__`                                       | No such payload on the blocked HTML responses |

## Current actor contract

The actor reads runtime input with `Actor.getInput()`. It does not read schema prefills or a root `INPUT.json` as runtime input.

Input fields:

- `startUrl`
- `results_wanted`, `max_pages`
- `fetch_details`
- `proxyConfiguration`

The single schema prefill and the matching default are on `startUrl`. The default URL is the canonical car search without a make or country filter; all filters come from the user-provided URL. Legacy filter input keys are accepted for compatibility but ignored with a warning, so older tasks do not fail input validation.

Local testing uses `storage/key_value_stores/default/INPUT.json`. That file is local only and is not read by cloud runs.

## Verification run

A live local run with `fetch_details` enabled produced:

```text
details_fetched=2 | details_failed=0
description chars: 3317
features: 83
images: 21
seller_address: Karl Wilhelmi str 12, DE-74889 Sinsheim
seller_latitude: 49.2552884
```

A live pagination run requested 60 BMW listings with `cn=DE`:

```text
Saved 24 listings | page 1
Saved 20 listings | page 2
Saved 16 listings | page 3
Run summary | saved=60/60 | pages=3 | stop_reason=result_target_reached
Unique listing IDs: 60
```

A live radius run with a Berlin `ll`/`rd` search URL and the BMW make filter returned listings in Schorfheide, Berlin, and Teltow.
