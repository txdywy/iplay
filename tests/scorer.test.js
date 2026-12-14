import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const scorer = await import('../js/scorer.js');
const { calculateRecommendationScore, getRecommendationLabel } = scorer;

test('recommendation scoring normalizes numeric strings from external APIs', () => {
    const result = calculateRecommendationScore({
        rating: '8.5',
        votes: '12345',
        genres: ['剧情'],
        hasWiki: true,
        summary: 'A sufficiently detailed summary.',
        source: 'tmdb'
    });

    assert.ok(Number.isInteger(result.score));
    assert.ok(result.score >= 0 && result.score <= 100);
});

test('recommendation labels preserve all documented score boundaries', () => {
    assert.equal(getRecommendationLabel(49).label, '极度劝退 💣');
    assert.equal(getRecommendationLabel(50).label, '剧荒打发 👀');
    assert.equal(getRecommendationLabel(70).label, '值得一看 👍');
    assert.equal(getRecommendationLabel(85).label, '天选好剧 🌟');
});

test('recommendation score changes smoothly across the 7.0 rating boundary', () => {
    const score = rating => calculateRecommendationScore({ rating, summary: 'A sufficiently detailed summary.' }).score;
    assert.ok(Math.abs(score(7.0) - score(6.9)) <= 2);
    assert.ok(score(7.1) > score(7.0));
});

test('fatal preference matches cap the recommendation below 60', () => {
    const result = calculateRecommendationScore({
        rating: 10,
        votes: 1_000_000,
        genres: ['恐怖'],
        hasWiki: true,
        summary: 'A sufficiently detailed summary.',
        source: 'tmdb'
    });

    assert.ok(result.score <= 59);
    assert.match(result.adjustments.join(''), /七折.*59/);
});

test('score notes distinguish missing data from rounding and genre adjustments', () => {
    assert.deepEqual(calculateRecommendationScore({ rating: 7 }).adjustments, ['简介资料不足，扣 2 分。']);
    assert.deepEqual(calculateRecommendationScore({ rating: 7, hasWiki: true }).adjustments, []);
});

test('duplicate and prototype-like genre names cannot inflate or corrupt the score', () => {
    const data = { rating: 8, votes: 1000, genres: ['喜剧'], summary: 'A sufficiently detailed summary.' };
    assert.deepEqual(
        calculateRecommendationScore({ ...data, genres: ['喜剧', ' 喜剧 ', 'constructor', '__proto__', null] }),
        calculateRecommendationScore(data)
    );
});

test('scoring works without Object.hasOwn and still ignores inherited genre keys', async () => {
    const source = (await readFile(new URL('../js/scorer.js', import.meta.url), 'utf8'))
        .replaceAll('export function ', 'function ');
    const score = runInNewContext(`Object.hasOwn = undefined; ${source}; calculateRecommendationScore`);
    const data = { rating: 8, votes: 1000, genres: ['剧情'], summary: 'A sufficiently detailed summary.' };
    assert.equal(score(data).score, calculateRecommendationScore(data).score);
    assert.equal(score({ ...data, genres: ['剧情', 'constructor', '__proto__'] }).score, score(data).score);
});

test('custom preference changes take effect on the next score and zero scores add no warning', async () => {
    const source = (await readFile(new URL('../js/scorer.js', import.meta.url), 'utf8'))
        .replaceAll('export function ', 'function ');
    const storage = { value: null, getItem() { return this.value; } };
    const errors = [];
    const score = runInNewContext(`
        globalThis.window = { localStorage: globalThis.storage };
        globalThis.console = { error: (...args) => globalThis.errors.push(args) };
        ${source}; calculateRecommendationScore
    `, { storage, errors });
    const data = { rating: 8, votes: 10000, genres: ['恐怖'], summary: 'A sufficiently detailed summary.', hasWiki: true, source: 'tmdb' };
    const defaultResult = score(data);

    storage.value = JSON.stringify({ 恐怖: { score: 0, reason: 'Neutral now' } });
    const neutralResult = score(data);
    assert.ok(neutralResult.score > defaultResult.score);
    assert.equal(neutralResult.report.cons.includes('Neutral now'), false);
    assert.equal(neutralResult.report.cons.some(reason => reason.includes('恐怖')), false);

    storage.value = JSON.stringify({ 恐怖: { score: 2, reason: 'New preference' } });
    const updatedResult = score(data);
    assert.ok(updatedResult.score > neutralResult.score);
    assert.ok(updatedResult.report.pros.includes('New preference'));
    assert.deepEqual(errors, []);
});

