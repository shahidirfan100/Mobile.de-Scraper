import assert from 'node:assert/strict';
import test from 'node:test';

import {
    collectImageUrls,
    collectListingsFromNodes,
    isValidMappedRecord,
    mapSearchItem,
    mergeDetailIntoRecord,
    stripHtml,
} from '../src/mapping.js';

const sampleItem = {
    id: 459169843,
    title: 'BMW X1 xDrive25e AHK Kamera Pano.Dach LED',
    shortTitle: 'BMW X1',
    subTitle: 'xDrive25e AHK Kamera Pano.Dach LED',
    make: 'BMW',
    model: 'X1',
    category: 'SUV/Geländewagen/Pickup',
    type: 'topAd',
    relativeUrl: '/auto-inserat/bmw-x1/459169843.html',
    numImages: 20,
    isVideoEnabled: false,
    hasElectricEngine: true,
    isEyeCatcher: false,
    isNew: false,
    attr: {
        cn: 'DE',
        z: '01219',
        loc: 'Dresden',
        fr: '12/2023',
        yc: '2023',
        pw: '100 kW (136 PS)',
        ft: 'Hybrid (Benzin/Elektro)',
        ml: '3.193 km',
        cc: '1.499 cm³',
        tr: 'Automatik',
        gi: '12/2026',
        ecol: 'Silber',
        eu: 'Deutsche Ausführung',
        door: '4/5',
        sc: '5',
        c: 'OffRoad',
        emc: 'Euro6',
        nw: '1.650 kg',
    },
    price: { gross: '34.900 €', grossAmount: 34900, grossCurrency: 'EUR' },
    contactInfo: {
        name: 'BMW Niederlassung Dresden',
        typeLocalized: 'Händler',
        sellerType: 'DEALER',
        country: 'DE',
        contactPhone: '+49 (0)351 84192724',
        rating: { score: 4.8, count: 9, totalCount: 197 },
        logo: { src: 'https://img.classistatic.de/api/v1/mo-prod/images/da/logo?rule=mo-80' },
    },
    priceRating: { rating: 'GOOD_PRICE', ratingLabel: 'Guter Preis', vehiclePriceOffset: 84 },
    kba: { hsn: '0005', tsn: 'DJF' },
    sealDetails: { localizedName: 'BMW Premium Selection', elements: ['24 Monate Garantie'] },
    financePlans: [
        {
            offer: {
                bankName: 'Openbank Deutschland AG',
                downPayment: 6980,
                creditTerm: 60,
                monthlyInstallment: 370,
                interestRateEffective: 5.55,
                totalAmount: 33347.22,
                finalInstallment: 11517,
            },
        },
    ],
    previewImage: {
        src: 'https://img.classistatic.de/api/v1/mo-prod/images/53/car?rule=mo-160w',
        srcSet: 'https://img.classistatic.de/api/v1/mo-prod/images/53/car?rule=mo-160w 160w, https://img.classistatic.de/api/v1/mo-prod/images/53/car?rule=mo-1024 1024w',
    },
};

test('collects one URL per unique image instead of every width variant', () => {
    const urls = collectImageUrls(sampleItem);
    assert.equal(urls.length, 1);
    assert.match(urls[0], /rule=mo-1024/);
});

test('maps a search listing into the dataset contract', () => {
    const record = mapSearchItem({ item: sampleItem, pageNumber: 2, searchId: 'search-1' });

    assert.equal(record.listing_id, 459169843);
    assert.equal(record.title, 'BMW X1 xDrive25e AHK Kamera Pano.Dach LED');
    assert.equal(record.make, 'BMW');
    assert.equal(record.model, 'X1');
    assert.equal(record.price_eur, 34900);
    assert.equal(record.registration_year, 2023);
    assert.equal(record.mileage_km, 3193);
    assert.equal(record.displacement_ccm, 1499);
    assert.equal(record.power_kw, 100);
    assert.equal(record.power_ps, 136);
    assert.equal(record.vehicle_weight_kg, 1650);
    assert.equal(record.city, 'Dresden');
    assert.equal(record.seller_type, 'DEALER');
    assert.equal(record.seller_review_count, 197);
    assert.equal(record.price_rating_label, 'Guter Preis');
    assert.equal(record.kba_hsn, '0005');
    assert.equal(record.financing_monthly_eur, 370);
    assert.equal(record.search_id, 'search-1');
    assert.equal(record.page_number, 2);
    assert.ok(record.fetched_at);
    assert.equal(isValidMappedRecord(record), true);
});

test('collects listings nested inside advertising groups', () => {
    const nodes = [
        { type: 'page1Ads', slotId: 'a' },
        { type: 'inlineAdvertising', items: [sampleItem, { ...sampleItem, id: 2 }] },
        { type: 'ad', id: 3, title: 'Audi A4' },
    ];
    const listings = collectListingsFromNodes(nodes);
    assert.deepEqual(
        listings.map((item) => item.id),
        [459169843, 2, 3],
    );
});

test('merges listing detail data without dropping search fields', () => {
    const record = mapSearchItem({ item: sampleItem, pageNumber: 1, searchId: 'search-1' });
    const merged = mergeDetailIntoRecord(record, {
        id: 459169843,
        title: 'BMW X1 xDrive25e AHK Kamera Pano.Dach LED',
        url: 'https://suchen.mobile.de/auto-inserat/bmw-x1/459169843.html',
        vehicleCondition: 'used',
        isConditionNew: false,
        htmlDescription: '<b>Antrieb</b><br><ul><li>Allrad</li></ul>',
        features: ['ABS', 'Alloy wheels'],
        attributes: [
            { label: 'Vehicle condition', value: 'Used vehicle' },
            { label: 'Mileage', value: '3,193 km' },
        ],
        galleryImages: [
            {
                src: 'https://img.classistatic.de/api/v1/mo-prod/images/53/car?rule=mo-360',
                srcSet: 'https://img.classistatic.de/api/v1/mo-prod/images/53/car?rule=mo-1600 1600w',
            },
            { src: 'https://img.classistatic.de/api/v1/mo-prod/images/99/second?rule=mo-360' },
        ],
        contactInfo: {
            name: 'BMW Niederlassung Dresden',
            address1: 'Dohnaer Strasse 99 - 101',
            address2: 'DE-01219 Dresden',
            latLong: { lat: 51.02, lon: 13.77 },
            dealerHomepageLink: 'https://home.mobile.de/BMW-DRESDEN',
            phones: [{ uri: 'tel:+4935184192724', number: '+49 351 84192724' }],
        },
        kba: { hsn: '0005', tsn: 'DJF' },
    });

    assert.equal(merged.description, 'Antrieb\nAllrad');
    assert.deepEqual(merged.features, ['ABS', 'Alloy wheels']);
    assert.equal(merged.detail_attributes.Mileage, '3,193 km');
    assert.equal(merged.seller_address, 'Dohnaer Strasse 99 - 101, DE-01219 Dresden');
    assert.equal(merged.seller_latitude, 51.02);
    assert.equal(merged.seller_homepage, 'https://home.mobile.de/BMW-DRESDEN');
    assert.equal(merged.seller_phone, '+4935184192724');
    assert.equal(merged.image_urls.length, 2);
    assert.equal(merged.detail_fetched, true);
    assert.equal(merged.price_eur, 34900);
});

test('strips HTML descriptions and decodes common entities', () => {
    assert.equal(stripHtml('<p>Klima &amp; Navi</p><ul><li>Allrad</li><li>AHK</li></ul>'), 'Klima & Navi\nAllrad\nAHK');
});
