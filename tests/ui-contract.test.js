import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { RELEASE_VERSION } from '../js/release.js';

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const mainJs = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');
const versionFile = (await readFile(new URL('../VERSION', import.meta.url), 'utf8')).trim();
const packageInfo = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const lockInfo = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
const jsDirectory = new URL('../js/', import.meta.url);
const moduleSources = await Promise.all((await readdir(jsDirectory))
    .filter(name => name.endsWith('.js'))
    .map(async name => ({ name, source: await readFile(new URL(name, jsDirectory), 'utf8') })));

test('static shell keeps project-site assets relative and exposes recovery regions', () => {
    assert.match(indexHtml, /href="\.\/favicon\.ico"/);
    assert.match(indexHtml, /href="\.\/css\/output\.css\?v=/);
    assert.match(indexHtml, /id="candidatePicker"/);
    assert.match(indexHtml, /id="retrySearchButton"/);
    assert.match(indexHtml, /id="errorHint"/);
    assert.match(indexHtml, /id="dataNotice"/);
    assert.match(indexHtml, /id="resourcesSection"/);
    assert.match(indexHtml, /id="resourcesNotice"/);
    assert.match(indexHtml, /id="actorResultsArea"/);
    assert.match(indexHtml, /id="actorCreditList"/);
    assert.match(indexHtml, /id="actorCandidatePicker"/);
    assert.match(indexHtml, /id="actorFilters"/);
    assert.match(indexHtml, /id="actorLoadMore"/);
    assert.match(indexHtml, /id="showCover"[^>]*width="400"[^>]*height="600"[^>]*loading="eager"[^>]*decoding="async"[^>]*fetchpriority="high"/);
    assert.match(indexHtml, /id="searchButton"[^>]*>[\s\S]*?<svg/);
});

test('release versions and cache-busted static imports stay consistent', () => {
    assert.equal(RELEASE_VERSION, versionFile);
    assert.equal(packageInfo.version, versionFile);
    assert.equal(lockInfo.version, versionFile);
    assert.equal(lockInfo.packages[''].version, versionFile);
    assert.ok(indexHtml.includes(`./css/output.css?v=${versionFile}`));
    assert.ok(indexHtml.includes(`./assets/app.min.js?v=${versionFile}`));
    const moduleNames = new Set(moduleSources.map(module => module.name));
    for (const { name, source } of moduleSources) {
        const imports = [...source.matchAll(/\b(?:from|import)\s*['"](\.\/[^'"]+)['"]/g)].map(match => match[1]);
        for (const imported of imports) {
            assert.ok(imported.endsWith(`?v=${versionFile}`), `${name}: ${imported} must use the release version`);
            assert.ok(moduleNames.has(imported.split('?')[0].slice(2)), `${name}: ${imported} must resolve to a shipped module`);
        }
    }
});

test('inline decorative icons are hidden from screen readers and external icon fonts are absent', () => {
    const iconTags = [...indexHtml.matchAll(/<svg\b[^>]*>/g)].map(match => match[0]);
    assert.ok(iconTags.length > 0);
    assert.ok(iconTags.every(tag => /aria-hidden="true"/.test(tag)));
    assert.doesNotMatch(indexHtml, /font-awesome|cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome/i);
    assert.match(indexHtml, /id="toast"[^>]*pointer-events-none/);
});

test('result enrichment keeps the critical path independent from resource scanning', () => {
    assert.match(mainJs, /scheduleResourceLoad\(candidate, searchId, searchOptions, loadId\)/);
    assert.doesNotMatch(mainJs, /OmdbAPI|omdbapi\.com/);
    assert.match(mainJs, /PosterAPI\.getPoster\(enrichmentQuery, candidate\.year, identity\)/);
    assert.match(mainJs, /new AbortController\(\)/);
    assert.match(mainJs, /资源扫描部分完成/);
    assert.match(mainJs, /海报加载失败，正在查找备用海报/);
    assert.match(mainJs, /TmdbAPI\.searchPerson\(query, searchOptions\)/);
    assert.match(mainJs, /dataset\.actorName = name/);
    assert.match(mainJs, /addEventListener\('popstate'/);
    assert.match(mainJs, /mediaType: mediaType \|\| undefined/);
    const enrichmentBlock = mainJs.slice(mainJs.indexOf('function startEnrichments'), mainJs.indexOf('async function loadCandidateDetails'));
    assert.doesNotMatch(enrichmentBlock, /loadResources\(/);
    assert.doesNotMatch(mainJs, /document\.createElement\('i'\)/);
});

test('the CSP lets the page reach the Worker that js/api.js calls', async () => {
    const api = await readFile(new URL('../js/api.js', import.meta.url), 'utf8');
    const production = /const API_BASE = [^;]*?:\s*'(https:\/\/[^']+)'/s.exec(api)?.[1];
    assert.ok(production, 'js/api.js must name a production Worker origin');
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(indexHtml)?.[1] || '';
    const connectSrc = /(?:^|;)\s*connect-src ([^;]+)/.exec(csp)?.[1].split(/\s+/) || [];
    assert.ok(connectSrc.includes(new URL(production).origin), `connect-src must allow ${production}`);
});

test('the page requests every font weight the stylesheet uses', async () => {
    const css = await readFile(new URL('../css/input.css', import.meta.url), 'utf8');
    const used = [...css.matchAll(/font-weight:\s*(\d{3})/g)].map(match => Number(match[1]));
    // Tailwind weight utilities in the markup and the modules count as well.
    const utilityWeights = { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };
    for (const source of [indexHtml, ...moduleSources.map(module => module.source)]) {
        for (const match of source.matchAll(/\bfont-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)\b/g)) used.push(utilityWeights[match[1]]);
    }
    const ranges = [...indexHtml.matchAll(/Instrument\+Sans:wght@(\d{3})\.\.(\d{3})/g)].map(match => match.slice(1).join('..'));
    assert.equal(ranges.length, 3, 'the preload, the deferred stylesheet and the noscript fallback each name the range');
    assert.equal(new Set(ranges).size, 1, 'all three font tags must request the same range');
    const [min, max] = ranges[0].split('..').map(Number);
    // Instrument Sans stops at 700; Google Fonts answers a wider range with HTTP 400 and no font loads.
    assert.ok(min >= 400 && max <= 700, `wght@${ranges[0]} is outside the 400..700 the family offers`);
    for (const weight of used) assert.ok(weight >= min && weight <= max, `weight ${weight} is not loaded`);
});

