import { TmdbAPI, DoubanAPI, WikiAPI, ResourceAPI, PosterAPI } from './api.js?v=1.2.1';
import {
    calculateRecommendationScore,
    getPreferenceSettings,
    normalizeGenres,
    resetPreferenceWeights,
    savePreferenceWeights
} from './scorer.js?v=1.2.1';
import { copyQuarkShare, formatQuarkCopyText, quarkPasscodeEntry, quarkShareId, QUARK_CHECK_REQUEST_SIZE } from './quark.js?v=1.2.1';
import { describeLanguage, formatCount, formatRating, toFiniteNumber } from './format.js?v=1.2.1';
import { RELEASE_VERSION } from './release.js?v=1.2.1';
import { DEFAULT_AMBIENT, pickAmbientColor } from './ambient.js?v=1.2.1';
import {
    findExactMatch,
    getTmdbCandidateSeason,
    pickBestTmdbMatch,
    rankTmdbCandidates,
    shouldConfirmTmdbCandidate
} from './match.js?v=1.2.1';
import { formatReleaseProgress, formatSeasonEpisodeCounts, formatSeasonTotals, matchSeason } from './seasons.js?v=1.2.1';
import { mergeResourceState, newResourceUrls, rankResourceLinks, reconcileResourceShares, resourceQueryKey, selectResourceShares } from './resources.js?v=1.2.1';
import { createResourceHistory, OPENED_LINKS_KEY, OPENED_LINK_COUNTS_KEY, STARRED_LINKS_KEY, INVALID_LINKS_KEY } from './resource-history.js?v=1.2.1';

document.getElementById('releaseVersion')?.append(`v${RELEASE_VERSION}`);
// The font stylesheet loads as print media so it never blocks rendering. The
// CSP forbids inline handlers, so the module switches it on instead.
for (const link of document.querySelectorAll('link[data-deferred-style]')) link.media = 'all';

const els = {
    header: document.querySelector('.site-header'),
    input: document.getElementById('searchInput'),
    searchForm: document.getElementById('searchForm'),
    searchButton: document.getElementById('searchButton'),
    loading: document.getElementById('loadingState'),
    error: document.getElementById('errorState'),
    errorMsg: document.getElementById('errorMsg'),
    errorHint: document.getElementById('errorHint'),
    retrySearchButton: document.getElementById('retrySearchButton'),
    candidatePicker: document.getElementById('candidatePicker'),
    candidatePickerTitle: document.getElementById('candidatePickerTitle'),
    candidateList: document.getElementById('candidateList'),
    actorResults: document.getElementById('actorResultsArea'),
    actorProfileWrapper: document.getElementById('actorProfileWrapper'),
    actorProfile: document.getElementById('actorProfile'),
    actorTitle: document.getElementById('actorResultsTitle'),
    actorMeta: document.getElementById('actorResultsMeta'),
    actorCandidatePicker: document.getElementById('actorCandidatePicker'),
    actorCandidatePickerTitle: document.getElementById('actorCandidatePickerTitle'),
    actorCandidateList: document.getElementById('actorCandidateList'),
    actorFilters: document.getElementById('actorFilters'),
    actorFilterAll: document.getElementById('actorFilterAll'),
    actorFilterTv: document.getElementById('actorFilterTv'),
    actorFilterMovie: document.getElementById('actorFilterMovie'),
    actorNotice: document.getElementById('actorNotice'),
    actorCreditList: document.getElementById('actorCreditList'),
    actorLoadMore: document.getElementById('actorLoadMore'),
    results: document.getElementById('resultsArea'),
    searchStatus: document.getElementById('searchStatus'),
    dataNotice: document.getElementById('dataNotice'),
    wikiStatus: document.getElementById('wikiStatus'),
    posterStatus: document.getElementById('posterStatus'),
    resourceNotice: document.getElementById('resourcesNotice'),

    cover: document.getElementById('showCover'),
    title: document.getElementById('showTitle'),
    subTitle: document.getElementById('showSubTitle'),
    duration: document.getElementById('workDuration'),

    primaryRating: document.getElementById('tmdbRatingValue'),
    primaryRatingLabel: document.getElementById('tmdbRatingLabel'),
    primaryRatingMax: document.getElementById('tmdbRatingMax'),
    doubanBackupBox: document.getElementById('doubanBackupBox'),
    doubanBackupRating: document.getElementById('doubanBackupRating'),

    tmdbOverview: document.getElementById('tmdbOverview'),
    profilePanel: document.getElementById('profilePanel'),
    profileFields: document.getElementById('profileFields'),

    tags: document.getElementById('showTags'),

    recScore: document.getElementById('recScore'),
    scoreShortcut: document.getElementById('scoreShortcut'),
    scoreReason: document.getElementById('scoreReason'),
    scoreExplanation: document.getElementById('scoreExplanation'),
    heroBackdrop: document.getElementById('heroBackdrop'),
    scoreDetails: document.getElementById('scoreDetails'),

    prosList: document.getElementById('prosList'),
    consList: document.getElementById('consList'),

    wikiSummary: document.getElementById('wikiSummary'),
    synopsisSource: document.getElementById('synopsisSource'),
    summaryToggle: document.getElementById('summaryToggle'),
    resourceStatus: document.getElementById('resourcesStatus'),
    resourceList: document.getElementById('resourceList'),
    zuidouyinResourceList: document.getElementById('zuidouyinResourceList'),
    quarkChannelResourceList: document.getElementById('quarkChannelResourceList'),
    aggregatePanel: document.getElementById('aggregatePanel'),
    aggregateList: document.getElementById('aggregateList'),
    aggregateSummary: document.getElementById('aggregateSummary'),
    aggregateActions: document.getElementById('aggregateActions'),
    wpzysResourceList: document.getElementById('wpzysResourceList'),
    quarkUrlList: document.getElementById('quarkUrlList'),
    preferenceForm: document.getElementById('preferenceForm'),
    preferenceFields: document.getElementById('preferenceFields'),
    preferenceReset: document.getElementById('preferenceReset'),
    quickSearches: document.getElementById('quickSearches'),
    favoriteList: document.getElementById('favoriteList'),
    favoritesPanel: document.getElementById('favoritesPanel'),
    favoritesTrigger: document.getElementById('favoritesTrigger'),
    favoritesClose: document.getElementById('favoritesClose'),
    favoritesEmpty: document.getElementById('favoritesEmpty'),
    favoriteCount: document.getElementById('favoriteCount'),
    favoriteToggle: document.getElementById('favoriteToggle'),
    favoriteToggleLabel: document.querySelector('#favoriteToggle span'),
    backToTop: document.getElementById('backToTop'),
    actorSortToggle: document.getElementById('actorSortToggle'),
    jumpToResources: document.getElementById('jumpToResources'),
    resourcesSection: document.getElementById('resourcesSection'),
    seasonPicker: document.getElementById('seasonPicker'),
    seasonSelect: document.getElementById('seasonSelect'),
    moreWorks: document.getElementById('moreWorks'),
    moreWorksList: document.getElementById('moreWorksList'),
    toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
    if (!els.toast) return;
    clearTimeout(toastTimer);
    els.toast.textContent = msg;
    els.toast.classList.add('toast-visible');
    toastTimer = setTimeout(() => els.toast.classList.remove('toast-visible'), 3000);
}

function setSearchStatus(message) {
    setText(els.searchStatus, message);
}

function hideDataNotice() {
    if (!els.dataNotice) return;
    clearNode(els.dataNotice);
    els.dataNotice.classList.add('hidden');
}

function showDataNotice({ title, detail, actionLabel = '', onAction = null, tone = 'warning' }) {
    if (!els.dataNotice) return;
    clearNode(els.dataNotice);
    els.dataNotice.className = `rounded-2xl border p-4 text-sm ${tone === 'error' ? 'border-accent-red/40 bg-accent-red/10' : 'border-accent-gold/40 bg-accent-gold/10'}`;
    els.dataNotice.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    els.dataNotice.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');

    const row = document.createElement('div');
    row.className = 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between';

    const copy = document.createElement('div');
    copy.className = 'min-w-0';
    const heading = document.createElement('p');
    heading.className = `text-xs font-semibold ${tone === 'error' ? 'text-accent-red' : 'text-accent-gold'}`;
    heading.textContent = title;
    const description = document.createElement('p');
    description.className = 'mt-1 text-cinema-100/80';
    description.textContent = detail;
    copy.appendChild(heading);
    copy.appendChild(description);
    row.appendChild(copy);

    if (actionLabel && typeof onAction === 'function') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'shrink-0 min-h-11 rounded-full border border-cinema-400/60 px-4 py-2 font-mono text-xs text-cinema-100 transition-colors hover:border-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-red disabled:cursor-wait disabled:opacity-60';
        button.textContent = actionLabel;
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await onAction();
            } catch (error) {
                if (error?.name !== 'AbortError') showToast('操作失败，请稍后重试');
            } finally {
                button.disabled = false;
            }
        });
        row.appendChild(button);
    }

    els.dataNotice.appendChild(row);
    els.dataNotice.classList.remove('hidden');
}

function hideCandidatePicker() {
    if (!els.candidatePicker) return;
    clearNode(els.candidateList);
    els.candidatePicker.classList.add('hidden');
}

function hideActorCandidatePicker() {
    if (!els.actorCandidatePicker) return;
    clearNode(els.actorCandidateList);
    els.actorCandidatePicker.classList.add('hidden');
}

function abortActorPageRequests() {
    if (currentActorPageController) currentActorPageController.abort();
    currentActorPageController = null;
}

function showActorNotice(message, tone = 'warning') {
    if (!els.actorNotice) return;
    els.actorNotice.textContent = message;
    els.actorNotice.dataset.tone = tone;
    els.actorNotice.classList.remove('hidden');
}

function hideActorNotice() {
    if (!els.actorNotice) return;
    els.actorNotice.textContent = '';
    els.actorNotice.classList.add('hidden');
}

function hideActorResults() {
    abortActorPageRequests();
    actorResultState = null;
    hideActorNotice();
    if (!els.actorResults) return;
    clearNode(els.actorCreditList);
    els.actorResults.classList.add('hidden');
    els.actorProfileWrapper?.classList.add('hidden');
    if (els.actorProfile) els.actorProfile.removeAttribute('srcset');
    if (els.actorLoadMore) els.actorLoadMore.classList.add('hidden');
}

// Set when the search box is edited after a search was submitted: a result
// that arrives later must not pull focus away from someone typing again.
let searchInputEditedSinceSubmit = false;

function userIsTypingElsewhere() {
    const focused = document.activeElement;
    if (focused === els.input) return searchInputEditedSinceSubmit;
    return Boolean(focused && focused !== document.body && focused.matches?.('input, textarea, select, [contenteditable="true"]'));
}

function focusActorHeading() {
    requestAnimationFrame(() => {
        if (userIsTypingElsewhere()) return;
        if (els.actorTitle && typeof els.actorTitle.focus === 'function') {
            els.actorTitle.focus({ preventScroll: true });
        }
    });
}

function createActorCreditCard(credit, query, searchId, searchOptions, open = () => openCredit(credit, query, searchId, searchOptions)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.mediaId = String(credit.id);
    button.dataset.mediaType = credit.mediaType || '';
    button.className = 'actor-work';
    // A visually hidden prefix, not aria-label: a label would replace the
    // card's year, rating and role for screen readers.
    const action = document.createElement('span');
    action.className = 'sr-only';
    action.textContent = `查看${credit.mediaType === 'tv' ? '剧集' : '电影'}：`;
    button.appendChild(action);

    const image = document.createElement('img');
    image.className = 'aspect-[2/3] w-full rounded-md object-cover bg-cinema-800';
    image.width = 300;
    image.height = 450;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.alt = ''; // The button already includes the complete work title.
    const safePoster = toSafeImageUrl(credit.poster);
    const posterSourceSet = getTmdbPosterSourceSet(safePoster, [185, 342, 500]);
    if (posterSourceSet) {
        image.srcset = posterSourceSet;
        image.sizes = ACTOR_POSTER_SIZES;
    }
    image.src = safePoster || POSTER_PLACEHOLDER;
    image.addEventListener('error', () => {
        image.removeAttribute('srcset');
        image.removeAttribute('sizes');
        if (image.src !== POSTER_PLACEHOLDER) image.src = POSTER_PLACEHOLDER;
    }, { once: true });

    const content = document.createElement('span');
    content.className = 'actor-work-copy';
    const title = document.createElement('span');
    title.className = 'actor-work-title line-clamp-2';
    title.textContent = credit.title || credit.originalTitle || '未命名条目';
    title.title = title.textContent;
    content.appendChild(title);

    if (credit.originalTitle && credit.originalTitle !== credit.title) {
        const originalTitle = document.createElement('span');
        originalTitle.className = 'truncate';
        originalTitle.textContent = credit.originalTitle;
        originalTitle.title = credit.originalTitle;
        content.appendChild(originalTitle);
    }

    const meta = document.createElement('span');
    meta.className = 'tabular-nums';
    const rating = toFiniteNumber(credit.tmdbRating);
    const ratingText = rating !== null && rating > 0 ? `TMDB ${formatRating(rating)} / 10` : '暂无评分';
    meta.textContent = [credit.year || '年份未知', ratingText].join(' · ');
    content.appendChild(meta);

    if (credit.matchScore !== undefined) {
        const match = document.createElement('span');
        match.className = 'work-match tabular-nums';
        match.textContent = `推荐 ${credit.matchScore} 分`;
        content.appendChild(match);
    }

    if (credit.character) {
        const character = document.createElement('span');
        character.className = 'truncate';
        character.textContent = `饰演 ${credit.character}`;
        character.title = character.textContent;
        content.appendChild(character);
    }

    button.appendChild(image);
    button.appendChild(content);
    button.addEventListener('click', open);
    return button;
}

function openCredit(credit, query, searchId, searchOptions) {
    void loadCandidateDetails(credit, query, searchId, searchOptions).catch(error => {
        if (error?.name !== 'AbortError') showSearchError(error, query, searchId);
    });
}

function updateActorFilterControls() {
    const state = actorResultState;
    if (!state) return;
    if (els.actorSortToggle) {
        const byRating = state.sort === 'rating';
        // Name the current order; a lone check mark left the default unnamed.
        els.actorSortToggle.textContent = `排序：${byRating ? '按评分' : '按年份'}`;
        els.actorSortToggle.setAttribute('aria-label', `排序：${byRating ? '按评分' : '按年份'}，点击改为${byRating ? '按年份' : '按评分'}`);
    }
    const counts = state.counts || {};
    const filters = [
        [els.actorFilterAll, '', '全部', Number(counts.tv || 0) + Number(counts.movie || 0)],
        [els.actorFilterTv, 'tv', '电视剧', counts.tv || 0],
        [els.actorFilterMovie, 'movie', '电影', counts.movie || 0]
    ];
    filters.forEach(([button, mediaType, label, count]) => {
        if (!button) return;
        const active = state.mediaType === mediaType;
        button.setAttribute('aria-pressed', String(active));
        const countNode = button.querySelector('span');
        if (countNode) countNode.textContent = `(${Number(count || 0)})`;
        button.setAttribute('aria-label', `${label} ${Number(count || 0)} 部`);
    });
}

function updateActorPaginationControls() {
    const state = actorResultState;
    if (!state || !els.actorLoadMore) return;
    els.actorCreditList?.setAttribute('aria-busy', String(Boolean(state.loading)));
    const canRetry = Boolean(state.retryRequest);
    els.actorLoadMore.classList.toggle('hidden', !state.hasMore && !canRetry);
    els.actorLoadMore.disabled = Boolean(state.loading);
    els.actorLoadMore.textContent = state.loading
        ? '正在加载作品…'
        : canRetry
            ? '重试加载作品'
            : '加载更多作品';
}

function renderActorCreditList(newCredits = null) {
    const state = actorResultState;
    if (!state || !els.actorCreditList) return;
    const append = Array.isArray(newCredits) && Boolean(state.renderedGroups);
    if (!append) {
        clearNode(els.actorCreditList);
        els.actorCreditList.classList.remove('is-refreshing');
        state.renderedGroups = new Map();
    }
    const credits = append ? newCredits : state.loadedCredits;
    if (!append && !state.mediaType && state.sort !== 'rating') {
        const picks = state.highlights;
        if (picks.length >= 2) {
            const highlights = document.createElement('div');
            highlights.className = 'actor-picks';
            const label = document.createElement('strong');
            label.textContent = '高分作品';
            highlights.append(label);
            for (const item of picks) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = item.title || item.originalTitle || '未命名条目';
                button.onclick = () => openCredit(item, state.query, state.searchId, state.searchOptions);
                highlights.append(button);
            }
            els.actorCreditList.append(highlights);
        }
    }

    const groups = [
        { mediaType: 'tv', label: '电视剧' },
        { mediaType: 'movie', label: '电影' }
    ].filter(group => !state.mediaType || group.mediaType === state.mediaType);
    groups.forEach(group => {
        const items = credits.filter(credit => credit.mediaType === group.mediaType);
        if (items.length === 0) return;

        let rendered = state.renderedGroups.get(group.mediaType);
        if (!rendered) {
            const section = document.createElement('section');
            section.setAttribute('aria-labelledby', `actor-${group.mediaType}-title`);
            const heading = document.createElement('h3');
            heading.id = `actor-${group.mediaType}-title`;
            heading.className = 'mb-4 flex items-baseline gap-3 text-xl font-semibold';
            heading.textContent = group.label;
            const count = document.createElement('span');
            count.className = 'text-sm font-normal tabular-nums text-cinema-400';
            heading.appendChild(count);
            const grid = document.createElement('div');
            grid.className = 'grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';
            section.append(heading, grid);
            // A later page may introduce TV credits after a movie-only page.
            const nextSection = group.mediaType === 'tv' ? state.renderedGroups.get('movie')?.section : null;
            els.actorCreditList.insertBefore(section, nextSection || null);
            rendered = { section, grid, count, size: 0 };
            state.renderedGroups.set(group.mediaType, rendered);
        }
        const fragment = document.createDocumentFragment();
        items.forEach(credit => fragment.appendChild(createActorCreditCard(credit, state.query, state.searchId, state.searchOptions)));
        rendered.grid.appendChild(fragment);
        rendered.size += items.length;
        rendered.count.textContent = `${rendered.size} / ${state.counts?.[group.mediaType] || rendered.size}`;
    });

    if (state.loadedCredits.length === 0 && !state.loading) {
        showActorNotice(`当前筛选没有可显示的${state.mediaType === 'tv' ? '电视剧' : state.mediaType === 'movie' ? '电影' : '作品'}。`);
    }
}

async function loadActorPage({ reset = false, mediaType = actorResultState?.mediaType || '' } = {}) {
    const state = actorResultState;
    if (!state || !isActiveSearch(state.searchId)) return;

    abortActorPageRequests();
    const controller = new AbortController();
    currentActorPageController = controller;
    const offset = reset ? 0 : state.offset;
    const retryRequest = { reset, mediaType };
    const isCurrentPage = () => isActiveSearch(state.searchId)
        && actorResultState === state
        && currentActorPageController === controller
        && !controller.signal.aborted;
    state.loading = true;
    state.mediaType = mediaType;
    state.retryRequest = null;
    if (reset) {
        state.loadedCredits = [];
        state.offset = 0;
        state.hasMore = false;
        // Keep the old cards, dimmed, until the new list arrives: emptying the
        // grid first collapsed the page and jumped the scroll position.
        els.actorCreditList?.classList.add('is-refreshing');
        setText(els.actorMeta, `正在加载${mediaType === 'tv' ? '电视剧' : mediaType === 'movie' ? '电影' : '全部作品'}…`);
    }
    hideActorNotice();
    updateActorFilterControls();
    updateActorPaginationControls();

    try {
        const result = await TmdbAPI.searchPerson(state.query, {
            signal: controller.signal,
            personId: state.person.id,
            offset,
            limit: state.pageSize,
            mediaType: mediaType || undefined,
            sort: state.sort === 'rating' ? 'rating' : undefined
        });
        if (!isCurrentPage()) return;

        const credits = Array.isArray(result?.credits)
            ? result.credits.filter(credit => credit?.id && credit?.mediaType)
            : [];
        state.loadedCredits = reset ? credits : [...state.loadedCredits, ...credits];
        const responseOffset = Number.isFinite(Number(result?.offset)) ? Number(result.offset) : offset;
        state.offset = responseOffset + credits.length;
        state.totalResults = Number.isFinite(Number(result?.totalResults)) ? Number(result.totalResults) : state.totalResults;
        state.counts = result?.counts || state.counts;
        state.hasMore = Boolean(result?.hasMore);
        state.loading = false;
        renderActorCreditList(reset ? null : credits);
        updateActorFilterControls();
        updateActorPaginationControls();
        setText(els.actorMeta, `已显示 ${state.loadedCredits.length} / ${state.totalResults} 部作品`);
        setSearchStatus(`已找到演员“${state.person.name || state.query}”，已加载 ${state.loadedCredits.length} / ${state.totalResults} 部作品`);
    } catch (error) {
        if (error?.name === 'AbortError') return;
        if (isCurrentPage()) {
            state.retryRequest = retryRequest;
            setText(els.actorMeta, state.loadedCredits.length > 0
                ? `已显示 ${state.loadedCredits.length} / 共 ${state.totalResults} 部出演作品`
                : '作品加载失败');
            // The dimmed cards belong to the previous filter.
            if (reset) renderActorCreditList();
            showActorNotice(`作品加载失败：${getSearchErrorMessage(error)}。点击下方按钮重试。`, 'error');
        }
    } finally {
        if (currentActorPageController === controller && actorResultState === state) {
            els.actorCreditList?.classList.remove('is-refreshing');
            currentActorPageController = null;
            state.loading = false;
            updateActorPaginationControls();
        }
    }
}

function renderActorResults(personResult, query, searchId, searchOptions, { historyMode = 'push' } = {}) {
    if (!els.actorResults || !els.actorCreditList) return false;

    const person = personResult?.person;
    const credits = Array.isArray(personResult?.credits) ? personResult.credits.filter(credit => credit?.id && credit?.mediaType) : [];
    if (!person) return false;
    setAmbient(DEFAULT_AMBIENT);

    actorResultState = {
        person,
        query,
        searchId,
        searchOptions,
        pageSize: Number(personResult?.limit) || 36,
        offset: (Number.isFinite(Number(personResult?.offset)) ? Number(personResult.offset) : 0) + credits.length,
        totalResults: Number(personResult?.totalResults) || credits.length,
        hasMore: Boolean(personResult?.hasMore),
        counts: personResult?.counts || {
            tv: credits.filter(credit => credit.mediaType === 'tv').length,
            movie: credits.filter(credit => credit.mediaType === 'movie').length
        },
        mediaType: '',
        highlights: (Array.isArray(personResult?.highlights) ? personResult.highlights : []).filter(item => item?.id && item.mediaType),
        loadedCredits: credits,
        loading: false,
        retryRequest: null
    };

    hideActorCandidatePicker();
    setText(els.actorTitle, person.name || query);
    setPageTitle(person.name || query);
    setText(els.actorMeta, `已显示 ${credits.length} / ${actorResultState.totalResults} 部作品`);

    const profileUrl = toSafeImageUrl(person.profile);
    if (els.actorProfile && els.actorProfileWrapper && profileUrl) {
        els.actorProfile.src = profileUrl;
        els.actorProfile.alt = `${person.name || query} 头像`;
        els.actorProfileWrapper.classList.remove('hidden');
        els.actorProfile.onerror = () => {
            els.actorProfileWrapper.classList.add('hidden');
        };
    } else {
        if (els.actorProfile) els.actorProfile.onerror = null;
        els.actorProfileWrapper?.classList.add('hidden');
    }

    hideActorNotice();
    renderActorCreditList();
    updateActorFilterControls();
    updateActorPaginationControls();
    els.actorResults.classList.remove('hidden');
    setSearchStatus(`已找到演员“${person.name || query}”，已加载 ${credits.length} / ${actorResultState.totalResults} 部作品`);
    if (historyMode === 'push' && query) pushActorHistory(query, person.id);
    return true;
}

