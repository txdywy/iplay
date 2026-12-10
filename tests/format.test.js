import test from 'node:test';
import assert from 'node:assert/strict';

import { describeLanguage, formatCount, formatRating, toFiniteNumber } from '../js/format.js';

test('toFiniteNumber accepts numeric strings and rejects non-finite values', () => {
    assert.equal(toFiniteNumber('8.5'), 8.5);
    assert.equal(toFiniteNumber(4), 4);
    assert.equal(toFiniteNumber(0), 0);
    assert.equal(toFiniteNumber(null), null);
    assert.equal(toFiniteNumber('  '), null);
    assert.equal(toFiniteNumber(false), null);
    assert.equal(toFiniteNumber('not-a-number'), null);
    assert.equal(toFiniteNumber(Infinity, 0), 0);
});

test('formatRating safely formats valid positive ratings', () => {
    assert.equal(formatRating('8.56'), '8.6');
    assert.equal(formatRating(7), '7.0');
    assert.equal(formatRating(0), '-.-');
    assert.equal(formatRating('invalid', 'N/A'), 'N/A');
});

test('formatCount groups vote counts like en-US without Intl', () => {
    const intl = new Intl.NumberFormat('en-US');
    for (const value of [1, 12, 999, 1000, 1200, 98765, 1234567, '4321']) {
        assert.equal(formatCount(value), intl.format(Number(value)), String(value));
    }
    assert.equal(formatCount(1234.6), '1,235');
    assert.equal(formatCount(0), '—');
    assert.equal(formatCount(-5), '—');
    assert.equal(formatCount('n/a'), '—');
});

test('describeLanguage names TMDB language codes, including Cantonese', () => {
    assert.equal(describeLanguage('cn'), '粤语', 'TMDB uses the non-ISO code cn for Cantonese');
    assert.equal(describeLanguage('CN'), '粤语');
    const intl = new Intl.DisplayNames(['zh-CN'], { type: 'language' });
    for (const code of ['zh', 'en', 'ja', 'ko']) assert.equal(describeLanguage(code), intl.of(code), code);
    assert.equal(describeLanguage('fr'), intl.of('fr'), 'rarer codes still use Intl');
    assert.equal(describeLanguage('zh-Hant'), 'zh-Hant');
    assert.equal(describeLanguage(''), '');
    assert.equal(describeLanguage(null), null);
});
