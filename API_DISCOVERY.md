# Mobile.de API discovery

Rebuilt 2026-12-03 from live requests. The actor reads search results pages only; individual listing pages are not requested.

## Target

Vehicle search on `https://suchen.mobile.de/fahrzeuge/search.html`.

The page is a Next.js app guarded by Akamai Bot Manager. Listings are server-rendered into the RSC flight payload embedded in the HTML as `self.__next_f.push([1, "..."])` chunks. There is no public JSON API for search.

## Selected API (primary)

`GET https://suchen.mobile.de/fahrzeuge/search.html` with the user's filters and an optional `pageNumber`.

No authentication. No cookies are required once the request is not blocked.

## Request contract

- Method: `GET`
- Transport: headful Chromium (Playwright) on the Apify `actor-node-playwright-chrome` image, running under Xvfb.
- Accepted headers: browser defaults. Nothing custom is required.
- Query params: every filter from the input URL is preserved. Pagination adds `pageNumber=<n>` and nothing else.
- Proxy: Apify residential, country `DE`. See the profile matrix for why.

Observed response: `200 text/html`, roughly 1.2 MB, containing about 114 RSC chunks.

## Response shape

The listing object is nested under the `searchResults` key:

```json
{
    "searchResults": {
        "numResultsTotal": 1586478,
        "listings": [
            {
                "id": 51968102643488,
                "type": "topOfPage",
                "attr": {
                    "cn": "DE",
                    "z": "33719",
                    "loc": "Bielefeld",
                    "fr": "03/2022",
                    "pw": "353 kW (480 PS)",
                    "ft": "Benzin",
                    "ml": "22.000 km",
                    "cc": "2.981 cm³",
                    "tr": "Automatik",
                    "ecol": "Weiß",
                    "door": "2/3",
                    "sc": "4",
                    "c": "SportsCar",
                    "emc": "Euro6d",
                    "nw": "1.545 kg"
                },
                "contact": { "enumType": "DEALER", "phones": [{ "uri": "tel:+495213051500" }], "rating": { "count": 72, "score": 4.9 } },
                "price": { "grs": { "amount": 137911 } },
                "priceRating": { "rating": "VERY_GOOD_PRICE" },
                "sellerId": 451357,
                "make": { "localized": "Porsche" },
                "model": { "localized": "992" },
                "numImages": 3,
                "vc": "Car",
                "category": "Sportwagen/Coupé"
            }
        ],
        "searchId": "057ce707-b5a8-c020-6485-b4afe0092778",
        "pageNumber": 1
    }
}
```

A separate `"searchResults": [{ "id": "..." }]` array also exists for an AI summary widget. It has no `listings` key and is ignored.

The search payload has no image URLs, no seller name, no description, and no equipment list. Those exist only on the detail page, which this actor deliberately does not request.

## Pagination

- `pageNumber=1` is the default; `pageNumber=2` etc. return the next slice.
- Page 1 returned 24 listings (top ads included), page 2 returned 20.
- Stop on `results_wanted`, `max_pages`, or when `pageNumber >= ceil(numResultsTotal / 20)`.
- The actor already limits results and pages from input.

## Field mapping

| Dataset field | Source |
| --- | --- |
| `listing_id` | `listing.id` |
| `title` | `make.localized + model.localized`, or `title`/`shortTitle` |
| `price_eur` | `price.grs.amount` (`price.grossAmount` on older shapes) |
| `first_registration` / `registration_year` | `attr.fr` |
| `mileage_km` | `attr.ml` |
| `power_kw` / `power_ps` | `attr.pw` |
| `fuel_type` / `transmission` | `attr.ft` / `attr.tr` |
| `city` / `postal_code` / `country_code` | `attr.loc` / `attr.z` / `attr.cn` |
| `seller_id` / `seller_type` | `sellerId` / `contact.enumType` |
| `seller_phone` / `seller_rating_*` | `contact.phones` / `contact.rating` |
| `images_count` | `numImages` |