function createCandidateChoice({ title, original, image, type, detail, rating }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'candidate-card';

    const poster = document.createElement('span');
    poster.className = 'candidate-poster';
    poster.setAttribute('aria-hidden', 'true');
    const showInitial = () => { poster.textContent = Array.from(title)[0]; };
    if (image) {
        const img = document.createElement('img');
        img.alt = '';
        img.width = 88;
        img.height = 132;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.addEventListener('error', showInitial, { once: true });
        img.src = image;
        poster.append(img);
    } else {
        showInitial();
    }

    const copy = document.createElement('span');
    copy.className = 'candidate-body';
    const name = document.createElement('strong');
    name.textContent = title;
    copy.append(name);
    if (original && original !== title) {
        const originalName = document.createElement('span');
        originalName.textContent = original;
        copy.append(originalName);
    }
    if (rating > 0) {
        const score = document.createElement('span');
        score.textContent = `TMDB ${formatRating(rating)} / 10`;
        copy.append(score);
    }

    const facts = document.createElement('span');
    facts.className = 'candidate-facts';
    if (detail) {
        const secondary = document.createElement('span');
        secondary.textContent = detail;
        facts.append(secondary);
    }
    const primary = document.createElement('strong');
    primary.textContent = type;
    facts.append(primary);
    button.append(poster, copy, facts, createIcon('arrow', 'catalog-arrow'));
    return button;
}

function renderActorCandidatePicker(candidates, query, searchId, searchOptions) {
    if (!els.actorCandidatePicker || !els.actorCandidateList) return false;
    const ranked = [...candidates]
        .filter(candidate => candidate?.id)
        .sort((left, right) => Number(right.matchScore || 0) - Number(left.matchScore || 0) || Number(right.popularity || 0) - Number(left.popularity || 0))
        .slice(0, 6);
    setText(els.actorCandidatePickerTitle, ranked.length > 1 ? `与「${query}」相关的演员` : '你找的是这位演员吗？');
    els.actorCandidatePicker.classList.toggle('compact-list', ranked.length <= 3);
    const fragment = document.createDocumentFragment();
    ranked.forEach(candidate => {
        const department = candidate.knownForDepartment || '演员';
        const match = toFiniteNumber(candidate.matchScore);
        const button = createCandidateChoice({
            title: candidate.name || candidate.originalName || '未命名演员',
            original: candidate.originalName,
            image: toSafeImageUrl(candidate.profile),
            type: department === 'Acting' ? '演员' : department,
            detail: match !== null ? `匹配度 ${Math.round(match * 100)}%` : null
        });
        button.dataset.personId = String(candidate.id);
        button.addEventListener('click', () => {
            void loadActorCandidate(candidate, query, searchId, searchOptions);
        });
        fragment.appendChild(button);
    });
    els.actorCandidateList.replaceChildren(fragment);
    els.actorCandidatePicker.classList.toggle('hidden', ranked.length === 0);
    if (ranked.length) setPageTitle(`「${query}」的演员搜索结果`);
    return ranked.length > 0;
}

async function loadActorCandidate(candidate, query, searchId, searchOptions, { historyMode = 'push' } = {}) {
    if (!isActiveSearch(searchId) || !candidate?.id) return;
    const loadId = ++currentCandidateLoadId;
    const candidateOptions = createCandidateRequestOptions(searchOptions);
    searchRetryAction = null;
    els.error.classList.add('hidden');
    els.loading.classList.remove('hidden');
    setSearching(true);
    setSearchStatus(`正在加载演员“${candidate.name || query}”的作品`);
    try {
        const result = await TmdbAPI.searchPerson(query, {
            ...candidateOptions,
            personId: candidate.id,
            offset: 0,
            limit: 36
        });
        if (!isActiveSearch(searchId, loadId)) return;
        if (!renderActorResults(result, query, searchId, searchOptions, { historyMode })) {
            throw new Error('未找到该演员的可靠作品信息');
        }
        els.loading.classList.add('hidden');
        els.results.classList.add('hidden');
        els.error.classList.add('hidden');
        hideCandidatePicker();
        hideDataNotice();
        setSearching(false);
        scrollToVisible(els.actorResults);
        focusActorHeading();
    } catch (error) {
        if (error?.name !== 'AbortError' && isActiveSearch(searchId, loadId)) {
            showSearchError(error, query, searchId, () =>
                loadActorCandidate(candidate, query, searchId, searchOptions, { historyMode }));
        }
    } finally {
        if (isActiveSearch(searchId, loadId)) setSearching(false);
    }
}

// Browsers inside chat apps often refuse the clipboard API; the older command
// still works there, from a selected field.
async function copyText(text) {
    try {
        await globalThis.navigator.clipboard.writeText(text);
    } catch (error) {
        const focused = document.activeElement;
        const field = document.createElement('textarea');
        field.value = text;
        field.readOnly = true;
        field.className = 'sr-only';
        document.body.appendChild(field);
        field.select();
        field.setSelectionRange(0, text.length);
        const copied = document.execCommand('copy');
        field.remove();
        focused?.focus?.({ preventScroll: true });
        if (!copied) throw error;
    }
}

function searchActorByName(name, personId = null) {
    const query = typeof name === 'string' ? name.trim() : '';
    if (!query || !els.input) return;
    els.input.value = query;
    if (personId && /^[1-9]\d{0,11}$/.test(String(personId))) {
        const { searchId, searchOptions } = beginSearchSession(query);
        void loadActorCandidate({ id: personId, name: query }, query, searchId, searchOptions);
    } else {
        void handleSearch();
    }
}

function candidateTypeLabel(candidate) {
    if (candidate?.mediaType === 'tv' || candidate?.type === 'tv') return '剧集';
    if (candidate?.mediaType === 'movie' || candidate?.type === 'movie') return '电影';
    return '影视';
}

const DEFAULT_PAGE_TITLE = 'iPlay · 沉浸式观影指南';

// The tab, history and bookmarks name the title or person on screen.
function setPageTitle(subject = '') {
    const text = String(subject).trim().slice(0, 100);
    document.title = text ? `${text} · iPlay` : DEFAULT_PAGE_TITLE;
}

function renderCandidatePicker(candidates, query, onSelect) {
    if (!els.candidatePicker || !els.candidateList) return;
    setPageTitle(`「${query}」的搜索结果`);

    const ranked = rankTmdbCandidates(candidates).filter(candidate => candidate?.id).slice(0, 6);
    const name = ranked[0]?.title;
    const sameName = name && ranked.every(candidate => candidate.title === name);
    const heading = sameName ? `你找的是哪一部《${name}》？` : `与「${query}」相关的作品`;
    setText(els.candidatePickerTitle, ranked.length > 1 ? heading : '你找的是这部作品吗？');
    els.candidatePicker.classList.toggle('compact-list', ranked.length <= 3);
    const fragment = document.createDocumentFragment();
    ranked.forEach(candidate => {
        const season = getTmdbCandidateSeason(candidate);
        const year = candidate.seasonYear || candidate.year;
        const button = createCandidateChoice({
            title: candidate.title || candidate.originalTitle || '未命名条目',
            original: candidate.originalTitle,
            image: toSafeHttpUrl(candidate.poster)?.replace('/t/p/w500/', '/t/p/w185/'),
            type: season ? `${candidateTypeLabel(candidate)} · 第 ${season} 季` : candidateTypeLabel(candidate),
            detail: year ? `${year} 年` : '年份未知',
            rating: toFiniteNumber(candidate.tmdbRating)
        });
        button.addEventListener('click', () => onSelect(candidate));
        fragment.appendChild(button);
    });
    els.candidateList.replaceChildren(fragment);
    els.candidatePicker.classList.toggle('hidden', ranked.length === 0);
}

function matchesMedia(query) {
    return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

const stickyHeaderMedia = window.matchMedia('(min-width: 64rem)');

function updateHeaderHeight() {
    document.documentElement.style.setProperty('--header-height', `${els.header.offsetHeight}px`);
}

new window.ResizeObserver(updateHeaderHeight).observe(els.header);

// The desktop hero backdrop bleeds to the page edges. 100vw counts a classic
// scrollbar and overflows, so publish the document's client width instead.
function updateDocumentWidth() {
    document.documentElement.style.setProperty('--doc-w', `${document.documentElement.clientWidth}px`);
}

updateDocumentWidth();
new window.ResizeObserver(updateDocumentWidth).observe(document.body);

function scrollToVisible(element) {
    if (!element) return;
    requestAnimationFrame(() => {
        if (!element.getClientRects().length) return;
        const sticky = stickyHeaderMedia.matches && document.body.classList.contains('has-content');
        const inset = sticky ? els.header.getBoundingClientRect().bottom : 0;
        const { top } = element.getBoundingClientRect();
        if (top < inset || top > window.innerHeight * 0.85) {
            if (sticky) updateHeaderHeight();
            element.scrollIntoView({
                behavior: matchesMedia('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth',
                block: 'start'
            });
        }
    });
}

function pickBestDoubanMatch(results, query, year, originalTitle = '') {
    const sameYear = year ? results.filter(item => String(item?.year || '') === String(year)) : results;
    return findExactMatch(sameYear, [query, originalTitle], item => [item?.title, item?.original_title]);
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ICON_PATHS = Object.freeze({
    arrow: 'M4 12h15m-6-6 6 6-6 6',
    cloud: 'M7 18a4 4 0 1 1 .6-7.95A5.5 5.5 0 0 1 18 12.5h.5a3.5 3.5 0 1 1 0 7H7Z',
    comments: 'M5 5h14v10H9l-4 3v-3H5V5Z',
    external: 'M14 4h6v6m0-6-8 8M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4',
    globe: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 0c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5S9.4 5.9 12 3.5ZM3.5 12h17',
    link: 'M10 13a5 5 0 0 0 7.07 0l2-2a5 5 0 0 0-7.07-7.07l-1.15 1.15m3.15 5.93a5 5 0 0 0-7.07 0l-2 2a5 5 0 0 0 7.07 7.07l1.15-1.15',
    minus: 'M5 12h14',
    plus: 'M12 5v14M5 12h14',
    unavailable: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM5 5l14 14',
    star: 'm12 3 2.78 5.64 6.22.9-4.5 4.39 1.06 6.2L12 17.2l-5.56 2.93 1.06-6.2L3 9.54l6.22-.9L12 3Z'
});
const POSTER_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='600' viewBox='0 0 400 600'%3E%3Crect width='400' height='600' fill='%23141417'/%3E%3Ctext x='50%25' y='50%25' fill='%23333333' font-family='monospace' font-size='28' text-anchor='middle' dominant-baseline='middle'%3ENO POSTER%3C/text%3E%3C/svg%3E";
// Match .page-width and the actor grid’s rem breakpoints and gaps. Each card
// adds a fixed 1px border on each side of its image.
const ACTOR_POSTER_SIZES = [
    '(min-width: 80rem) calc(70.25rem / 6 - 2px)',
    '(min-width: 64rem) calc((min(74rem, 100vw - 4rem) - 3rem) / 5 - 2px)',
    '(min-width: 48rem) calc((100vw - 6.25rem) / 4 - 2px)',
    '(min-width: 40rem) calc((100vw - 5.5rem) / 3 - 2px)',
    '(min-width: 22.5rem) calc((100vw - 3.25rem) / 2 - 2px)',
    'calc((100vw - 2.75rem) / 2 - 2px)'
].join(', ');

let posterLoadToken = 0;
let activePosterContext = null;
const TMDB_POSTER_SIZE = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+\//;

function createIcon(name, className = '') {
    const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.8');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    if (className) icon.setAttribute('class', className);

    const path = document.createElementNS(SVG_NAMESPACE, 'path');
    path.setAttribute('d', ICON_PATHS[name] || ICON_PATHS.link);
    icon.appendChild(path);
    return icon;
}

function getTmdbPosterSourceSet(posterUrl, widths = [300, 500]) {
    if (typeof posterUrl !== 'string') return '';
    // A safe standalone URL can still contain srcset separators. Keep those
    // sources on src alone instead of introducing additional image candidates.
    const match = posterUrl.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w500(\/[^?,\s#]+)(?:\?[^,\s#]*)?$/);
    if (!match) return '';
    return widths.map(width => `${width === 500 ? posterUrl : `${match[1]}w${width}${match[2]}`} ${width}w`).join(', ');
}

function pickPosterFallback(posterResult, failedSource) {
    const candidates = [
        posterResult?.poster
    ];
    return candidates
        .map(value => toSafeImageUrl(value))
        .find(value => value && value !== failedSource) || null;
}

function selectedPosterOptions(candidate, viewModel, searchOptions) {
    return {
        ...searchOptions,
        mediaId: viewModel.detail?.id || candidate?.id,
        mediaType: viewModel.detail?.mediaType || candidate?.mediaType,
        imdbId: viewModel.detail?.imdbId || candidate?.imdbId
    };
}

function matchSelectedPosterResult(result, identity) {
    if (!result || !identity.mediaId
        || Number(result.tmdbId) !== Number(identity.mediaId)
        || result.mediaType !== identity.mediaType) return null;
    return result;
}

function isActivePoster(context) {
    return context && context.token === posterLoadToken && isActiveSearch(context.searchId, context.loadId);
}

function handlePosterLoadError() {
    if (!els.cover) return;
    const failedSource = els.cover.getAttribute('src');
    const token = Number(els.cover.dataset.posterToken);
    const context = activePosterContext;

    els.cover.setAttribute('aria-busy', 'false');
    if (failedSource === POSTER_PLACEHOLDER) return;
    if (!isActivePoster(context) || context.token !== token || context.source !== failedSource) return;
    // A repaint can cause browsers to emit another error for the same broken
    // primary image while its replacement request is still in flight.
    syncHeroArtwork(false);
    if (context.viewModel?.posterFallbackPending) return;
    context.viewModel?.failedPosterUrls.add(failedSource);

    if (context.fallbackAttempted || !context.searchOptions || !context.viewModel) {
        if (context.viewModel) {
            context.viewModel.posterUrl = null;
            context.viewModel.posterSource = 'none';
            context.viewModel.posterFallbackPending = false;
        }
        loadPoster(null, context.title, { ...context, fallbackAttempted: true });
        setEnrichmentStatus(els.posterStatus, '暂无可用海报');
        return;
    }

    context.fallbackAttempted = true;
    setEnrichmentStatus(els.posterStatus, '海报加载失败，正在查找备用海报…', true);
    const { viewModel, searchId, loadId, searchOptions } = context;
    viewModel.posterFallbackPending = true;

    const identity = selectedPosterOptions(context.candidate, viewModel, searchOptions);
    void PosterAPI.getPoster(context.enrichmentQuery || context.title, context.year, identity, { refresh: true })
        .then(result => {
            if (!isActiveSearch(searchId, loadId) || posterLoadToken !== token) return;
            viewModel.posterFallbackPending = false;
            const posterResult = matchSelectedPosterResult(result, identity);
            const fallbackPoster = pickPosterFallback(posterResult, failedSource);
            if (fallbackPoster) {
                viewModel.posterUrl = fallbackPoster;
                viewModel.posterSource = 'fallback';
                loadPoster(fallbackPoster, viewModel.title, { ...context, fallbackAttempted: true });
                setEnrichmentStatus(els.posterStatus, '已找到备用海报');
                return;
            }

            viewModel.posterUrl = null;
            viewModel.posterSource = 'none';
            loadPoster(null, viewModel.title, { ...context, fallbackAttempted: true });
            setEnrichmentStatus(els.posterStatus, '暂无可用海报');
        })
        .catch(error => {
            if (error?.name === 'AbortError') return;
            if (!isActiveSearch(searchId, loadId) || posterLoadToken !== token) return;
            viewModel.posterFallbackPending = false;
            viewModel.posterUrl = null;
            viewModel.posterSource = 'none';
            loadPoster(null, viewModel.title, { ...context, fallbackAttempted: true });
            setEnrichmentStatus(els.posterStatus, '备用海报暂时不可用');
            console.debug('Broken poster fallback skipped:', error);
        });
}

let ambientPosterToken = 0;
let lastAmbientSample = null;

// The hue last set, kept here: reading it back with getComputedStyle forced
// a style recalculation of the whole page.
let ambientHue = DEFAULT_AMBIENT.hue;

function setAmbient({ hue, chroma }) {
    const root = document.documentElement;
    // Turn the short way round the hue circle so a crossfade from amber to
    // violet does not pass through green.
    const turn = ((hue - ambientHue) % 360 + 540) % 360 - 180;
    ambientHue = Math.round((ambientHue + turn) * 10) / 10;
    root.style.setProperty('--ambient-h', String(ambientHue));
    root.style.setProperty('--ambient-c', String(chroma));
}

function samplePosterAmbient(thumbnailUrl) {
    return new Promise(resolve => {
        const sample = document.createElement('img');
        sample.crossOrigin = 'anonymous';
        sample.decoding = 'async';
        sample.referrerPolicy = 'no-referrer';
        sample.addEventListener('load', () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 24;
                canvas.height = 36;
                const context = canvas.getContext('2d', { willReadFrequently: true });
                context.drawImage(sample, 0, 0, canvas.width, canvas.height);
                resolve(pickAmbientColor(context.getImageData(0, 0, canvas.width, canvas.height).data));
            } catch {
                resolve(null);
            }
        }, { once: true });
        sample.addEventListener('error', () => resolve(null), { once: true });
        sample.src = thumbnailUrl;
    });
}

function updateAmbientFromPoster(context) {
    if (!isActivePoster(context) || context.token === ambientPosterToken) return;
    ambientPosterToken = context.token;
    const { ambientThumbnail } = context;
    if (!ambientThumbnail) {
        setAmbient(DEFAULT_AMBIENT);
        return;
    }
    // Reopening the same work can reuse both the foreground image and its tint.
    if (lastAmbientSample?.url !== ambientThumbnail) {
        lastAmbientSample = { url: ambientThumbnail, color: samplePosterAmbient(ambientThumbnail) };
    }
    const sample = lastAmbientSample;
    void sample.color.then(color => {
        if (!color && lastAmbientSample === sample) lastAmbientSample = null;
        if (isActivePoster(context)) setAmbient(color ?? DEFAULT_AMBIENT);
    });
}

if (els.cover) {
    els.cover.addEventListener('error', handlePosterLoadError);
    els.cover.addEventListener('load', () => {
        els.cover.setAttribute('aria-busy', 'false');
        syncHeroArtwork(true);
        updateAmbientFromPoster(activePosterContext);
    });
}

function loadPoster(posterUrl, title = '', context = {}) {
    if (!els.cover) return;
    const safePosterUrl = toSafeImageUrl(posterUrl);
    const nextSource = safePosterUrl || POSTER_PLACEHOLDER;
    const previous = activePosterContext;
    const loadKey = context.loadKey || '';
    const fallbackAttempted = context.fallbackAttempted ?? (
        previous?.loadKey === loadKey && previous.source === nextSource
            ? previous.fallbackAttempted
            : false
    );
    // Repainting canonical metadata must not cancel a pending fallback for the
    // same image in the same selected-media session.
    const token = previous?.loadKey === loadKey && previous.source === nextSource
        ? previous.token
        : ++posterLoadToken;
    // Only TMDB has a small CORS-readable variant of the foreground image.
    const ambientThumbnail = TMDB_POSTER_SIZE.test(safePosterUrl)
        ? safePosterUrl.replace(TMDB_POSTER_SIZE, '$1w92/')
        : null;
    activePosterContext = {
        ...context,
        title,
        source: nextSource,
        posterUrl: safePosterUrl,
        ambientThumbnail,
        fallbackAttempted,
        token
    };

    els.cover.dataset.posterToken = String(token);
    els.cover.alt = title ? `${title} 海报` : '影视海报';
    const sourceSet = getTmdbPosterSourceSet(safePosterUrl);
    const sizes = safePosterUrl ? '(min-width: 64rem) 14rem, (min-width: 40rem) 12rem, min(24vw, 7.5rem)' : '';
    if (els.cover.getAttribute('srcset') !== sourceSet) els.cover.setAttribute('srcset', sourceSet);
    if (els.cover.getAttribute('sizes') !== sizes) els.cover.setAttribute('sizes', sizes);
    els.cover.setAttribute('aria-busy', String(Boolean(safePosterUrl)));
    if (!ambientThumbnail) updateAmbientFromPoster(activePosterContext);
    if (els.cover.getAttribute('src') === nextSource) {
        if (els.cover.complete) {
            els.cover.setAttribute('aria-busy', 'false');
            if (els.cover.naturalWidth > 0) updateAmbientFromPoster(activePosterContext);
            else handlePosterLoadError();
        }
        syncHeroArtwork(els.cover.complete);
        return;
    }
    els.cover.setAttribute('src', nextSource);
    syncHeroArtwork(false);
}

function setText(el, value) {
    if (!el) return;
    el.textContent = value;
}

function clearNode(node) {
    if (!node) return;
    node.textContent = '';
}

function renderPrimaryRating(value, sourceLabel) {
    const rating = formatRating(value, '');
    setText(els.primaryRating, rating || '暂无评分');
    els.primaryRatingMax.hidden = !rating;
    els.primaryRating.classList.toggle('unrated', !rating);
    setText(els.primaryRatingLabel, sourceLabel);
}

function renderBackupDoubanRating(value) {
    if (!els.doubanBackupBox || !els.doubanBackupRating) return;
    const numericValue = toFiniteNumber(value);
    if (numericValue !== null && numericValue > 0) {
        els.doubanBackupRating.textContent = formatRating(numericValue);
        els.doubanBackupBox.classList.remove('hidden');
    } else {
        els.doubanBackupBox.classList.add('hidden');
    }
}

function formatValue(value, fallback = '—') {
    if (value === null || value === undefined || value === '') return fallback;
    if (Array.isArray(value)) {
        return value.length > 0 ? value.join(' / ') : fallback;
    }
    return String(value);
}

function buildTmdbViewModel(candidate, tmdbDetail, wikiResult, posterResult) {
    const detail = tmdbDetail && typeof tmdbDetail === 'object' ? tmdbDetail : null;
    const source = detail || candidate || {};
    return {
        detail,
        candidate: candidate || {},
        title: source.title || candidate?.title || '—',
        // The TMDB id reads like a score next to the TMDB rating; keep it out.
        subtitle: [source.year || candidate?.year || '年份未知', (source.mediaType || source.type) === 'movie' ? '电影' : (source.mediaType || source.type) === 'tv' ? '剧集' : '影视'].join(' · '),
        summary: source.summary || (wikiResult && wikiResult.extract) || candidate?.summary || '',
        genres: normalizeGenres(source.genres),
        rating: source.tmdbRating ?? candidate?.tmdbRating ?? 0,
        votes: source.tmdbVotes ?? candidate?.tmdbVotes ?? candidate?.votes ?? 0,
        originalLanguage: source.originalLanguage || candidate?.originalLanguage || null,
        posterUrl: pickSafeImageUrl(
            source.poster,
            candidate?.poster,
            posterResult && !posterResult.tmdb ? posterResult.poster : null
        ),
        posterSource: detail ? 'detail' : 'candidate',
        failedPosterUrls: new Set(),
        posterFallbackPending: false,
        overviewSource: wikiResult && wikiResult.extract ? 'ZH.WIKIPEDIA' : source.summary ? 'TMDB' : 'NO DATA'
    };
}

const TMDB_STATUS_LABELS = {
    'Returning Series': '连载中',
    Ended: '已完结',
    Canceled: '已取消',
    'In Production': '制作中',
    'Post Production': '后期制作',
    Planned: '已立项',
    Pilot: '试播',
    Released: '已上映',
    Rumored: '传闻'
};

function createProfileGroup(title, content, className) {
    const group = document.createElement('section');
    group.className = `profile-group ${className}`;
    const heading = document.createElement('h4');
    heading.className = 'profile-label';
    heading.textContent = title;
    group.append(heading, content);
    return group;
}

// Cast members are cards with a portrait (or their initial) and the role they
// play; each opens that actor's works.
function createCastGrid(castDetails) {
    const people = new Map();
    for (const item of castDetails) {
        const name = typeof item === 'string' ? item : item?.name;
        if (typeof name !== 'string' || !name.trim()) continue;
        const id = typeof item === 'object' && /^[1-9]\d{0,11}$/.test(String(item?.id)) ? item.id : null;
        const key = id ? `id:${id}` : `name:${name.trim()}`;
        if (people.has(key)) continue;
        people.set(key, {
            name: name.trim(),
            id,
            character: typeof item?.character === 'string' ? item.character.trim() : '',
            profile: typeof item === 'object' ? toSafeHttpUrl(item.profile) : null
        });
    }

    const list = document.createElement('ul');
    list.className = 'cast-grid';
    people.forEach(({ name, id, character, profile }) => {
        const entry = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cast-card';
        button.dataset.actorName = name;
        if (id) button.dataset.personId = String(id);
        button.setAttribute('aria-label', character ? `搜索演员 ${name}（饰 ${character}）` : `搜索演员 ${name}`);
        button.addEventListener('click', () => searchActorByName(name, id));

        const avatar = document.createElement('span');
        avatar.className = 'cast-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = Array.from(name)[0] || '?';
        if (profile) {
            const img = document.createElement('img');
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            img.referrerPolicy = 'no-referrer';
            img.addEventListener('load', () => avatar.classList.add('has-photo'), { once: true });
            img.addEventListener('error', () => img.remove(), { once: true });
            img.src = profile;
            avatar.appendChild(img);
        }

        const text = document.createElement('span');
        text.className = 'cast-text';
        const nameEl = document.createElement('span');
        nameEl.className = 'cast-name';
        nameEl.textContent = name;
        text.appendChild(nameEl);
        if (character) {
            const role = document.createElement('span');
            role.className = 'cast-role';
            role.textContent = `饰 ${character}`;
            text.appendChild(role);
        }

        button.append(avatar, text);
        entry.appendChild(button);
        list.appendChild(entry);
    });
    return people.size > 0 ? list : null;
}

function createFactList(facts) {
    const list = document.createElement('dl');
    list.className = 'fact-grid';
    // Long values span two columns, or the whole row.
    for (const { label, value, span = 1, href = null } of facts) {
        const item = document.createElement('div');
        item.className = span === 'full' ? 'fact fact-full' : span === 2 ? 'fact fact-wide' : 'fact';
        const term = document.createElement('dt');
        term.textContent = label;
        const detail = document.createElement('dd');
        if (href) {
            const link = document.createElement('a');
            link.href = href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = formatValue(value);
            detail.appendChild(link);
        } else {
            detail.textContent = formatValue(value);
        }
        item.append(term, detail);
        list.appendChild(item);
    }
    return list;
}

function renderGenres(genres) {
    setText(els.tags, genres.join(' · '));
}

function describeDuration(detail, requestedSeason) {
    if (!detail) return '';
    if (detail.mediaType !== 'tv') return detail.runtime > 0 ? `${detail.runtime} 分钟` : '';
    const parts = [];
    if (requestedSeason) {
        const season = detail.seasons?.find(item => item.seasonNumber === requestedSeason);
        parts.push(`第 ${requestedSeason} 季`);
        if (season?.episodeCount > 0) parts.push(`${season.episodeCount} 集`);
    } else {
        if (detail.totalSeasons > 1) parts.push(`${detail.totalSeasons} 季`);
        if (detail.totalEpisodes > 0) parts.push(`${detail.status === 'Ended' ? '全' : '共'} ${detail.totalEpisodes} 集`);
    }
    if (detail.runtime > 0) parts.push(`每集 ${detail.runtime} 分钟`);
    return parts.join(' · ');
}

function renderTmdbProfile(viewModel) {
    if (!els.profilePanel || !els.profileFields) return;

    const vm = viewModel && typeof viewModel === 'object' ? viewModel : null;
    clearNode(els.profileFields);

    if (!vm) {
        els.profilePanel.classList.add('hidden');
        return;
    }

    const detail = vm.detail || {};
    const candidate = vm.candidate || {};
    const cast = Array.isArray(detail.cast) ? detail.cast : [];
    const castDetails = Array.isArray(detail.castDetails) && detail.castDetails.length > 0 ? detail.castDetails : cast;
    const directors = Array.isArray(detail.director) ? detail.director : [];
    const writers = Array.isArray(detail.writer) ? detail.writer : [];
    const seasonTotals = detail.mediaType === 'tv' ? formatSeasonTotals(detail.totalSeasons, detail.totalEpisodes) : '';
    const seasonEpisodes = detail.mediaType === 'tv' ? formatSeasonEpisodeCounts(detail.seasons) : '';

    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
    const releaseProgress = formatReleaseProgress(detail, today);
    const originalTitle = detail.originalTitle || candidate.originalTitle;
    const imdbId = typeof detail.imdbId === 'string' && /^tt\d{1,10}$/.test(detail.imdbId) ? detail.imdbId : null;
    const facts = [
        directors.length > 0 ? { label: '导演', value: directors, span: directors.length > 2 ? 2 : 1 } : null,
        writers.length > 0 ? { label: '编剧', value: writers, span: writers.length > 2 ? 2 : 1 } : null,
        originalTitle && originalTitle !== vm.title ? { label: '原名', value: originalTitle, span: 2 } : null,
        releaseProgress ? { label: detail.mediaType === 'tv' ? '更新进度' : '上映日期', value: releaseProgress, span: 2 } : null,
        seasonTotals ? { label: '季 / 集', value: seasonTotals } : null,
        detail.runtime ? { label: detail.mediaType === 'tv' ? '单集片长' : '片长', value: `${detail.runtime} 分钟` } : null,
        detail.status ? { label: '状态', value: TMDB_STATUS_LABELS[detail.status] || detail.status } : null,
        detail.originalLanguage ? { label: '语言', value: describeLanguage(detail.originalLanguage) } : null,
        { label: '评分人数', value: formatCount(vm.votes || 0) },
        Number.isFinite(detail.popularity) ? { label: '热度', value: detail.popularity.toFixed(1) } : null,
        imdbId ? { label: 'IMDb', value: imdbId, href: `https://www.imdb.com/title/${imdbId}/` } : null,
        seasonEpisodes ? { label: '各季集数', value: seasonEpisodes, span: 2 } : null,
        detail.productionCountries?.length ? { label: '制作地区', value: detail.productionCountries, span: 2 } : null,
        detail.productionCompanies?.length ? { label: '制作公司', value: detail.productionCompanies, span: 'full' } : null
    ].filter(Boolean);

    const castGrid = cast.length > 0 ? createCastGrid(castDetails) : null;
    if (castGrid) els.profileFields.appendChild(createProfileGroup('主演', castGrid, 'profile-cast'));
    els.profileFields.appendChild(createProfileGroup('幕后与资料', createFactList(facts), 'profile-facts'));

    setText(els.tmdbOverview, (detail.summary || candidate.summary || '').trim() || '暂无 TMDB 概述');
    els.profilePanel.classList.remove('hidden');
    renderPrimaryRating(vm.rating, 'TMDB');
}

function setSynopsisExpanded(expanded) {
    els.wikiSummary.classList.toggle('summary-short', !expanded);
    els.summaryToggle.textContent = expanded ? '收起简介' : '展开完整简介';
    els.summaryToggle.setAttribute('aria-expanded', String(expanded));
}

// Measuring the rendered lines also handles short text with paragraph breaks.
// Keep the same button (and keyboard focus) when a better synopsis arrives.
function measureSynopsis() {
    const { wikiSummary, summaryToggle } = els;
    if (!wikiSummary.clientHeight) return;
    const style = window.getComputedStyle(wikiSummary);
    const limit = Number.parseFloat(style.lineHeight) * Number(style.getPropertyValue('--summary-lines'));
    const isLong = wikiSummary.scrollHeight > limit + 1;
    summaryToggle.hidden = !isLong && document.activeElement !== summaryToggle;
}

new window.ResizeObserver(measureSynopsis).observe(els.wikiSummary);
document.fonts?.addEventListener('loadingdone', measureSynopsis);
els.summaryToggle.addEventListener('blur', measureSynopsis);
els.summaryToggle.addEventListener('click', () => {
    setSynopsisExpanded(els.wikiSummary.classList.contains('summary-short'));
    if (els.wikiSummary.classList.contains('summary-short')) {
        els.summaryToggle.scrollIntoView({ block: 'nearest' });
    }
});

function renderSynopsis(sourceLabel, text, reset = false) {
    const isWiki = sourceLabel === 'ZH.WIKIPEDIA';
    const overview = document.getElementById('tmdbOverviewPanel');
    if (reset) {
        overview.open = false;
        setSynopsisExpanded(false);
        els.summaryToggle.hidden = true;
    }
    overview.classList.toggle('hidden', !isWiki);
    setText(els.synopsisSource, isWiki ? '中文维基百科' : sourceLabel === 'NO DATA' ? '' : sourceLabel);
    setText(els.wikiSummary, text?.trim() || '暂无剧情简介');
    // A new text can have a different scrollHeight without resizing its clamped box.
    requestAnimationFrame(measureSynopsis);
}

function setEnrichmentStatus(element, message, isPending = false) {
    if (!element) return;
    element.textContent = message;
    element.setAttribute('aria-busy', String(isPending));
    element.classList.toggle('animate-pulse', isPending);
}

function setResourceStatus(message, isPending = false, visible = false) {
    setEnrichmentStatus(els.resourceStatus, message, isPending);
    els.resourceStatus?.classList.toggle('sr-only', !visible);
}

function hideResourceNotice() {
    if (!els.resourceNotice) return;
    clearNode(els.resourceNotice);
    els.resourceNotice.classList.add('hidden');
}

function renderResourceNotice(resourceResult, totalSources, onRetry, { refreshFailed = false } = {}) {
    if (!els.resourceNotice) return;
    clearNode(els.resourceNotice);

    const meta = resourceResult?.resourceMeta || {};
    const providers = meta.providers || {};
    const providerLabels = { by669: 'By669', wpzys: 'WPZY', zuidouyin: '醉都音', quarkChannel: 'Telegram 频道' };
    const failedChannels = Array.isArray(meta.failedChannels) ? meta.failedChannels.length : 0;
    const failedProviders = Object.entries(providers)
        .filter(([, status]) => status === 'failed')
        .map(([provider]) => providerLabels[provider] || provider);
    const failedPages = Number(meta.failedPages) || 0;
    const restrictedPages = Number(meta.restrictedPages) || 0;
    const loginRequiredPages = Number(meta.loginRequiredPages) || 0;
    const loginRequired = meta.providerIssues?.wpzys === 'login_required' || loginRequiredPages > 0;
    const unavailablePages = Math.max(0, failedPages - restrictedPages - loginRequiredPages);
    const attemptedPages = Number(meta.attemptedPages);
    const unattemptedSources = Number.isFinite(attemptedPages) ? Math.max(0, totalSources - attemptedPages) : 0;
    const notes = [];
    if (failedChannels) notes.push(`${failedChannels} 个 Telegram 频道暂未完成扫描。`);
    if (loginRequired) notes.push('WPZY 登录态不可用，需要维护者更新登录；其他可用结果已保留。');
    const unavailableProviders = failedProviders.filter(provider => !loginRequired || provider !== 'WPZY');
    if (unavailableProviders.length) notes.push(`${unavailableProviders.join('、')}暂时没有响应，已保留其他可用结果。`);
    if (restrictedPages > 0) notes.push(`有 ${restrictedPages} 个 WPZY 帖子需回复或 VIP 才能查看链接，已保留原帖入口。`);
    if (unavailablePages > 0) notes.push(`有 ${unavailablePages} 个资源页面暂时无法打开。`);
    if (unattemptedSources > 0) notes.push(`另有 ${unattemptedSources} 个帖子未扫描，可直接打开原帖查看。`);
    const detail = refreshFailed ? '已保留上次找到的资源，可再次扫描。'
        : notes.join(' ') || '部分资源尚未完成提取，已保留当前可用结果。';
    const canRetry = refreshFailed || failedChannels > 0 || failedProviders.length > 0 || unavailablePages > 0 || loginRequiredPages > 0
        || (Number(meta.attemptedPages) || 0) < (Number(meta.selectedPages) || 0) || notes.length === 0;

    // With links in hand, an incomplete scan is a footnote, not a warning.
    const hasLinks = Array.isArray(resourceResult?.quarkUrls) && resourceResult.quarkUrls.length > 0;
    const quiet = hasLinks && !refreshFailed && failedProviders.length === 0;
    els.resourceNotice.className = quiet ? 'res-notice' : 'res-notice res-attention';

    const row = document.createElement('div');
    row.className = 'res-notice-row';

    const copy = document.createElement('details');
    copy.open = !hasLinks || refreshFailed;
    const heading = document.createElement('summary');
    heading.textContent = refreshFailed ? '资源刷新失败' : hasLinks && !canRetry
        ? '资源扫描部分完成，已保留结果' : '资源扫描部分完成';
    for (const label of ['查看原因', '收起']) {
        const hint = document.createElement('span');
        hint.textContent = label;
        heading.appendChild(hint);
    }
    const description = document.createElement('p');
    description.textContent = detail;
    copy.append(heading, description);
    row.appendChild(copy);

    if (canRetry && typeof onRetry === 'function') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'res-retry';
        button.textContent = '重试补全资源';
        button.addEventListener('click', async () => {
            keepFocusInResources(button);
            button.disabled = true;
            try {
                await onRetry();
            } catch (error) {
                if (error?.name !== 'AbortError') showToast('资源重试失败，请稍后再试');
            } finally {
                button.disabled = false;
            }
        });
        row.appendChild(button);
    }

    els.resourceNotice.appendChild(row);
}

function safeHostname(url) {
    const safeUrl = toSafeHttpUrl(url);
    if (!safeUrl) return '—';
    try {
        return new URL(safeUrl).hostname.replace(/^www\./, '');
    } catch {
        return '—';
    }
}

function toSafeHttpUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;

    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
        return null;
    }
}

