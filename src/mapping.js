import { SEARCH_PAGE_HOST } from './search-filters.js';

const IMAGE_RULE = 'mo-1024';

const HTML_ENTITIES = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
    auml: 'ä',
    ouml: 'ö',
    uuml: 'ü',
    Auml: 'Ä',
    Ouml: 'Ö',
    Uuml: 'Ü',
    szlig: 'ß',
    euro: '€',
};

const firstDefined = (...values) => values.find((value) => value !== undefined && value !== null && value !== '');

const toFiniteNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
};

const toPositiveNumber = (value) => {
    const number = toFiniteNumber(value);
    return number !== undefined && number > 0 ? number : undefined;
};

const maybeInteger = (value) => {
    if (typeof value === 'number') return Number.isInteger(value) ? value : undefined;
    if (typeof value !== 'string') return undefined;
    const number = Number(value.trim());
    return Number.isInteger(number) ? number : undefined;
};

const getText = (value) => {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value?.localized === 'string' && value.localized.trim()) return value.localized.trim();
    if (typeof value?.label === 'string' && value.label.trim()) return value.label.trim();
    if (typeof value?.value === 'string' && value.value.trim()) return value.value.trim();
    return undefined;
};

const parseIntegerText = (value) => {
    if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : undefined;
    if (typeof value !== 'string') return undefined;
    const digits = value.replace(/[^\d-]/g, '');
    if (!digits) return undefined;
    const number = Number(digits);
    return Number.isFinite(number) ? number : undefined;
};

const parseDecimalText = (value) => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value !== 'string') return undefined;
    const normalized = value
        .replace(/\s/g, '')
        .replace(/\./g, '')
        .replace(',', '.')
        .replace(/[^\d.-]/g, '');
    if (!normalized) return undefined;
    const number = Number(normalized);
    return Number.isFinite(number) ? number : undefined;
};

const parsePower = (value) => {
    const text = getText(value);
    if (!text) return {};
    const kw = text.match(/(\d+(?:[.,]\d+)?)\s*kW/i);
    const ps = text.match(/(\d+(?:[.,]\d+)?)\s*PS/i);
    return {
        power_kw: kw ? Number(kw[1].replace(',', '.')) : undefined,
        power_ps: ps ? Number(ps[1].replace(',', '.')) : undefined,
    };
};

const parseSrcSetUrls = (srcSet) => {
    if (typeof srcSet !== 'string' || !srcSet.trim()) return [];
    return srcSet
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean);
};

const toImageUrl = (value) => {
    let url = typeof value === 'string' ? value.trim() : '';
    if (!url) return undefined;
    if (url.startsWith('//')) url = `https:${url}`;
    else if (url.startsWith('img.classistatic.de/')) url = `https://${url}`;
    else if (!/^https?:\/\//i.test(url)) return undefined;

    try {
        const parsed = new URL(url);
        if (parsed.hostname.endsWith('classistatic.de')) {
            parsed.searchParams.set('rule', IMAGE_RULE);
        }
        return parsed.toString();
    } catch {
        return undefined;
    }
};

export const collectImageUrls = (item) => {
    const urls = [];
    const seen = new Set();

    const add = (value) => {
        const url = toImageUrl(value);
        if (!url) return;
        let key = url;
        try {
            const parsed = new URL(url);
            key = `${parsed.origin}${parsed.pathname}`;
        } catch {
            // Keep the full URL as the key.
        }
        if (seen.has(key)) return;
        seen.add(key);
        urls.push(url);
    };

    add(item?.previewImage?.src);
    for (const url of parseSrcSetUrls(item?.previewImage?.srcSet)) add(url);

    for (const thumb of Array.isArray(item?.previewThumbnails) ? item.previewThumbnails : []) {
        add(thumb?.src);
        for (const url of parseSrcSetUrls(thumb?.srcSet)) add(url);
    }

    for (const image of Array.isArray(item?.galleryImages) ? item.galleryImages : []) {
        add(image?.src);
        for (const url of parseSrcSetUrls(image?.srcSet)) add(url);
    }
    add(item?.ogImage?.src);

    return urls;
};

export const stripHtml = (html) => {
    if (typeof html !== 'string' || !html.trim()) return undefined;
    const decoded = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|ul|ol|div|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
            const key = String(entity).toLowerCase();
            if (key.startsWith('#x')) return String.fromCodePoint(Number.parseInt(key.slice(2), 16));
            if (key.startsWith('#')) return String.fromCodePoint(Number.parseInt(key.slice(1), 10));
            return HTML_ENTITIES[key] ?? match;
        })
        .replace(/[ \t]+/g, ' ')
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return decoded || undefined;
};

