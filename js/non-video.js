// Books (a file extension, or a bare format tag such as "[MOBI-AZW3-EPUB]"),
// audio dramas, soundtracks, games and extras are not the work itself.
// Shared by the resource scan and the aggregate search so every list drops
// the same posts.
export const NON_VIDEO_PATTERN = /\.(?:txt|epub|mobi|azw3?|pdf|docx?)\b|\b(?:epub|mobi|azw3?)\b|电子书|有声|听书|小说(?!改编)|全本|(?:影视|电影|电视剧?|剧集|音乐)原声|原声(?:带|碟|大碟|音乐|专辑|集|cd)|\bost\b|\bflac\b|壁纸|(?<!无)解说|混剪|预告|花絮|漫画(?!改)|图解|游戏资源|【游戏】|作弊|修改器/i;

// "全集+花絮" and "[附原著小说]" are the work with something extra, and "英语原声"
// is an audio track: neither makes the post a book or a soundtrack.
const EXTRAS_PATTERN = /(?:[+&附含赠送]|以及|及)\s*(?:原著|幕后|片尾)?(?:花絮|预告片?|小说|漫画|原声(?:带|碟|大碟|音乐)?|\bost\b)/giu;

// The work's own names are removed first: "鱿鱼游戏" or "小说家" is the title.
export function createNonVideoCheck(names) {
    const normalizedNames = (Array.isArray(names) ? names : [names])
        .map(name => String(name || '').normalize('NFKC').toLowerCase())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
    return title => NON_VIDEO_PATTERN.test(normalizedNames.reduce(
        (text, name) => text.replaceAll(name, ''), String(title || '').normalize('NFKC').toLowerCase()).replace(EXTRAS_PATTERN, ' '));
}