function toSafeImageUrl(rawUrl) {
    const httpUrl = toSafeHttpUrl(rawUrl);
    if (httpUrl) return httpUrl;
    if (typeof rawUrl !== 'string' || rawUrl.length > 1_000_000) return null;
    return /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(rawUrl)
        ? rawUrl
        : null;
}

function pickSafeImageUrl(...values) {
    for (const value of values) {
        const safeUrl = toSafeImageUrl(value);
        if (safeUrl) return safeUrl;
    }
    return null;
}

// Share links already opened in this browser, so a returning visitor can tell
// which ones were tried.
const RESOURCE_FILTER_KEY = 'iplay_resource_filter';
const resourceHistory = createResourceHistory(() => window.localStorage);
let openedLinks = resourceHistory.syncOpens().marks;
let starredLinks = resourceHistory.syncStars();
let invalidLinks = resourceHistory.syncInvalid();
// A share marked invalid with one passcode may still work with another, so
// the mark names the share and the passcode, not the post that listed them:
// a later scan or another column showing the same pair keeps the mark.
function resourceValidityKey(item) {
    const id = quarkShareId(item.url);
    return id ? JSON.stringify([id, formatQuarkCopyText(item)]) : item.url;
}

function invalidResourceKey(item) {
    const key = resourceValidityKey(item);
    const id = quarkShareId(item.url);
    if (invalidLinks.has(key)) return key;
    // Marks saved before 1.0.93 named the listing post as well.
    const previousKey = id && JSON.stringify([id, item.sourceUrl || item.source || '', Boolean(item.password)]);
    if (previousKey && invalidLinks.has(previousKey)) return previousKey;
    return invalidLinks.has(id) ? id : null;
}

function withResourceStorageLock(key, update) {
    const locks = window.navigator.locks;
    return locks ? locks.request(key, update).catch(update) : update();
}

function syncResourceOpens(options) {
    return withResourceStorageLock(OPENED_LINKS_KEY, () => {
        const { marks, cleared } = resourceHistory.syncOpens({ ...options, persist: true });
        openedLinks = marks;
        return cleared;
    });
}

function syncResourceStars(url) {
    return withResourceStorageLock(STARRED_LINKS_KEY, () => {
        starredLinks = resourceHistory.syncStars(url);
    });
}

function syncInvalidLinks(key) {
    return withResourceStorageLock(INVALID_LINKS_KEY, () => {
        invalidLinks = resourceHistory.syncInvalid(key);
    });
}

void syncResourceOpens();

// "unopened" hides links already opened, so a second visit shows what is left
// to try. The choice is a per-browser convenience.
let resourceFilter = 'all';
try {
    if (window.localStorage.getItem(RESOURCE_FILTER_KEY) === 'unopened') resourceFilter = 'unopened';
} catch {
    // Default to every link.
}

// Most links a 已核验可用 view checks beyond the ones it shows, per render.
const AVAILABLE_FILTER_CHECK_LIMIT = 24;
const RESOURCE_LIST_IDS = ['quarkUrlList', 'resourceList', 'zuidouyinResourceList', 'quarkChannelResourceList', 'wpzysResourceList', 'aggregateList'];
const ORIGINAL_POST_LISTS = ['resourceList', 'zuidouyinResourceList'];
// The arguments each list was last rendered with, so the filter can redraw it.
const linkListRenders = new WeakMap();
const quarkChecksBySignal = new WeakMap();
const QUARK_CHECK_TTL_MS = 300000;
const QUARK_CHECK_RETRY_MS = 3000;
const QUARK_CHECK_LANES = 3;
const QUARK_UNAVAILABLE_LABELS = new Map([
    ['missing_files', '分享文件不存在'],
    ['missing', '分享不存在'],
    ['deleted', '分享已删除'],
    ['blocked', '分享已受限'],
    ['restricted', '分享者账号受限'],
    ['invalid', '分享已失效'],
    ['cancelled', '分享已取消'],
    ['expired', '分享已过期']
]);

// One standard for every Quark link on the page: reachable or not, whether a
// listed passcode works, and whether the share holds anything.
function describeQuarkCheck(result, id) {
    const reason = Object.hasOwn(result?.unavailable || {}, id) ? result.unavailable[id] : undefined;
    if (QUARK_UNAVAILABLE_LABELS.has(reason)) return { status: reason, label: QUARK_UNAVAILABLE_LABELS.get(reason), tone: 'unavailable' };
    if (Array.isArray(result?.passcodeMismatch) && result.passcodeMismatch.includes(id)) {
        return { status: 'passcode_mismatch', label: '提取码不符', tone: 'unavailable' };
    }
    if (Array.isArray(result?.passcodeRequired) && result.passcodeRequired.includes(id)) {
        return { status: 'passcode_required', label: '需要提取码', tone: 'status' };
    }
    if (Array.isArray(result?.available) && result.available.includes(id)) {
        return describeQuarkContent(Array.isArray(result.passcodeVerified) && result.passcodeVerified.includes(id), result.content?.[id]);
    }
    return { status: 'unknown', label: '未能确认', tone: 'status' };
}

function describeQuarkContent(passcodeVerified, content) {
    const base = passcodeVerified ? '提取码可用' : '分享可访问';
    const items = Number(content?.items);
    if (!content || !Number.isInteger(items)) return { status: 'available', label: base, tone: 'available' };
    if (items === 0) return { status: 'empty', label: `${base} · 无内容`, tone: 'warn' };
    const names = Array.isArray(content.names) ? content.names.filter(name => typeof name === 'string').slice(0, 4) : [];
    return { status: 'available', label: `${base} · ${items} 项内容`, tone: 'available', detail: names.join(' / ') };
}

function paintQuarkBadge(badge, outcome) {
    for (const tone of ['available', 'unavailable', 'warn']) badge.classList.toggle(`link-tag-${tone}`, outcome.tone === tone);
    badge.textContent = outcome.label;
    if (outcome.detail) badge.title = `分享内容：${outcome.detail}`;
    else badge.removeAttribute('title');
    // The folder names say more than the count, and a title is out of reach
    // on touch screens and for screen readers: show them in the row.
    const row = badge.closest('.link-item');
    const contents = row?.querySelector('.link-contents');
    if (contents) {
        // Only suppress an exact match. Even a one-character difference
        // between a post title and the name in the share can matter.
        const detail = outcome.detail === row.querySelector('.link-title')?.textContent ? '' : outcome.detail;
        contents.textContent = detail ? `内容：${detail}` : '';
        contents.hidden = !detail;
    }
}

function quarkCheckKey({ id, password }) {
    return JSON.stringify([id, password || '']);
}

// Lists rendered in the same task share their check requests: the rows are
// collected until the task ends and batched together.
const pendingQuarkRows = new Map();
function checkQuarkRows(rows, signal, allowNewChecks = true) {
    if (!rows.length || !signal || signal.aborted) return;
    // A re-rendered row shows a known outcome at once: its content line sets
    // the row height, and painting it a microtask later moves the page under
    // a focus or scroll the render has just made.
    const known = quarkChecksBySignal.get(signal)?.checks;
    for (const row of rows) {
        const outcome = known?.get(quarkCheckKey(row))?.outcome;
        if (outcome) paintQuarkBadge(row.badge, outcome);
    }
    const key = signal;
    let pending = pendingQuarkRows.get(key);
    if (!pending) {
        pending = { fresh: [], rerendered: [] };
        pendingQuarkRows.set(key, pending);
        globalThis.queueMicrotask(() => {
            pendingQuarkRows.delete(key);
            // Rows from a full render may start new checks; rows from a
            // re-render only start checks they have never had.
            runQuarkChecks(pending.fresh, signal, true);
            runQuarkChecks(pending.rerendered, signal, false);
        });
    }
    (allowNewChecks ? pending.fresh : pending.rerendered).push(...rows);
}

function runQuarkChecks(rows, signal, allowNewChecks) {
    if (!rows.length || !signal || signal.aborted) return;
    let verification = quarkChecksBySignal.get(signal);
    if (!verification) {
        verification = { lanes: Array.from({ length: QUARK_CHECK_LANES }, () => Promise.resolve()), nextLane: 0, checks: new Map() };
        quarkChecksBySignal.set(signal, verification);
    }
    const now = Date.now();
    // A re-render (allowNewChecks false) still checks rows it shows for the
    // first time, such as those a re-rank moved into the first page.
    const unchecked = [...new Map(rows.map(row => [quarkCheckKey(row), row])).values()]
        .filter(row => {
            const check = verification.checks.get(quarkCheckKey(row));
            if (!check) return true;
            return allowNewChecks && check.expiresAt <= now && (row.recheck ? !check.retried : !check.needsRetry);
        });
    const batches = [];
    for (const row of unchecked) {
        let batch = batches.find(batch => batch.size < QUARK_CHECK_REQUEST_SIZE && !batch.has(row.id));
        if (!batch) {
            batch = new Map();
            batches.push(batch);
        }
        batch.set(row.id, row);
    }
    for (const batchRows of batches) {
        const ids = [...batchRows.keys()];
        const passcodes = [...batchRows.values()].filter(row => row.password).map(row => quarkPasscodeEntry(row.id, row.password));
        // A few batches at once: each is its own Worker invocation with its
        // own request allowance, and Quark answers them in parallel.
        const lane = verification.nextLane++ % QUARK_CHECK_LANES;
        const batch = verification.lanes[lane]
            .then(() => ResourceAPI.checkQuarkLinks(ids, { signal }, { passcodes, content: true }))
            .then(result => result, () => null);
        verification.lanes[lane] = batch;
        for (const row of batchRows.values()) {
            const previous = verification.checks.get(quarkCheckKey(row))?.outcome;
            const check = { expiresAt: Infinity, retried: Boolean(row.recheck), outcome: previous };
            check.result = batch.then(result => {
                const latest = describeQuarkCheck(result, row.id);
                const outcome = latest.status === 'unknown' && previous?.status === 'available' ? previous : latest;
                check.outcome = outcome;
                check.needsRetry = latest.status === 'unknown' || (Array.isArray(result?.contentPending) && result.contentPending.includes(row.id));
                check.expiresAt = Date.now() + (check.needsRetry ? QUARK_CHECK_RETRY_MS : QUARK_CHECK_TTL_MS);
                return outcome;
            });
            verification.checks.set(quarkCheckKey(row), check);
        }
    }
    for (const row of rows) {
        const check = verification.checks.get(quarkCheckKey(row));
        if (!check) {
            row.badge.textContent = '待核验';
            continue;
        }
        void check.result.then(outcome => {
            if (signal.aborted) return;
            if (!row.badge.isConnected) {
                if (resourceFilter === 'available') {
                    for (const id of RESOURCE_LIST_IDS) scheduleResourceRanking(els[id]);
                }
                // A link hidden by 已核验可用 gets the same one retry a shown row gets.
                if (row.hidden && check.needsRetry && !check.retried) scheduleQuarkRecheck(verification, row, signal);
                return;
            }
            paintQuarkBadge(row.badge, outcome);
            scheduleResourceRanking(row.badge.closest('.link-list'));
            if (check.needsRetry && !check.retried) scheduleQuarkRecheck(verification, row, signal);
        });
    }
}

// An inconclusive check (Quark timed out or limited it) is asked once more,
// shortly after, in one batch with the others from the same moment.
function scheduleQuarkRecheck(verification, row, signal) {
    verification.recheck = verification.recheck || new Map();
    verification.recheck.set(row.badge, { ...row, recheck: true });
    if (verification.recheckTimer) return;
    const drain = () => {
        verification.recheckTimer = null;
        if (signal.aborted) {
            verification.recheck.clear();
            return;
        }
        const rows = [];
        let next = Infinity;
        const now = Date.now();
        for (const [badge, entry] of verification.recheck) {
            const expiresAt = verification.checks.get(quarkCheckKey(entry))?.expiresAt ?? 0;
            const live = badge.isConnected || entry.hidden;
            if (!live || expiresAt <= now) {
                verification.recheck.delete(badge);
                if (live) rows.push(entry);
            } else if (expiresAt !== Infinity) next = Math.min(next, expiresAt);
            else verification.recheck.delete(badge); // A refresh already started it.
        }
        if (Number.isFinite(next)) verification.recheckTimer = setTimeout(drain, Math.max(1, next - now));
        if (rows.length) checkQuarkRows(rows, signal);
    };
    verification.recheckTimer = setTimeout(drain, QUARK_CHECK_RETRY_MS + 200);
}

