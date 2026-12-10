import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const main = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');

function functionBody(name) {
    const start = main.search(new RegExp(`\\nfunction ${name}\\(`));
    assert.ok(start >= 0, `${name} exists`);
    const end = main.indexOf('\n}\n', start);
    return main.slice(start, end);
}

test('the resource scan starts once the details are on screen, without a viewport wait', () => {
    assert.doesNotMatch(main, /IntersectionObserver|requestIdleCallback|RESOURCE_AUTO_START_MS|'开始扫描资源'|资源扫描待启动/);
    assert.match(functionBody('scheduleResourceLoad'), /\n {4}beginResourceLoad\(candidate, searchId, searchOptions, loadId\);$/);
    // Jumping to the section only moves focus and scroll; it starts nothing.
    const jump = main.slice(main.indexOf("els.jumpToResources?.addEventListener('click'"));
    assert.doesNotMatch(jump.slice(0, jump.indexOf('\n});')), /click\(\)/);
});

test('a star change renders the aggregate list once and keeps its focus reveal', () => {
    const rerender = functionBody('rerenderResourceLists');
    assert.match(rerender, /if \(rebuildAggregate && id === 'aggregateList'\) continue;/);
    assert.match(rerender, /renderAggregate\(aggregateState\.retry, els\.aggregateList === revealFocusIn\)/);
    assert.match(functionBody('renderAggregate'), /renderLinkCards\(els\.aggregateList, items, options, revealFocus\)/);
});

test('the details render loads no Intl locale data for common values', () => {
    assert.doesNotMatch(main, /new Intl\.(?:NumberFormat|DisplayNames)/);
    // Only a failed aggregate update shows the time of the last success.
    assert.match(functionBody('renderAggregate'), /aggregateState\.error && aggregateState\.fetchedAt \? new Date\(aggregateState\.fetchedAt\)\.toLocaleTimeString\(\)/);
});

test('collapsing a long list keeps its toggle where it was pressed', () => {
    const start = main.indexOf("button.textContent = '收起列表';");
    const collapse = main.slice(start, main.indexOf('container.appendChild(frag);', start));
    assert.match(collapse, /const before = button\.getBoundingClientRect\(\)\.top;/);
    assert.match(collapse, /window\.scrollBy\(\{ top: toggle\.getBoundingClientRect\(\)\.top - before, behavior: 'instant' \}\)/);
});
