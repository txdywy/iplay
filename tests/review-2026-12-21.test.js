import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createLooseNameCheck } from '../worker/aggregate.js';
import * as scorer from '../js/scorer.js';

const main = await readFile(new URL('../js/main.js', import.meta.url), 'utf8');

test('the loose name check stays fast on repetitive names and titles', () => {
    // Han names also pass on any two adjacent characters, so 哈哈 matches.
    const cases = [
        [['哈'.repeat(14) + '笑'], '哈'.repeat(120), true],
        [['a'.repeat(18) + 'b'], 'a'.repeat(120), false],
        [['x'.repeat(300)], 'x'.repeat(119) + 'y', false]
    ];
    for (const [names, text, expected] of cases) {
        const startedAt = performance.now();
        assert.equal(createLooseNameCheck(names)(text), expected);
        assert.ok(performance.now() - startedAt < 200, 'a failed match must not backtrack exponentially');
    }
});

test('the loose name check keeps its two-character gap', () => {
    const names = createLooseNameCheck(['abc']);
    assert.equal(names('a__b__c'), true);
    assert.equal(names('a___b__c'), false, 'three characters between letters is too many');
    assert.equal(names('a bxbc'), true, 'a gap may contain the next letter');
    assert.equal(names('xxabxc'), true);
    assert.equal(createLooseNameCheck(['庆余年'])('庆z余z年2 (2024)'), true);
});

test('the score reports its cap and deduction so the panel can explain rounding', () => {
    const plain = scorer.calculateRecommendationScore({ rating: 7.3, votes: 900, summary: 'A sufficiently detailed summary.' });
    assert.equal(plain.capped, false);
    assert.equal(plain.deduction, 0);
    const short = scorer.calculateRecommendationScore({ rating: 7.3, votes: 900, summary: '' });
    assert.equal(short.deduction, 2);
    assert.equal(short.score, plain.score - 2);
    // The panel adds the rounding note whenever the shown parts minus the
    // deduction differ from the shown total, even beside the deduction note.
    assert.match(main, /details\.base \+ details\.heat \+ details\.preference - deduction !== score/);
    assert.match(main, /adjustments\.join\(''\) \+ \(rounded \?/);
});

test('recent views open in place and 已核验可用 checks the links it hides', () => {
    assert.match(main, /link\.addEventListener\('click', event => \{[\s\S]{0,400}openStoredWork\(\{ id, mediaType, title, season \}\)/);
    assert.match(main, /function openStoredWork\(work\) \{[\s\S]{0,400}setAppHistoryState\(method, \{ kind: 'detail', id: work\.id, mediaType: work\.mediaType, season: work\.season \|\| null/);
    assert.match(main, /AVAILABLE_FILTER_CHECK_LIMIT/);
    // An inconclusive check of a hidden link is retried once, like a shown row.
    assert.match(main, /if \(row\.hidden && check\.needsRetry && !check\.retried\) scheduleQuarkRecheck/);
    assert.match(main, /const live = badge\.isConnected \|\| entry\.hidden;/);
    assert.match(main, /if \(resourceFilter === 'unopened' \|\| resourceFilter === 'all'\) window\.localStorage\.setItem\(RESOURCE_FILTER_KEY/);
    assert.match(main, /isAvailable: \(\) => false, availableCount: 0/);
});