const toListingUrl = (relativeUrl, listingId) => {
    const numericId = maybeInteger(listingId);
    if (numericId !== undefined) {
        return `https://${SEARCH_PAGE_HOST}/fahrzeuge/details.html?id=${numericId}`;
    }
    if (typeof relativeUrl === 'string' && relativeUrl.trim()) {
        try {
            return new URL(relativeUrl, `https://${SEARCH_PAGE_HOST}`).toString();
        } catch {
            // Ignore malformed relative URLs.
        }
    }
    return undefined;
};

const getContactPhone = (contact) => {
    if (typeof contact?.contactPhone === 'string' && contact.contactPhone.trim()) return contact.contactPhone.trim();
    if (Array.isArray(contact?.phones)) {
        const phone = contact.phones.find((entry) => typeof entry?.uri === 'string' && entry.uri.startsWith('tel:'));
        if (phone) return phone.uri.replace(/^tel:/i, '');
        const typed = contact.phones.find((entry) => typeof entry?.number === 'string' && entry.number.trim());
        if (typed) return typed.number.trim();
    }
    return undefined;
};

const getItemTitle = (item) => {
    if (typeof item?.title === 'string' && item.title.trim()) return item.title.trim();
    const parts = [item?.shortTitle, item?.subTitle]
        .filter((part) => typeof part === 'string' && part.trim())
        .map((part) => part.trim());
    if (parts.length) return parts.join(' ');
    const localized = [getText(item?.make), getText(item?.model)].filter(Boolean);
    return localized.length ? localized.join(' ') : undefined;
};

const isRealListingItem = (item) =>
    Boolean(item && typeof item === 'object' && maybeInteger(item.id) !== undefined && getItemTitle(item));

export const collectListingsFromNodes = (nodes) => {
    const out = [];
    const visited = new WeakSet();

    const visit = (node) => {
        if (!node || typeof node !== 'object' || visited.has(node)) return;
        visited.add(node);

        if (Array.isArray(node)) {
            for (const child of node) visit(child);
            return;
        }
        if (isRealListingItem(node)) {
            out.push(node);
            return;
        }
        for (const value of Object.values(node)) {
            if (value && typeof value === 'object') visit(value);
        }
    };

    visit(nodes);
    return out;
};

export const compactValue = (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed === '' ? undefined : trimmed;
    }
    if (Array.isArray(value)) {
        const cleaned = value.map((entry) => compactValue(entry)).filter((entry) => entry !== undefined);
        return cleaned.length ? cleaned : undefined;
    }
    if (typeof value === 'object') {
        const cleaned = {};
        for (const [key, nested] of Object.entries(value)) {
            const nestedValue = compactValue(nested);
            if (nestedValue !== undefined) cleaned[key] = nestedValue;
        }
        return Object.keys(cleaned).length ? cleaned : undefined;
    }
    return value;
};

const getFinancePlan = (item) => {
    if (item?.financePlan && typeof item.financePlan === 'object') return item.financePlan;
    if (Array.isArray(item?.financePlans) && item.financePlans.length) return item.financePlans[0];
    return undefined;
};

const getRegistrationYear = (item) => {
    const explicitYear = maybeInteger(item?.attr?.yc);
    if (explicitYear !== undefined) return explicitYear;
    const firstRegistration = item?.attr?.fr;
    if (typeof firstRegistration !== 'string') return undefined;
    return maybeInteger(firstRegistration.split('/').at(-1));
};