## Transport profile matrix

Same URL, same input, one variable per row. All dates 2026-12-03 unless noted.

| # | Client | IP | Result |
| --- | --- | --- | --- |
| 1 | impit `chrome` / `firefox` | local residential | 403 |
| 2 | Playwright Chromium, headless | local residential | 403 |
| 3 | Playwright Chromium, headful | local residential | 403 |
| 4 | Playwright Chromium, headful | Apify datacenter | 403 |
| 5 | Playwright Chromium, headful | Apify residential, random country | Akamai interstitial challenge; passes after a fresh proxy session |
| 6 | Playwright Chromium, headful | Apify residential, `DE` | **200, listings returned** (winning row, after retry) |
| 7 | Camoufox/Firefox, headless and headful | Apify residential | 403 hard block |
| 8 | Playwright Chromium, headful, without proxy | Apify datacenter | 403 |

Interpretation: Akamai scores the client fingerprint. A real Chromium engine is accepted; impit, headless Chromium and Camoufox are not. Proxy IP reputation decides whether the page is served, challenged, or hard-blocked. The actor therefore retries blocked pages with a new residential session, up to five attempts.

## Speed and stealth settings

- One document request per results page. No detail requests.
- Images, media, and fonts are aborted before download; only HTML, scripts, styles and XHR load.
- Payload polling every 250 ms; a healthy page is accepted on the first read after DOM content loaded.
- A challenge page is abandoned after 7 s and retried on a new session instead of waiting out the 15 s cap.
- Inter-page delay is 120-300 ms.
- Context locale `de-DE`, timezone `Europe/Berlin`, 1366x900 viewport, Chrome-matching user agent, automation flags removed, `navigator.webdriver` masked.

## Rejected candidates

| Candidate | Result |
| --- | --- |
| `suchen.mobile.de/consumer/api/search/srp` | 403, retired in November 2026 |
| `suchen.mobile.de/consumer/api/search/vip` | 403, retired |
| `www.mobile.de/fahrzeuge/search.html` | 403 |
| Plain HTTP clients with browser headers | 403 for every browser profile tested |

## Failure log

| Date | Symptom | Cause | Fix |
| --- | --- | --- | --- |
| 2026-11-19 | Empty datasets, then 403 on every request | Consumer JSON search endpoints retired | Read the SSR page instead |
| 2026-12-03 | Every run failed at the first request | Account UNBLOCKER quota exhausted (`PROXY_UNBLOCKER` disabled), actor defaulted to UNBLOCKER | Removed UNBLOCKER dependency; residential proxy default |
| 2026-12-03 | Web page fetched but "page did not contain listing data" | Wait loop matched the marker against raw HTML; the payload is escaped inside the RSC script | Decode the flight text before matching |
| 2026-12-03 | `page.content` threw mid-run | Akamai challenge page navigates itself away while being read | Read with a catch and poll until the payload appears |
| 2026-12-03 | Challenge page treated as a permanent parse failure | Challenge shell classified as `invalid_body`, not retried | Classify challenge pages as blocked and retry with a fresh proxy session |
| 2026-12-03 | Detail requests blocked and slowed runs | Per-listing detail pages raised request volume and block rate | Removed detail fetching and its fields |

## Verification runs

| Run | Input | Result |
| --- | --- | --- |
| `Ab6h9EGl0FX3zPIUv` | Default search, 5 results, residential DE | Succeeded, 5 items |
| `jhx1EozaGYdpHK6QT` | Empty input (actor defaults) | Succeeded, 20 items, 46 s |
| `MaGnkGcWLdzmJOJ9l` | Empty input, build 3.1.2 | Succeeded, 20 items, 46 s |
| `Acgj5EIHYeH7JOZoB` | Listings only, 20 results, build 3.2.1 | Succeeded, 20 items, 30 s total |
| `Pxu6IfoDZRz0QzC4b` | BMW, 100 results across 6 pages | Succeeded, 100 items, 35 s total, no detail requests |
