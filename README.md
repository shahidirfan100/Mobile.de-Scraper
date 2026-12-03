## What does Mobile.de Vehicle Scraper do?

Mobile.de Vehicle Scraper collects vehicle listings from a Mobile.de search results URL. Build the filters you need on Mobile.de, paste the results URL, choose how many listings and pages to collect, and receive structured records with vehicle specifications, prices, seller contact data, financing information, and direct listing links.

Each search page returns a full batch of listings in one request. The actor does not open individual listing pages, so a run stays fast and avoids the extra requests that get blocked.

Use the dataset for automotive market research, price comparison, dealer inventory monitoring, vehicle sourcing, lead generation, and recurring market snapshots.

## Why use Mobile.de Vehicle Scraper?

- **Search URL workflow** - Build the exact search on Mobile.de, copy the results URL, and run it without recreating every filter.
- **URL-based filters** - Apply make, model, location radius, year, price, or country on Mobile.de and paste the results URL. Every filter in the URL is preserved.
- **Fast collection** - One request per results page. Twenty listings usually arrive in a few seconds, and larger runs scale by page, not by listing.
- **Vehicle market data** - Collect make, model, price, registration, mileage, power, fuel type, transmission, body type, emissions, weight, and other published specifications.
- **Seller and location data** - Capture seller type, phone numbers, ratings, country, city, and postal code.
- **Inventory monitoring** - Schedule repeat runs and compare prices, mileage, and available listings over time.
- **Clean records** - Duplicate listings are removed, filter mismatches are skipped, and fields that Mobile.de does not publish are omitted from the record.
- **Recovery on blocked pages** - When Mobile.de rejects a request, the actor retries with a fresh residential proxy session and keeps the run moving.

## What data can you extract from Mobile.de?

Each dataset item represents one vehicle listing. The actor keeps a field when Mobile.de provides a usable value.