function withLocalStorage(t, initial = {}) {
    const store = new Map(Object.entries(initial));
    const previous = globalThis.window;
    globalThis.window = { localStorage: {
        getItem: key => store.has(key) ? store.get(key) : null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    } };
    t.after(() => { globalThis.window = previous; });
    return store;
}

test('stored preference keys cannot reach the weight prototype chain', t => {
    withLocalStorage(t, { iplay_preference_weights: '{"__proto__":{"score":5},"constructor":3,"喜剧":-5}' });
    const { getPreferenceSettings, calculateRecommendationScore: score } = scorer;
    const settings = getPreferenceSettings();
    assert.ok(!settings.some(item => ['__proto__', 'constructor'].includes(item.genre)));
    assert.equal(settings.find(item => item.genre === '喜剧').score, -5);
    const result = score({ rating: 8, votes: 1000, genres: ['score', 'constructor', '喜剧'], source: 'tmdb' });
    assert.ok(result.report.cons.some(reason => reason.includes('喜剧')));
});

test('preference settings save only changed genres and reset to defaults', t => {
    const store = withLocalStorage(t);
    const { getPreferenceSettings, savePreferenceWeights, resetPreferenceWeights } = scorer;
    assert.equal(savePreferenceWeights({ '喜剧': '2.5', '恐怖': '9', '__proto__': '1' }), true);
    assert.deepEqual(JSON.parse(store.get('iplay_preference_weights')), { '恐怖': { score: 5, reason: '包含恐怖元素' } });
    assert.equal(getPreferenceSettings().find(item => item.genre === '恐怖').score, 5);
    resetPreferenceWeights();
    assert.equal(store.has('iplay_preference_weights'), false);
    assert.equal(getPreferenceSettings().find(item => item.genre === '恐怖').score, -3);
});

test('an unrated title scores below a rated 7, and a handful of votes cannot buy a top rating', () => {
    const summary = 'A sufficiently detailed summary.';
    const unrated = calculateRecommendationScore({ summary, source: 'tmdb' });
    const rated7 = calculateRecommendationScore({ rating: 7.0, votes: 2000, summary, source: 'tmdb' });
    assert.ok(unrated.details.base < rated7.details.base);
    const fewVotes = calculateRecommendationScore({ rating: 9.5, votes: 3, summary, source: 'tmdb' });
    const manyVotes = calculateRecommendationScore({ rating: 9.5, votes: 3000, summary, source: 'tmdb' });
    assert.ok(fewVotes.score < manyVotes.score);
    assert.ok(!fewVotes.report.cons.some(reason => reason.includes('评分较低')));
    assert.ok(!fewVotes.report.pros.some(reason => reason.includes('极高')));
    assert.ok(fewVotes.report.cons.some(reason => reason.includes('评价人数少')));
    assert.ok(manyVotes.report.pros.some(reason => reason.includes('极高 (9.5)')));
});

