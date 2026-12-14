import { styles } from './helpers/style-source.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createNonVideoCheck } from '../js/non-video.js';
import { createResourceWorkMatcher } from '../worker/resources.js';

const main = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = styles;

test('resource posts that name the work but hold a game or an audiobook are dropped', () => {
    const matches = createResourceWorkMatcher('庆余年', 'tv');
    assert.equal(matches('庆余年 第二季 4K 全36集'), true);
    assert.equal(matches('【游戏资源】庆余年（内置作弊菜单）'), false);
    assert.equal(matches('【有声书】庆余年'), false);
    // The work's own name never counts against it.
    assert.equal(createResourceWorkMatcher('鱿鱼游戏', 'tv')('鱿鱼游戏 S03 1080P'), true);
    assert.equal(createNonVideoCheck(['小说家'])('小说家 2024 1080p'), false);
});

test('one word for the Quark passcode and one verb for checks', () => {
    assert.doesNotMatch(main, /复制密码|手动复制密码|'Quark link'|同名帖|暂未确认|暂未检查|'待检查'/);
    assert.match(main, /'复制提取码'/);
    assert.doesNotMatch(html, /聚合搜索 · 已核验/);
});

test('the aggregate panel offers one resume action', () => {
    assert.doesNotMatch(main, /重试读取分享目录|重新核验 \$\{meta\.unknown\}|继续核验剩余/);
    assert.match(main, /继续核验（\$\{resumable\} 条）/);
});

test('an empty search keeps the page it was typed on', () => {
    assert.match(main, /if \(hasVisibleSearchContent\(\)\) \{[\s\S]{0,200}当前页面已保留/);
});

test('the detail line does not show the TMDB id next to the TMDB rating', () => {
    assert.doesNotMatch(main, /· TMDB \$\{source\.id/);
});

test('mobile controls reach 44px and inputs do not trigger iOS zoom', () => {
    assert.match(css, /\.quick-chip \{[^}]*min-height: 2\.75rem/);
    assert.match(css, /\.res-filter-btn, \.res-clear,[^{]+\{\s*min-height: 2\.75rem;/);
    assert.match(main, /min-h-11 w-20 [^']*text-base/);
    assert.match(main, /input\.validity\.valid/);
});

test('the floating search button stays off the row controls and the footer on phones', () => {
    assert.match(css, /body\.has-content \.site-footer \{ padding-bottom:/);
    assert.match(css, /\.back-to-search \{ right: auto; left: var\(--gutter\);/);
    assert.match(main, /matchesMedia\('\(pointer: coarse\)'\)/);
    assert.match(html, /id="backToTop"[^>]*aria-label="回到顶部搜索"/);
});

test('share contents are visible text, not only a tooltip', () => {
    assert.match(main, /link-contents/);
    assert.match(main, /outcome\.detail === row\.querySelector\('\.link-title'\)\?\.textContent/);
    assert.match(main, /contents\.textContent = detail \? `内容：\$\{detail\}`/);
    assert.match(main, /summary\.textContent = '原始信息'/);
});
