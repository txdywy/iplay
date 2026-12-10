export function toFiniteNumber(value, fallback = null) {
    if (value === null || value === undefined) return fallback;
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (typeof value === 'string' && value.trim() === '') return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

export function formatRating(value, fallback = '-.-') {
    const number = toFiniteNumber(value);
    return number !== null && number > 0 ? number.toFixed(1) : fallback;
}

// Vote counts are integers. Grouping them by hand skips the first
// Intl.NumberFormat call, which loads locale data on the main thread.
export function formatCount(value) {
    const number = toFiniteNumber(value);
    if (number === null || number <= 0) return '—';
    return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// TMDB tags Cantonese with the non-ISO code "cn", which Intl leaves as is.
// The common codes also skip the slow first Intl.DisplayNames call.
const LANGUAGE_NAMES = Object.freeze({ zh: '中文', cn: '粤语', en: '英语', ja: '日语', ko: '韩语' });

export function describeLanguage(code) {
    if (typeof code !== 'string' || !/^[a-z]{2,3}$/i.test(code)) return code;
    const known = LANGUAGE_NAMES[code.toLowerCase()];
    if (known) return known;
    try {
        return new Intl.DisplayNames(['zh-CN'], { type: 'language' }).of(code) || code;
    } catch {
        return code;
    }
}
