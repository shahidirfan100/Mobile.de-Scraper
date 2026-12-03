export const hasCustomProxyUrls = (proxyConfig) =>
    Array.isArray(proxyConfig?.proxyUrls) && proxyConfig.proxyUrls.some((url) => typeof url === 'string' && url.trim());

export const isProxyRequested = (proxyConfig) =>
    Boolean(proxyConfig && typeof proxyConfig === 'object' && proxyConfig.useApifyProxy !== false);
