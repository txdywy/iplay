import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createLooseNameCheck } from '../worker/aggregate.js';
import { createResourceTitleMatcher } from '../worker/resources.js';

const main = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../css/input.css', import.meta.url), 'utf8');

test('a share title names the work loosely, garbled releases included', () => {
    const names = createLooseNameCheck(['庆余年']);
    assert.equal(names('密室逃生2 (2021) 4K'), false);
    assert.equal(names('Q 庆余N 1-2季'), true, 'two adjacent characters of the name are enough');
    assert.equal(names('庆z余z年2 (2024)'), true);
    assert.equal(createLooseNameCheck(['囧'])('anything'), true, 'a one-character name cannot be checked');
});

test('the title matcher looks only at nearby context and still finds late matches', () => {
    const matches = createResourceTitleMatcher('庆余年', 'tv');
    const filler = '无关的文字。'.repeat(800);
    assert.equal(matches(`${filler}【国产剧】庆余年 第二季 4K`), true);
    assert.equal(matches(`${filler}大庆余年货`), false);
});

test('favourites and recent searches follow changes made in another tab', () => {
    assert.match(main, /event\.key === FAVORITES_KEY \|\| event\.key === null\) renderFavorites\(\)/);
    assert.match(main, /event\.key === RECENT_SEARCH_KEY \|\| event\.key === null\) renderQuickSearches\(\)/);
});

test('screen readers hear an actor card in full and are not flooded during a search', () => {
    assert.doesNotMatch(main, /button\.setAttribute\('aria-label', `查看\$\{credit\.mediaType/);
    for (const id of ['posterStatus', 'wikiStatus', 'resourceOpenedSummary']) {
        assert.doesNotMatch(html, new RegExp(`id="${id}"[^>]*aria-live`), id);
    }
    assert.match(main, /els\.aggregateSummary\.setAttribute\('aria-busy', 'true'\)/);
});

test('scrolling and colour changes avoid page-wide repaint costs', () => {
    assert.match(css, /\.ui-button,\n\.icon-button \{/);
    assert.doesNotMatch(css, /\.ui-button,\n\.icon-button \{[^}]*backdrop-filter/);
    assert.doesNotMatch(css, /mix-blend-mode: overlay/);
    assert.doesNotMatch(main, /getComputedStyle\(root\)\.getPropertyValue\('--ambient-h'\)/);
    assert.match(css, /#mainContent:has\(#loadingState:not\(\.hidden\)\) \{ min-height: 100dvh; \}/);
});