| Field                              | Type    | Description                                       |
| ---------------------------------- | ------- | ------------------------------------------------- |
| `listing_id`                       | Number  | Unique Mobile.de listing identifier.              |
| `title`                            | String  | Vehicle listing title.                            |
| `make`                             | String  | Vehicle manufacturer.                             |
| `model`                            | String  | Vehicle model.                                    |
| `category`                         | String  | Vehicle category or body-style label.             |
| `vehicle_type`                     | String  | Listing placement such as top ad or standard ad.  |
| `segment`                          | String  | Vehicle segment.                                  |
| `vehicle_class`                    | String  | Mobile.de vehicle class.                          |
| `url`                              | String  | Canonical Mobile.de detail page URL.              |
| `price_eur`                        | Number  | Gross listing price as a number.                  |
| `price_currency`                   | String  | Currency reported by the listing.                 |
| `price_label`                      | String  | Formatted price as shown on Mobile.de.           |
| `price_net_eur`                    | Number  | Net price when published.                         |
| `price_vat`                        | String  | VAT label when published.                         |
| `first_registration`               | String  | First-registration value such as `12/2023`.       |
| `registration_year`                | Number  | Parsed registration year.                         |
| `mileage_km`                       | Number  | Mileage in kilometres.                            |
| `power_kw`                         | Number  | Engine power in kilowatts.                        |
| `power_ps`                         | Number  | Engine power in PS.                               |
| `displacement_ccm`                 | Number  | Engine displacement in cubic centimetres.         |
| `fuel_type`                        | String  | Fuel type.                                        |
| `transmission`                     | String  | Transmission type.                                |
| `body_type_code`                   | String  | Mobile.de body-type classification.               |
| `condition_label`                  | String  | Vehicle condition label when published.           |
| `color`                            | String  | Exterior colour.                                  |
| `doors`                            | String  | Door configuration.                               |
| `seats_count`                      | Number  | Number of seats.                                  |
| `inspection_valid_until`           | String  | Inspection validity when published.               |
| `euro_emission_class`              | String  | Euro emission class.                              |
| `co2_class`                        | String  | CO2 class when published.                         |
| `fuel_consumption_l_100km`         | Number  | Combined fuel consumption when published.         |
| `co2_emission_g_km`                | Number  | CO2 emissions per kilometre when published.       |
| `vehicle_weight_kg`                | Number  | Vehicle weight in kilograms.                      |
| `german_version`                   | String  | German-market version label when published.       |
| `city`                             | String  | Listing location city.                            |
| `postal_code`                      | String  | Listing postal code.                              |
| `country_code`                     | String  | Listing country code.                             |
| `seller_id`                        | Number  | Seller identifier when published.                 |
| `seller_type`                      | String  | Seller category such as dealer or private seller. |
| `seller_type_label`                | String  | Translated seller category when published.        |
| `seller_phone`                     | String  | Seller phone number when published.               |
| `seller_rating_score`              | Number  | Seller rating score.                              |
| `seller_rating_count`              | Number  | Number of seller ratings.                         |
| `seller_review_count`              | Number  | Total review count when published.                |
| `seller_country`                   | String  | Seller country code.                              |
| `images_count`                     | Number  | Image count announced by Mobile.de.               |
| `has_video`                        | Boolean | Whether a video is available.                     |
| `has_electric_engine`              | Boolean | Whether the listing has an electric engine.       |
| `is_eye_catcher`                   | Boolean | Whether the listing is highlighted.               |
| `is_new`                           | Boolean | Whether the listing is marked as new.             |
| `three_sixty`                      | Boolean | Whether a 360-degree view is available.           |
| `highlights`                       | Array   | Listing highlight labels.                         |
| `badges`                           | Array   | Listing badges.                                   |
| `delivery_option`                  | String  | Delivery label when published.                    |
| `delivery_radius_km`               | String  | Delivery radius when published.                   |
| `delivery_fee_eur`                 | Number  | Delivery fee when published.                      |
| `price_rating`                     | String  | Price rating code.                                |
| `price_rating_label`               | String  | Human-readable price rating.                      |
| `price_rating_offset_eur`          | Number  | Difference from the market price estimate.        |
| `kba_hsn`                          | String  | German KBA manufacturer key.                      |
| `kba_tsn`                          | String  | German KBA model key.                             |
| `leasing_rate_eur`                 | Number  | Leasing rate when published.                      |
| `is_financing_available`           | Boolean | Whether financing is offered.                     |
| `financing_monthly_eur`            | Number  | Monthly financing instalment.                     |
| `financing_term_months`            | Number  | Financing term in months.                         |
| `financing_down_payment_eur`       | Number  | Down payment amount.                              |
| `financing_bank`                   | String  | Financing bank name.                              |
| `financing_interest_rate_effective`| Number  | Effective interest rate.                          |
| `financing_total_amount_eur`       | Number  | Total financing amount.                           |
| `financing_final_installment_eur`  | Number  | Final instalment amount.                          |
| `checkout_url`                     | String  | Mobile.de checkout link when published.           |
| `search_id`                        | String  | Search-result batch identifier.                   |
| `page_number`                      | Number  | Result page where the listing was found.          |
| `fetched_at`                       | String  | UTC timestamp for the collected record.           |

## How to use Mobile.de Vehicle Scraper

1. Open the actor on Apify Store.
2. Build the search you want on Mobile.de, including make, model, location radius, year, price, and country, then paste the results URL into `startUrl`.
3. Set `results_wanted` and `max_pages` for the size of the collection.
4. Run the actor and review the dataset preview.
5. Download the results or connect the dataset to your workflow.

The actor accepts Mobile.de hosts such as `suchen.mobile.de`, `www.mobile.de`, and `m.mobile.de`, then normalizes the request to the canonical `suchen.mobile.de` search page. Every filter in `startUrl` is preserved, including make, model, location radius, year, price, and country. The URL is the only source of search filters; the actor does not add filters of its own.

The actor confirms the page number returned by Mobile.de before it saves records. Listings that fall outside the requested make, country, year, or price range in the URL are skipped. If Mobile.de keeps returning the wrong page, the request is retried and the actor fails with a clear message.

## Input Parameters