function resourceLinkUrls() {
    const urls = new Set();
    for (const id of RESOURCE_LIST_IDS) {
        const render = linkListRenders.get(els[id]);
        render?.urls.forEach(url => urls.add(url));
    }
    return urls;
}

function updateResourceToolbar() {
    const toolbar = document.getElementById('resourceToolbar');
    if (!toolbar) return;
    const urls = resourceLinkUrls();
    const opened = [...urls].filter(url => openedLinks.has(url)).length;
    toolbar.hidden = urls.size === 0;
    for (const button of toolbar.querySelectorAll('[data-resource-filter]')) {
        button.setAttribute('aria-pressed', String(button.dataset.resourceFilter === resourceFilter));
    }
    const summary = document.getElementById('resourceOpenedSummary');
    // A live region re-announces every write; write only when the count changes.
    const summaryText = `已打开 ${opened} / ${urls.size}`;
    if (summary) {
        summary.hidden = toolbar.hidden;
        if (summary.textContent !== summaryText) summary.textContent = summaryText;
    }
    const clear = document.getElementById('resourceClearOpened');
    if (clear) clear.hidden = opened === 0;
}

// A series with several seasons shares one entry; let the visitor name the
// season they are after, so its resources come first.
function renderSeasonPicker() {
    const { viewModel, requestedSeason = null } = activeDetailState || {};
    const seasons = (viewModel?.detail?.mediaType === 'tv' ? viewModel.detail.seasons || [] : [])
        .filter(item => item.seasonNumber > 0 && item.seasonNumber < 100);
    els.seasonPicker.hidden = seasons.length < 2;
    if (els.seasonPicker.hidden) return;
    els.seasonSelect.replaceChildren(...[{ seasonNumber: '' }, ...seasons].map(({ seasonNumber, episodeCount }) => {
        const option = document.createElement('option');
        option.value = String(seasonNumber);
        option.textContent = !seasonNumber ? '全部季' : `第 ${seasonNumber} 季${episodeCount ? `（${episodeCount} 集）` : ''}`;
        return option;
    }));
    els.seasonSelect.value = requestedSeason ? String(requestedSeason) : '';
}

els.seasonSelect.addEventListener('change', () => {
    if (!activeDetailState?.detailConfirmed) return;
    const season = Number(els.seasonSelect.value) || null;
    const { candidate, viewModel } = activeDetailState;
    activeDetailState.requestedSeason = season;
    pushDetailHistory(candidate, { replace: true, season });
    setText(els.duration, describeDuration(viewModel.detail, season));
    renderRecentWorks({ id: candidate.id, mediaType: candidate.mediaType, title: viewModel.title, season });
    rerenderResourceLists();
    showToast(season ? `标明第 ${season} 季的资源已排在前面` : '已恢复默认排序');
});

function rerenderResourceLists(revealFocusIn = null, starsChanged = false) {
    if (starsChanged && resourceResultState) {
        const { result, pages, preferredScanUrls, comparedWith } = resourceResultState;
        result.quarkUrls = selectResourceShares(pages, preferredScanUrls, starredLinks);
        const quarkRender = linkListRenders.get(els.quarkUrlList);
        if (quarkRender) quarkRender.items = forumQuarkUrls(result);
        if (comparedWith) {
            resourceResultState.newUrls = newResourceUrls(comparedWith.result, result, comparedWith.pages);
            for (const id of RESOURCE_LIST_IDS) {
                const render = linkListRenders.get(els[id]);
                if (render) render.options.newUrls = resourceResultState.newUrls;
            }
            updateCompletedResourceStatus(resourceResultState);
        }
    }
    // A star can move a share into 夸克直链; the aggregate list drops it again.
    // Rebuild that list once, after the others, instead of twice.
    const rebuildAggregate = starsChanged && aggregateState?.data;
    for (const id of RESOURCE_LIST_IDS) {
        if (rebuildAggregate && id === 'aggregateList') continue;
        const render = linkListRenders.get(els[id]);
        if (render) renderLinkCards(els[id], render.items, render.options, els[id] === revealFocusIn);
    }
    if (rebuildAggregate) renderAggregate(aggregateState.retry, els.aggregateList === revealFocusIn);
    updateResourceToolbar();
}

function setResourceFilter(value) {
    resourceFilter = ['unopened', 'starred', 'available'].includes(value) ? value : 'all';
    try {
        // Only 只看未打开 is restored on the next visit; trying 星标 or
        // 已核验可用 must not erase that saved choice.
        if (resourceFilter === 'unopened' || resourceFilter === 'all') window.localStorage.setItem(RESOURCE_FILTER_KEY, resourceFilter);
    } catch {
        // The filter still applies to this page view.
    }
    rerenderResourceLists();
}

window.addEventListener('storage', async event => {
    if (event.storageArea !== window.localStorage) return;
    const openedChanged = event.key === OPENED_LINKS_KEY || event.key === OPENED_LINK_COUNTS_KEY || event.key === null;
    const starredChanged = event.key === STARRED_LINKS_KEY || event.key === null;
    if (openedChanged) await syncResourceOpens({ legacyChange: event.key === OPENED_LINKS_KEY ? event : null });
    if (starredChanged) await syncResourceStars();
    const invalidChanged = event.key === INVALID_LINKS_KEY || event.key === null;
    if (invalidChanged) await syncInvalidLinks();
    if (openedChanged || starredChanged || invalidChanged) {
        const focusedList = (starredChanged || invalidChanged) ? document.activeElement?.closest('.link-list') : null;
        rerenderResourceLists(focusedList, starredChanged);
    }
    // Another tab saved or removed a favourite: a stale 收藏 button here would
    // toggle the opposite way of what it shows.
    if (event.key === FAVORITES_KEY || event.key === null) renderFavorites();
    if (event.key === RECENT_SEARCH_KEY || event.key === null) renderQuickSearches();
    if (event.key === RECENT_WORKS_KEY || event.key === null) renderRecentWorks();
});

els.resourcesSection?.addEventListener('click', async event => {
    const filterButton = event.target.closest('[data-resource-filter]');
    if (filterButton) {
        setResourceFilter(filterButton.dataset.resourceFilter);
        return;
    }
    if (event.target.closest('#resourceClearOpened')) {
        // Only this work's links: other works keep their marks.
        const urls = resourceLinkUrls();
        const cleared = await syncResourceOpens({ clear: urls });
        const clearButton = document.getElementById('resourceClearOpened');
        if (document.activeElement === clearButton) {
            document.querySelector('#resourceToolbar [aria-pressed="true"]')?.focus();
        }
        rerenderResourceLists();
        showToast(`已清除 ${cleared} 条打开标记`);
    }
});

function renderLinkOpenCount(row, badge) {
    const count = openedLinks.get(row.dataset.linkUrl) || 0;
    row.classList.toggle('is-opened', count > 0);
    row.dataset.openLevel = count >= 5 ? '5' : count >= 3 ? '3' : count === 2 ? '2' : '1';
    badge.textContent = count ? `已打开 ${count} 次` : '';
}

function rankedResourceItems(items, { probeSignal, newUrls }) {
    const checks = quarkChecksBySignal.get(probeSignal)?.checks;
    return rankResourceLinks(items, item => {
        const id = quarkShareId(item.url);
        const checked = id && checks?.get(quarkCheckKey({ id, password: formatQuarkCopyText(item) }))?.outcome?.status;
        const status = checked || item.status;
        const unavailable = Boolean(invalidResourceKey(item)) || QUARK_UNAVAILABLE_LABELS.has(status)
            || status === 'empty' || status === 'passcode_mismatch';
        const work = activeDetailState?.viewModel;
        const contents = id && checks?.get(quarkCheckKey({ id, password: formatQuarkCopyText(item) }))?.outcome?.detail;
        return {
            season: activeDetailState?.requestedSeason
                ? matchSeason([item.shareTitle, item.title, contents, item.entries?.map(entry => entry.name).join(' / '), item.sourceTitle], activeDetailState.requestedSeason,
                    [work?.title, work?.detail?.originalTitle])
                : undefined,
            visits: openedLinks.get(item.url) || 0,
            starred: starredLinks.has(item.url),
            validity: unavailable ? 'unavailable' : status,
            isNew: Boolean(newUrls?.has(item.url))
        };
    });
}

// Check results arrive batch by batch. The new order is applied once they
// settle, and never while the pointer or keyboard focus is in the list, so a
// row does not move out from under the visitor.
const RESOURCE_RANK_SETTLE_MS = 700;
const pendingResourceRanks = new Map();
const rankingWaitsForLeave = new WeakSet();
function scheduleResourceRanking(container) {
    if (!container) return;
    clearTimeout(pendingResourceRanks.get(container));
    pendingResourceRanks.set(container, setTimeout(() => {
        pendingResourceRanks.delete(container);
        if (!container.isConnected) return;
        if (container.matches(':hover') || container.contains(document.activeElement)) {
            if (rankingWaitsForLeave.has(container)) return;
            rankingWaitsForLeave.add(container);
            const resume = event => {
                if (event.type === 'focusout' && container.contains(event.relatedTarget)) return;
                container.removeEventListener('pointerleave', resume);
                container.removeEventListener('focusout', resume);
                rankingWaitsForLeave.delete(container);
                scheduleResourceRanking(container);
            };
            container.addEventListener('pointerleave', resume);
            container.addEventListener('focusout', resume);
            return;
        }
        const render = linkListRenders.get(container);
        if (render && ((resourceFilter === 'available' && (render.pendingChecks > 0 || render.availableCount !== render.safeItems.filter(render.isAvailable).length)) || rankedResourceItems(render.sourceItems, render.options).some((item, index) => item !== render.safeItems[index]))) {
            renderLinkCards(container, render.items, render.options, false, false);
        }
    }, RESOURCE_RANK_SETTLE_MS));
}

function renderLinkCards(container, items, options, revealFocus = false, allowNewChecks = true) {
    const {
        emptyLabel, itemClass, cardClass, iconName, iconClass, metaClass, metaText, titleText,
        detailText, sourceText, actionLabel, onAction, newUrls, probeSignal, tags, initialLimit = 6
    } = options;
    if (!container) return;
    const wasExpanded = container.dataset.expanded === 'true';
    const focused = container.contains(document.activeElement) ? document.activeElement : null;
    const focusedUrl = focused?.closest('[data-link-url]')?.dataset.linkUrl;
    const disclosed = new Set(Array.from(container.querySelectorAll('.link-original[open]'),
        node => node.closest('.link-item').dataset.linkUrl));
    clearNode(container);

    const sourceItems = Array.isArray(items)
        ? items.map(item => ({ ...item, url: toSafeHttpUrl(item?.url) })).filter(item => item.url)
        : [];
    const safeItems = rankedResourceItems(sourceItems, options);

    setResourceCount(container, safeItems.length);
    linkListRenders.set(container, {
        items, options, sourceItems, safeItems, urls: safeItems.map(item => item.url),
        // An empty list is re-ranked too; it has nothing to count.
        isAvailable: () => false, availableCount: 0
    });
    if (safeItems.length === 0) {
        delete container.dataset.expanded;
        const li = document.createElement('li');
        li.className = 'p-4 text-sm font-mono text-cinema-400';
        li.textContent = emptyLabel;
        container.appendChild(li);
        if (focused) {
            li.tabIndex = -1;
            li.focus({ preventScroll: true });
        }
        updateResourceToolbar();
        return;
    }
    // Reposts share one title; number them so they do not look like one row repeated.
    const titleCounts = new Map();
    safeItems.forEach(item => titleCounts.set(titleText(item), (titleCounts.get(titleText(item)) || 0) + 1));
    const titleSeen = new Map();
    safeItems.forEach(item => {
        const key = titleText(item);
        const total = titleCounts.get(key);
        titleSeen.set(key, (titleSeen.get(key) || 0) + 1);
        item._repostLabel = total > 1 ? `同名 ${titleSeen.get(key)}/${total}` : '';
    });
    // Numbers follow the full list, so "No. 7" names the same link whether
    // the list is filtered or expanded.
    safeItems.forEach((item, index) => { item._position = index + 1; });

    const isAvailable = item => {
        const id = quarkShareId(item.url);
        const key = quarkCheckKey({ id, password: formatQuarkCopyText(item) });
        const outcome = quarkChecksBySignal.get(probeSignal)?.checks.get(key)?.outcome;
        return id && !invalidResourceKey(item) && (outcome?.status || item.status) === 'available';
    };
    const renderState = linkListRenders.get(container);
    renderState.isAvailable = isAvailable;
    renderState.availableCount = safeItems.filter(isAvailable).length;
    const shownItems = resourceFilter === 'unopened' ? safeItems.filter(item => !openedLinks.has(item.url)) : safeItems.filter(item => {
        if (resourceFilter === 'starred') return starredLinks.has(item.url);
        if (resourceFilter !== 'available') return true;
        return isAvailable(item);
    });
    // Under 已核验可用 only checked links are shown, so a link that was never
    // rendered would never be checked. Check the hidden ones too; each result
    // re-ranks the lists and brings an available link in.
    let pendingChecks = 0;
    const hasQuarkShares = resourceFilter === 'available' && safeItems.some(item => quarkShareId(item.url));
    if (resourceFilter === 'available' && probeSignal) {
        const checks = quarkChecksBySignal.get(probeSignal)?.checks;
        const hiddenRows = [];
        for (const item of safeItems) {
            const id = quarkShareId(item.url);
            if (!id || invalidResourceKey(item)) continue;
            const password = formatQuarkCopyText(item);
            const check = checks?.get(quarkCheckKey({ id, password }));
            if (check?.outcome) continue;
            pendingChecks += 1;
            if (!check && hiddenRows.length < AVAILABLE_FILTER_CHECK_LIMIT) {
                hiddenRows.push({ id, password, badge: document.createElement('span'), hidden: true });
            }
        }
        checkQuarkRows(hiddenRows, probeSignal, false);
    }
    renderState.pendingChecks = pendingChecks;
    if (shownItems.length === 0) {
        delete container.dataset.expanded;
        const li = document.createElement('li');
        li.className = 'link-filter-empty';
        li.textContent = resourceFilter === 'starred' ? '本栏暂无星标'
            : resourceFilter !== 'available' ? `本栏 ${safeItems.length} 条链接都已打开过`
                : !hasQuarkShares ? '本栏是帖子链接，没有可核验的夸克分享，切换到全部查看'
                    : pendingChecks ? `暂无已核验可用链接，还有 ${pendingChecks} 条正在核验`
                        : '暂无已核验可用链接，切换到全部可查看更多';
        container.appendChild(li);
        if (focused) {
            li.tabIndex = -1;
            li.focus({ preventScroll: true });
        }
        updateResourceToolbar();
        return;
    }

    const maxItems = shownItems.length;
    const firstPageSize = Math.min(Math.max(Number(initialLimit) || 1, 1), maxItems);

    const renderVisibleItems = (visibleLimit, focusTarget = null, probe = true) => {
        container.dataset.expanded = String(visibleLimit > firstPageSize);
        clearNode(container);
        const frag = document.createDocumentFragment();
        const quarkRows = [];
        shownItems.slice(0, visibleLimit).forEach(item => {
            const li = document.createElement('li');
            li.className = itemClass;
            li.dataset.linkUrl = item.url;

            const resolvedActionLabel = typeof actionLabel === 'function' ? actionLabel(item) : actionLabel;
            const hasAction = Boolean(resolvedActionLabel && typeof onAction === 'function');
            const shareId = quarkShareId(item.url);
            const card = document.createElement(shareId || hasAction ? 'div' : 'a');
            card.className = cardClass;

            const link = shareId || hasAction ? document.createElement('a') : card;
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            if (link !== card) {
                link.className = 'link-main';
                card.appendChild(link);
            }

            const row = document.createElement('div');
            row.className = 'link-heading';

            const position = document.createElement('span');
            position.className = 'link-index';
            position.setAttribute('aria-hidden', 'true');
            position.textContent = String(item._position).padStart(2, '0');

            const content = document.createElement('div');
            content.className = 'link-content';
            const title = document.createElement('div');
            title.className = 'link-title';
            title.textContent = titleText(item);
            const signals = document.createElement('div');
            signals.className = 'link-signals';
            const markedKey = invalidResourceKey(item);
            const validityKey = markedKey || resourceValidityKey(item);
            const markedInvalid = Boolean(markedKey);
            if (markedInvalid) {
                const badge = document.createElement('span');
                badge.className = 'link-tag link-tag-unavailable';
                badge.textContent = '已标记失效';
                signals.appendChild(badge);
            }
            if (newUrls?.has(item.url)) {
                const badge = document.createElement('span');
                badge.className = 'link-tag link-tag-new';
                badge.textContent = '本次新增';
                signals.appendChild(badge);
            }
            // Static badges for results the Worker has already verified.
            for (const { text, tone } of (tags ? tags(item) : [])) {
                const badge = document.createElement('span');
                badge.className = `link-tag link-tag-${tone}`;
                badge.textContent = text;
                signals.appendChild(badge);
            }
            if (shareId && probeSignal) {
                const badge = document.createElement('span');
                badge.className = 'link-tag link-tag-status';
                badge.textContent = '核验中';
                signals.appendChild(badge);
                quarkRows.push({ id: shareId, badge, password: formatQuarkCopyText(item) });
            }
            const contentsNode = shareId && probeSignal ? document.createElement('div') : null;
            if (contentsNode) {
                contentsNode.className = 'link-contents';
                contentsNode.hidden = true;
            }

            const meta = document.createElement('div');
            meta.className = `link-address ${metaClass}`;
            meta.textContent = metaText(item);
            if (item._repostLabel) {
                const repost = document.createElement('span');
                repost.className = 'link-tag';
                repost.textContent = item._repostLabel;
                signals.appendChild(repost);
            }
            content.append(title, signals);
            if (contentsNode) content.appendChild(contentsNode);
            if (!shareId || hasAction) content.appendChild(meta);

            const detail = detailText ? detailText(item) : '';
            if (detail) {
                const detailNode = document.createElement('div');
                detailNode.className = 'link-detail';
                detailNode.textContent = detail;
                content.appendChild(detailNode);
            }

            const sourceLabel = sourceText ? sourceText(item) : '';
            if (sourceLabel) {
                const source = document.createElement('div');
                source.className = 'link-source';
                source.textContent = sourceLabel;
                content.appendChild(source);
            }

            // Update counts after activation, then rank on the next frame.
            const opened = document.createElement('span');
            opened.className = 'link-opened';
            renderLinkOpenCount(li, opened);
            signals.appendChild(opened);
            const markOpened = async () => {
                await syncResourceOpens({ increment: item.url });
                // The same share can be listed in more than one column.
                for (const row of document.querySelectorAll('#resourcesSection .link-item')) {
                    if (row.dataset.linkUrl !== item.url) continue;
                    // The visit count re-ranks the list at its next render, not
                    // now: opening several tabs in a row must hit the right links.
                    renderLinkOpenCount(row, row.querySelector('.link-opened'));
                }
                updateResourceToolbar();
            };
            link.addEventListener('click', markOpened);
            // A middle click opens a tab without a click event.
            link.addEventListener('auxclick', event => { if (event.button === 1) markOpened(); });

            row.append(position, content);
            if (!shareId) row.appendChild(createIcon(iconName, iconClass));
            link.appendChild(row);
            if (shareId) {
                const open = document.createElement('span');
                open.className = 'share-open';
                open.textContent = '打开夸克网盘';
                open.appendChild(createIcon('external'));
                link.appendChild(open);
            }

            if (hasAction) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'link-copy ui-button';
                button.textContent = resolvedActionLabel;
                // Every row has the same button; name the share it copies.
                button.setAttribute('aria-label', `${resolvedActionLabel}：${titleText(item)}`);
                button.addEventListener('click', async () => {
                    button.disabled = true;
                    try {
                        await onAction(item);
                        button.textContent = '已复制';
                        showToast('提取码已复制');
                        setTimeout(() => { button.textContent = resolvedActionLabel; }, 1600);
                    } catch {
                        showToast('复制失败，请手动复制提取码');
                    } finally {
                        button.disabled = false;
                    }
                });
                card.appendChild(button);
            } else if (shareId) {
                const original = document.createElement('details');
                original.className = 'link-original';
                original.open = disclosed.has(item.url);
                const summary = document.createElement('summary');
                summary.textContent = '原始信息';
                summary.setAttribute('aria-label', `原始信息：${titleText(item)}`);
                original.append(summary, meta);
                original.addEventListener('toggle', () => {
                    if (original.open) disclosed.add(item.url);
                    else disclosed.delete(item.url);
                });
                card.appendChild(original);
            }

            const star = document.createElement('button');
            star.type = 'button';
            star.className = 'link-star';
            const starred = starredLinks.has(item.url);
            star.setAttribute('aria-label', `星标：${titleText(item)}`);
            star.setAttribute('aria-pressed', String(starred));
            star.title = starred ? '取消星标' : '添加星标';
            star.appendChild(createIcon('star'));
            star.addEventListener('click', async () => {
                await syncResourceStars(item.url);
                const focusedList = document.activeElement?.closest('.link-list');
                rerenderResourceLists(focusedList, true);
                // Starring can move the row; say where it went.
                showToast(starredLinks.has(item.url) ? '已加星标，置顶显示' : '已取消星标');
            });
            const invalid = document.createElement('button');
            invalid.type = 'button';
            invalid.className = 'link-invalid';
            invalid.title = markedInvalid ? '取消失效标记' : '标记失效';
            invalid.setAttribute('aria-label', `标记失效：${titleText(item)}`);
            invalid.setAttribute('aria-pressed', String(markedInvalid));
            invalid.appendChild(createIcon('unavailable'));
            invalid.addEventListener('click', async () => {
                await syncInvalidLinks(validityKey);
                const focusedList = document.activeElement?.closest('.link-list');
                rerenderResourceLists(focusedList);
                showToast(invalidLinks.has(validityKey) ? '已标记失效，排在可用资源之后' : '已取消失效标记');
            });
            const controls = document.createElement('div');
            controls.className = 'link-controls';
            controls.append(star, invalid);
            li.append(card, controls);
            frag.appendChild(li);
        });

        if (visibleLimit < maxItems) {
            const li = document.createElement('li');
            li.className = 'p-3';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'ui-button w-full text-xs';
            button.textContent = `显示更多（剩余 ${maxItems - visibleLimit} 条）`;
            button.setAttribute('aria-expanded', 'false');
            if (container.id) button.setAttribute('aria-controls', container.id);
            button.addEventListener('click', () => {
                const hadFocus = document.activeElement === button;
                renderVisibleItems(maxItems, hadFocus ? firstPageSize : null);
            });
            li.appendChild(button);
            frag.appendChild(li);
        } else if (visibleLimit > firstPageSize) {
            const li = document.createElement('li');
            li.className = 'p-3';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'ui-button w-full text-xs';
            button.textContent = '收起列表';
            button.setAttribute('aria-expanded', 'true');
            if (container.id) button.setAttribute('aria-controls', container.id);
            button.addEventListener('click', () => {
                const hadFocus = document.activeElement === button;
                const before = button.getBoundingClientRect().top;
                renderVisibleItems(firstPageSize, hadFocus ? 'toggle' : null);
                // The rebuild removes the row scroll anchoring held on to; keep
                // the new 显示更多 control where 收起列表 was pressed.
                const toggle = container.lastElementChild?.querySelector('button');
                if (toggle) window.scrollBy({ top: toggle.getBoundingClientRect().top - before, behavior: 'instant' });
            });
            li.appendChild(button);
            frag.appendChild(li);
        }

        container.appendChild(frag);
        checkQuarkRows(quarkRows, probeSignal, probe);
        if (focusTarget !== null) {
            // Move only a replaced control's existing focus. Keyboard and
            // assistive-technology users continue at the first new result;
            // unfocused pointer activation must not steal focus or scroll.
            const target = focusTarget === 'toggle'
                ? container.lastElementChild?.querySelector('button')
                : container.children[focusTarget]?.querySelector('a, button');
            target?.focus({ preventScroll: true });
        }
    };

    const focusedIndex = focusedUrl ? shownItems.findIndex(item => item.url === focusedUrl) : -1;
    const focusedAction = ['.link-star', '.link-invalid', 'summary'].find(selector => focused?.matches(selector));
    const keepListToggle = focused?.matches('button[aria-expanded]') ? 'toggle' : null;
    const visibleLimit = wasExpanded ? maxItems : focusedAction ? firstPageSize : Math.max(firstPageSize, focusedIndex + 1);
    renderVisibleItems(visibleLimit, keepListToggle, allowNewChecks);
    let focusTarget;
    if (focusedIndex >= 0 && focusedIndex < visibleLimit) {
        const row = container.children[focusedIndex];
        const previousControl = focusedAction ? row?.querySelector(focusedAction)
            : focused.matches('.link-copy') ? row?.querySelector('.link-copy') : null;
        focusTarget = previousControl || row?.querySelector('a');
    } else if (focusedAction && focusedIndex >= visibleLimit) {
        focusTarget = container.lastElementChild?.querySelector('button[aria-expanded]');
    } else if (focusedUrl || (keepListToggle && maxItems === firstPageSize)) {
        focusTarget = container.querySelector('a');
    }
    focusTarget?.focus({ preventScroll: true });
    if (revealFocus && focusTarget) {
        requestAnimationFrame(() => {
            if (document.activeElement !== focusTarget) return;
            const bounds = focusTarget.getBoundingClientRect();
            const top = stickyHeaderMedia.matches ? Math.max(0, els.header.getBoundingClientRect().bottom) : 0;
            if (bounds.top < top || bounds.bottom > window.innerHeight) {
                focusTarget.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            }
        });
    }
    updateResourceToolbar();
}

