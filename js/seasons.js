function toNonNegativeInteger(value) {
    if (value === null || value === undefined || value === '') return null;

    const numericValue = typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim()
            ? Number(value)
            : NaN;

    return Number.isSafeInteger(numericValue) && numericValue >= 0 ? numericValue : null;
}

export function formatSeasonEpisodeCounts(seasons) {
    if (!Array.isArray(seasons)) return '';

    const seenSeasonNumbers = new Set();
    const entries = [];

    for (const season of seasons) {
        if (!season || typeof season !== 'object' || Array.isArray(season)) continue;

        const seasonNumber = toNonNegativeInteger(season.seasonNumber);
        if (seasonNumber === null || seenSeasonNumbers.has(seasonNumber)) continue;

        seenSeasonNumbers.add(seasonNumber);
        const episodeCount = toNonNegativeInteger(season.episodeCount);
        const label = seasonNumber === 0 ? '特别篇' : `第 ${seasonNumber} 季`;
        const count = !episodeCount ? '待定' : `${episodeCount} 集`;
        entries.push({ seasonNumber, text: `${label}：${count}` });
    }

    return entries
        .sort((left, right) => left.seasonNumber - right.seasonNumber)
        .map(entry => entry.text)
        .join(' / ');
}

export function formatSeasonTotals(totalSeasons, totalEpisodes) {
    const seasonCount = toNonNegativeInteger(totalSeasons);
    const episodeCount = toNonNegativeInteger(totalEpisodes);
    if (seasonCount === null && episodeCount === null) return '';
    if (seasonCount === null) return `共 ${episodeCount} 集`;
    if (episodeCount === null) return `共 ${seasonCount} 季`;
    return `共 ${seasonCount} 季：${episodeCount} 集`;
}

const HAN_DIGITS = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function readSeasonNumber(text) {
    if (/^\d{1,2}$/.test(text)) return Number(text);
    const [, tens, ten, units] = /^([一二两三四五六七八九]?)(十?)([一二三四五六七八九]?)$/.exec(text) || [];
    if (tens === undefined || (!ten && tens && units)) return null;
    return (ten ? (HAN_DIGITS[tens] || 1) * 10 : HAN_DIGITS[tens] || 0) + (HAN_DIGITS[units] || 0) || null;
}

const SEASON_NUMBER = '(\\d{1,2}|[一二两三四五六七八九十]{1,3})';
const SEASON_RANGE = '\\s*季?\\s*(?:-|–|—|~|～|至|到)\\s*第?\\s*';
const SEASON_SPANS = [
    new RegExp(`第?\\s*${SEASON_NUMBER}${SEASON_RANGE}${SEASON_NUMBER}\\s*季`, 'gu'),
    /\bs(?:eason\s*)?(\d{1,2})\s*(?:-|–|—|~|～|至|到)\s*(?:s(?:eason\s*)?)?(\d{1,2})(?!\d)/giu
];
const SEASON_TOTALS = [
    new RegExp(`(?:全|共|前)\\s*${SEASON_NUMBER}\\s*季`, 'gu'),
    new RegExp(`(?<!第\\s*)(?<![\\d一二三四五六七八九十])${SEASON_NUMBER}\\s*季\\s*(?:全|合集|打包)`, 'gu')
];
const SEASON_SINGLES = [
    new RegExp(`第\\s*${SEASON_NUMBER}\\s*季`, 'gu'),
    /(?<![a-z\d])s(?:eason\s*)?(\d{1,2})(?!\d)/giu
];

/**
 * The seasons a post, share or folder name says it holds. An empty set means
 * the text does not say. `titles` are the series' own names, so "鱿鱼游戏2"
 * reads as season 2 while "请回答1988" does not.
 */
export function readSeasonNumbers(text, titles = []) {
    const seasons = new Set();
    let value = typeof text === 'string' ? text.normalize('NFKC').slice(0, 600) : '';
    const addRange = (first, last) => {
        if (!first || !last || last < first || last - first > 40) return;
        for (let season = first; season <= last; season += 1) seasons.add(season);
    };
    // "S01-S03" and "全3季" are read first and removed, so that their ends are
    // not read again as single seasons.
    for (const pattern of SEASON_SPANS) {
        value = value.replace(pattern, (_, first, last) => {
            addRange(readSeasonNumber(first), readSeasonNumber(last));
            return ' ';
        });
    }
    for (const pattern of SEASON_TOTALS) {
        value = value.replace(pattern, (_, last) => {
            addRange(1, readSeasonNumber(last));
            return ' ';
        });
    }
    for (const pattern of SEASON_SINGLES) {
        for (const [, number] of value.matchAll(pattern)) {
            const season = readSeasonNumber(number);
            if (season) seasons.add(season);
        }
    }
    if (seasons.size > 0) return seasons;
    const lower = value.toLowerCase();
    for (const title of titles) {
        const name = typeof title === 'string' ? title.normalize('NFKC').trim().toLowerCase() : '';
        const at = name ? lower.indexOf(name) : -1;
        const rest = at < 0 ? '' : lower.slice(at + name.length);
        // "片名1-3合集"
        const range = /^\s?(\d{1,2})\s*[-–—~～至到]\s*(\d{1,2})(?!\d|\s*(?:集|话|話|期|部|月|日))/u.exec(rest);
        if (range) {
            addRange(Number(range[1]), Number(range[2]));
            continue;
        }
        // One digit right after the name, not a year, an episode or a quality.
        const number = at < 0 ? null
            : /^\s?([2-9])(?![\d.]|\s*(?:集|话|話|期|部|月|日|k|[-~至到]))/u.exec(rest)?.[1];
        if (number) seasons.add(Number(number));
    }
    return seasons;
}

/** 1 when a resource says it holds the season, -1 when it only names others. */
export function matchSeason(texts, season, titles) {
    if (!season) return 0;
    for (const text of texts) {
        const seasons = readSeasonNumbers(text, titles);
        if (seasons.size > 0) return seasons.has(season) ? 1 : -1;
    }
    return 0;
}
