/**
 * Telling a work from the other works that share its name.
 *
 * "鱿鱼游戏：真人挑战赛 第二季" starts with 鱿鱼游戏 but is a variety show, and
 * "名侦探柯南：高速公路的堕天使 (2026)" is a film, not the series. TMDB's search
 * for the title lists such spin-offs; what each adds to the name marks the
 * posts that belong to it.
 */

import { compactSearchText, escapeRegExp } from './core.js';

const GENRE_ANIMATION = 16;
const GENRE_REALITY = 10764;
const MAX_RELATED_TITLES = 40;

// Additions that do not name another work: a season, a part, an edition or a
// format. "鱿鱼游戏 第二季" on TMDB is the series itself listed once more.
const SAME_WORK_WORDS = new RegExp([
    '第?[\\d一二三四五六七八九十两〇零]+[季部集期章卷篇辑话]?', '(?:season|series|part|volume|vol)\\d*', '(?:s|ep?)\\d+', 'i{1,3}$|iv$|v$',
    '特别[篇季版]|特辑|番外篇?|完结篇?|最终[季章篇]|终章|大结局|[上中下前后][篇集部]',
    '剧场版|电影版?|the|movie|film|tv版?|电视剧版?|剧集|动画版?|动漫版?|真人版|连续剧|迷你剧',
    '合集|全集|系列|[国粤]语版?|普通话版?|中文版|[中英日韩]文版|ova|oad|sp|未删减版?|导演剪辑版?|加长版|完整版|重映版?|修复版|纪念版|重制版|新版|旧版',
    '4k|3d|imax|高清|蓝光|[季部集篇版年]'
].join('|'), 'gu');
// Removed word by word: one anchored pattern would backtrack for seconds on
// a long run of digits.
const isSameWorkAddition = addition => addition.replace(SAME_WORK_WORDS, '') === '';

/**
 * "超剧场版吉伊卡哇：人鱼之岛的秘密" is posted as 吉伊卡哇：人鱼之岛的秘密. Only with
 * a subtitle: 剧场版 紫罗兰永恒花园 without its prefix is the series.
 */
export function titleWithoutFilmPrefix(title) {
    const rest = /^\s*超?(?:剧场版|劇場版|[电電]影版|映画)[\s:：]*(\S.*)$/u.exec(String(title || ''))?.[1];
    if (!rest) return title;
    const [name, ...subtitle] = rest.split(/[\s:：]+/u);
    return compactSearchText(name).length >= 2 && compactSearchText(subtitle.join('')).length >= 2 ? rest.trim() : title;
}

// A name's own punctuation varies between sites ("哈利·波特" / "哈利波特").
const INNER_GAP = '[\\p{P}\\p{S}\\s]{0,3}';
// Between the name and the addition. "鱿鱼游戏+真人挑战赛" and
// "鱿鱼游戏 / 真人挑战赛" list two works, so the first one still counts.
const JOINT = '[^\\p{L}\\p{N}+&/、|｜＋／]{0,6}';
const SEASON_BETWEEN = `(?:(?:第\\s?[\\d一二三四五六七八九十]{1,3}\\s?季|s\\d{1,2}|\\d{1,2})${JOINT})?`;

const namePattern = name => Array.from(String(name || '').normalize('NFKC').toLowerCase())
    .filter(char => !/[\p{P}\p{S}\s]/u.test(char)).map(escapeRegExp).join(INNER_GAP);

/** The series' own season names, such as 柱训练篇, which posts use like a subtitle. */
export function readSeasonTitles(detail) {
    return (Array.isArray(detail?.seasons) ? detail.seasons : []).slice(0, 100)
        .map(season => (typeof season?.name === 'string' ? compactSearchText(season.name) : ''))
        .filter(name => name.length >= 2 && !isSameWorkAddition(name));
}

const isSeasonTitle = (text, seasons) => seasons.some(season => season.includes(text) || text.includes(season));

/**
 * What the other works found under this name add to it, e.g. 鱿鱼游戏 →
 * ["真人挑战赛", "挑战赛", "thechallenge", …]. `detail` is the TMDB detail of the
 * work itself; `results` a TMDB search for its title.
 */