// Each resource column shows how many entries it lists; a status (loading,
// waiting or failed) is not a count.
function setResourceCount(container, count) {
    const counter = container?.dataset.countTarget ? document.getElementById(container.dataset.countTarget) : null;
    if (!counter) return;
    counter.textContent = count > 0 ? String(count) : '';
    counter.hidden = !(count > 0);
    if (count > 0) counter.setAttribute('aria-label', `共 ${count} 条`);
    else counter.removeAttribute('aria-label');
}

// These actions redraw the panel that holds their button. Hand keyboard focus
// to the section first so it is not dropped to the top of the page.
function keepFocusInResources(button) {
    if (document.activeElement === button) els.resourcesSection?.focus({ preventScroll: true });
}

function renderResourceStatus(container, { title, detail, iconName, iconClass, isLoading = true, actionLabel = '', onAction = null }) {
    if (!container) return;
    clearNode(container);
    setResourceCount(container, 0);
    linkListRenders.delete(container);
    updateResourceToolbar();

    const li = document.createElement('li');
    li.className = 'p-3';

    const panel = document.createElement('div');
    panel.className = 'rounded-lg bg-cinema-900/55 p-3';
    panel.setAttribute('aria-live', 'polite');
    panel.setAttribute('aria-busy', String(isLoading));

    const row = document.createElement('div');
    row.className = 'flex items-start gap-3';

    const icon = createIcon(iconName, `h-5 w-5 shrink-0 ${iconClass} mt-1 opacity-80`);

    const content = document.createElement('div');
    content.className = 'min-w-0 flex-1';

    const heading = document.createElement('div');
    heading.className = 'text-sm font-medium text-cinema-100 leading-snug';
    heading.textContent = title;

    const copy = document.createElement('div');
    copy.className = 'mt-1 text-xs text-cinema-400 leading-relaxed';
    copy.textContent = detail;

    content.appendChild(heading);
    content.appendChild(copy);
    row.appendChild(icon);
    row.appendChild(content);
    panel.appendChild(row);

    if (isLoading) {
        const progress = document.createElement('div');
        progress.className = 'resource-progress-track mt-4';
        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-label', title);
        panel.appendChild(progress);
    }

    if (!isLoading && actionLabel && typeof onAction === 'function') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ui-button mt-3 text-xs';
        button.textContent = actionLabel;
        button.addEventListener('click', async () => {
            keepFocusInResources(button);
            button.disabled = true;
            try {
                await onAction();
            } finally {
                button.disabled = false;
            }
        });
        panel.appendChild(button);
    }

    li.appendChild(panel);
    container.appendChild(li);
}

function renderResourceLoadingStates(title) {
    hideResourceNotice();
    setResourceStatus('正在扫描资源…', true);
    renderResourceStatus(els.quarkUrlList, {
        title: '正在提取夸克直链',
        detail: `正在扫描“${title}”的资源页面`,
        iconName: 'cloud',
        iconClass: 'text-accent-red',
    });
    renderOriginalPostStatus({
        title: '正在收集资源页面',
        detail: '正在检查资源索引和论坛帖子',
        iconName: 'link',
        iconClass: 'text-blue-500',
    });
    renderResourceStatus(els.wpzysResourceList, {
        title: '正在搜索 WPZY 论坛',
        detail: '正在筛选包含夸克资源的匹配帖子',
        iconName: 'comments',
        iconClass: 'text-accent-gold',
    });
}

function renderResourceErrorStates(onRetry) {
    hideResourceNotice();
    setResourceStatus('资源扫描失败，可重试');
    renderResourceStatus(els.quarkUrlList, {
        title: '夸克直链暂时不可用',
        detail: '资源扫描没有完成，其他影视信息仍可正常使用',
        iconName: 'cloud',
        iconClass: 'text-accent-red',
        isLoading: false,
        actionLabel: '重试资源扫描',
        onAction: onRetry
    });
    renderOriginalPostStatus({
        title: '资源来源暂时没有响应',
        detail: '上方影视详情仍可使用，你可以重新扫描资源',
        iconName: 'link',
        iconClass: 'text-blue-500',
        isLoading: false,
        actionLabel: '重试资源扫描',
        onAction: onRetry
    });
    renderResourceStatus(els.wpzysResourceList, {
        title: 'WPZY 扫描已暂停',
        detail: '论坛结果可能暂时不可用，你可以稍后重试',
        iconName: 'comments',
        iconClass: 'text-accent-gold',
        isLoading: false,
        actionLabel: '重试资源扫描',
        onAction: onRetry
    });
}

// Before a scan has run, "nothing found" would be a claim the page cannot make.
function renderResourcesAwaitingDetails() {
    resetAggregateModule();
    const waiting = { title: '等待详情确认', detail: '确认作品后开始扫描资源', isLoading: false };
    renderResourceStatus(els.quarkUrlList, { ...waiting, iconName: 'cloud', iconClass: 'text-accent-red' });
    renderOriginalPostStatus({ ...waiting, iconName: 'link', iconClass: 'text-blue-500' });
    renderResourceStatus(els.wpzysResourceList, { ...waiting, iconName: 'comments', iconClass: 'text-accent-gold' });
}

function renderOriginalPostStatus(options) {
    for (const id of ORIGINAL_POST_LISTS) renderResourceStatus(els[id], options);
    els.quarkChannelResourceList.closest('section').hidden = true;
    // Forget the previous title's channel rows while a new title is loading.
    renderResourceStatus(els.quarkChannelResourceList, options);
}

function renderResourceList(container, resources, newUrls, unavailable = false) {
    renderLinkCards(container, resources, {
        emptyLabel: unavailable ? '暂时无法查询此来源' : '暂未匹配到原帖',
        itemClass: 'link-item',
        cardClass: 'link-row',
        iconName: 'link',
        iconClass: 'res-icon h-4 w-4 shrink-0 mt-1',
        metaClass: 'mt-1 text-xs text-cinema-400',
        metaText: item => safeHostname(item.url),
        titleText: item => item.title,
        newUrls,
        initialLimit: 6
    });
}

function renderWpzysResourceList(resources, meta, newUrls) {
    if (!resources.length && meta?.providers?.wpzys === 'failed') {
        renderResourceStatus(els.wpzysResourceList, {
            title: meta.providerIssues?.wpzys === 'login_required' ? 'WPZY 登录需要维护' : 'WPZY 暂时不可用',
            detail: meta.providerIssues?.wpzys === 'login_required'
                ? '需要维护者更新上游登录态，其他来源不受影响'
                : '论坛没有正常响应，已保留其他来源的结果',
            iconName: 'comments', iconClass: 'text-accent-gold', isLoading: false
        });
        return;
    }
    renderLinkCards(els.wpzysResourceList, resources, {
        emptyLabel: '暂未匹配到 WPZY 夸克资源',
        itemClass: 'link-item',
        cardClass: 'link-row',
        iconName: 'comments',
        iconClass: 'res-icon h-4 w-4 shrink-0 mt-1',
        metaClass: 'mt-1 text-xs text-cinema-400',
        metaText: item => safeHostname(item.url),
        titleText: item => item.title,
        newUrls,
        initialLimit: 6
    });
}

function renderQuarkUrls(quarkUrls, newUrls, probeSignal) {
    renderLinkCards(els.quarkUrlList, quarkUrls, {
        emptyLabel: '暂未提取到夸克链接',
        itemClass: 'link-item',
        cardClass: 'link-row',
        iconName: 'cloud',
        iconClass: 'res-icon h-4 w-4 shrink-0 mt-1',
        // Share tokens are case-sensitive: show the address exactly as it is.
        metaClass: 'mt-2 text-xs font-mono text-cinema-400 break-all',
        metaText: item => item.url.replace(/^https?:\/\//, ''),
        titleText: item => item.title || '夸克分享',
        detailText: item => formatQuarkCopyText(item) ? `提取码：${formatQuarkCopyText(item)}` : '',
        sourceText: item => {
            const channel = channelLabel(item.sourceUrl);
            if (channel) return `来源：${channel}`;
            return item.sourceTitle && item.sourceTitle !== item.title ? `来源：${item.sourceTitle}` : '';
        },
        actionLabel: item => formatQuarkCopyText(item) ? '复制提取码' : '',
        onAction: item => copyQuarkShare(item, copyText),
        newUrls,
        probeSignal,
        initialLimit: 6
    });
}

let lastScoreRender = null;

function renderPreferenceFields() {
    if (!els.preferenceFields) return;
    clearNode(els.preferenceFields);
    for (const { genre, score, defaultScore } of getPreferenceSettings()) {
        const label = document.createElement('label');
        label.className = 'flex items-center justify-between gap-2 rounded-lg border border-cinema-700/60 px-3 py-2 text-xs text-cinema-100';
        const name = document.createElement('span');
        name.textContent = genre;
        const input = document.createElement('input');
        input.type = 'number';
        input.name = genre;
        input.min = '-5';
        input.max = '5';
        input.step = '0.5';
        input.value = String(score);
        input.placeholder = String(defaultScore);
        input.title = `默认 ${defaultScore}，留空恢复默认`;
        // 16px text: iOS zooms the page into any smaller field on focus.
        input.className = 'min-h-11 w-20 rounded bg-cinema-900 border border-cinema-700 px-2 text-right font-mono text-base text-cinema-100 aria-[invalid=true]:border-accent-red';
        input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
        label.append(name, input);
        els.preferenceFields.append(label);
    }
}

function rerenderScoreWithPreferences() {
    if (lastScoreRender) renderScore(...lastScoreRender);
    renderMoreWorks();
}

els.preferenceForm?.addEventListener('submit', event => {
    event.preventDefault();
    // Saying "saved" over a value that was quietly clamped misleads.
    const invalid = [...els.preferenceForm.querySelectorAll('input[type="number"]')].find(input => !input.validity.valid);
    if (invalid) {
        invalid.setAttribute('aria-invalid', 'true');
        invalid.focus();
        showToast(`${invalid.name}：请输入 -5 到 5 之间、以 0.5 为单位的分值`);
        return;
    }
    const scores = Object.fromEntries(new globalThis.FormData(els.preferenceForm).entries());
    if (!savePreferenceWeights(scores)) {
        showToast('无法保存偏好：浏览器禁止本地存储');
        return;
    }
    renderPreferenceFields();
    rerenderScoreWithPreferences();
    showToast('推荐偏好已保存');
});

els.preferenceReset?.addEventListener('click', () => {
    if (!resetPreferenceWeights()) {
        showToast('无法恢复默认偏好：浏览器禁止本地存储');
        return;
    }
    renderPreferenceFields();
    rerenderScoreWithPreferences();
    showToast('已恢复默认偏好');
});

renderPreferenceFields();

els.scoreShortcut.addEventListener('click', () => {
    const heading = document.getElementById('recommendationHeading');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'center' });
});

function renderScoreList(list, reasons, fallback) {
    list.replaceChildren(...(reasons.length ? reasons : [fallback]).map(reason => {
        const li = document.createElement('li');
        li.textContent = reason;
        return li;
    }));
}

function renderScore(data, sourceLabel) {
    lastScoreRender = [data, sourceLabel];
    const { score, details, report, adjustments, capped, deduction } = calculateRecommendationScore(data);
    const settings = getPreferenceSettings();
    const preference = settings.some(item => item.score !== item.defaultScore) ? '自定义偏好' : '默认偏好';
    const matches = settings.filter(item => item.score && data.genres.includes(item.genre));
    // A strong aversion caps the score even when another genre earns points.
    const primary = matches.find(item => item.score <= -2.5)
        || matches.sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];
    const effect = item => `${item.genre}题材${item.score > 0 ? '加分' : '减分'}`;

    setText(els.recScore, score);
    setText(els.scoreReason, !(data.rating > 0) ? '暂无评分，仅为估算' : primary ? `${preference} · ${effect(primary)}` : preference);
    const votes = data.votes > 0 ? `（${formatCount(data.votes)} 人评价）` : '';
    const basis = data.rating > 0 ? `参考 ${sourceLabel} 评分${votes}` : '暂无有效评分，使用基础估值';
    setText(els.scoreExplanation, `${basis}，结合热度和${preference}计算。`);

    els.scoreDetails.replaceChildren(...[
        `基础 ${details.base}`,
        `热度 ${details.heat}`,
        `偏好 ${details.preference}`
    ].map(text => {
        const span = document.createElement('span');
        span.textContent = text;
        return span;
    }));

    // The cap scales the whole sum; otherwise say so whenever the shown
    // parts minus the deduction do not add up to the shown total.
    const rounded = !capped && details.base + details.heat + details.preference - deduction !== score;
    const note = adjustments.join('') + (rounded ? '总分按未取整的分项计算。' : '');
    if (note) {
        const explanation = document.createElement('span');
        explanation.className = 'score-note';
        explanation.textContent = note;
        els.scoreDetails.append(explanation);
    }

    // The stored default wording (e.g. "符合喜剧偏好") can contradict a
    // custom weight. Use the effective sign without altering shared scoring.
    const labels = new Map(matches.map(item => [item.reason, effect(item)]));
    const label = value => labels.get(value) || value;
    renderScoreList(els.prosList, report.pros.map(label), '暂无突出亮点');
    renderScoreList(els.consList, report.cons.map(label), '暂无明显提示');
}

const MORE_WORKS_LIMIT = 6;

// Scored as a detail page would be, best first, without what it advises against.
function rankWorks(works, limit) {
    const seen = new Set();
    return (Array.isArray(works) ? works : [])
        .filter(work => work?.id && work.title && !seen.has(`${work.mediaType}:${work.id}`) && seen.add(`${work.mediaType}:${work.id}`))
        .map(work => ({
            ...work,
            matchScore: calculateRecommendationScore({
                rating: work.tmdbRating, votes: work.tmdbVotes, genres: work.genres,
                summary: work.summary, source: 'tmdb', originalLanguage: work.originalLanguage
            }).score
        }))
        .filter(work => work.matchScore >= 50)
        .sort((a, b) => b.matchScore - a.matchScore)
        .slice(0, limit);
}

// What to watch next: TMDB's suggestions for this title, best match to the
// visitor's own preferences first.
function renderMoreWorks() {
    const { viewModel, searchId, sessionOptions } = activeDetailState || {};
    const works = rankWorks(viewModel?.detail?.recommendations, MORE_WORKS_LIMIT);
    els.moreWorks.hidden = works.length === 0;
    els.moreWorksList.replaceChildren(...works.map(work => createActorCreditCard(work, work.title, searchId, sessionOptions)));
}

const WEEKLY_WORKS_LIMIT = 6;
const WEEKLY_WORKS_MIN = 3;
let weeklyWorks = null;

// The home page works without it: asked for after the page has settled, and
// left out when the list cannot be had or little in it is worth recommending.
async function showWeeklyWorks() {
    if (document.body.classList.contains('has-content')) return;
    weeklyWorks ??= TmdbAPI.trending().then(data => data?.results, () => null);
    const results = await weeklyWorks;
    // Ask again on the next visit to the home page.
    if (!results) weeklyWorks = null;
    const works = rankWorks(results, WEEKLY_WORKS_LIMIT);
    document.getElementById('weeklyWorks').hidden = works.length < WEEKLY_WORKS_MIN;
    document.getElementById('weeklyList').replaceChildren(...works.map(work =>
        createActorCreditCard(work, work.title, null, null, () => openStoredWork(work))));
}

function scheduleWeeklyWorks() {
    setTimeout(() => void showWeeklyWorks(), 300);
}

function createPosterContext(candidate, enrichmentQuery, viewModel, searchId, searchOptions, loadId) {
    return {
        candidate,
        enrichmentQuery,
        viewModel,
        searchId,
        searchOptions,
        loadId,
        loadKey: `${searchId}:${loadId}`,
        year: candidate?.year || viewModel?.detail?.year || ''
    };
}

let heroStill = null;

function syncHeroArtwork(posterSettled) {
    const context = activePosterContext;
    if (!context || !isActiveSearch(context.searchId, context.loadId)) return;

    const { viewModel, loadKey } = context;
    const still = viewModel?.detail && (toSafeHttpUrl(viewModel.detail.backdrop) || toSafeHttpUrl(viewModel.candidate?.backdrop));
    const url = still && stickyHeaderMedia.matches ? still.replace('/t/p/w780/', '/t/p/w1280/') : still;
    if (heroStill && (heroStill.loadKey !== loadKey || heroStill.url !== url)) {
        heroStill.image.remove();
        heroStill = null;
    }

    // Let the foreground image finish before requesting decorative artwork.
    if (posterSettled && url && !heroStill) {
        const image = document.createElement('img');
        const request = { url, loadKey, image, ready: false };
        heroStill = request;
        image.className = 'hero-still';
        image.alt = '';
        image.decoding = 'async';
        image.fetchPriority = 'low';
        image.addEventListener('load', () => {
            if (heroStill !== request || !isActiveSearch(context.searchId, context.loadId)) return;
            request.ready = true;
            els.heroBackdrop.appendChild(image);
            syncHeroArtwork(els.cover.complete);
        }, { once: true });
        image.src = url;
    }

    const poster = posterSettled && context.posterUrl && els.cover.naturalWidth
        ? toSafeImageUrl(els.cover.currentSrc)
        : null;
    if (poster && !heroStill?.ready) {
        els.heroBackdrop.style.setProperty('--hero-image', `url(${JSON.stringify(poster)})`);
    } else {
        els.heroBackdrop.style.removeProperty('--hero-image');
    }
    els.heroBackdrop.dataset.source = heroStill?.ready ? 'backdrop' : poster ? 'poster' : 'none';
}

stickyHeaderMedia.addEventListener('change', () => syncHeroArtwork(els.cover.complete));

let mobileProfileOpen = false;
stickyHeaderMedia.addEventListener('change', ({ matches }) => {
    if (!els.profilePanel) return;
    // Remember what the reader chose before forcing the section open on desktop.
    if (matches) mobileProfileOpen = els.profilePanel.open;
    const willHideFocus = !matches && !mobileProfileOpen && els.profileFields?.contains(document.activeElement);
    els.profilePanel.open = matches || mobileProfileOpen;
    if (willHideFocus) els.profilePanel.querySelector('summary')?.focus({ preventScroll: true });
});

// Douban's rating and vote count suit a Chinese audience better than TMDB's,
// whose counts for Chinese series are tiny; use them once Douban answered.
function renderViewModelScore(viewModel) {
    const douban = Number(viewModel.doubanRating) > 0;
    renderScore({
        rating: douban ? viewModel.doubanRating : viewModel.rating,
        votes: douban ? viewModel.doubanVotes || 0 : viewModel.votes,
        genres: viewModel.genres,
        hasWiki: viewModel.overviewSource === 'ZH.WIKIPEDIA',
        summary: viewModel.summary,
        source: douban ? 'douban' : 'tmdb',
        originalLanguage: viewModel.originalLanguage
    }, douban ? '豆瓣' : 'TMDB');
}

function renderViewModel(viewModel, posterContext, { isUpdate = false } = {}) {
    if (!isUpdate && els.profilePanel) {
        mobileProfileOpen = false;
        els.profilePanel.open = stickyHeaderMedia.matches;
    }
    setText(els.title, viewModel.title);
    // CSS scales the display face to the available column and wraps long titles.
    // Latin text typically occupies about half a CJK character per letter.
    const units = [...viewModel.title].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 0.56 : 1), 0);
    els.title.style.setProperty('--title-units', String(Math.max(1, units)));
    setPageTitle(viewModel.title && viewModel.title !== '—' ? `《${viewModel.title}》` : '');
    setText(els.subTitle, viewModel.subtitle);
    setText(els.duration, describeDuration(viewModel.detail, activeDetailState?.requestedSeason));
    renderGenres(viewModel.genres);
    renderSynopsis(viewModel.overviewSource, viewModel.summary, !isUpdate);
    loadPoster(viewModel.posterUrl, viewModel.title, posterContext);
    renderTmdbProfile(viewModel);
    renderViewModelScore(viewModel);
    renderSeasonPicker();
    renderMoreWorks();
}

function focusResultHeading() {
    requestAnimationFrame(() => {
        if (userIsTypingElsewhere() || document.activeElement?.closest('.link-item')) return;
        if (els.title && typeof els.title.focus === 'function') {
            els.title.focus({ preventScroll: true });
        }
    });
}

function resetRatingBoxes() {
    if (els.doubanBackupBox) els.doubanBackupBox.classList.add('hidden');
}

function setSearching(isSearching) {
    if (!els.searchButton) return;
    // Keep the submit button enabled: a disabled default button blocks Enter,
    // and a new query must be able to replace the running search.
    els.searchButton.setAttribute('aria-busy', String(isSearching));
    els.searchButton.classList.toggle('opacity-60', isSearching);
    els.searchButton.classList.toggle('cursor-wait', isSearching);
}

let currentSearchId = 0;
let currentAbortController = null;
let currentCandidateAbortController = null;
let currentCandidateAbortCleanup = null;
let currentCandidateLoadId = 0;
let currentActorPageController = null;
let actorResultState = null;
let activeDetailState = null;
let lastSearchQuery = '';
let searchRetryAction = null;

// App history entries can share a query string, so track entry identity as
// well. Fragment-only navigation should continue to leave the current view alone.
let historySearch = null;
let historyHash = null;
let historyEntryId = null;
let historyEntrySequence = 0;

function createHistoryEntryId() {
    return globalThis.crypto?.randomUUID?.()
        || `${Date.now().toString(36)}-${++historyEntrySequence}-${Math.random().toString(36).slice(2)}`;
}

function rememberHistoryEntry() {
    historySearch = window.location.search;
    historyHash = window.location.hash;
    historyEntryId = window.history.state?.entryId ?? null;
}

function stampCurrentHistoryEntry() {
    const state = window.history.state;
    const entryId = state && typeof state === 'object' ? state.entryId : null;
    if (!entryId) {
        const nextState = {
            ...(state && typeof state === 'object' ? state : {}),
            entryId: createHistoryEntryId()
        };
        window.history.replaceState(nextState, '', getAppHistoryUrl(window.location.href));
    }
    rememberHistoryEntry();
}

function setAppHistoryState(method, state, url) {
    const entryId = method === 'replaceState' && window.history.state?.entryId || createHistoryEntryId();
    window.history[method]({ ...state, entryId }, '', url);
    rememberHistoryEntry();
}

