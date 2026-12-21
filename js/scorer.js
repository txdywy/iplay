/**
 * 个性化推荐算法
 */

// Keys must be genre names the data sources actually return: TMDB zh-CN
// genres (after normalizeGenres) and Douban detail genres.
const PREFERENCE_WEIGHTS = {
    '喜剧': { score: 2.5, reason: '符合喜剧偏好' },
    '爱情': { score: 1.5, reason: '包含浪漫/Melo元素' },
    '家庭': { score: 1.5, reason: '温情家庭题材' },
    '剧情': { score: 1.0, reason: '剧情导向' },
    '动画': { score: 1.0, reason: '动画作品' },
    '恐怖': { score: -3.0, reason: '包含恐怖元素' },
    '惊悚': { score: -2.0, reason: '惊悚刺激氛围' },
    '战争': { score: -2.0, reason: '战争题材，可能含暴力或血腥镜头' },
    '灾难': { score: -1.5, reason: '环境压抑' },
    '犯罪': { score: -1.0, reason: '犯罪题材' }
};

// TMDB leaves some TV genres untranslated or combined ("War & Politics",
// "动作冒险"); Douban uses "纪录片". Split them into the names used above.
const GENRE_ALIASES = new Map(Object.entries({
    'war & politics': ['战争', '政治'],
    'sci-fi & fantasy': ['科幻', '奇幻'],
    'action & adventure': ['动作', '冒险'],
    '动作冒险': ['动作', '冒险'],
    'kids': ['儿童'],
    'news': ['新闻'],
    'reality': ['真人秀'],
    'soap': ['肥皂剧'],
    'talk': ['脱口秀'],
    '纪录片': ['纪录']
}));

/** Normalize and de-duplicate genre names from TMDB and Douban. */
export function normalizeGenres(...genreLists) {
    const result = [];
    for (const list of genreLists) {
        if (!Array.isArray(list)) continue;
        for (const genre of list) {
            if (typeof genre !== 'string' || !genre.trim()) continue;
            const name = genre.trim();
            for (const normalized of GENRE_ALIASES.get(name.toLowerCase()) || [name]) {
                if (!result.includes(normalized)) result.push(normalized);
            }
        }
    }
    return result;
}

const PREFERENCE_STORAGE_KEY = 'iplay_preference_weights';
const PREFERENCE_SCORE_LIMIT = 5;
// Stored JSON comes from the viewer's own browser, but keys such as
// "__proto__" must still never reach an object's prototype chain.
const UNSAFE_PREFERENCE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
let preferenceStorageErrorLogged = false;

function getPreferenceStorage() {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null;
    }
}

function clampPreferenceScore(score) {
    return Math.max(-PREFERENCE_SCORE_LIMIT, Math.min(PREFERENCE_SCORE_LIMIT, score));
}

function readCustomPreferenceWeights() {
    const custom = new Map();
    try {
        const raw = getPreferenceStorage()?.getItem(PREFERENCE_STORAGE_KEY);
        if (!raw) return custom;
        const parsed = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return custom;
        for (const [genre, value] of Object.entries(parsed)) {
            const name = genre.trim();
            if (!name || name.length > 40 || UNSAFE_PREFERENCE_KEYS.has(name)) continue;
            const score = typeof value === 'number' ? value : Number(value?.score);
            if (!Number.isFinite(score)) continue;
            custom.set(name, {
                score: clampPreferenceScore(score),
                reason: typeof value?.reason === 'string' && value.reason.trim()
                    ? value.reason.trim().slice(0, 120)
                    : `自定义偏好：${name}`
            });
        }
    } catch (error) {
        if (!preferenceStorageErrorLogged) {
            console.error('Failed to load custom preference weights', error);
            preferenceStorageErrorLogged = true;
        }
    }
    return custom;
}

function getPreferenceWeights() {
    const weights = new Map(Object.entries(PREFERENCE_WEIGHTS));
    for (const [genre, value] of readCustomPreferenceWeights()) weights.set(genre, value);
    return weights;
}

/**
 * Genre preferences for the settings panel: built-in genres first, then any
 * custom genres the viewer added, each with its current and default score.
 */