| Parameter            | Type    | Required | Default                    | Description                                                                                                                                              |
| -------------------- | ------- | -------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startUrl`           | String  | No       | Canonical car search page  | Public Mobile.de search results URL. Every filter in the URL is preserved.                                                                               |
| `results_wanted`     | Integer | No       | `20`                       | Maximum number of listings to save. Accepted range is 1 to 2000.                                                                                         |
| `max_pages`          | Integer | No       | `50`                       | Maximum result pages to scan. Accepted range is 1 to 50. The actor may raise a smaller value when more pages are needed for the requested result count.  |
| `proxyConfiguration` | Object  | No       | Apify residential, Germany | Mobile.de rejects datacenter traffic. The default German residential proxy keeps runs working; use your own residential proxy if you prefer.             |

Legacy filter fields from older versions (`make`, `model`, `year`, `price`, `country`, `location`, `latitude`, `longitude`, `radius_km`) are accepted but ignored so existing tasks keep running; put every filter in `startUrl`.

## Usage Examples

### Collect BMW listings in Germany

Run the filtered search URL from Mobile.de.

```json
{
    "startUrl": "https://suchen.mobile.de/fahrzeuge/search.html?isSearchRequest=true&s=Car&vc=Car&ms=3500%3B%3B%3B&cn=DE",
    "results_wanted": 100,
    "max_pages": 5
}
```

### Search around Berlin with year and price filters

Apply the make, radius, year, price, and country on Mobile.de and paste the complete URL.

```json
{
    "startUrl": "https://suchen.mobile.de/fahrzeuge/search.html?isSearchRequest=true&s=Car&vc=Car&ms=3500%3B%3B%3B&ll=52.532%2C13.3848&rd=50&gn=Berlin&fr=2020%3A2024&p=10000%3A30000&cn=DE",
    "results_wanted": 60,
    "max_pages": 3
}
```

### Large inventory snapshot

Scan more pages when you need a wide market picture. Each page adds one request.

```json
{
    "startUrl": "https://suchen.mobile.de/fahrzeuge/search.html?isSearchRequest=true&s=Car&vc=Car&cn=DE",
    "results_wanted": 500,
    "max_pages": 25
}
```

## Sample Output

Fields that are not published for a listing are omitted from that record.

```json
{
    "listing_id": 45414171665888,
    "title": "Mercedes-Benz CLA 200 Shooting Brake",
    "make": "Mercedes-Benz",
    "model": "CLA 200 Shooting Brake",
    "category": "Kombi",
    "vehicle_type": "topOfPage",
    "vehicle_class": "Car",
    "url": "https://suchen.mobile.de/fahrzeuge/details.html?id=45414171665888",
    "price_eur": 26990,
    "price_currency": "EUR",
    "first_registration": "12/2023",
    "registration_year": 2023,
    "mileage_km": 25174,
    "power_kw": 120,
    "power_ps": 163,
    "fuel_type": "Hybrid (Benzin/Elektro)",
    "transmission": "Automatik",
    "body_type_code": "EstateCar",
    "color": "Schwarz",
    "doors": "4/5",
    "seats_count": 5,
    "euro_emission_class": "Euro6d",
    "city": "Lilienthal",
    "postal_code": "28865",
    "country_code": "DE",
    "seller_id": 470666,
    "seller_type": "DEALER",
    "seller_phone": "+4921195985323",
    "seller_rating_score": 4.2,
    "seller_rating_count": 54,
    "images_count": 27,
    "has_electric_engine": true,
    "price_rating": "REASONABLE_PRICE",
    "page_number": 1,
    "fetched_at": "2026-12-03T10:07:14.000Z"
}
```

## Tips for Best Results

- **Use a complete search URL** - Apply the important filters, including make, model, location radius, year, price, and country, on Mobile.de before copying the results URL.
- **Start with a small run** - Test 20 listings and a few pages before increasing the collection size.
- **Use a location radius** - Apply the city, postal code, or radius on Mobile.de and paste the results URL. The actor preserves the radius search exactly as Mobile.de encoded it.
- **Match the limits to the goal** - `results_wanted` controls saved records, while `max_pages` controls how far the search is traversed.
- **Review source availability** - Seller phones, ratings, financing values, and technical fields vary by listing. `images_count` is Mobile.de's announced total.
- **Report changes** - Public marketplace pages can change. Use the Issues tab when a field that was previously available stops appearing.

## Integrations and Export Formats

| Integration or format | Use                                                                           |
| --------------------- | ----------------------------------------------------------------------------- |
| Google Sheets         | Review prices, inventory, sellers, and regional comparisons in a spreadsheet. |
| Airtable              | Maintain a searchable vehicle and dealer database.                            |
| Webhooks              | Notify another service when a run completes.                                  |
| Make or Zapier        | Trigger alerts, reports, enrichment, or follow-up workflows.                  |
| Apify API             | Retrieve datasets programmatically for applications and scheduled jobs.       |
| JSON                  | Feed structured records into applications, scripts, or AI workflows.          |
| CSV                   | Analyze listings in spreadsheet software.                                     |
| Excel                 | Share formatted vehicle research and inventory reports.                       |
| XML                   | Connect results to systems that require XML data.                             |

## Frequently Asked Questions

### Can I scrape a filtered Mobile.de search?

Yes. Create the filtered search on Mobile.de and paste the public results URL into `startUrl`. The actor keeps the make, model, location radius, year, price, and country filters in the URL and checks that the returned page matches them.

### How does the location filter work?

Mobile.de radius search uses coordinates encoded in the URL. Set the city, postal code, or radius on Mobile.de, then paste the resulting results URL into `startUrl`. The actor preserves `ll`, `rd`, and `gn` exactly as Mobile.de produced them and verifies the returned radius center.

### How many listings can I collect?

You can request up to 2,000 saved listings per run. The actual count depends on the listings available in your search and the 50-page search limit.

### Does the actor open each listing page?

No. Every record comes from the search results page in one request. That keeps runs fast and avoids the individual listing pages, which are more likely to be blocked.

### Why are some fields missing?

Fields are missing when a listing or seller does not publish the corresponding information. Images, descriptions, equipment lists, and dealer addresses are not part of the search results, so they are not collected. The actor omits unavailable values instead of filling them with guesses.

### What happens when Mobile.de blocks a page?

When Mobile.de returns a challenge or block page, the actor retries that page with a fresh residential proxy session. A page that still fails is skipped so the rest of the run can continue, and the summary reports the skipped page. A run with no saved data fails with the reason, while a run with saved data keeps the partial dataset and logs a warning.

### Do I need a proxy?

The actor uses the Apify residential proxy in Germany by default, so no setup is needed. Mobile.de rejects datacenter IPs. If you supply your own proxy in `proxyConfiguration`, use a residential proxy capable of loading German pages. Setting `{"useApifyProxy": false}` connects directly, which Mobile.de normally blocks.

### Can I run this Actor on a schedule?

Yes. Create an Apify schedule for hourly, daily, weekly, or another interval, then compare saved datasets for price and inventory changes.

### Can I export Mobile.de data to CSV or Excel?

Yes. Apify datasets can be downloaded as CSV, Excel, JSON, XML, and other supported formats.

### Is it legal to collect Mobile.de listings?

You are responsible for complying with Mobile.de terms, applicable laws, privacy requirements, and restrictions connected to your use of the data. Use public listing information responsibly, especially when seller contact details are included.

## Related Actors

- [Autotrader.ca Scraper](https://apify.com/shahidirfan/autotrader-scraper) - Collect vehicle listings, prices, mileage, seller details, VIN information, and images from Autotrader Canada.
- [IAAI Vehicles Scraper](https://apify.com/shahidirfan/iaai-vehicles-scraper) - Collect vehicle auction listings, lot information, condition data, damage details, and pricing from IAAI.
- [Bid.cars Scraper](https://apify.com/shahidirfan/bid-cars-scraper) - Collect vehicle auction details, current bids, sale timers, VINs, and seller information from Bid.cars.
- [Gumtree Scraper](https://apify.com/shahidirfan/gumtree-scraper) - Collect classified listings, including motors listings, with prices, locations, seller labels, descriptions, and media links.

## Support

For issues, field requests, or feature suggestions, use the Issues tab on the Actor page in Apify Console.

## Legal Notice

This Actor is intended for legitimate collection and analysis of publicly available vehicle listing information. Users are responsible for their search inputs, data use, privacy practices, compliance with applicable laws, and compliance with Mobile.de terms.
