import test from 'node:test';
import assert from 'node:assert/strict';
import { collectRelatedAdditions, readSeasonTitles } from '../worker/related-titles.js';
import { createResourceTitleMatcher, createResourceWorkMatcher } from '../worker/resources.js';

const tv = (id, name, original_name = name) => ({ id, media_type: 'tv', name, original_name });
const movie = (id, title, original_title = title) => ({ id, media_type: 'movie', title, original_title });

// As TMDB answered on 2026-12-22.
const SQUID = {
    names: ['鱿鱼游戏', '오징어 게임', 'Squid Game', '魷魚遊戲'],
    year: '2021',
    detail: { id: 93405, genres: [{ id: 10759 }, { id: 9648 }, { id: 18 }], seasons: [{ name: '特别篇' }, { name: '第 1 季' }, { name: '第 2 季' }] },
    results: [
        tv(93405, '鱿鱼游戏', '오징어 게임'), tv(204082, '鱿鱼游戏：真人挑战赛', 'Squid Game: The Challenge'),
        movie(1, '鱿鱼游戏：家有壁炉', 'Squid Game: Fireplace'), movie(2, '鱿鱼游戏： 第二季'), movie(3, '制作鱿鱼游戏：挑战'), { media_type: 'person', name: '鱿鱼游戏演员' }
    ]
};
const DEAD = {
    names: ['行尸走肉', 'The Walking Dead', '陰屍路'],
    year: '2010',
    detail: { id: 1402, genres: [{ id: 18 }], seasons: [] },
    results: [tv(194583, '行尸走肉：死亡之城', 'The Walking Dead: Dead City'), tv(211684, '行尸走肉：达里尔·迪克森', 'The Walking Dead: Daryl Dixon'), tv(1402, '行尸走肉', 'The Walking Dead')]
};
const CONAN = {
    names: ['名侦探柯南', '名探偵コナン', 'Detective Conan', '名偵探柯南'],
    year: '1996',
    detail: { id: 30983, genres: [{ id: 16 }], seasons: [{ name: '第 1 季' }] },
    results: [tv(30983, '名侦探柯南', '名探偵コナン'), movie(5, '名侦探柯南：黑铁的鱼影', '名探偵コナン 黒鉄の魚影'), movie(6, '名侦探柯南 剧场版')]
};
const matcher = ({ names, year, detail, results }, mediaType = 'tv') => createResourceTitleMatcher(names, mediaType, {
    related: collectRelatedAdditions(names, detail, results, mediaType), seasons: readSeasonTitles(detail), releaseYear: year
});
const check = (matches, expected) => {
    for (const [title, value] of expected) assert.equal(matches(title), value, title);
};

test('a spin-off of the same name is not the series', () => {
    check(matcher(SQUID), [
        ['鱿鱼游戏：真人挑战赛 第二季 (2025) 4K', false],
        ['鱿鱼游戏真人挑战赛2', false],
        ['鱿鱼游戏.真人挑战赛.S02', false],
        ['鱿鱼游戏：挑战赛 第二季', false],
        ['鱿鱼游戏：真人秀 第二季', false],
        ['鱿鱼游戏 第二季：真人挑战赛', false],
        ['Squid Game 真人挑战赛 第二季', false],
        ['Squid.Game.The.Challenge.S02.1080p', false],
        ['魷魚遊戲 真人挑战赛', false],
        ['鱿鱼游戏：真人挑战赛 第二季 / Squid Game: The Challenge Season 2', false],
        ['鱿鱼游戏 第二季 (2024) 全7集', true],
        ['鱿鱼游戏2', true],
        ['鱿鱼游戏S01-S03 韩语中字', true],
        ['Squid.Game.S02.2160p', true],
        ['鱿鱼游戏 1-3季 + 真人挑战赛', true],
        ['鱿鱼游戏 第三季 / 鱿鱼游戏：真人挑战赛', true],
        ['【韩剧】鱿鱼游戏 第2季 附真人挑战赛', true]
    ]);
    check(matcher(DEAD), [
        ['行尸走肉：死亡之城 第三季', false],
        ['The.Walking.Dead.Dead.City.S03.1080p', false],
        ['行尸走肉：达里尔·迪克森 第三季 (2025)', false],
        ['行尸走肉 达里尔迪克森 S02', false],
        ['行尸走肉：死城 1-3季 2026 1080P 中文字幕', false],
        ['X 行尸走肉：死城（2023）1080P 中字 6集全', false],
        ['行尸走肉：死城 第二季 The Walking Dead: Dead City Season 2 (2025) 【更新至08集】', false],
        ['<海外剧>行尸走肉:死城 第二季[2025][惊悚 恐怖 冒险][附行尸走肉 系列全部]', true],
        ['行尸走肉：死亡之城 第二季 附行尸走肉：达里尔·迪克森', false],
        ['行尸走肉：死亡之城 第二季 附行尸走肉：死城', false],
        ['《行尸走肉》s1-s11合集全 又名：行尸走肉：弩哥/行尸走肉：戴瑞·迪克森', true],
        ['行尸走肉：完整版 1-11季', true],
        ['行尸走肉 第1-11季 全集', true],
        ['The.Walking.Dead.S11.1080p', true]
    ]);
});

