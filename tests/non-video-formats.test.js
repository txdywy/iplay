import assert from 'node:assert/strict';
import test from 'node:test';
import { createNonVideoCheck } from '../js/non-video.js';
import { createResourceWorkMatcher } from '../worker/resources.js';

test('e-book shares tagged with a bare format are not the work', () => {
    const isNonVideo = createNonVideoCheck(['繁花']);
    // Seen live in the aggregate list for 繁花 (2023): a book whose title quotes the work.
    assert.equal(isNonVideo('041131_《大赢家：比《繁花》更精彩的股市风云》[MOBI-AZW3-EPUB]'), true);
    assert.equal(isNonVideo('繁花 金宇澄 epub'), true);
    assert.equal(isNonVideo('繁花 原著电子书'), true);
    assert.equal(isNonVideo('繁花 (2023) 全30集 4K 国沪双语 胡歌 马伊琍'), false);
    assert.equal(isNonVideo('繁花 2160p WEB-DL H265 DDP2.0'), false);
});

test('the resource matcher drops the same e-book posts', () => {
    const matches = createResourceWorkMatcher('繁花', 'tv');
    assert.equal(matches('繁花 2023 全30集 4K'), true);
    assert.equal(matches('繁花 2023 [MOBI-AZW3-EPUB]'), false);
});