test('vote thresholds follow each source\'s scale', () => {
    const summary = 'A sufficiently detailed summary.';
    // A popular Chinese series: a few hundred TMDB votes, many on Douban.
    const tmdb = calculateRecommendationScore({ rating: 8.2, votes: 400, summary, source: 'tmdb' });
    assert.ok(!tmdb.report.cons.some(reason => reason.includes('冷门')), 'hundreds of TMDB votes are not niche');
    const douban = calculateRecommendationScore({ rating: 8.2, votes: 400000, summary, source: 'douban' });
    assert.ok(douban.report.pros.some(reason => reason === '现象级热度 (40万+人评价)'));
    assert.ok(douban.report.pros.some(reason => reason.includes('口碑优良')));
    const niche = calculateRecommendationScore({ rating: 7.5, votes: 12, summary, source: 'tmdb' });
    assert.ok(niche.report.cons.some(reason => reason.includes('冷门')));
    const wiki = calculateRecommendationScore({ rating: 7.5, votes: 500, hasWiki: true, summary, source: 'tmdb' });
    assert.ok(wiki.report.pros.includes('有中文维基百科条目'));
});

test('a Chinese title judged on TMDB alone is measured against other Chinese titles there', () => {
    const summary = 'A sufficiently detailed summary.';
    const base = { rating: 8.0, votes: 71, genres: ['剧情'], hasWiki: true, summary, source: 'tmdb' };
    // 繁花 when Douban is unavailable: TMDB 8.0 from 71 votes.
    const general = calculateRecommendationScore(base);
    const mandarin = calculateRecommendationScore({ ...base, originalLanguage: 'zh' });
    const cantonese = calculateRecommendationScore({ ...base, originalLanguage: 'cn' });
    assert.ok(general.score < 70, 'the general TMDB scale reads 71 votes as obscure');
    assert.ok(mandarin.score >= 70, `a well-rated Chinese hit stays worth watching, got ${mandarin.score}`);
    assert.equal(cantonese.score, mandarin.score);
    const english = calculateRecommendationScore({ ...base, originalLanguage: 'en' });
    assert.equal(english.score, general.score, 'other languages keep the general TMDB scale');
    // Douban, when it answers, still wins.
    const douban = calculateRecommendationScore({ ...base, rating: 8.7, votes: 500000, source: 'douban', originalLanguage: 'zh' });
    assert.ok(douban.score > mandarin.score);
    // A Douban rating is never re-scaled as a TMDB one.
    assert.equal(
        calculateRecommendationScore({ ...base, source: 'douban', votes: 5000, originalLanguage: 'zh' }).score,
        calculateRecommendationScore({ ...base, source: 'douban', votes: 5000 }).score
    );
});

test('the Chinese TMDB scale still shrinks a handful of votes and flags weak ratings', () => {
    const summary = 'A sufficiently detailed summary.';
    const fewVotes = calculateRecommendationScore({ rating: 9.5, votes: 3, summary, source: 'tmdb', originalLanguage: 'zh' });
    const manyVotes = calculateRecommendationScore({ rating: 9.5, votes: 300, summary, source: 'tmdb', originalLanguage: 'zh' });
    assert.ok(fewVotes.score < manyVotes.score);
    assert.ok(fewVotes.report.cons.some(reason => reason.includes('评价人数少')));
    assert.ok(!fewVotes.report.pros.some(reason => reason.includes('极高')));
    const weak = calculateRecommendationScore({ rating: 6.0, votes: 200, summary, source: 'tmdb', originalLanguage: 'zh' });
    assert.ok(weak.report.cons.some(reason => reason.includes('评分较低')));
    const hit = calculateRecommendationScore({ rating: 8.2, votes: 800, summary, source: 'tmdb', originalLanguage: 'zh' });
    assert.ok(hit.report.pros.some(reason => reason.startsWith('现象级热度')));
    assert.equal(scorer.isChineseLanguage(' ZH '), true);
    assert.equal(scorer.isChineseLanguage('ja'), false);
    assert.equal(scorer.isChineseLanguage(null), false);
});

test('TMDB search candidates carry their original language for scoring', async () => {
    const { normalizeTmdbItem } = await import('../worker/tmdb.js');
    const item = normalizeTmdbItem({ id: 1, media_type: 'tv', name: '繁花', original_language: 'zh', vote_average: 8, vote_count: 71 });
    assert.equal(item.originalLanguage, 'zh');
    assert.equal(normalizeTmdbItem({ id: 2, media_type: 'movie', title: 'X' }).originalLanguage, null);
});
