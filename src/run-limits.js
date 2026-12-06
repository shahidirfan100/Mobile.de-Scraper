const boundedPositiveInteger = (value, fallback, maximum) => {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? Math.min(number, maximum) : fallback;
};

export function resolveRunLimits(input) {
    return {
        resultsWanted: boundedPositiveInteger(input.results_wanted, 20, 2000),
        maxPages: boundedPositiveInteger(input.max_pages, 50, 50),
    };
}