export const mapSearchItem = ({ item, pageNumber, searchId }) => {
    const power = parsePower(item?.attr?.pw);
    const plan = getFinancePlan(item);
    const offer = plan?.offer || {};
    const images = collectImageUrls(item);
    const contact = item?.contactInfo || {};
    const priceRating = item?.priceRating;
    const seal = item?.sealDetails;
    const delivery = item?.nationalDelivery;

    const mapped = {
        listing_id: maybeInteger(item?.id),
        title: getItemTitle(item),
        make: getText(item?.make),
        model: getText(item?.model),
        category: item?.category,
        vehicle_type: item?.type,
        segment: item?.segment,
        vehicle_class: item?.vc,
        url: toListingUrl(item?.relativeUrl, item?.id),
        price_eur: firstDefined(toFiniteNumber(item?.price?.grossAmount), toFiniteNumber(item?.price?.grs?.amount)),
        price_currency: firstDefined(item?.price?.grossCurrency, item?.price?.grs?.currency),
        price_label: item?.price?.gross,
        price_net_eur: toFiniteNumber(item?.price?.netAmount),
        price_vat: item?.price?.vat,
        first_registration: item?.attr?.fr,
        registration_year: getRegistrationYear(item),
        mileage_km: parseIntegerText(item?.attr?.ml),
        power_kw: power.power_kw,
        power_ps: power.power_ps,
        displacement_ccm: parseIntegerText(item?.attr?.cc),
        fuel_type: item?.attr?.ft,
        transmission: item?.attr?.tr,
        body_type_code: item?.attr?.c,
        condition_label: item?.attr?.subc,
        color: item?.attr?.ecol,
        doors: item?.attr?.door,
        seats_count: parseIntegerText(item?.attr?.sc),
        inspection_valid_until: item?.attr?.gi,
        euro_emission_class: item?.attr?.emc,
        co2_class: item?.attr?.co2class,
        fuel_consumption_l_100km: parseDecimalText(item?.attr?.csmpt),
        co2_emission_g_km: parseDecimalText(item?.attr?.emiss),
        vehicle_weight_kg: parseIntegerText(item?.attr?.nw),
        german_version: item?.attr?.eu,
        city: item?.attr?.loc,
        postal_code: item?.attr?.z,
        country_code: item?.attr?.cn,
        seller_id: maybeInteger(item?.sellerId),
        seller_name: contact.name,
        seller_type: firstDefined(contact.sellerType, contact.enumType),
        seller_type_label: contact.typeLocalized,
        seller_phone: getContactPhone(contact),
        seller_rating_score: toFiniteNumber(contact.rating?.score),
        seller_rating_count: maybeInteger(contact.rating?.count),
        seller_review_count: maybeInteger(contact.rating?.totalCount),
        seller_country: contact.country,
        seller_logo_url: contact.logo?.src,
        seller_address: contact.location,
        seller_badge: seal?.localizedName,
        seller_badge_benefits: seal?.elements,
        image_url: images[0],
        image_urls: images,
        collected_images_count: images.length,
        images_count: maybeInteger(item?.numImages),
        has_video: item?.isVideoEnabled,
        has_electric_engine: item?.hasElectricEngine,
        is_eye_catcher: item?.isEyeCatcher,
        is_new: item?.isNew,
        three_sixty: item?.threeSixty,
        highlights: item?.highlights,
        badges: item?.badges,
        delivery_option: item?.deliveryOption,
        delivery_radius_km: delivery?.radius,
        delivery_fee_eur: toFiniteNumber(delivery?.fee?.amount),
        price_rating: priceRating?.rating,
        price_rating_label: priceRating?.ratingLabel,
        price_rating_offset_eur: toFiniteNumber(priceRating?.vehiclePriceOffset),
        kba_hsn: item?.kba?.hsn,
        kba_tsn: item?.kba?.tsn,
        leasing_rate_eur: toPositiveNumber(item?.leasingRate),
        is_financing_available: item?.isFinancingAvailable,
        financing_monthly_eur: toFiniteNumber(offer.monthlyInstallment),
        financing_term_months: maybeInteger(offer.creditTerm),
        financing_down_payment_eur: toFiniteNumber(offer.downPayment),
        financing_bank: offer.bankName,
        financing_interest_rate_effective: toFiniteNumber(offer.interestRateEffective),
        financing_total_amount_eur: toFiniteNumber(offer.totalAmount),
        financing_final_installment_eur: toFiniteNumber(offer.finalInstallment),
        checkout_url: item?.checkoutLink,
        search_id: searchId,
        page_number: pageNumber,
        fetched_at: new Date().toISOString(),
    };

    return compactValue(mapped);
};

export const isValidMappedRecord = (record) =>
    Boolean(
        record &&
            maybeInteger(record.listing_id) !== undefined &&
            typeof record.title === 'string' &&
            record.title.trim(),
    );