test('films are kept out of a series that shares their name', () => {
    check(matcher(CONAN), [
        ['名侦探柯南：黑铁的鱼影 (2023)', false],
        ['名侦探柯南：高速公路的堕天使 (2026) 4K', false],
        ['名侦探柯南：贝克街的亡灵（2002）', false],
        ['《名侦探柯南：30号杀人事件》·2026·日本·动画·悬疑·犯罪·高山南 [多网盘分享]', false],
        ['[日本电影]《名侦探柯南：本厅的刑警恋爱故事～结婚前夜～》（2022年）[夸克网盘]', false],
        ['《名侦探柯南 VS 怪盗基德 (2024) 》', false],
        ['名侦探柯南：黑铁的鱼影 (2023) 附名侦探柯南：贝克街的亡灵 (2002)', false],
        ['[日本动漫剧]《名侦探柯南》（1996-2025年）[夸克网盘]', true],
        ['[日剧]《名侦探柯南：新一的挑战》（2006年）', true],
        ['【特别篇】名侦探柯南：30号杀人事件 (2026)【1080P（含全系列合集）】', true],
        ['名侦探柯南真人版', false],
        ['名侦探柯南 (1996) 更新至1200集', true],
        ['名侦探柯南：国语版 (2020)', true],
        ['名侦探柯南：警察学校篇 (2021) 全5集', true],
        ['名侦探柯南 剧场版+TV版 合集', true]
    ]);
});

test('seasons, editions and the work\'s own longer names never count as another work', () => {
    const names = ['鬼灭之刃', '鬼滅の刃'];
    const detail = { id: 85937, genres: [{ id: 16 }], seasons: [{ name: '无限列车篇' }, { name: '柱训练篇' }] };
    const additions = collectRelatedAdditions(names, detail, [
        movie(1, '鬼灭之刃：无限列车篇'), movie(2, '鬼灭之刃 第二季'), movie(3, '鬼灭之刃 剧场版'), movie(4, '鬼灭之刃 1080'),
        movie(5, '鬼灭之刃：无限城篇'), tv(85937, '鬼灭之刃：柱训练篇')
    ], 'tv');
    assert.deepEqual(additions, ['无限城篇', '真人秀', '真人版', '真人电影', '真人剧']);
    check(matcher({ names, year: '2019', detail, results: [] }), [
        ['鬼灭之刃：柱训练篇 (2024) 1080P', true], ['鬼灭之刃：无限城 (2025)', false]
    ]);
    // On the spin-off's own page the longer name is its own.
    const own = ['鱿鱼游戏：真人挑战赛', '鱿鱼游戏', 'Squid Game: The Challenge'];
    const spinOff = collectRelatedAdditions(own, { id: 204082, genres: [{ id: 10764 }], seasons: [] }, SQUID.results.filter(item => item.id !== 93405), 'tv');
    assert.ok(!spinOff.some(addition => ['真人挑战赛', '挑战赛', 'thechallenge', '真人秀'].includes(addition)), spinOff.join());
});

test('without a known work, or a related one, matching is unchanged', () => {
    const matches = createResourceWorkMatcher('鱿鱼游戏', 'tv');
    assert.equal(matches('鱿鱼游戏：真人挑战赛'), true);
    assert.deepEqual(collectRelatedAdditions(['鱿鱼游戏'], null, null, 'tv'), []);
});

test('hostile titles are judged quickly', () => {
    const matches = matcher(SQUID);
    const started = Date.now();
    for (const title of ['鱿鱼游戏：' + '1'.repeat(4000), '鱿鱼游戏' + '：'.repeat(4000), '鱿鱼游戏 '.repeat(800), '附鱿鱼游戏：真赛 '.repeat(500), '鱿鱼游戏：' + '第1季'.repeat(1300) + '(2020', 'squid game '.repeat(400)]) matches(title);
    collectRelatedAdditions(['ab'], { id: 1 }, [movie(2, `ab${'1'.repeat(190)}x`), movie(3, `ab${'i'.repeat(190)}x`)], 'tv');
    assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
});
