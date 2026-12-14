import { styles } from './helpers/style-source.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, main, css] = await Promise.all([
    readFile('index.html', 'utf8'), readFile('js/main.js', 'utf8'), styles
]);

test('the first view names both scales and links to the recommendation basis', () => {
    const shortcut = html.slice(html.indexOf('id="scoreShortcut"'), html.indexOf('<div class="work-body">'));
    assert.match(shortcut, /aria-controls="recommendationHeading"/);
    assert.match(shortcut, /iPlay 推荐 <strong id="recScore"><\/strong> \/100/);
    assert.match(shortcut, /id="tmdbRatingMax">\/10/);
    assert.match(shortcut, /id="scoreReason"/);
    assert.match(shortcut, /id="scoreBasis">查看依据/);
    assert.doesNotMatch(html, /id="(?:scoreRing|recBar)"/);
    assert.match(main, /scoreShortcut\.setAttribute\('aria-busy', 'false'\)/);
});

test('motion is optional and the sticky bar never overflows the page', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*?\.fade-up, \.favorites-panel:popover-open \{ animation: none;/);
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(declarations, /100vw/, '100vw includes a classic scrollbar and causes horizontal overflow');
    assert.doesNotMatch(css, /^html \{[^}]*scroll-behavior: smooth/m, 'scripted scrolls choose their own behaviour');
});

test('the home page has a single work history inside main, after the search', () => {
    assert.doesNotMatch(html.slice(0, html.indexOf('</head>')), /<section\b/);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'shell IDs must be unique');
    assert.ok(html.indexOf('id="quickSearches"') < html.indexOf('<main'));
    assert.match(html, /<main[^>]+>\s*<section id="recentWorks" hidden aria-labelledby="recentHeading">/);
    assert.match(html, /id="clearRecentWorks"/);
    assert.match(css, /\.search-intro h1 \{[^}]+var\(--font-display\)/);
    assert.doesNotMatch(css, /pulse-dot|\.search-eyebrow/);
});

test('resource sources keep their icon, labels and counts while status carries colour', () => {
    const columns = [['res-quark', 'quarkUrlList', 'quarkCount'], ['res-posts', 'resourceList', 'postsCount'], ['res-forum', 'wpzysResourceList', 'forumCount'],
        ['res-zdy', 'zuidouyinResourceList', 'zuidouyinCount'], ['res-tg', 'quarkChannelResourceList', 'quarkChannelCount'], ['res-agg', 'aggregateList', 'aggregateCount']];
    for (const [name, list, count] of columns) {
        assert.match(html, new RegExp(`class="[^"]*res-col ${name}"`));
        assert.match(html, new RegExp(`id="${list}" class="link-list[^"]*" data-count-target="${count}"`));
    }
    assert.equal((html.match(/class="res-badge"/g) || []).length, 6);
    assert.match(css, /\.link-tag-available, \.link-tag-match \{ color: var\(--available\)/);
    assert.match(css, /\.link-tag-unavailable \{ color: var\(--unavailable\)/);
    assert.match(main, /function setResourceCount\(container, count\)/);
});

test('the cast and facts include a desktop heading and a mobile disclosure', () => {
    assert.match(html, /<details id="profilePanel" class="card-row profile-panel">/);
    assert.match(html, /<summary class="disclosure">演职员与作品资料<\/summary>/);
    assert.match(html, /<h3 class="profile-heading"[^>]*>演职员与作品资料<\/h3>/);
    assert.match(main, /role\.textContent = `饰 \$\{character\}`/);
    assert.match(main, /img\.loading = 'lazy'/);
    assert.match(main, /'Returning Series': '连载中'/);
});

test('resource links are numbered, remember being opened and can hide opened ones', () => {
    assert.match(html, /id="resourceToolbar" class="res-toolbar" role="group" aria-label="资源筛选" hidden/);
    assert.match(html, /data-resource-filter="unopened" aria-pressed="false">只看未打开</);
    assert.match(html, /id="resourceClearOpened"/);
    assert.match(main, /position\.textContent = String\(item\._position\)\.padStart\(2, '0'\)/);
    assert.match(main, /safeItems\.filter\(item => !openedLinks\.has\(item\.url\)\)/);
    assert.match(main, /link\.addEventListener\('auxclick'/);
    assert.match(main, /const RESOURCE_FILTER_KEY = 'iplay_resource_filter'/);
    assert.doesNotMatch(main, /trackOpened/);
    assert.match(css, /\.is-opened \.link-opened \{\s*display: inline-block;/);
});

test('the aggregate module is its own verified section inside the resources, wired into the shared list features', () => {
    assert.match(html, /<section id="aggregatePanel"[^>]*class="card res-col res-agg" hidden>/);
    for (const id of ['aggregateHeading', 'aggregateCount', 'aggregateSummary', 'aggregateList', 'aggregateActions']) {
        assert.match(html, new RegExp(`id="${id}"`));
    }
    assert.ok(html.indexOf('id="aggregatePanel"') > html.indexOf('id="wpzysResourceList"')
        && html.indexOf('id="aggregatePanel"') < html.indexOf('</section>', html.indexOf('id="aggregateActions"')));
    assert.match(main, /const RESOURCE_LIST_IDS = \[[^\]]*'aggregateList'\]/, 'numbering, opened marks, stars and the filter apply to it');
    assert.match(main, /ResourceAPI\.aggregate\(query, searchOptions, \{ refresh, resume, identity \}\)/);
    assert.match(main, /void loadAggregate\(candidate, searchId, searchOptions, loadId\)/);
    assert.match(main, /tags: aggregateTags/);
    assert.match(css, /\.res-count::after/);
    assert.doesNotMatch(css, /\.resources-grid > \.res-agg \{ grid-column: 1 \/ -1; \}/, 'it is an ordinary column like the others');
    assert.match(css, /\.link-tag-match/);
});

test('醉都音 and the Telegram channels list their own Quark links, checked for content', () => {
    for (const [heading, list] of [['zuidouyinHeading', 'zuidouyinResourceList'], ['quarkChannelHeading', 'quarkChannelResourceList']]) {
        const start = html.indexOf(`aria-labelledby="${heading}"`);
        const section = html.slice(start, html.indexOf('</section>', start));
        assert.match(section, /class="res-badge"/);
        assert.match(section, /class="card-caption"/);
        assert.match(section, new RegExp(`id="${list}"`));
    }
    assert.match(main, /const SOURCE_SHARE_COLUMNS = \['zuidouyin', 'quarkChannel'\]/);
    assert.match(main, /ResourceAPI\.checkQuarkLinks\(ids, \{ signal \}, \{ passcodes, content: true \}\)/);
    assert.match(main, /label: `\$\{base\} · 无内容`/);
    assert.match(css, /\.link-tag-warn/);
});
