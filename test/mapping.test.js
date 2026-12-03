import assert from 'node:assert/strict';
import test from 'node:test';

import { collectListingsFromNodes, isValidMappedRecord, mapSearchItem } from '../src/mapping.js';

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

test('collects one record per listing without detail-only fields', () => {
    const record = mapSearchItem({ item: sampleItem, pageNumber: 2, searchId: 'search-1' });

    assert.equal(record.description, undefined);
    assert.equal(record.features, undefined);
    assert.equal(record.image_url, undefined);
    assert.equal(record.seller_name, undefined);
    assert.equal(record.seller_address, undefined);
    assert.equal(record.detail_fetched, undefined);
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

test('accepts the real compact payload shape', () => {
    const record = mapSearchItem({
        item: {
            id: 51968102643488,
            type: 'topOfPage',
            attr: { cn: 'DE', z: '33719', loc: 'Bielefeld', fr: '03/2022', pw: '353 kW (480 PS)', ml: '22.000 km', cc: '2.981 cm³', tr: 'Automatik', ecol: 'Weiß', sc: '4', c: 'SportsCar', emc: 'Euro6d', nw: '1.545 kg' },
            contact: { enumType: 'DEALER', phones: [{ uri: 'tel:+495213051500' }], rating: { count: 72, score: 4.9 } },
            price: { grs: { amount: 137911 } },
            priceRating: { rating: 'VERY_GOOD_PRICE' },
            sellerId: 451357,
            make: { localized: 'Porsche' },
            model: { localized: '992' },
            numImages: 3,
            vc: 'Car',
            category: 'Sportwagen/Coupé',
        },
        pageNumber: 1,
        searchId: 'search-2',
    });

    assert.equal(record.listing_id, 51968102643488);
    assert.equal(record.title, 'Porsche 992');
    assert.equal(record.price_eur, 137911);
    assert.equal(record.mileage_km, 22000);
    assert.equal(record.power_kw, 353);
    assert.equal(record.power_ps, 480);
    assert.equal(record.seller_phone, '+495213051500');
    assert.equal(record.seller_rating_score, 4.9);
    assert.equal(record.images_count, 3);
    assert.equal(record.vehicle_class, 'Car');
    assert.equal(record.url, 'https://suchen.mobile.de/fahrzeuge/details.html?id=51968102643488');
});