export function collectRelatedAdditions(names, detail, results, mediaType) {
    const own = [...new Set(names.map(compactSearchText).filter(name => name.length >= 2))]
        .sort((left, right) => right.length - left.length);
    const seasons = readSeasonTitles(detail);
    const additions = new Set();
    const add = addition => {
        if (addition.length < 2 || additions.size >= MAX_RELATED_TITLES || isSameWorkAddition(addition)) return false;
        // "鬼灭之刃：无限列车篇" is a film and also a season of the series.
        if (isSeasonTitle(addition, seasons)) return false;
        if (own.some(name => own.some(longer => longer.startsWith(name + addition)))) return false;
        additions.add(addition);
        return true;
    };
    for (const item of Array.isArray(results) ? results : []) {
        if (!item || (item.media_type !== 'movie' && item.media_type !== 'tv')) continue;
        if (Number(item.id) === Number(detail?.id) && item.media_type === mediaType) continue;
        for (const title of [item.title, item.name, item.original_title, item.original_name]) {
            const compact = typeof title === 'string' && title.length <= 200 ? compactSearchText(title) : '';
            const name = own.find(value => compact.length > value.length && compact.startsWith(value));
            if (!name) continue;
            const addition = compact.slice(name.length);
            // Posts shorten it: "鱿鱼游戏：挑战赛", "Squid Game Challenge".
            if (add(addition)) add(addition.replace(/^(?:真人|the)(?=.{2})/u, ''));
        }
    }
    const genres = Array.isArray(detail?.genres) ? detail.genres.map(genre => Number(genre?.id)) : [];
    if (genres.length > 0) {
        const formats = [
            ...(genres.includes(GENRE_REALITY) ? [] : ['真人秀']),
            ...(genres.includes(GENRE_ANIMATION) ? ['真人版', '真人电影', '真人剧'] : ['动画版'])
        ];
        for (const format of formats) if (!own.some(name => name.includes(format))) additions.add(format);
    }
    return [...additions];
}

/**
 * Returns where (an index) the text starts naming a related work, or -1.
 * Expects text that is already NFKC-normalized and in lower case.
 */
export function createRelatedWorkFinder(names, additions) {
    const own = [...new Set(names.map(namePattern).filter(Boolean))].sort((left, right) => right.length - left.length);
    if (own.length === 0 || !additions?.length) return () => -1;
    const endings = additions.map(addition => {
        const body = namePattern(addition);
        if (/[\p{Script=Latin}\d]$/u.test(addition)) return `${body}(?![\\p{Script=Latin}\\d])`;
        // Two characters may simply open a longer phrase.
        return Array.from(addition).length > 2 ? body
            : `${body}(?=$|[^\\p{Script=Han}]|第|全|更|完|国语|中字|高清|蓝光|合集)`;
    }).sort((left, right) => right.length - left.length);
    const pattern = new RegExp(`(?:${own.join('|')})${JOINT}${SEASON_BETWEEN}(?:${endings.join('|')})`, 'u');
    return text => text.search(pattern);
}

/**
 * "行尸走肉：死城" for 行尸走肉：死亡之城: sites shorten a spin-off's subtitle but
 * keep its first and last character. `after` is the text that follows the title.
 */
export function namesShortenedAddition(after, additions, seasons = []) {
    const short = /^[\s》」』】]{0,2}[:：.·]\s*(\p{Script=Han}{2,8})(?!\p{Script=Han})/u.exec(after)?.[1];
    if (!short || isSameWorkAddition(short) || isSeasonTitle(short, seasons)) return false;
    const letters = Array.from(short);
    return additions.some(addition => {
        const full = Array.from(addition);
        if (full.length <= letters.length || full.length > letters.length * 2) return false;
        if (full[0] !== letters[0] || full.at(-1) !== letters.at(-1)) return false;
        let found = 0;
        for (const char of full) if (char === letters[found]) found++;
        return found === letters.length;
    });
}

const SERIES_EVIDENCE = /[季集期话話]|更新|更至|完结|全\d|连载|番剧|[产陆港台韩日美英泰漫视]剧(?![场情])|(?<![a-z\d])(?:s\d{1,2}|ep?\d{1,3}|season|complete|tv)(?![a-z])/u;
// The year sits in brackets, "…》（2022年）", or between dots, "…》·2026·日本".
const SUBTITLE = /^[\s》」』】]{0,2}(?:[:：]|\s?vs\.?(?=[\s\p{Script=Han}]))\s*([^\n(（[【|/》」』】·•]{2,60}?)\s*[》」』】]?\s*(?:[(（[【]\s*((?:19|20)\d{2})\s*年?\s*[)）\]】]|[·•]\s*((?:19|20)\d{2})\s*年?\s*(?=[·•]|$))/u;

/**
 * "名侦探柯南：高速公路的堕天使 (2026)": for a series, a subtitle with a year of
 * its own and no word about seasons or episodes is a film, unless one of its
 * `seasons` bears that name. `after` is the text that follows the title.
 */
export function namesDatedFilm(after, text, releaseYear, seasons = []) {
    const match = SUBTITLE.exec(after);
    if (!match || !releaseYear || Math.abs(Number(match[2] || match[3]) - Number(releaseYear)) <= 1) return false;
    const subtitle = compactSearchText(match[1]);
    return Boolean(subtitle && !isSameWorkAddition(subtitle) && !isSeasonTitle(subtitle, seasons) && !SERIES_EVIDENCE.test(text));
}