// Innermost @media condition around a position in the stylesheet, or null at the top level.
function enclosingMedia(css, index) {
    let condition = null;
    for (const match of css.matchAll(/@media ([^{]+)\{/g)) {
        if (match.index > index) break;
        let depth = 1;
        let end = match.index + match[0].length;
        for (; depth && end < css.length; end += 1) {
            if (css[end] === '{') depth += 1;
            else if (css[end] === '}') depth -= 1;
        }
        if (index < end) condition = match[1].trim();
    }
    return condition;
}

test('the hero image preloads match the stylesheet breakpoint', async () => {
    const css = await readFile(new URL('../css/input.css', import.meta.url), 'utf8');
    const heroImages = [...css.matchAll(/url\("\.\.\/(assets\/[^"]+)"\)/g)]
        .map(match => ({ path: match[1], media: enclosingMedia(css, match.index) }));
    assert.deepEqual(heroImages.map(image => image.path), ['assets/cinema-small.webp', 'assets/cinema.webp']);
    const [small, large] = heroImages;
    assert.equal(small.media, null, 'the small hero is the base rule');
    assert.match(large.media || '', /^\(min-width: [\d.]+rem\)$/);

    // Exact complements, so every viewport width preloads exactly the image its rule paints.
    const preloads = [...indexHtml.matchAll(/<link rel="preload" as="image" href="\.\/([^"]+)" media="([^"]+)"[^>]*>/g)]
        .map(match => ({ path: match[1], media: match[2], index: match.index }));
    assert.deepEqual(preloads.map(preload => [preload.path, preload.media]), [
        [small.path, `not all and ${large.media}`],
        [large.path, large.media]
    ]);
    const stylesheet = indexHtml.indexOf('./css/output.css');
    for (const preload of preloads) assert.ok(preload.index < stylesheet, `${preload.path} must be found before the stylesheet`);
});