function getAppHistoryUrl(url) {
    const nextUrl = url instanceof URL ? url : new URL(url, window.location.href);
    return `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
}

// A search that stops at a candidate list or "no match" gets its own entry,
// so the address bar no longer names the previous work, Back returns to it,
// and the link reproduces the search.
function recordSearchEntry(query, historyMode) {
    if (historyMode !== 'push' && historyMode !== 'replace') return;
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('q', query);
    if (url.search === window.location.search) return;
    setAppHistoryState(historyMode === 'replace' ? 'replaceState' : 'pushState', { kind: 'search', query }, getAppHistoryUrl(url));
}

function pushActorHistory(query, personId) {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('actor', query);
    if (personId) url.searchParams.set('person', String(personId));
    setAppHistoryState('pushState', { kind: 'actor', query, personId }, getAppHistoryUrl(url));
}

function pushDetailHistory(candidate, { replace = false, season = null } = {}) {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('id', String(candidate.id));
    if (candidate.mediaType) url.searchParams.set('type', candidate.mediaType);
    if (candidate.title || candidate.originalTitle) url.searchParams.set('title', candidate.title || candidate.originalTitle);
    if (season !== null && season !== undefined) url.searchParams.set('season', String(season));
    setAppHistoryState(replace ? 'replaceState' : 'pushState', {
        kind: 'detail',
        id: candidate.id,
        mediaType: candidate.mediaType || '',
        season: season ?? null,
        title: candidate.title || candidate.originalTitle || ''
    }, getAppHistoryUrl(url));
}

function isActiveSearch(searchId, loadId = null) {
    return searchId === currentSearchId && (loadId === null || loadId === currentCandidateLoadId);
}

function getSearchErrorMessage(error) {
    if (error && (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError'))) {
        return '暂时无法连接数据服务，请检查网络或稍后重试。';
    }
    const message = error?.message || '';
    if (error?.code === 'tmdb_rate_limited') return '影视资料库正忙';
    if (error?.status === 429) return '请求过于频繁';
    if (error?.status === 504 || /timed out|timeout/i.test(message)) return '请求超时';
    if (error?.status === 502 || error?.status === 503 || error?.status === 500) return '数据服务暂时不可用';
    // The Worker's own messages are English; show Chinese text or a generic one.
    if (/\p{Script=Han}/u.test(message)) return message;
    if (error?.status === 404) return '未找到对应条目';
    if (error?.status === 400) return '搜索内容无效，请修改后重试';
    return '搜索失败，请稍后重试。';
}

function getSearchErrorHint(error) {
    if (/链接.*类型.*无效/.test(error?.message || '')) return '请重新搜索片名，确认条目后再复制分享链接。';
    if (error?.code === 'tmdb_rate_limited') return '资料库暂时限制了请求，过几秒再试通常就能恢复。';
    if (error?.status === 429) return '请求比较频繁，请稍等片刻后再试。';
    if (error?.status === 503) return '数据服务暂时不可用，稍后重试通常即可恢复。';
    if (error?.status === 504 || /timed out|timeout|超时/i.test(error?.message || '')) {
        return '数据源响应较慢，重试会重新发起一次请求。';
    }
    if (/未找到/.test(error?.message || '')) return '可以补充年份、季数或更完整的片名。';
    if (error && (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError'))) {
        return '请检查网络连接，确认后再重试。';
    }
    return '网络或数据源存在波动，请稍后重试。';
}

function hasVisibleSearchContent() {
    return [els.results, els.actorResults, els.candidatePicker, els.actorCandidatePicker]
        .some(node => node && !node.classList.contains('hidden'));
}

function showEmptySearchError() {
    setPageTitle();
    setAmbient(DEFAULT_AMBIENT);
    setText(els.errorMsg, '请输入电影、剧集或演员名称');
    setText(els.errorHint, '输入片名后按 Enter 或点击搜索。');
    // There is nothing to retry; the input already has focus.
    els.retrySearchButton?.classList.add('hidden');
    els.error.classList.remove('hidden');
    els.loading.classList.add('hidden');
    els.results.classList.add('hidden');
    hideCandidatePicker();
    hideActorCandidatePicker();
    hideActorResults();
    hideDataNotice();
    setSearchStatus('请输入电影、剧集或演员名称');
    setSearching(false);
    els.input?.focus();
}

let searchRetryEdits = false;

// The search ran and matched nothing, as opposed to a missing entry or an outage.
function noMatchError(message) {
    const error = new Error(message);
    error.noMatch = true;
    return error;
}

function showSearchError(error, query, searchId, onRetry = null) {
    if (!isActiveSearch(searchId)) return;
    setAmbient(DEFAULT_AMBIENT);
    setPageTitle();
    const message = getSearchErrorMessage(error);
    setText(els.errorMsg, message);
    setText(els.errorHint, getSearchErrorHint(error));
    // Searching the same words again cannot find a title that does not match.
    searchRetryEdits = !onRetry && error?.noMatch === true;
    setText(els.retrySearchButton, onRetry ? '重试演员作品' : searchRetryEdits ? '修改关键词' : '重试搜索');
    els.retrySearchButton?.classList.remove('hidden');
    els.error.classList.remove('hidden');
    els.loading.classList.add('hidden');
    els.results.classList.add('hidden');
    hideCandidatePicker();
    hideActorCandidatePicker();
    hideActorResults();
    scrollToVisible(els.error);
    // The error panel is an alert; repeating it in the status region reads it twice.
    setSearchStatus('');
    setSearching(false);
    lastSearchQuery = query;
    searchRetryAction = onRetry;
    // A query that found nothing is not worth offering again.
    if (searchRetryEdits) forgetSearch(query);
    // The control that started the load may have been hidden with its picker.
    const focused = document.activeElement;
    if (!focused || focused === document.body || !focused.isConnected || focused.closest('.hidden')) {
        els.retrySearchButton?.focus();
    }
}

let resourceLoadStarted = false;
let resourceResultState = null;

function abortCandidateRequests() {
    if (currentCandidateAbortCleanup) currentCandidateAbortCleanup();
    currentCandidateAbortCleanup = null;
    if (currentCandidateAbortController) currentCandidateAbortController.abort();
    currentCandidateAbortController = null;
}

function createCandidateRequestOptions(searchOptions = {}) {
    abortCandidateRequests();
    const controller = new AbortController();
    const parentSignal = searchOptions.signal;
    let cleanup = null;

    if (parentSignal) {
        const abortFromParent = () => controller.abort();
        if (parentSignal.aborted) controller.abort();
        else {
            parentSignal.addEventListener('abort', abortFromParent, { once: true });
            cleanup = () => parentSignal.removeEventListener('abort', abortFromParent);
        }
    }

    currentCandidateAbortController = controller;
    currentCandidateAbortCleanup = cleanup;
    return { ...searchOptions, signal: controller.signal };
}

function beginResourceLoad(candidate, searchId, searchOptions, loadId, { useCache = true } = {}) {
    if (!isActiveSearch(searchId, loadId) || resourceLoadStarted) return;
    resourceLoadStarted = true;
    if (resourceResultState?.queryKey === resourceQueryKey(candidate)) {
        resourceResultState.refreshPending = true;
        setResourceStatus('正在重新扫描，已保留当前资源…', true, true);
    } else {
        renderResourceLoadingStates(candidate.title || candidate.originalTitle || '当前影视');
    }
    return loadResources(candidate, searchId, searchOptions, loadId, useCache);
}

function createResourceRetry(candidate, searchId, searchOptions, loadId) {
    return () => {
        if (!isActiveSearch(searchId, loadId)) return;
        resourceLoadStarted = false;
        return beginResourceLoad(candidate, searchId, searchOptions, loadId, { useCache: false });
    };
}

// ---- Aggregate search: a separate module of Quark shares found through a public
// search index and verified on Quark. It loads on its own so a slow or
// unavailable index never delays the forum scan.
const AGGREGATE_HIDDEN_LABELS = [
    ['失效或已取消', ['missing', 'missing_files', 'deleted', 'invalid', 'cancelled', 'expired']],
    ['分享者受限', ['restricted', 'blocked']],
    ['提取码不符', ['passcode_mismatch']],
    ['非影视内容', ['not_video']],
    ['不是本作品', ['other_work']],
    ['年份无法确认', ['year_unconfirmed']],
    ['空分享', ['empty']]
];
let aggregateState = null;
// Overlapping loads (a scan retry while a search is still running): only the
// latest request may paint.
let aggregateRequestSeq = 0;

function setAggregateActions(...buttons) {
    // Rebuilding unchanged buttons would drop keyboard focus from them.
    const signature = buttons.map(({ label }) => label).join('\n');
    if (els.aggregateActions.dataset.signature === signature && els.aggregateActions.childElementCount === buttons.length) {
        [...els.aggregateActions.children].forEach((button, index) => { button._onClick = buttons[index].onClick; });
        return;
    }
    const hadFocus = els.aggregateActions.contains(document.activeElement);
    clearNode(els.aggregateActions);
    els.aggregateActions.dataset.signature = signature;
    for (const { label, onClick } of buttons) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ui-button text-xs';
        button.textContent = label;
        button._onClick = onClick;
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                await button._onClick();
            } finally {
                button.disabled = false;
            }
            // The action may have replaced its own button; keep focus nearby.
            if (!button.isConnected && (document.activeElement === document.body || !document.activeElement)) {
                (els.aggregateActions.querySelector('button') || els.resourcesSection)?.focus({ preventScroll: true });
            }
        });
        els.aggregateActions.appendChild(button);
    }
    if (hadFocus) (els.aggregateActions.querySelector('button') || els.resourcesSection)?.focus({ preventScroll: true });
}

function resetAggregateModule() {
    aggregateState = null;
    if (!els.aggregatePanel) return;
    els.aggregatePanel.hidden = true;
    linkListRenders.delete(els.aggregateList);
    clearNode(els.aggregateList);
    clearNode(els.aggregateActions);
    delete els.aggregateActions.dataset.signature;
    els.aggregateSummary.removeAttribute('aria-busy');
    setText(els.aggregateSummary, '');
    setResourceCount(els.aggregateList, 0);
    updateResourceToolbar();
}

function aggregateSummaryText(meta, duplicates, results) {
    const available = meta.available ?? results.filter(item => item.status === 'available').length;
    const passcodeRequired = meta.passcodeRequired ?? results.filter(item => item.status === 'passcode_required').length;
    const parts = [`聚合源返回 ${meta.found ?? 0} 条`, `标题匹配 ${meta.matched ?? 0} 条`, `核验可用 ${available} 条`];
    if (passcodeRequired) parts.push(`${passcodeRequired} 条需要提取码`);
    if (duplicates) parts.push(`${duplicates} 条已在上方其他来源中`);
    if (meta.contentPending) parts.push(`${meta.contentPending} 条内容待读取`);
    const failed = Object.entries(meta.providers || {}).filter(([, value]) => value.status !== 'ok');
    if (failed.length) parts.push(`${failed.map(([name]) => name === 'pansousuo' ? '盘搜索' : 'PanSou').join('、')}暂未返回`);
    const hidden = AGGREGATE_HIDDEN_LABELS
        .map(([label, reasons]) => [label, reasons.reduce((sum, reason) => sum + (Number(meta.hidden?.[reason]) || 0), 0)])
        .filter(([, count]) => count > 0)
        .map(([label, count]) => `${label} ${count}`);
    if (hidden.length) parts.push(`已隐藏：${hidden.join('、')}`);
    // Not yet checked and checked without an answer both still need a check.
    const pending = (Number(meta.unchecked) || 0) + (Number(meta.unknown) || 0);
    if (pending) parts.push(`${pending} 条待核验`);
    return parts.join(' · ');
}

function aggregateSourceLabel(source) {
    if (source === 'index:pansousuo') return '盘搜索';
    const [kind, name] = typeof source === 'string' ? source.split(':') : [];
    if (!name) return '';
    return kind === 'tg' ? `频道 @${name}` : `聚合 ${name}`;
}

function aggregateTags(item) {
    const tags = [];
    if (item.status === 'available') {
        // The same wording as every other Quark link on the page.
        const content = Array.isArray(item.entries) ? { items: Number(item.totalItems) || item.entries.length, names: item.entries.map(entry => entry.name) } : null;
        const outcome = describeQuarkContent(Boolean(item.passcodeVerified), content);
        tags.push({ text: outcome.label, tone: outcome.tone });
    } else if (item.status === 'passcode_required') tags.push({ text: '需要提取码', tone: 'status' });
    else tags.push({ text: '未能确认', tone: 'status' });
    if (item.contentMatch) tags.push({ text: '内容匹配', tone: 'match' });
    return tags;
}

function aggregateContentText(item) {
    const entries = Array.isArray(item.entries) ? item.entries : [];
    const names = entries.slice(0, 2).map(entry => entry.name).filter(Boolean);
    const extra = Number(item.totalItems) > names.length ? ` 等 ${item.totalItems} 项` : '';
    return [
        names.length ? `内容：${names.join('、')}${extra}` : '',
        aggregateSourceLabel(item.source),
        typeof item.datetime === 'string' ? item.datetime.slice(0, 10) : ''
    ].filter(Boolean).join(' · ');
}

function renderAggregate(retry, revealFocus = false) {
    const data = aggregateState?.data;
    if (!els.aggregatePanel || !data) return;
    els.aggregatePanel.hidden = false;
    // The other columns list their own Quark links; show only what is new here.
    const direct = new Map();
    for (const id of RESOURCE_LIST_IDS) {
        if (id === 'aggregateList') continue;
        for (const item of linkListRenders.get(els[id])?.items || []) {
            const url = toSafeHttpUrl(item?.url);
            if (!url) continue;
            const key = quarkShareId(url) || url;
            if (!direct.has(key)) direct.set(key, new Set());
            direct.get(key).add(formatQuarkCopyText(item));
        }
    }
    const all = Array.isArray(data.results) ? data.results : [];
    const items = all.filter(item => {
        const existing = direct.get(quarkShareId(item.url) || item.url);
        return !existing || (item.passcodeVerified && !existing.has(formatQuarkCopyText(item)));
    });
    const meta = data.meta || {};
    // A live region re-announces every write; write only when it changes.
    // Only a failed update names the time, and the first locale call is slow.
    const lastSuccess = aggregateState.error && aggregateState.fetchedAt ? new Date(aggregateState.fetchedAt).toLocaleTimeString() : '';
    const status = aggregateState.error ? `本次聚合更新失败，显示上次结果${lastSuccess ? `（${lastSuccess}）` : ''} · ` : '';
    const summary = status + aggregateSummaryText(meta, all.length - items.length, all);
    els.aggregateSummary.removeAttribute('aria-busy');
    if (els.aggregateSummary.textContent !== summary) setText(els.aggregateSummary, summary);
    // Say why the list is empty: every share may already be listed above.
    const emptyLabel = all.length > 0 ? '聚合源找到的分享都已在上方其他来源中'
        : Number(meta.unchecked) > 0 ? '有候选分享待核验，暂无可展示的链接'
            : meta.matched ? '匹配到的分享不符合展示条件，原因见上方统计'
                : '聚合源暂未找到这部作品的夸克分享';
    const options = {
        emptyLabel,
        itemClass: 'link-item',
        cardClass: 'link-row',
        iconName: 'globe',
        iconClass: 'res-icon h-4 w-4 shrink-0 mt-1',
        metaClass: 'mt-2 text-xs font-mono text-cinema-400 break-all',
        metaText: item => item.url.replace(/^https?:\/\//, ''),
        titleText: item => item.shareTitle || item.title || '夸克分享',
        detailText: item => (formatQuarkCopyText(item) ? `提取码：${formatQuarkCopyText(item)}` : ''),
        sourceText: aggregateContentText,
        tags: aggregateTags,
        actionLabel: item => (formatQuarkCopyText(item) ? '复制提取码' : ''),
        onAction: item => copyQuarkShare(item, copyText),
        initialLimit: 6
    };
    renderLinkCards(els.aggregateList, items, options, revealFocus);
    const actions = [];
    // The public index answers with very different amounts from one call to the next.
    if (Object.values(meta.providers || {}).some(provider => provider.status !== 'ok') && retry) {
        actions.push({ label: '重试聚合来源', onClick: () => retry({ resume: true }) });
    } else if ((meta.found ?? 0) < 5 && retry) actions.push({ label: '聚合源返回偏少，重新搜索', onClick: () => retry({ refresh: true }) });
    // Unchecked, unanswered and unread shares all resume the same way.
    const resumable = (Number(meta.unchecked) || 0) + (Number(meta.unknown) || 0) + (Number(meta.contentPending) || 0);
    if (resumable > 0 && retry) actions.push({ label: `继续核验（${resumable} 条）`, onClick: () => retry({ resume: true }) });
    setAggregateActions(...actions);
}

function renderAggregateLoading() {
    if (!els.aggregatePanel) return;
    els.aggregatePanel.hidden = false;
    // Busy while checking: the progress line is for sighted users; the
    // result is what a screen reader should announce.
    els.aggregateSummary.setAttribute('aria-busy', 'true');
    setText(els.aggregateSummary, '正在聚合搜索并逐条核验分享，通常需要几秒…');
    clearNode(els.aggregateActions);
    renderResourceStatus(els.aggregateList, {
        title: '正在核验夸克分享', detail: '检查链接是否有效、提取码能否通过，并读取分享内容',
        iconName: 'globe', iconClass: 'text-accent-gold'
    });
}

function renderAggregateError(retry) {
    if (!els.aggregatePanel) return;
    els.aggregatePanel.hidden = false;
    els.aggregateSummary.removeAttribute('aria-busy');
    setText(els.aggregateSummary, '');
    clearNode(els.aggregateActions);
    renderResourceStatus(els.aggregateList, {
        title: '聚合搜索暂时不可用', detail: '第三方聚合源没有响应，不影响上面的资源；稍后重试通常即可恢复',
        iconName: 'globe', iconClass: 'text-accent-gold', isLoading: false,
        actionLabel: '重试聚合搜索', onAction: () => retry({ refresh: true })
    });
}

async function loadAggregate(candidate, searchId, searchOptions, loadId, { refresh = false, resume = false, auto = false } = {}) {
    if (!els.aggregatePanel || !isActiveSearch(searchId, loadId)) return;
    const query = candidate.title || candidate.originalTitle;
    const queryKey = resourceQueryKey(candidate);
    const identity = { mediaId: candidate.id, mediaType: candidate.mediaType, year: candidate.year };
    const isCurrent = () => isActiveSearch(searchId, loadId) && resourceQueryKey(candidate) === queryKey;
    const retry = options => loadAggregate(candidate, searchId, searchOptions, loadId, options);
    // A retry of the forum scan keeps a good result, or the request still
    // running for this load, instead of searching again; its retry control
    // moves to the current request.
    if (!refresh && !resume && aggregateState?.queryKey === queryKey
        && (aggregateState.data || aggregateState.pendingSignal === searchOptions.signal)) {
        aggregateState.retry = retry;
        if (aggregateState.data) renderAggregate(retry);
        return;
    }
    const requestId = ++aggregateRequestSeq;
    const isNewest = () => isCurrent() && requestId === aggregateRequestSeq;
    const previous = aggregateState?.queryKey === queryKey ? aggregateState : null;
    aggregateState = { queryKey, data: previous?.data, fetchedAt: previous?.fetchedAt, retry, pendingSignal: searchOptions.signal };
    if (!aggregateState.data) renderAggregateLoading();
    try {
        const data = await ResourceAPI.aggregate(query, searchOptions, { refresh, resume, identity });
        if (!isNewest()) return;
        if (!data || data.enabled === false) {
            resetAggregateModule();
            return;
        }
        aggregateState = { queryKey, data, retry, fetchedAt: Date.now() };
        renderAggregate(retry);
        updateResourceToolbar();
        // One call cannot check every candidate; finish the rest unasked, once.
        if (!refresh && !resume && Number(data.meta?.unchecked) > 0) void retry({ resume: true, auto: true });
    } catch (error) {
        if (error?.name === 'AbortError' || !isNewest()) return;
        // A failed request must not stop the next scan retry from asking again.
        if (aggregateState) aggregateState.pendingSignal = null;
        console.debug('Aggregate search skipped:', error);
        // Keep an earlier result if a refresh fails. A follow-up nobody asked
        // for has nothing to report: its button is still there.
        if (aggregateState?.data) {
            if (auto) return;
            aggregateState.error = true;
            renderAggregate(retry);
        } else renderAggregateError(retry);
    }
}

// "频道 @name" for a post in a public Telegram channel.
function channelLabel(url) {
    const name = /^https:\/\/t\.me\/s\/([A-Za-z][A-Za-z0-9_]{4,31})\/\d+$/.exec(url || '')?.[1];
    return name ? `频道 @${name}` : '';
}

// Sources whose own column lists the Quark links found in their posts. The
// forum links (By669, WPZY) stay in the 夸克直链 column.
const SOURCE_SHARE_COLUMNS = ['zuidouyin', 'quarkChannel'];

function resourcePagesFor(resourceResult) {
    const pages = resourceResultState?.result === resourceResult ? resourceResultState.pages : resourceResult.resourceMeta?.pages;
    return Array.isArray(pages) ? pages : [];
}

// The Quark links each source's posts produced, with the reconciled passcode
// of the combined list where the same share appears there.
function sharesBySource(resourceResult) {
    const pages = resourcePagesFor(resourceResult);
    const combined = new Map(reconcileResourceShares(pages).map(item => [item.url, item]));
    const bySource = new Map();
    for (const page of pages) {
        const source = page?.source || '';
        if (!bySource.has(source)) bySource.set(source, new Map());
        const shares = bySource.get(source);
        for (const item of Array.isArray(page.quarkUrls) ? page.quarkUrls : []) {
            if (!item?.url || shares.has(item.url)) continue;
            const { title, url, password, sourceUrl, sourceTitle } = combined.get(item.url);
            shares.set(url, {
                title: title || page.title, url, ...(password ? { password } : {}),
                sourceUrl: sourceUrl || page.url, sourceTitle: sourceTitle || page.title, _postUrl: page.url
            });
        }
    }
    return bySource;
}

// A source column: the Quark links its posts held, checked like every other
// link, then any of its posts that held none (so the post can still be read).
function renderSourceShares(container, shares, posts, newUrls, signal, { emptyLabel }) {
    const postsWithShares = new Set(shares.map(share => share._postUrl));
    const items = [...shares, ...(Array.isArray(posts) ? posts : []).filter(post => post?.url && !postsWithShares.has(post.url))];
    renderLinkCards(container, items, {
        emptyLabel,
        itemClass: 'link-item',
        cardClass: 'link-row',
        iconName: 'cloud',
        iconClass: 'res-icon h-4 w-4 shrink-0 mt-1',
        metaClass: 'mt-2 text-xs font-mono text-cinema-400 break-all',
        metaText: item => (quarkShareId(item.url) ? item.url.replace(/^https?:\/\//, '') : `原帖 · ${safeHostname(item.url)}`),
        titleText: item => item.title || '夸克分享',
        detailText: item => (formatQuarkCopyText(item) ? `提取码：${formatQuarkCopyText(item)}` : ''),
        sourceText: item => channelLabel(item.sourceUrl || item.url)
            || (item.sourceTitle && item.sourceTitle !== item.title ? `原帖：${item.sourceTitle}` : ''),
        actionLabel: item => (formatQuarkCopyText(item) ? '复制提取码' : ''),
        onAction: item => copyQuarkShare(item, copyText),
        newUrls,
        probeSignal: signal,
        initialLimit: 6
    });
}

// 夸克直链 keeps the forum links; a share only found by a source with its own
// column is listed there instead of twice. Every path that fills 夸克直链
// (a scan, a star change) goes through here.
function forumQuarkUrls(resourceResult, bySource = sharesBySource(resourceResult)) {
    const sourceShares = source => [...(bySource.get(source)?.values() || [])];
    const forumUrls = new Set([...bySource].filter(([source]) => !SOURCE_SHARE_COLUMNS.includes(source))
        .flatMap(([, shares]) => [...shares.keys()]));
    const sourceOnly = new Set(SOURCE_SHARE_COLUMNS.flatMap(sourceShares).map(share => share.url).filter(url => !forumUrls.has(url)));
    return (resourceResult.quarkUrls || []).filter(item => !sourceOnly.has(item.url));
}

function renderResourceLists(resourceResult, newUrls, signal) {
    const { resources, zuidouyinResources, wpzysResources, quarkChannelResources, resourceMeta } = resourceResult;
    const bySource = sharesBySource(resourceResult);
    const sourceShares = source => [...(bySource.get(source)?.values() || [])];
    renderResourceList(els.resourceList, resources, newUrls, resourceMeta?.providers?.by669 === 'failed');
    if (resourceMeta?.providers?.zuidouyin === 'failed' && !zuidouyinResources.length) {
        renderResourceList(els.zuidouyinResourceList, [], newUrls, true);
    } else {
        renderSourceShares(els.zuidouyinResourceList, sourceShares('zuidouyin'), zuidouyinResources, newUrls, signal, { emptyLabel: '暂未匹配到醉都音资源' });
    }
    const channelShares = sourceShares('quarkChannel');
    els.quarkChannelResourceList.closest('section').hidden = !quarkChannelResources.length && !channelShares.length;
    renderSourceShares(els.quarkChannelResourceList, channelShares, quarkChannelResources, newUrls, signal, { emptyLabel: '暂未匹配到频道资源' });
    renderWpzysResourceList(wpzysResources, resourceMeta, newUrls);
    renderQuarkUrls(forumQuarkUrls(resourceResult, bySource), newUrls, signal);
    // The forum scan's Quark links decide which aggregate results are new.
    if (aggregateState?.data) renderAggregate(aggregateState.retry);
    return resources.length + zuidouyinResources.length + wpzysResources.length + quarkChannelResources.length;
}

function renderResourceResult({ result: resourceResult, newUrls, refreshFailed }, onRetry, signal) {
    const totalSources = renderResourceLists(resourceResult, newUrls, signal);
    if (refreshFailed) {
        setResourceStatus('资源刷新失败，已保留上次的结果');
        renderResourceNotice(resourceResult, totalSources, onRetry, { refreshFailed });
        return;
    }
    if (resourceResult.partial || resourceResult.resourceMeta?.partial) renderResourceNotice(resourceResult, totalSources, onRetry);
    else hideResourceNotice();
    updateCompletedResourceStatus({ result: resourceResult, newUrls });
}

function updateCompletedResourceStatus({ result, newUrls, refreshPending, refreshFailed }) {
    if (refreshPending || refreshFailed) return;
    const update = newUrls?.size ? `本次新增 ${newUrls.size} 条` : '暂无新增';
    const partial = result.partial || result.resourceMeta?.partial;
    const totalSources = result.resources.length + result.zuidouyinResources.length + result.wpzysResources.length + result.quarkChannelResources.length;
    const attempted = Number(result.resourceMeta?.attemptedPages);
    const completion = partial ? '资源扫描部分完成'
        : Number.isFinite(attempted) && attempted < totalSources
            ? `已扫描 ${attempted}/${totalSources} 个来源，未扫描的帖子仍可直接打开`
            : '资源扫描完成';
    // The disclosure already explains an incomplete scan below the filters.
    const status = partial ? (newUrls ? update : '资源扫描部分完成，已保留可用结果')
        : newUrls ? `${completion}，${update}` : completion;
    setResourceStatus(status, false, Boolean(newUrls));
}

function scheduleResourceLoad(candidate, searchId, searchOptions, loadId) {
    if (resourceResultState?.queryKey === resourceQueryKey(candidate)) {
        if (resourceResultState.refreshPending) {
            renderResourceLists(resourceResultState.result, resourceResultState.newUrls, searchOptions.signal);
            beginResourceLoad(candidate, searchId, searchOptions, loadId, { useCache: false });
            return;
        }
        resourceLoadStarted = true;
        // Detail retries rotate the load ID and abort signal. Bind the
        // retained data and its retry controls to the current request.
        renderResourceResult(resourceResultState, createResourceRetry(candidate, searchId, searchOptions, loadId), searchOptions.signal);
        void loadAggregate(candidate, searchId, searchOptions, loadId);
        return;
    }
    resourceLoadStarted = false;
    if (aggregateState?.queryKey !== resourceQueryKey(candidate)) resetAggregateModule();
    for (const id of RESOURCE_LIST_IDS) {
        const container = els[id];
        if (container) delete container.dataset.expanded;
    }
    // Most visitors come for the links, and the details are already on
    // screen: start the scan now rather than wait for the section to scroll in.
    beginResourceLoad(candidate, searchId, searchOptions, loadId);
}

const RESOURCE_FRESH_SCAN_MS = 10 * 60 * 1000;

// Complete, or incomplete only because some forum posts are restricted to
// replies or VIP members: a rescan cannot read those either.
function isFreshCompleteScan(snapshot) {
    const meta = snapshot?.resourceMeta;
    const scannedAt = Number(meta?.scannedAt);
    const age = Date.now() - scannedAt;
    if (!meta || meta.stale || !Number.isFinite(scannedAt) || age < -60_000 || age >= RESOURCE_FRESH_SCAN_MS) return false;
    if (snapshot.partial === false && meta.partial === false) return true;
    const count = value => Number(value) || 0;
    return Object.values(meta.providers || {}).every(status => status === 'ok')
        && !(meta.failedChannels?.length) && Object.keys(meta.providerIssues || {}).length === 0
        && count(meta.loginRequiredPages) === 0
        && count(meta.failedPages) === count(meta.restrictedPages)
        && count(meta.attemptedPages) >= count(meta.selectedPages);
}

async function loadResources(candidate, searchId, searchOptions, loadId, useCache) {
    if (!isActiveSearch(searchId, loadId)) return;
    const query = candidate.title || candidate.originalTitle;
    const queryKey = resourceQueryKey(candidate);
    const identity = { mediaId: candidate.id, mediaType: candidate.mediaType, year: candidate.year };
    const isCurrent = () => isActiveSearch(searchId, loadId) && resourceQueryKey(candidate) === queryKey;
    const retry = createResourceRetry(candidate, searchId, searchOptions, loadId);
    // The aggregate module loads on its own, in parallel with the forum scan.
    void loadAggregate(candidate, searchId, searchOptions, loadId);

    try {
        if (useCache && resourceResultState?.queryKey !== queryKey) {
            // Read the previous snapshot before starting a scan which could
            // replace it. A miss never starts a second scan on the Worker.
            const cached = await ResourceAPI.search(query, searchOptions, { cacheOnly: true, identity }).catch(() => null);
            if (!isCurrent()) return;
            if (Array.isArray(cached?.quarkUrls) && isFreshCompleteScan(cached)) {
                // Scanned completely a few minutes ago: another scan would find
                // the same links and only keep the visitor waiting.
                resourceResultState = { ...mergeResourceState(null, cached, starredLinks), queryKey, refreshPending: false, refreshFailed: false };
                renderResourceResult(resourceResultState, retry, searchOptions.signal);
                return;
            }
            if (Array.isArray(cached?.quarkUrls)) {
                resourceResultState = { ...mergeResourceState(null, cached, starredLinks), queryKey, refreshPending: true };
                renderResourceLists(resourceResultState.result, null, searchOptions.signal);
                setResourceStatus('正在重新扫描，先显示上次找到的资源…', true, true);
            }
        }
        const resourceResult = await ResourceAPI.search(query, searchOptions, { refresh: true, identity });
        if (!resourceResult) throw new Error('资源服务返回了空结果');
        if (!isCurrent()) return;
        const previous = resourceResultState?.queryKey === queryKey ? resourceResultState : null;
        const refreshFailed = Boolean(resourceResult.resourceMeta?.stale);
        const merged = refreshFailed && previous ? previous : mergeResourceState(previous, resourceResult, starredLinks);
        const comparedWith = refreshFailed ? previous?.comparedWith : previous && { result: previous.result, pages: previous.pages };
        resourceResultState = {
            ...merged, queryKey, comparedWith, refreshFailed, refreshPending: false,
            newUrls: refreshFailed ? previous?.newUrls : previous && newResourceUrls(previous.result, merged.result, previous.pages)
        };
        for (const check of quarkChecksBySignal.get(searchOptions.signal)?.checks.values() || []) {
            if (check.needsRetry) Object.assign(check, { expiresAt: 0, needsRetry: false, retried: false });
        }
        renderResourceResult(resourceResultState, retry, searchOptions.signal);
    } catch (error) {
        if (error?.name === 'AbortError') return;
        if (!isCurrent()) return;
        if (resourceResultState?.queryKey === queryKey) {
            resourceResultState.refreshFailed = true;
            resourceResultState.refreshPending = false;
            renderResourceResult(resourceResultState, retry, searchOptions.signal);
        } else {
            renderResourceErrorStates(retry);
        }
        console.debug('Resource enrichment skipped:', error);
    }
}

function startPosterFallback(candidate, enrichmentQuery, viewModel, searchId, searchOptions, loadId) {
    setEnrichmentStatus(els.posterStatus, viewModel.posterUrl ? '海报已加载' : '正在查找备用海报…', true);
    const posterContext = createPosterContext(candidate, enrichmentQuery, viewModel, searchId, searchOptions, loadId);
    const identity = selectedPosterOptions(candidate, viewModel, searchOptions);
    return PosterAPI.getPoster(enrichmentQuery, candidate.year, identity).then(result => {
        if (!isActiveSearch(searchId, loadId)) return;
        const posterResult = matchSelectedPosterResult(result, identity);
        if (!posterResult) {
            setEnrichmentStatus(els.posterStatus, viewModel.posterUrl ? '海报已加载' : '暂无备用海报');
            return;
        }
        const safePoster = toSafeImageUrl(posterResult.poster);
        const addedPoster = !viewModel.posterUrl && safePoster;
        if (addedPoster) {
            viewModel.posterUrl = safePoster;
            viewModel.posterSource = 'fallback';
            loadPoster(safePoster, viewModel.title, posterContext);
        }
        setEnrichmentStatus(
            els.posterStatus,
            addedPoster ? '已找到备用海报' : viewModel.posterUrl ? '海报已加载' : '暂无备用海报'
        );
    }).catch(error => {
        if (error?.name === 'AbortError') return;
        if (isActiveSearch(searchId, loadId)) setEnrichmentStatus(els.posterStatus, viewModel.posterUrl ? '海报已加载' : '暂无备用海报');
        console.debug('Poster enrichment skipped:', error);
    });
}

function startMetadataEnrichments(candidate, query, viewModel, searchId, searchOptions, loadId) {
    const enrichmentQuery = candidate.title || candidate.originalTitle || query;
    setEnrichmentStatus(els.wikiStatus, '正在补充中文 Wikipedia 简介…', true);

    const douban = DoubanAPI.search(enrichmentQuery, searchOptions).then(async doubanSearchResult => {
        if (!isActiveSearch(searchId, loadId)) return;
        const doubanCandidates = Array.isArray(doubanSearchResult) ? doubanSearchResult : [];
        const doubanMatch = pickBestDoubanMatch(
            doubanCandidates, enrichmentQuery, candidate.year, candidate.originalTitle
        );
        if (doubanMatch && doubanMatch.id) {
            const doubanResult = await DoubanAPI.getDetail(doubanMatch.id, searchOptions).catch(error => {
                if (error?.name === 'AbortError') throw error;
                return null;
            });
            if (!isActiveSearch(searchId, loadId) || !doubanResult) return;
            if (doubanResult.imdbId && viewModel.detail?.imdbId && doubanResult.imdbId !== viewModel.detail.imdbId) return;
            viewModel.doubanRating = doubanResult.rating;
            viewModel.doubanVotes = doubanResult.votes || 0;
            viewModel.doubanImdbId = doubanResult.imdbId || null;
            renderBackupDoubanRating(viewModel.doubanRating);
            // Douban genres (灾难, 战争, 悬疑 …) fill gaps in TMDB's genre list.
            const mergedGenres = normalizeGenres(viewModel.genres, doubanResult.genres);
            if (mergedGenres.length > viewModel.genres.length) {
                viewModel.genres = mergedGenres;
                renderGenres(viewModel.genres);
            }
            renderViewModelScore(viewModel);
        }
    }).catch(error => { if (error?.name !== 'AbortError') console.debug('Douban enrichment skipped:', error); });

    const wiki = WikiAPI.getSummary(enrichmentQuery, {
        ...searchOptions, mediaType: candidate.mediaType, year: candidate.year, mediaId: candidate.id
    }).then(wikiResult => {
        if (!isActiveSearch(searchId, loadId)) return;
        const hasWiki = Boolean(wikiResult?.extract);
        if (hasWiki) {
            viewModel.summary = wikiResult.extract;
            viewModel.overviewSource = 'ZH.WIKIPEDIA';
            renderSynopsis(viewModel.overviewSource, viewModel.summary);
            renderViewModelScore(viewModel);
        }
        setEnrichmentStatus(els.wikiStatus, hasWiki ? '已补充中文 Wikipedia 简介'
            : viewModel.overviewSource === 'ZH.WIKIPEDIA' ? '本次未能更新，已保留已有中文 Wikipedia 简介' : '暂无中文 Wikipedia 补充');
    }).catch(error => {
        if (error?.name === 'AbortError') return;
        if (isActiveSearch(searchId, loadId)) setEnrichmentStatus(els.wikiStatus, viewModel.overviewSource === 'ZH.WIKIPEDIA'
            ? '本次未能更新，已保留已有中文 Wikipedia 简介' : '暂无中文 Wikipedia 补充');
        console.debug('Wiki enrichment skipped:', error);
    });

    void Promise.allSettled([douban, wiki]).then(() => {
        if (isActiveSearch(searchId, loadId)) els.scoreShortcut.setAttribute('aria-busy', 'false');
    });

    if (!viewModel.posterUrl && !viewModel.detail) void startPosterFallback(candidate, enrichmentQuery, viewModel, searchId, searchOptions, loadId);
    else setEnrichmentStatus(els.posterStatus, viewModel.posterUrl ? '海报已加载' : '暂无可用海报');
}

function startEnrichments(candidate, query, viewModel, searchId, searchOptions, loadId, detailPromise = Promise.resolve()) {
    void detailPromise
        .then(() => {
            if (isActiveSearch(searchId, loadId)) {
                scheduleResourceLoad(candidate, searchId, searchOptions, loadId);
                startMetadataEnrichments(candidate, query, viewModel, searchId, searchOptions, loadId);
            }
        })
        .catch(error => {
            if (error?.name !== 'AbortError') console.debug('Detail enrichment gate skipped:', error);
        });
}

async function loadCandidateDetails(candidate, query, searchId, searchOptions, { isRetry = false, historyMode = 'push', deferEnrichments = false, requestedSeason = null } = {}) {
    if (!isActiveSearch(searchId)) return;

    const requestedType = candidate?.mediaType || candidate?.type || null;
    const retained = isRetry && activeDetailState?.searchId === searchId
        && Number(activeDetailState.candidate.id) === Number(candidate.id)
        && (!requestedType || requestedType === activeDetailState.candidate.mediaType)
        ? activeDetailState : null;
    const loadId = ++currentCandidateLoadId;
    const candidateOptions = createCandidateRequestOptions(searchOptions);
    resourceLoadStarted = false;
    if (!retained) {
        if (resourceFilter !== 'unopened') resourceFilter = 'all';
        resourceResultState = null;
        resetAggregateModule();
    }
    const selectedCandidate = {
        ...(retained?.candidate || candidate),
        mediaType: retained?.candidate.mediaType || requestedType
    };
    if (!isRetry && historyMode === 'push') pushDetailHistory(selectedCandidate, { season: requestedSeason });
    setSearching(true);
    if (!retained) resetRatingBoxes();
    setEnrichmentStatus(els.wikiStatus, '等待详情确认后补充简介');
    setEnrichmentStatus(els.posterStatus, '等待详情确认后补充数据');
    els.scoreShortcut.setAttribute('aria-busy', 'true');
    hideCandidatePicker();
    hideActorResults();
    els.error.classList.add('hidden');
    if (isRetry) {
        showDataNotice({
            title: '正在重新加载详情',
            detail: '保留当前结果，正在向 TMDB 请求完整资料。'
        });
    } else {
        els.results.classList.add('hidden');
        els.loading.classList.remove('hidden');
    }

    const viewModel = retained?.viewModel || buildTmdbViewModel(selectedCandidate, null, null, null);
    viewModel.candidate = selectedCandidate;
    // The previous load's abort signal also cancels any pending poster lookup.
    // Keep usable images, but do not retain an abandoned broken-image request.
    if (retained && viewModel.posterFallbackPending) {
        viewModel.posterFallbackPending = false;
        if (viewModel.failedPosterUrls.has(viewModel.posterUrl)) viewModel.posterUrl = null;
    }
    activeDetailState = { searchId, candidate: selectedCandidate, viewModel, requestedSeason, detailConfirmed: Boolean(viewModel.detail), sessionOptions: searchOptions };
    renderFavoriteToggle();
    const enrichmentQuery = selectedCandidate.title || selectedCandidate.originalTitle || query;
    const posterContext = createPosterContext(selectedCandidate, enrichmentQuery, viewModel, searchId, candidateOptions, loadId);
    renderViewModel(viewModel, posterContext);
    renderBackupDoubanRating(viewModel.doubanRating);
    if (!isRetry || !resourceResultState) {
        setResourceStatus('等待详情确认后扫描资源');
        renderResourcesAwaitingDetails();
        hideResourceNotice();
    }

    els.results.classList.remove('hidden');
    els.loading.classList.add('hidden');
    setSearchStatus(deferEnrichments ? '正在确认链接对应的 TMDB 条目' : `已找到“${viewModel.title}”，正在补充详情`);
    setSearching(false);
    scrollToVisible(els.results);
    focusResultHeading();

    const detailOptions = requestedSeason === null ? candidateOptions : { ...candidateOptions, season: requestedSeason };
    const detailPromise = TmdbAPI.getDetail(selectedCandidate.id, selectedCandidate.mediaType, detailOptions)
        .then(tmdbDetail => {
            if (!isActiveSearch(searchId, loadId)) return null;

            const existingPoster = viewModel.posterUrl;
            const existingPosterSource = viewModel.posterSource;
            const failedPosterUrls = viewModel.failedPosterUrls;
            const posterFallbackPending = viewModel.posterFallbackPending;
            const existingDoubanRating = viewModel.doubanRating;
            const existingDoubanVotes = viewModel.doubanVotes;
            const existingDoubanImdbId = viewModel.doubanImdbId;
            const previousQueryKey = resourceQueryKey(selectedCandidate);
            const previousSynopsis = { summary: viewModel.summary, source: viewModel.overviewSource };
            const detailViewModel = buildTmdbViewModel(selectedCandidate, tmdbDetail, null, null);
            Object.assign(viewModel, detailViewModel);
            viewModel.failedPosterUrls = failedPosterUrls;
            viewModel.posterFallbackPending = posterFallbackPending;
            const detailPoster = toSafeImageUrl(tmdbDetail.poster);
            if (existingPoster && (existingPosterSource === 'fallback' || posterFallbackPending)
                && (!detailPoster || failedPosterUrls.has(detailPoster))) {
                viewModel.posterUrl = existingPoster;
                viewModel.posterSource = existingPosterSource;
            } else if (failedPosterUrls.has(viewModel.posterUrl)) {
                viewModel.posterUrl = null;
            }
            if (viewModel.posterUrl !== existingPoster) viewModel.posterFallbackPending = false;
            if (existingDoubanRating !== undefined) {
                if (tmdbDetail.imdbId && existingDoubanImdbId && existingDoubanImdbId !== tmdbDetail.imdbId) {
                    delete viewModel.doubanRating;
                    delete viewModel.doubanVotes;
                    delete viewModel.doubanImdbId;
                } else {
                    viewModel.doubanRating = existingDoubanRating;
                    viewModel.doubanVotes = existingDoubanVotes;
                    viewModel.doubanImdbId = existingDoubanImdbId || null;
                }
            }
            Object.assign(selectedCandidate, {
                title: tmdbDetail.title,
                originalTitle: tmdbDetail.originalTitle,
                mediaType: tmdbDetail.mediaType,
                year: tmdbDetail.year
            });
            if (previousQueryKey === resourceQueryKey(selectedCandidate)) {
                if (previousSynopsis.source === 'ZH.WIKIPEDIA') {
                    viewModel.summary = previousSynopsis.summary;
                    viewModel.overviewSource = previousSynopsis.source;
                }
            } else {
                delete viewModel.doubanRating;
                delete viewModel.doubanVotes;
                delete viewModel.doubanImdbId;
            }
            renderBackupDoubanRating(viewModel.doubanRating);
            posterContext.enrichmentQuery = tmdbDetail.title || enrichmentQuery;
            posterContext.year = tmdbDetail.year || '';
            pushDetailHistory(selectedCandidate, { replace: true, season: requestedSeason });
            if (deferEnrichments) {
                if (els.input.value === query) els.input.value = viewModel.title;
            }
            renderViewModel(viewModel, posterContext, { isUpdate: true });
            if (deferEnrichments) {
                startEnrichments(selectedCandidate, query, viewModel, searchId, candidateOptions, loadId);
            }
            if (activeDetailState?.viewModel === viewModel) {
                activeDetailState.detailConfirmed = true;
                renderRecentWorks({ id: selectedCandidate.id, mediaType: selectedCandidate.mediaType, title: viewModel.title, season: requestedSeason });
                renderFavoriteToggle();
            }
            setSearchStatus(`已找到“${viewModel.title}”，详情已加载`);
            hideDataNotice();
            return tmdbDetail;
        })
        .catch(error => {
            if (error?.name === 'AbortError') throw error;
            if (isActiveSearch(searchId, loadId)) {
                const seasonMissing = Boolean(requestedSeason) && error?.status === 404 && error.code === 'season_not_found';
                setSearchStatus(deferEnrichments ? '该链接的详情尚未确认，请重试或重新搜索' : `已找到“${viewModel.title}”，基础信息已加载`);
                const entryMissing = !seasonMissing && error?.status === 404;
                if (deferEnrichments) {
                    // The title came from the link itself; until TMDB confirms
                    // the entry, it must not stand as the page heading.
                    els.scoreShortcut.setAttribute('aria-busy', 'false');
                    setText(els.title, seasonMissing ? '所选季度不存在' : entryMissing ? '条目不存在' : '作品尚未确认');
                    setPageTitle();
                }
                const reload = options => loadCandidateDetails(selectedCandidate, query, searchId, searchOptions, { isRetry: true, historyMode: 'none', ...options });
                showDataNotice({
                    // Only a 404 means the season or entry is missing; timeouts and
                    // outages are retryable. Retrying a 404 would repeat it.
                    title: seasonMissing ? `未找到第 ${requestedSeason} 季` : entryMissing ? '条目不存在' : 'TMDB 详情暂时不可用',
                    detail: seasonMissing ? error.message : entryMissing
                        ? '该 TMDB 条目不存在或已被移除，请重新搜索片名。'
                        : deferEnrichments
                            ? '链接对应的详情尚未确认，未加载补充评分、简介或资源。请重试，或重新搜索片名。'
                            : retained ? '详情更新失败，已保留当前资料、简介和补充评分，可稍后重试。'
                                : '当前显示搜索结果中的基础信息，评分和季集数据可能不完整。',
                    actionLabel: seasonMissing ? '查看全剧' : entryMissing ? '' : '重试详情',
                    onAction: seasonMissing
                        ? () => reload({ deferEnrichments: false, requestedSeason: null })
                        : entryMissing ? null : () => reload({ deferEnrichments, requestedSeason }),
                    tone: 'error'
                });
            }
            console.debug('TMDB detail skipped:', error);
            return null;
        });

    if (!deferEnrichments) startEnrichments(selectedCandidate, query, viewModel, searchId, candidateOptions, loadId, detailPromise);
    await detailPromise;
}

const FAVORITES_KEY = 'iplay_favorites';
const FAVORITES_LIMIT = 30;

function readFavorites() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) || '[]');
        return Array.isArray(stored)
            ? stored.filter(item => item && Number.isSafeInteger(item.id) && item.id > 0
                && (item.mediaType === 'movie' || item.mediaType === 'tv') && typeof item.title === 'string' && item.title)
                .slice(0, FAVORITES_LIMIT)
            : [];
    } catch {
        return [];
    }
}

function isFavorite(candidate) {
    return readFavorites().some(item => item.id === Number(candidate?.id) && item.mediaType === candidate?.mediaType);
}

function renderFavoriteToggle() {
    if (!els.favoriteToggle) return;
    const saved = Boolean(activeDetailState && isFavorite(activeDetailState.candidate));
    setText(els.favoriteToggleLabel, saved ? '已收藏' : '收藏');
    els.favoriteToggle.setAttribute('aria-pressed', String(saved));
    // Only a work TMDB confirmed can be saved: a share link's title is unverified.
    els.favoriteToggle.disabled = !activeDetailState?.detailConfirmed;
    // Say why the button cannot be used rather than leaving it greyed out.
    if (els.favoriteToggle.disabled && activeDetailState) els.favoriteToggle.title = '作品详情确认后才能收藏';
    else els.favoriteToggle.removeAttribute('title');
}

const nativeFavoritesPopover = typeof els.favoritesPanel.hidePopover === 'function';

function closeFavorites({ restoreFocus = false } = {}) {
    if (nativeFavoritesPopover) {
        els.favoritesPanel.hidePopover();
        return;
    }
    els.favoritesPanel.classList.remove('is-open');
    els.favoritesTrigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) els.favoritesTrigger.focus({ preventScroll: true });
}

function favoritesAreOpen() {
    return nativeFavoritesPopover
        ? els.favoritesPanel.matches(':popover-open')
        : els.favoritesPanel.classList.contains('is-open');
}

if (!nativeFavoritesPopover) {
    els.favoritesPanel.removeAttribute('popover');
    els.favoritesPanel.classList.add('favorites-fallback');
    els.favoritesTrigger.setAttribute('aria-expanded', 'false');
    els.favoritesTrigger.addEventListener('click', () => {
        if (favoritesAreOpen()) {
            closeFavorites();
            return;
        }
        els.favoritesPanel.classList.add('is-open');
        els.favoritesTrigger.setAttribute('aria-expanded', 'true');
        els.favoritesClose.focus({ preventScroll: true });
    });
    els.favoritesClose.addEventListener('click', () => closeFavorites({ restoreFocus: true }));
    document.addEventListener('click', event => {
        if (favoritesAreOpen() && !els.favoritesPanel.contains(event.target) && !els.favoritesTrigger.contains(event.target)) {
            closeFavorites();
        }
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !favoritesAreOpen()) return;
        event.preventDefault();
        closeFavorites({ restoreFocus: true });
    });
}

function renderFavorites() {
    renderFavoriteToggle();
    if (!els.favoriteList) return;
    clearNode(els.favoriteList);
    const favorites = readFavorites();
    els.favoritesEmpty.hidden = favorites.length > 0;
    els.favoriteCount.hidden = favorites.length === 0;
    setText(els.favoriteCount, favorites.length);
    els.favoriteCount.setAttribute('aria-label', `，共 ${favorites.length} 部`);
    favorites.forEach(item => {
        const row = document.createElement('li');
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'favorite-row';
        const title = document.createElement('span');
        title.className = 'min-w-0 wrap-anywhere font-semibold';
        title.textContent = item.title;
        const meta = document.createElement('span');
        meta.className = 'favorite-meta';
        meta.textContent = [item.mediaType === 'movie' ? '电影' : '剧集', item.year].filter(Boolean).join(' · ');
        chip.append(title, meta, createIcon('arrow', 'catalog-arrow'));
        chip.addEventListener('click', () => {
            closeFavorites({ restoreFocus: true });
            // Open through the same validated path as a shared link.
            const url = new URL(window.location.href);
            url.search = '';
            url.hash = '';
            url.searchParams.set('id', String(item.id));
            url.searchParams.set('type', item.mediaType);
            url.searchParams.set('title', item.title);
            // Opening the work already on screen needs nothing. Judge by what is
            // shown, not the address: a later search may have replaced the view.
            const shown = activeDetailState?.candidate;
            if (shown && Number(shown.id) === Number(item.id) && shown.mediaType === item.mediaType
                && activeDetailState.detailConfirmed && activeDetailState.requestedSeason === null
                && document.body.classList.contains('has-content')) return;
            const method = url.search === window.location.search ? 'replaceState' : 'pushState';
            setAppHistoryState(method, { kind: 'detail', id: item.id, mediaType: item.mediaType, season: null, title: item.title }, getAppHistoryUrl(url));
            void restoreUrlState();
        });
        row.appendChild(chip);
        els.favoriteList.appendChild(row);
    });
}

function toggleFavorite() {
    const candidate = activeDetailState?.candidate;
    if (!activeDetailState?.detailConfirmed) return;
    if (!candidate?.id || (candidate.mediaType !== 'movie' && candidate.mediaType !== 'tv')) return;
    const id = Number(candidate.id);
    const existing = readFavorites();
    const saved = existing.some(item => item.id === id && item.mediaType === candidate.mediaType);
    const next = saved
        ? existing.filter(item => !(item.id === id && item.mediaType === candidate.mediaType))
        : [{
            id,
            mediaType: candidate.mediaType,
            title: String(candidate.title || candidate.originalTitle || '未命名').slice(0, 120),
            year: candidate.year ? String(candidate.year).slice(0, 4) : ''
        }, ...existing].slice(0, FAVORITES_LIMIT);
    try {
        if (next.length) window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
        else window.localStorage.removeItem(FAVORITES_KEY);
    } catch {
        showToast('无法保存收藏：浏览器禁止本地存储');
        return;
    }
    renderFavorites();
    showToast(saved ? '已取消收藏' : '已添加到「我的收藏」');
}

// Searches replay a query. A viewed work must reopen the confirmed TMDB item.
const RECENT_WORKS_KEY = 'iplay_recent_works';

function readRecentWorks() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(RECENT_WORKS_KEY) || '[]');
        return Array.isArray(stored) ? stored : [];
    } catch {
        return [];
    }
}

function getStoredWorkSearch({ id, mediaType, title, season = null }) {
    const params = new window.URLSearchParams({ id, type: mediaType, title });
    if (season) params.set('season', season);
    return '?' + params;
}

// Opens a work the home page knows without a search.
function openStoredWork(work) {
    const url = new URL(getStoredWorkSearch(work), window.location.href);
    const method = url.search === window.location.search ? 'replaceState' : 'pushState';
    setAppHistoryState(method, { kind: 'detail', id: work.id, mediaType: work.mediaType, season: work.season || null, title: work.title }, getAppHistoryUrl(url));
    void restoreUrlState();
}

function renderRecentWorks(work) {
    const panel = document.getElementById('recentWorks');
    const list = document.getElementById('recentList');
    const items = readRecentWorks();
    if (work) items.unshift(work);
    const recent = [];
    for (const item of items) {
        if (!item || !/^[1-9]\d{0,11}$/.test(String(item.id)) || !['movie', 'tv'].includes(item.mediaType)
            || typeof item.title !== 'string' || !item.title.trim()) continue;
        const id = Number(item.id);
        const { mediaType } = item;
        if (recent.some(other => other.id === id && other.mediaType === mediaType)) continue;
        const season = mediaType === 'tv' && /^[1-9]\d?$/.test(String(item.season)) ? Number(item.season) : null;
        recent.push({ id, mediaType, title: item.title.trim(), season });
        if (recent.length === 5) break;
    }
    if (work) {
        try {
            window.localStorage.setItem(RECENT_WORKS_KEY, JSON.stringify(recent));
        } catch {
            // A storage restriction must not fail an otherwise successful detail lookup.
            return;
        }
    }
    panel.hidden = !recent.length;
    list.replaceChildren();
    for (const { id, mediaType, title, season } of recent) {
        const row = document.createElement('li');
        const link = document.createElement('a');
        link.href = getStoredWorkSearch({ id, mediaType, title, season });
        // Open in place like a favorite; keep the address for a new tab.
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.button !== 0
                || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openStoredWork({ id, mediaType, title, season });
        });
        const name = document.createElement('span');
        name.textContent = title;
        const type = document.createElement('span');
        type.textContent = mediaType === 'movie' ? '电影' : season ? `剧集 · 第 ${season} 季` : '剧集';
        link.append(name, type, createIcon('arrow'));
        row.appendChild(link);
        list.appendChild(row);
    }
}

document.getElementById('clearRecentWorks').addEventListener('click', () => {
    try {
        window.localStorage.removeItem(RECENT_WORKS_KEY);
    } catch {
        showToast('无法清除记录，请检查浏览器存储权限');
        return;
    }
    const hadFocus = document.activeElement?.id === 'clearRecentWorks';
    renderRecentWorks();
    // The button is gone; move focus only if it had it, so a tap on a phone
    // does not open the keyboard.
    if (hadFocus) els.input.focus();
    setSearchStatus('已清除最近查看记录');
});

const RECENT_SEARCH_KEY = 'iplay_recent_searches';
const RECENT_SEARCH_LIMIT = 6;
const EXAMPLE_SEARCHES = ['繁花', '流浪地球2', '胡歌'];

function readRecentSearches() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(RECENT_SEARCH_KEY) || '[]');
        return Array.isArray(stored)
            ? stored.filter(value => typeof value === 'string' && value.trim() && value.length <= 100).slice(0, RECENT_SEARCH_LIMIT)
            : [];
    } catch {
        return [];
    }
}

function writeRecentSearches(values) {
    try {
        if (values.length) window.localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(values.slice(0, RECENT_SEARCH_LIMIT)));
        else window.localStorage.removeItem(RECENT_SEARCH_KEY);
    } catch {
        // Recent searches are a convenience; the page works without storage.
    }
    renderQuickSearches();
}

function rememberSearch(query) {
    writeRecentSearches([query, ...readRecentSearches().filter(value => value !== query)]);
}

function forgetSearch(query) {
    writeRecentSearches(readRecentSearches().filter(value => value !== query));
}

function renderQuickSearches() {
    if (!els.quickSearches) return;
    clearNode(els.quickSearches);
    const recent = readRecentSearches();
    const label = document.createElement('span');
    label.className = 'quick-label';
    label.textContent = recent.length ? '最近搜索' : '试试搜索';
    els.quickSearches.appendChild(label);
    (recent.length ? recent : EXAMPLE_SEARCHES).forEach(query => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'quick-chip truncate';
        chip.textContent = query;
        chip.title = query;
        chip.addEventListener('click', () => {
            els.input.value = query;
            void handleSearch();
        });
        els.quickSearches.appendChild(chip);
    });
    if (recent.length) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'quick-clear';
        clear.textContent = '清除';
        clear.setAttribute('aria-label', '清除最近搜索');
        clear.addEventListener('click', () => {
            const hadFocus = document.activeElement === clear;
            writeRecentSearches([]);
            if (hadFocus) els.input.focus();
        });
        els.quickSearches.appendChild(clear);
    }
}

function beginSearchSession(query) {
    els.quickSearches?.classList.add('is-dismissed');
    document.body.classList.add('has-content');
    activeDetailState = null;
    lastSearchQuery = query;
    searchRetryAction = null;
    resourceLoadStarted = false;
    resourceResultState = null;
    resetAggregateModule();
    abortCandidateRequests();
    abortActorPageRequests();
    if (currentAbortController) currentAbortController.abort();
    currentAbortController = new AbortController();
    const searchOptions = { signal: currentAbortController.signal };
    const searchId = ++currentSearchId;

    els.error.classList.add('hidden');
    els.results.classList.add('hidden');
    hideCandidatePicker();
    hideActorCandidatePicker();
    hideActorResults();
    hideDataNotice();
    els.loading.classList.remove('hidden');
    resetRatingBoxes();
    setSearching(true);
    setSearchStatus(`正在搜索“${query}”`);
    return { searchId, searchOptions };
}

function focusCandidateHeading(heading, query, originalFocus) {
    if (els.input.value.trim() !== query) return;
    const focused = document.activeElement;
    // A submitted recent-search chip is replaced when the history is rendered.
    if (focused === originalFocus || (focused === document.body && !originalFocus?.isConnected)) {
        heading?.focus({ preventScroll: true });
    }
}

async function handleSearch({ historyMode = 'push' } = {}) {
    const query = els.input.value.trim();
    searchInputEditedSinceSubmit = false;
    if (!query) {
        // Clearing the box on a result page must not throw that page away.
        if (hasVisibleSearchContent()) {
            searchRetryAction = null;
            setSearchStatus('请输入新的片名或演员名后再搜索，当前页面已保留');
            els.input?.focus();
            return;
        }
        activeDetailState = null;
        currentSearchId += 1;
        currentAbortController?.abort();
        abortCandidateRequests();
        abortActorPageRequests();
        resourceLoadStarted = false;
        resourceResultState = null;
        resetAggregateModule();
        hideActorCandidatePicker();
        lastSearchQuery = '';
        searchRetryAction = null;
        showEmptySearchError();
        els.quickSearches?.classList.add('is-dismissed');
        return;
    }

    const originalFocus = document.activeElement;
    const { searchId, searchOptions } = beginSearchSession(query);
    // Shared links and back/forward restores are not searches the visitor typed.
    if (historyMode === 'push') rememberSearch(query);

    try {
        let tmdbSearch = null;
        let tmdbSearchError = null;
        try {
            tmdbSearch = await TmdbAPI.search(query, searchOptions);
        } catch (error) {
            if (error?.name === 'AbortError') throw error;
            tmdbSearchError = error;
        }
        if (searchId !== currentSearchId) return;

        const tmdbResults = tmdbSearch && Array.isArray(tmdbSearch.results) ? tmdbSearch.results : [];
        const requestedSeason = Number(tmdbSearch?.searchMeta?.season) || null;
        // A season belongs to a series; a film found by "第2部" has none.
        const seasonFor = item => getTmdbCandidateSeason(item, requestedSeason);
        const titleMatchScore = toFiniteNumber(tmdbSearch?.searchMeta?.matchScore);
        // An exact actor name outranks works that merely contain it, such as
        // documentaries or compilations; an equally exact title still wins.
        const prefersActor = Boolean(tmdbSearch?.searchMeta?.exactPerson)
            && !/-exact$|^external-id$/.test(String(tmdbSearch?.searchMeta?.matchedBy || ''));
        const hasReliableTitleMatch = tmdbResults.length > 0 && !prefersActor
            && (titleMatchScore === null || titleMatchScore >= 0.72);
        let personSearch = null;
        let personSearchError = null;

        if (!hasReliableTitleMatch) {
            try {
                personSearch = await TmdbAPI.searchPerson(query, searchOptions);
            } catch (error) {
                if (error?.name === 'AbortError') throw error;
                personSearchError = error;
            }
        }
        if (!isActiveSearch(searchId)) return;

        const actorMatchScore = toFiniteNumber(personSearch?.person?.matchScore);
        const hasStrongActorMatch = Boolean(
            personSearch?.person
            && Array.isArray(personSearch.credits)
            && actorMatchScore !== null
            && actorMatchScore >= 0.86
        );

        if (hasStrongActorMatch && renderActorResults(personSearch, query, searchId, searchOptions, { historyMode })) {
            els.error.classList.add('hidden');
            els.results.classList.add('hidden');
            els.loading.classList.add('hidden');
            hideCandidatePicker();
            hideActorCandidatePicker();
            hideDataNotice();
            setSearching(false);
            scrollToVisible(els.actorResults);
            focusActorHeading();
            return;
        }

        const actorCandidates = personSearch?.searchMeta?.ambiguous && Array.isArray(personSearch.personCandidates)
            ? personSearch.personCandidates
            : personSearch?.person && actorMatchScore >= 0.72 && actorMatchScore < 0.86
                ? [personSearch.person]
                : [];
        if (actorCandidates.length > 0 && renderActorCandidatePicker(actorCandidates, query, searchId, searchOptions)) {
            setAmbient(DEFAULT_AMBIENT);
            els.loading.classList.add('hidden');
            els.results.classList.add('hidden');
            hideCandidatePicker();
            setSearching(false);
            setSearchStatus(`找到 ${Math.min(actorCandidates.length, 6)} 位可能的演员，请确认身份`);
            recordSearchEntry(query, historyMode);
            scrollToVisible(els.actorCandidatePicker);
            focusCandidateHeading(els.actorCandidatePickerTitle, query, originalFocus);
            return;
        }

        if (tmdbResults.length === 0) {
            throw personSearchError || tmdbSearchError || noMatchError(`未找到“${query}”的可靠影视或演员匹配`);
        }

        const rankedCandidates = rankTmdbCandidates(tmdbResults);
        const candidate = pickBestTmdbMatch(rankedCandidates, query) || (rankedCandidates.length === 1 ? rankedCandidates[0] : null);
        const requiresConfirmation = shouldConfirmTmdbCandidate(rankedCandidates) || !candidate;

        if (requiresConfirmation) {
            setAmbient(DEFAULT_AMBIENT);
            renderCandidatePicker(rankedCandidates, query, selectedCandidate => {
                if (!isActiveSearch(searchId)) return;
                void loadCandidateDetails(selectedCandidate, query, searchId, searchOptions, {
                    requestedSeason: seasonFor(selectedCandidate),
                    deferEnrichments: seasonFor(selectedCandidate) !== null
                }).catch(error => {
                    if (error?.name !== 'AbortError') showSearchError(error, query, searchId);
                });
            });
            els.loading.classList.add('hidden');
            setSearching(false);
            setSearchStatus(`找到 ${Math.min(rankedCandidates.length, 6)} 个候选，请确认要查看的影视条目`);
            recordSearchEntry(query, historyMode);
            scrollToVisible(els.candidatePicker);
            focusCandidateHeading(els.candidatePickerTitle, query, originalFocus);
            return;
        }

        if (!candidate) throw noMatchError(`未找到“${query}”的可靠影视匹配`);
        await loadCandidateDetails(candidate, query, searchId, searchOptions, {
            historyMode,
            requestedSeason: seasonFor(candidate),
            deferEnrichments: seasonFor(candidate) !== null
        });

    } catch (err) {
        if (err?.name === 'AbortError') return;
        showSearchError(err, query, searchId);
        if (err?.noMatch && isActiveSearch(searchId)) recordSearchEntry(query, historyMode);
    } finally {
        if (searchId === currentSearchId) setSearching(false);
    }
}

if (els.searchForm) {
    let lastSubmittedQuery = '';
    els.searchForm.addEventListener('submit', e => {
        e.preventDefault();
        const query = els.input.value.trim();
        // A repeated Enter for the query already running must not restart it.
        if (query && query === lastSubmittedQuery && els.searchButton?.getAttribute('aria-busy') === 'true') return;
        lastSubmittedQuery = query;
        handleSearch();
    });
}

function showQuickSearches() {
    els.quickSearches?.classList.remove('is-dismissed');
}

els.input.addEventListener('focus', showQuickSearches);
// Safari and Firefox on macOS do not focus a clicked button, so pressing a chip
// blurs the input and, on narrow layouts, hides the chips before the click
// lands. Keep focus in the input while a chip is pressed.
els.quickSearches?.addEventListener('pointerdown', event => {
    if (event.button === 0 && event.target.closest?.('button') && document.activeElement === els.input) event.preventDefault();
});
els.input.addEventListener('input', showQuickSearches);
els.input.addEventListener('input', () => { searchInputEditedSinceSubmit = true; });
els.input.addEventListener('click', showQuickSearches);
els.quickSearches?.parentElement.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing
        || !stickyHeaderMedia.matches || !document.body.classList.contains('has-content')
        || els.quickSearches.classList.contains('is-dismissed')) return;
    event.preventDefault();
    if (els.quickSearches.contains(event.target)) els.input.focus({ preventScroll: true });
    els.quickSearches.classList.add('is-dismissed');
});

document.getElementById('clearSearch')?.addEventListener('click', () => {
    searchInputEditedSinceSubmit = true;
    els.input.value = '';
    els.input.focus();
    showQuickSearches();
});

document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.defaultPrevented || event.repeat || event.isComposing
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="textbox"]')
        || favoritesAreOpen()) return;
    event.preventDefault();
    els.input.focus();
    els.input.select();
});

if (els.retrySearchButton) {
    els.retrySearchButton.addEventListener('click', () => {
        if (!lastSearchQuery) return;
        els.input.value = lastSearchQuery;
        if (searchRetryEdits) {
            els.input.focus();
            els.input.select();
            return;
        }
        if (searchRetryAction) void searchRetryAction();
        else void handleSearch();
    });
}

if (els.actorFilters) {
    els.actorFilters.querySelectorAll('[data-actor-filter]').forEach(button => {
        button.addEventListener('click', () => {
            if (!actorResultState || (actorResultState.loading && actorResultState.mediaType === (button.dataset.actorFilter || ''))) return;
            void loadActorPage({
                reset: true,
                mediaType: button.dataset.actorFilter || ''
            });
        });
    });
}

if (els.actorLoadMore) {
    els.actorLoadMore.addEventListener('click', () => {
        if (!actorResultState || actorResultState.loading) return;
        void loadActorPage(actorResultState.retryRequest || {
            reset: false,
            mediaType: actorResultState.mediaType
        });
    });
}

function resetInitialView() {
    setPageTitle();
    document.body.classList.remove('has-content');
    setAmbient(DEFAULT_AMBIENT);
    activeDetailState = null;
    currentSearchId += 1;
    currentAbortController?.abort();
    abortCandidateRequests();
    abortActorPageRequests();
    resourceLoadStarted = false;
    resourceResultState = null;
    resetAggregateModule();
    lastSearchQuery = '';
    searchRetryAction = null;
    if (els.input) els.input.value = '';
    els.loading.classList.add('hidden');
    els.error.classList.add('hidden');
    els.results.classList.add('hidden');
    hideCandidatePicker();
    hideActorCandidatePicker();
    hideActorResults();
    hideDataNotice();
    setSearching(false);
    setSearchStatus('输入电影、剧集或演员名称开始搜索');
    scheduleWeeklyWorks();
}

document.querySelectorAll('[data-share-current]').forEach(button => {
    button.addEventListener('click', async () => {
        // A phone's own share sheet reaches the chat apps directly.
        if (typeof globalThis.navigator.share === 'function' && matchesMedia('(pointer: coarse)')) {
            try {
                await globalThis.navigator.share({ title: document.title, url: window.location.href });
                return;
            } catch (error) {
                // Closing the sheet is a choice, not a failure.
                if (error?.name === 'AbortError') return;
            }
        }
        try {
            await copyText(window.location.href);
            showToast('分享链接已复制');
        } catch {
            showToast('复制失败，可直接复制浏览器地址栏分享');
        }
    });
});

async function restoreUrlState() {
    stampCurrentHistoryEntry();
    const params = new URL(window.location.href).searchParams;
    const actor = params.get('actor')?.trim().slice(0, 100);
    if (actor) {
        els.input.value = actor;
        const personId = params.get('person')?.trim() || '';
        if (params.has('person')) {
            const { searchId, searchOptions } = beginSearchSession(actor);
            if (!/^[1-9]\d{0,11}$/.test(personId)) {
                showSearchError(new Error('分享链接中的人物 ID 无效，请重新搜索演员'), actor, searchId);
                return;
            }
            await loadActorCandidate({ id: personId }, actor, searchId, searchOptions, { historyMode: 'none' });
            return;
        }
        await handleSearch({ historyMode: 'none' });
        return;
    }

    const searchQuery = params.get('q')?.trim().slice(0, 100);
    if (searchQuery && !params.has('id')) {
        els.input.value = searchQuery;
        await handleSearch({ historyMode: 'none' });
        return;
    }

    const idText = params.get('id')?.trim() || '';
    if (params.has('id')) {
        const mediaType = params.get('type')?.trim().toLowerCase() ?? null;
        const seasonText = params.get('season')?.trim() ?? null;
        const title = params.get('title')?.trim().slice(0, 100) || `TMDB ${idText}`;
        els.input.value = title;
        const { searchId, searchOptions } = beginSearchSession(title);
        try {
            if (!/^[1-9]\d{0,11}$/.test(idText)) {
                throw new Error('分享链接中的影视 ID 无效，请重新搜索片名');
            }
            if (mediaType !== null && !['movie', 'tv'].includes(mediaType)) {
                throw new Error('分享链接中的影视类型无效，请重新搜索片名');
            }
            if (seasonText !== null && (!/^[1-9]\d?$/.test(seasonText) || mediaType !== 'tv')) {
                throw new Error('分享链接中的季数无效，请重新搜索剧集');
            }
            await loadCandidateDetails({
                id: Number(idText),
                mediaType,
                title,
                originalTitle: title
            }, title, searchId, searchOptions, {
                historyMode: 'none',
                deferEnrichments: true,
                requestedSeason: seasonText === null ? null : Number(seasonText)
            });
        } catch (error) {
            if (error?.name !== 'AbortError') showSearchError(error, title, searchId);
        }
        return;
    }

    resetInitialView();
    setAppHistoryState('replaceState', { kind: 'home' }, window.location.href);
}

window.addEventListener('popstate', event => {
    const search = window.location.search;
    const hash = window.location.hash;
    const currentEntryId = event.state?.entryId ?? null;
    if (search === historySearch && hash !== historyHash) {
        historySearch = search;
        historyHash = hash;
        historyEntryId = currentEntryId;
        return;
    }
    if (search === historySearch && hash === historyHash && currentEntryId === historyEntryId) return;
    void restoreUrlState();
});

els.jumpToResources?.addEventListener('click', () => {
    els.resourcesSection?.focus({ preventScroll: true });
    els.resourcesSection?.scrollIntoView({
        behavior: matchesMedia('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth',
        block: 'start'
    });
});

els.favoriteToggle?.addEventListener('click', toggleFavorite);

if (els.backToTop) {
    let backToTopFrame = 0;
    const updateBackToTop = () => {
        backToTopFrame = 0;
        els.backToTop.classList.toggle('hidden', window.scrollY < window.innerHeight * 1.2);
    };
    window.addEventListener('scroll', () => {
        if (!backToTopFrame) backToTopFrame = requestAnimationFrame(updateBackToTop);
    }, { passive: true });
    els.backToTop.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: matchesMedia('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' });
        // Focusing the box on a touch screen pops the keyboard over the page.
        if (matchesMedia('(pointer: coarse)')) {
            els.backToTop.blur();
            return;
        }
        els.input?.focus({ preventScroll: true });
        els.input?.select();
    });
}

els.actorSortToggle?.addEventListener('click', () => {
    if (!actorResultState || actorResultState.loading) return;
    actorResultState.sort = actorResultState.sort === 'rating' ? 'year' : 'rating';
    void loadActorPage({ reset: true });
});

renderQuickSearches();
renderRecentWorks();
renderFavorites();
void restoreUrlState();
