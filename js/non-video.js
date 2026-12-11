// Books (a file extension, or a bare format tag such as "[MOBI-AZW3-EPUB]"),
// audio dramas, soundtracks, games and extras are not the work itself.
// Shared by the resource scan and the aggregate search so every list drops
// the same posts.
export const NON_VIDEO_PATTERN = /\.(?:txt|epub|mobi|azw3?|pdf|docx?)\b|\b(?:epub|mobi|azw3?)\b|电子书|有声|听书|小说|全本|原声|\bost\b|\bflac\b|壁纸|解说|混剪|预告|花絮|漫画|图解|游戏资源|【游戏】|作弊|修改器/i;

// The work's own names are removed first: "鱿鱼游戏" or "小说家" is the title.
export function createNonVideoCheck(names) {
    const normalizedNames = (Array.isArray(names) ? names : [names])
        .map(name => String(name || '').normalize('NFKC').toLowerCase())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
    return title => NON_VIDEO_PATTERN.test(normalizedNames.reduce(
        (text, name) => text.replaceAll(name, ''), String(title || '').normalize('NFKC').toLowerCase()));
}