export const mergeDetailIntoRecord = (record, ad) => {
    if (!record || !ad || typeof ad !== 'object') return record;

    const contact = ad.contactInfo || {};
    const attributes = {};
    for (const entry of Array.isArray(ad.attributes) ? ad.attributes : []) {
        const label = getText(entry?.label);
        const value = getText(entry?.value);
        if (label && value) attributes[label] = value;
    }

    const detailImages = collectImageUrls({
        galleryImages: ad.galleryImages,
        previewImage: ad.ogImage,
        previewThumbnails: ad.mediaGallery?.thumbnails,
    });
    const plan = getFinancePlan(ad);
    const offer = plan?.offer || {};
    const { priceRating, sealDetails: seal } = ad;
    const address = [getText(contact.address1), getText(contact.address2)].filter(Boolean).join(', ');

    const merged = {
        ...record,
        url: getText(ad.url) || record.url,
        title: getText(ad.title) || record.title,
        make: getText(ad.make) || record.make,
        model: getText(ad.model) || record.model,
        category: getText(ad.category) || record.category,
        vehicle_condition: getText(ad.vehicleCondition) || record.vehicle_condition,
        is_new: firstDefined(ad.isConditionNew, ad.isNew, record.is_new),
        description: stripHtml(ad.htmlDescription) || record.description,
        features: Array.isArray(ad.features)
            ? ad.features.filter((entry) => typeof entry === 'string')
            : record.features,
        detail_attributes: Object.keys(attributes).length ? attributes : record.detail_attributes,
        kba_hsn: ad.kba?.hsn || record.kba_hsn,
        kba_tsn: ad.kba?.tsn || record.kba_tsn,
        price_rating: priceRating?.rating || record.price_rating,
        price_rating_label: priceRating?.ratingLabel || record.price_rating_label,
        price_rating_offset_eur: toFiniteNumber(priceRating?.vehiclePriceOffset) ?? record.price_rating_offset_eur,
        seller_name: contact.name || record.seller_name,
        seller_type: firstDefined(contact.sellerType, record.seller_type),
        seller_type_label: contact.typeLocalized || record.seller_type_label,
        seller_phone: getContactPhone(contact) || record.seller_phone,
        seller_rating_score: toFiniteNumber(contact.rating?.score) ?? record.seller_rating_score,
        seller_rating_count: maybeInteger(contact.rating?.count) ?? record.seller_rating_count,
        seller_review_count: maybeInteger(contact.rating?.totalCount) ?? record.seller_review_count,
        seller_country: contact.country || record.seller_country,
        seller_logo_url: contact.logo?.src || record.seller_logo_url,
        seller_address: address || record.seller_address,
        seller_latitude: toFiniteNumber(contact.latLong?.lat),
        seller_longitude: toFiniteNumber(contact.latLong?.lon),
        seller_homepage: getText(contact.dealerHomepageLink),
        seller_since: getText(contact.withMobileSince),
        seller_badge: seal?.localizedName || record.seller_badge,
        seller_badge_benefits: seal?.elements || record.seller_badge_benefits,
        leasing_rate_eur: toPositiveNumber(ad.leasingRate) ?? record.leasing_rate_eur,
        financing_monthly_eur: toFiniteNumber(offer.monthlyInstallment) ?? record.financing_monthly_eur,
        financing_term_months: maybeInteger(offer.creditTerm) ?? record.financing_term_months,
        financing_down_payment_eur: toFiniteNumber(offer.downPayment) ?? record.financing_down_payment_eur,
        financing_bank: offer.bankName || record.financing_bank,
        financing_interest_rate_effective:
            toFiniteNumber(offer.interestRateEffective) ?? record.financing_interest_rate_effective,
        financing_total_amount_eur: toFiniteNumber(offer.totalAmount) ?? record.financing_total_amount_eur,
        financing_final_installment_eur:
            toFiniteNumber(offer.finalInstallment) ?? record.financing_final_installment_eur,
        images_count: maybeInteger(ad.numImages) ?? record.images_count,
        detail_fetched: true,
    };

    if (detailImages.length) {
        merged.image_urls = detailImages;
        [merged.image_url] = detailImages;
        merged.collected_images_count = detailImages.length;
    }

    return compactValue(merged);
};