export function getPreferenceSettings() {
    const custom = readCustomPreferenceWeights();
    const genres = [...Object.keys(PREFERENCE_WEIGHTS), ...[...custom.keys()].filter(genre => !(genre in PREFERENCE_WEIGHTS))];
    return genres.map(genre => ({
        genre,
        score: custom.get(genre)?.score ?? PREFERENCE_WEIGHTS[genre].score,
        defaultScore: PREFERENCE_WEIGHTS[genre]?.score ?? 0,
        reason: custom.get(genre)?.reason ?? PREFERENCE_WEIGHTS[genre]?.reason ?? `自定义偏好：${genre}`
    }));
}

/** Persist scores that differ from the defaults. Returns false if storage is unavailable. */
export function savePreferenceWeights(scores) {
    const stored = {};
    for (const [genre, value] of Object.entries(scores || {})) {
        // An emptied field means "use the default", not a score of 0.
        if (value === null || value === undefined || String(value).trim() === '') continue;
        const score = Number(value);
        if (UNSAFE_PREFERENCE_KEYS.has(genre) || !Number.isFinite(score)) continue;
        const defaults = PREFERENCE_WEIGHTS[genre];
        if (defaults && defaults.score === clampPreferenceScore(score)) continue;
        stored[genre] = { score: clampPreferenceScore(score), reason: defaults?.reason || `自定义偏好：${genre}` };
    }
    try {
        const storage = getPreferenceStorage();
        if (!storage) return false;
        if (Object.keys(stored).length) storage.setItem(PREFERENCE_STORAGE_KEY, JSON.stringify(stored));
        else storage.removeItem(PREFERENCE_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
}

export function resetPreferenceWeights() {
    try {
        const storage = getPreferenceStorage();
        if (!storage) return false;
        storage.removeItem(PREFERENCE_STORAGE_KEY);
        return true;
    } catch {
        return false;
    }
}

function getRatingLabel(source) {
    if (source === 'tmdb') return 'TMDB评分';
    if (source === 'douban') return '豆瓣评分';
    return '评分';
}

// Each source has its own scale of vote counts: a Chinese series with a few
// hundred TMDB votes may have tens of thousands on Douban. `prior` and
// `weight` shrink a rating from few votes toward a typical one (a Bayesian
// average); `popular` is the count that earns most of the heat score;
// `phenomenal` and `niche` decide the labels.
//
// TMDB's audience is mostly outside China, so a Chinese-language title there
// has a tiny fraction of the votes it has on Douban (繁花: 71 on TMDB, hundreds
// of thousands on Douban). Judged on the general TMDB scale such a title looks
// obscure and its rating is shrunk hard toward the prior. When Douban is
// unavailable, `tmdbChinese` judges it against other Chinese titles on TMDB.
const SOURCE_CALIBRATION = {
    tmdb: { prior: 6.5, weight: 40, popular: 5000, phenomenal: 10000, niche: 50 },
    tmdbChinese: { prior: 7.0, weight: 10, popular: 150, phenomenal: 500, niche: 5 },
    douban: { prior: 7.0, weight: 300, popular: 100000, phenomenal: 300000, niche: 3000 }
};

// TMDB language codes: "zh" for Mandarin and other Chinese, "cn" for Cantonese.
const CHINESE_LANGUAGES = new Set(['zh', 'cn']);

export function isChineseLanguage(code) {
    return typeof code === 'string' && CHINESE_LANGUAGES.has(code.trim().toLowerCase());
}

function getCalibration(source, originalLanguage) {
    if (source === 'douban') return SOURCE_CALIBRATION.douban;
    return isChineseLanguage(originalLanguage) ? SOURCE_CALIBRATION.tmdbChinese : SOURCE_CALIBRATION.tmdb;
}

function formatVotes(votes) {
    return votes >= 10000 ? `${Math.floor(votes / 10000)}万+人评价` : `${votes}人评价`;
}

export function calculateRecommendationScore(data = {}) {
    const { rating, votes, genres, hasWiki, source, originalLanguage } = data;
    const preferenceWeights = getPreferenceWeights();
    const report = { pros: [], cons: [] };
    const ratingLabel = getRatingLabel(source);
    const calibration = getCalibration(source, originalLanguage);
    const numericRating = Number(rating);
    const rawRating = Number.isFinite(numericRating) && numericRating > 0
        ? Math.min(10, numericRating)
        : 0;
    const numericVotes = Number(votes);
    const safeVotes = Number.isFinite(numericVotes) && numericVotes > 0 ? numericVotes : 0;
    const safeGenres = normalizeGenres(genres);
    // A count of votes, when known, pulls a thinly rated title toward the
    // prior; without one the rating is taken as given.
    const safeRating = rawRating > 0 && safeVotes > 0
        ? (safeVotes * rawRating + calibration.weight * calibration.prior) / (safeVotes + calibration.weight)
        : rawRating;
    const shown = rawRating.toFixed(1);

    let baseScore;
    if (safeRating >= 9.0) {
        baseScore = 55 + (safeRating - 9.0) * 5;
        report.pros.push(`${ratingLabel}极高 (${shown})`);
    } else if (safeRating >= 8.0) {
        baseScore = 45 + (safeRating - 8.0) * 10;
        report.pros.push(`口碑优良 (${shown})`);
    } else if (safeRating >= 7.0) {
        baseScore = 28 + (safeRating - 7.0) * 17;
    } else if (safeRating > 0) {
        baseScore = safeRating * 4;
        if (rawRating < 7) report.cons.push(`${ratingLabel}较低 (${shown})`);
    } else {
        // No rating is not evidence of quality: score it as a typical,
        // slightly below-average title, under any rated 7.
        baseScore = calibration.prior * 4;
        report.cons.push('暂无有效评分参考');
    }
    if (rawRating > 0 && safeVotes > 0 && safeVotes < calibration.weight) {
        report.cons.push(`评价人数少 (${formatVotes(safeVotes)})，评分仅供参考`);
    }

    let heatScore = 0;
    if (hasWiki) {
        heatScore += 5;
        report.pros.push('有中文维基百科条目');
    }

    if (safeVotes > 0) {
        const voteScore = Math.min(15, Math.max(0, 12 * Math.log10(safeVotes) / Math.log10(calibration.popular)));
        heatScore += voteScore;
        if (safeVotes >= calibration.phenomenal) report.pros.push(`现象级热度 (${formatVotes(safeVotes)})`);
        else if (safeVotes < calibration.niche) report.cons.push('评价人数很少，比较冷门');
    }

    let preferenceScore = 10;
    let hasFatalFlaw = false;

    if (safeGenres.length > 0) {
        safeGenres.forEach(genre => {
            const pref = preferenceWeights.get(genre) || null;
            if (pref) {
                preferenceScore += pref.score * 2.5;
                if (pref.score > 0) {
                    report.pros.push(pref.reason);
                } else if (pref.score < 0) {
                    report.cons.push(pref.reason);
                    if (pref.score <= -2.5) hasFatalFlaw = true;
                }
            }
        });
    }

    preferenceScore = Math.max(0, Math.min(20, preferenceScore));

    let totalScore = baseScore + heatScore + preferenceScore;
    const adjustments = [];

    if (hasFatalFlaw) {
        totalScore = Math.min(totalScore * 0.7, 59);
        adjustments.push('强烈不喜欢的题材会让总分打七折，最高 59 分。');
        report.cons.unshift('⚠️ 严重触及雷区 (包含你讨厌的元素)');
    }

    if (!hasWiki && (!data.summary || data.summary.length < 10)) {
        totalScore -= 2;
        adjustments.push('简介资料不足，扣 2 分。');
    }

    return {
        score: Math.min(100, Math.max(0, Math.round(totalScore))),
        adjustments,
        // Lets a display tell rounding from the cap and the deduction.
        capped: hasFatalFlaw,
        deduction: !hasWiki && (!data.summary || data.summary.length < 10) ? 2 : 0,
        details: {
            base: Math.round(baseScore),
            heat: Math.round(heatScore),
            preference: Math.round(preferenceScore)
        },
        report
    };
}

export function getRecommendationLabel(score) {
    if (score >= 85) return { label: '天选好剧 🌟', color: 'text-green-500' };
    if (score >= 70) return { label: '值得一看 👍', color: 'text-blue-500' };
    if (score >= 50) return { label: '剧荒打发 👀', color: 'text-yellow-500' };
    return { label: '极度劝退 💣', color: 'text-red-500' };
}
