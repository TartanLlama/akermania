document.addEventListener('DOMContentLoaded', () => {
    // WHEEEEEEEE
    const searchInput = document.getElementById('search') as HTMLInputElement;
    const expandAllButton = document.getElementById('expand-all');
    const collapseAllButton = document.getElementById('collapse-all');
    const clearFiltersButton = document.getElementById('clear-filters');
    const sectionTabList = document.querySelector('.section-tabs') as HTMLElement;
    const sectionTabs = [...sectionTabList.querySelectorAll('[role="tab"]')] as HTMLElement[];
    const tagButtons = [...document.querySelectorAll('.tag')] as HTMLElement[];
    const filmButtons = [...document.querySelectorAll('.film')] as HTMLElement[];
    const entries = [...document.querySelectorAll('#bibliography .entry')] as HTMLElement[];
    const resultCount = document.getElementById('results-count');
    const filterSidebar = document.querySelector('.filter-sidebar') as HTMLElement;
    const filterControls = document.querySelector('.filter-controls') as HTMLElement;
    const filterScrollbar = document.querySelector('.filter-scrollbar') as HTMLElement;
    const filterScrollbarThumb = document.querySelector('.filter-scrollbar-thumb') as HTMLElement;
    const filters = document.getElementById('filters');
    const filterToggle = document.querySelector('.filter-toggle') as HTMLElement;
    const filterClose = document.querySelector('.filter-close') as HTMLElement;
    const filterBackdrop = document.querySelector('.filter-backdrop') as HTMLElement;
    const mobileFilters = window.matchMedia('(max-width: 900px)');
    let previousOverflow = '';

    function closeFilterDrawer(restoreFocus = true) {
        if (!filters.classList.contains('is-open')) return;
        filters.classList.remove('is-open');
        filters.removeAttribute('role');
        filters.removeAttribute('aria-modal');
        filterToggle.setAttribute('aria-expanded', 'false');
        filterBackdrop.hidden = true;
        document.body.style.overflow = previousOverflow;
        if (restoreFocus) filterToggle.focus();
        filters.inert = mobileFilters.matches;
    }

    filterToggle.addEventListener('click', () => {
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        filterBackdrop.hidden = false;
        filters.inert = false;
        filters.classList.add('drawer-animated', 'is-open');
        filters.setAttribute('role', 'dialog');
        filters.setAttribute('aria-modal', 'true');
        filterToggle.setAttribute('aria-expanded', 'true');
        filterClose.focus();
        updateFilterScrollbar();
    });
    filterClose.addEventListener('click', () => closeFilterDrawer());
    filterBackdrop.addEventListener('click', () => closeFilterDrawer());
    mobileFilters.addEventListener('change', event => {
        if (!event.matches) {
            closeFilterDrawer(false);
            filters.classList.remove('drawer-animated');
        }
        updateFilterAvailability();
    });
    // This was cobbled together from various things I found online:
    // the basic idea is to both update the scrollbar thumb size
    // and position based on the content and the current scroll position,
    // and also to support dragging the thumb with the pointer.
    function updateFilterScrollbar() {
        const scrollRange = filterControls.scrollHeight - filterControls.clientHeight;
        filterScrollbar.hidden = scrollRange <= 0;
        if (scrollRange <= 0) return;

        const trackHeight = filterScrollbar.clientHeight;

        // If I ever get a sidebar this hits this, I've done something horribly wrong, but just in case
        const minHeight = 24;

        const visibleFraction = filterControls.clientHeight / filterControls.scrollHeight;
        const proportionalHeight = trackHeight * visibleFraction;
        const thumbHeight = Math.min(trackHeight, Math.max(minHeight, proportionalHeight));

        const scrollProgress = filterControls.scrollTop / scrollRange;
        const thumbTravel = trackHeight - thumbHeight;
        const thumbTop = thumbTravel * scrollProgress;
        filterScrollbarThumb.style.height = `${thumbHeight}px`;
        filterScrollbarThumb.style.top = `${thumbTop}px`;
    }

    let thumbOffset = 0;
    function scrollFiltersFromPointer(event: PointerEvent) {
        const track = filterScrollbar.getBoundingClientRect();
        const thumbHeight = filterScrollbarThumb.offsetHeight;
        const thumbTravel = track.height - thumbHeight;
        if (thumbTravel <= 0) return;

        const pointerPosition = event.clientY - track.top;
        const desiredThumbTop = pointerPosition - thumbOffset;
        const thumbTop = Math.max(0, Math.min(thumbTravel, desiredThumbTop));

        const scrollProgress = thumbTop / thumbTravel;
        const scrollRange = filterControls.scrollHeight - filterControls.clientHeight;
        filterControls.scrollTop = scrollProgress * scrollRange;
    }

    filterScrollbar.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        event.preventDefault();
        // Preserve the grab point on the thumb, or center it on a track click.
        thumbOffset =
            event.target === filterScrollbarThumb
                ? event.clientY - filterScrollbarThumb.getBoundingClientRect().top
                : filterScrollbarThumb.offsetHeight / 2;
        filterScrollbar.setPointerCapture(event.pointerId);
        scrollFiltersFromPointer(event);
    });
    filterScrollbar.addEventListener('pointermove', event => {
        if (filterScrollbar.hasPointerCapture(event.pointerId)) {
            scrollFiltersFromPointer(event);
        }
    });
    filterControls.addEventListener('keydown', event => {
        if (event.target !== filterControls) return;
        const scrollRange = filterControls.scrollHeight - filterControls.clientHeight;
        switch (event.key) {
            case 'ArrowDown':
                filterControls.scrollTop += 40;
                break;
            case 'ArrowUp':
                filterControls.scrollTop -= 40;
                break;
            case 'PageDown':
                filterControls.scrollTop += filterControls.clientHeight;
                break;
            case 'PageUp':
                filterControls.scrollTop -= filterControls.clientHeight;
                break;
            case 'Home':
                filterControls.scrollTop = 0;
                break;
            case 'End':
                filterControls.scrollTop = scrollRange;
                break;
            default:
                return;
        }
        event.preventDefault();
    });
    filterControls.addEventListener('scroll', updateFilterScrollbar);
    window.addEventListener('resize', updateFilterScrollbar);
    if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(updateFilterScrollbar);
        observer.observe(filterControls);
        for (const child of filterControls.children) observer.observe(child);
    }
    filterSidebar.classList.add('has-custom-scrollbar');
    updateFilterScrollbar();

    const state = {
        query: '',
        tags: new Set<string>(),
        films: new Set<string>(),
    };

    // The build renders fancy quotes; fold them so searches typed
    // with straight quotes still match.
    const foldQuotes = (value: string) => value.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
    const normalise = (value = '') => foldQuotes(String(value).trim().toLowerCase());

    function setFilterButtonState(button: HTMLElement, active: boolean) {
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }
    let requestedSection: string | null = null;
    const sectionName = (tab: HTMLElement) => tab.id.replace(/-tab$/, '');

    function syncUrlWithState() {
        const params = new URLSearchParams();
        const selectedTab = sectionTabs.find(tab => tab.getAttribute('aria-selected') === 'true');
        if (selectedTab && selectedTab !== sectionTabs[0]) params.set('section', sectionName(selectedTab));
        if (state.query.trim()) params.set('q', state.query.trim());
        for (const tag of state.tags) params.append('tag', tag);
        for (const film of state.films) params.append('film', film);
        const query = params.toString();
        history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
    }

    function restoreFiltersFromUrl() {
        const params = new URLSearchParams(location.search);

        requestedSection = params.get('section');
        state.query = params.get('q') || '';
        searchInput.value = state.query;

        const validTags = new Set(tagButtons.map(button => button.dataset.tag));
        const validFilms = new Set(filmButtons.map(button => button.dataset.film));
        state.tags = new Set(params.getAll('tag').filter(tag => validTags.has(tag)));
        state.films = new Set(params.getAll('film').filter(film => validFilms.has(film)));

        for (const button of tagButtons) {
            setFilterButtonState(button, state.tags.has(button.dataset.tag));
        }
        for (const button of filmButtons) {
            setFilterButtonState(button, state.films.has(button.dataset.film));
        }
    }

    function updateResultsCount(count: number) {
        if (!resultCount) return;
        resultCount.textContent = `${count} ${count === 1 ? 'result' : 'results'}`;
    }

    function captureEntryAnchor() {
        for (const entry of entries) {
            if (entry.classList.contains('hidden')) continue;
            const rect = entry.getBoundingClientRect();
            if (rect.bottom > 0 && rect.top < window.innerHeight) {
                return { entry, offset: rect.top };
            }
        }
        return null;
    }

    function restoreEntryAnchor(anchor: { entry: HTMLElement; offset: number } | null) {
        if (!anchor || anchor.entry.classList.contains('hidden')) return;
        requestAnimationFrame(() => {
            if (anchor.entry.classList.contains('hidden')) return;
            const offset = anchor.entry.getBoundingClientRect().top;
            window.scrollBy(0, offset - anchor.offset);
        });
    }

    function applyFiltersPreservingPosition() {
        const anchor = captureEntryAnchor();
        applyFilters();
        restoreEntryAnchor(anchor);
    }

    function clearAllFilters() {
        state.query = '';
        state.tags.clear();
        state.films.clear();

        searchInput.value = '';

        for (const button of tagButtons) {
            setFilterButtonState(button, false);
        }

        for (const button of filmButtons) {
            setFilterButtonState(button, false);
        }

        applyFiltersPreservingPosition();
    }

    function matchesFilters(entry: HTMLElement) {
        const entryText = foldQuotes(entry.textContent.toLowerCase());
        const query = normalise(state.query);

        if (query && !entryText.includes(query)) return false;

        const entryTags = (entry.dataset.tags || '').split('|').filter(Boolean);
        const entryFilms = (entry.dataset.films || '').split('|').filter(Boolean);

        if (state.tags.size && ![...state.tags].every(tag => entryTags.includes(tag))) {
            return false;
        }

        if (state.films.size && ![...state.films].every(film => entryFilms.includes(film))) {
            return false;
        }

        return true;
    }

    // Avoid highlighting single characters
    const HIGHLIGHT_MIN_LENGTH = 2;

    function clearHighlights(entry: HTMLElement) {
        for (const mark of entry.querySelectorAll('mark.search-match')) {
            const parent = mark.parentNode;
            mark.replaceWith(document.createTextNode(mark.textContent));
            parent.normalize();
        }
    }

    function highlightMatches(entry: HTMLElement, query: string) {
        const walker = document.createTreeWalker(entry, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode as Text);

        for (const node of textNodes) {
            const text = node.nodeValue;
            const lower = foldQuotes(text.toLowerCase());
            let index = lower.indexOf(query);
            if (index === -1) continue;

            const fragment = document.createDocumentFragment();
            let last = 0;
            while (index !== -1) {
                fragment.append(text.slice(last, index));
                const mark = document.createElement('mark');
                mark.className = 'search-match';
                mark.textContent = text.slice(index, index + query.length);
                fragment.append(mark);
                last = index + query.length;
                index = lower.indexOf(query, last);
            }
            fragment.append(text.slice(last));
            node.replaceWith(fragment);
        }
    }

    function applyFilters() {
        const query = normalise(state.query);
        let visible = 0;

        for (const entry of entries) {
            const visibleEntry = matchesFilters(entry);
            entry.classList.toggle('hidden', !visibleEntry);
            clearHighlights(entry);
            if (visibleEntry && query.length >= HIGHLIGHT_MIN_LENGTH) {
                highlightMatches(entry, query);
            }
            if (visibleEntry) visible += 1;
        }

        updateResultsCount(visible);
        syncUrlWithState();
    }

    searchInput.addEventListener('input', event => {
        state.query = (event.target as HTMLInputElement).value;
        applyFiltersPreservingPosition();
    });

    for (const button of tagButtons) {
        button.addEventListener('click', () => {
            const tag = button.dataset.tag;
            if (state.tags.has(tag)) {
                state.tags.delete(tag);
            } else {
                state.tags.add(tag);
            }
            setFilterButtonState(button, state.tags.has(tag));
            applyFiltersPreservingPosition();
        });
    }

    for (const button of filmButtons) {
        button.addEventListener('click', () => {
            const film = button.dataset.film;
            if (state.films.has(film)) {
                state.films.delete(film);
            } else {
                state.films.add(film);
            }
            setFilterButtonState(button, state.films.has(film));
            applyFiltersPreservingPosition();
        });
    }

    function setAllPanels(open: boolean) {
        const panels = document.querySelectorAll('details');
        for (const panel of panels) {
            panel.open = open;
        }
    }

    const expandAll = () => setAllPanels(true);
    const collapseAll = () => setAllPanels(false);

    clearFiltersButton.addEventListener('click', clearAllFilters);
    expandAllButton.addEventListener('click', expandAll);
    collapseAllButton.addEventListener('click', collapseAll);

    const filterGroups = ([...document.querySelectorAll('.bibliography-actions, .filter-list')] as HTMLElement[])
        .map(list => [...list.querySelectorAll('button')] as HTMLElement[])
        .filter(buttons => buttons.length);
    const allFilterButtons = filterGroups.flat();
    for (const buttons of filterGroups) {
        for (const [index, button] of buttons.entries()) {
            button.tabIndex = index === 0 ? 0 : -1;
        }
    }
    function focusFilterButton(button: HTMLElement) {
        const group = filterGroups.find(buttons => buttons.includes(button));
        for (const other of group) other.tabIndex = other === button ? 0 : -1;
        button.focus();
    }
    filterControls.addEventListener('keydown', event => {
        const index = allFilterButtons.indexOf(document.activeElement as HTMLElement);
        if (index === -1) return;
        let next;
        switch (event.key) {
            case 'ArrowDown':
                next = allFilterButtons[(index + 1) % allFilterButtons.length];
                break;
            case 'ArrowUp':
                next = allFilterButtons[(index - 1 + allFilterButtons.length) % allFilterButtons.length];
                break;
            case 'Home':
                next = allFilterButtons[0];
                break;
            case 'End':
                next = allFilterButtons[allFilterButtons.length - 1];
                break;
            default:
                return;
        }
        event.preventDefault();
        focusFilterButton(next);
    });

    // Left/Right switch between the filter sidebar and the content pane on desktop.
    // Up/Down move within filter lists.
    const content = document.getElementById('content');
    let lastSidebarFocus: HTMLElement | null = null;
    filters.addEventListener('focusin', event => {
        lastSidebarFocus = event.target as HTMLElement;
    });
    function focusSidebar() {
        (lastSidebarFocus && document.contains(lastSidebarFocus) ? lastSidebarFocus : searchInput).focus();
    }
    filters.addEventListener('keydown', event => {
        if (event.key !== 'ArrowRight' || mobileFilters.matches) return;
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        (sectionTabs.find(tab => tab.getAttribute('aria-selected') === 'true') ?? sectionTabs[0]).focus();
    });
    content.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' || mobileFilters.matches || event.defaultPrevented) return;
        const target = event.target as HTMLElement;
        if (target instanceof HTMLInputElement || target.closest('[role="tablist"]')) return;
        if (filters.inert) return;
        event.preventDefault();
        focusSidebar();
    });

    // '/' jumps to the search box from anywhere outside a text field
    document.addEventListener('keydown', event => {
        if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const active = document.activeElement;
            if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
            event.preventDefault();
            // On mobile the search lives in the drawer, so open it first
            if (mobileFilters.matches && !filters.classList.contains('is-open')) filterToggle.click();
            searchInput.focus();
            searchInput.select();
        }
        if (event.key === 'Escape' && filters.classList.contains('is-open')) {
            closeFilterDrawer();
        }
    });

    // Escape in the search box clears it first, then blurs
    searchInput.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (searchInput.value) {
            event.stopPropagation();
            searchInput.value = '';
            state.query = '';
            applyFiltersPreservingPosition();
        } else {
            searchInput.blur();
        }
    });

    restoreFiltersFromUrl();
    applyFilters();

    function updateFilterAvailability() {
        const showFilters = document.getElementById('bibliography-tab').getAttribute('aria-selected') === 'true';
        filters.hidden = !showFilters && mobileFilters.matches;
        filters.inert = !showFilters || (mobileFilters.matches && !filters.classList.contains('is-open'));
        filters.classList.toggle('filters-inactive', !showFilters);
        filterToggle.hidden = !showFilters;
        if (!filters.hidden) updateFilterScrollbar();
    }

    function selectSection(selectedTab: HTMLElement, reveal = false) {
        const changed = selectedTab.getAttribute('aria-selected') !== 'true';
        const showFilters = selectedTab.getAttribute('aria-controls') === 'bibliography';
        for (const tab of sectionTabs) {
            const selected = tab === selectedTab;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
        }
        if (!showFilters) closeFilterDrawer(false);
        updateFilterAvailability();
        syncUrlWithState();
        if (reveal && changed) {
            const contentTop = sectionTabList.parentElement.getBoundingClientRect().top;
            if (contentTop < 0) window.scrollBy(0, contentTop);
        }
    }

    for (const tab of sectionTabs) {
        tab.addEventListener('click', () => selectSection(tab, true));
        tab.addEventListener('keydown', event => {
            const index = sectionTabs.indexOf(tab);
            // Go to the sidebar from the leftmost tab
            if (event.key === 'ArrowLeft' && index === 0 && !mobileFilters.matches && !filters.inert) {
                event.preventDefault();
                focusSidebar();
                return;
            }
            let nextIndex;
            switch (event.key) {
                case 'ArrowRight':
                    nextIndex = (index + 1) % sectionTabs.length;
                    break;
                case 'ArrowLeft':
                    nextIndex = (index - 1 + sectionTabs.length) % sectionTabs.length;
                    break;
                case 'Home':
                    nextIndex = 0;
                    break;
                case 'End':
                    nextIndex = sectionTabs.length - 1;
                    break;
                default:
                    return;
            }
            event.preventDefault();
            const nextTab = sectionTabs[nextIndex];
            selectSection(nextTab, true);
            nextTab.focus();
        });
    }
    selectSection(sectionTabs.find(tab => sectionName(tab) === requestedSection) ?? sectionTabs[0]);
    sectionTabList.hidden = false;

    // The section tabs are sticky, so anchored titles must land just below
    // them to be fully visible. Track their real height (it changes when the
    // tabs wrap) and expose it to the scroll-margin-top rule in the CSS.
    const setAnchorOffset = () => {
        const height = sectionTabList.getBoundingClientRect().height;
        document.documentElement.style.setProperty('--anchor-offset', `${height}px`);
    };
    if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(setAnchorOffset).observe(sectionTabList);
    }
    window.addEventListener('resize', setAnchorOffset);
    setAnchorOffset();

    // Anchor links can point into a hidden tabpanel (e.g. glossary notes
    // linking to bibliography entries), so reveal the right section first.
    function revealHashTarget(hash: string, scroll: boolean) {
        if (!hash) return;
        const target = document.getElementById(decodeURIComponent(hash.replace(/^#/, '')));
        if (!target) return;
        const panel = target.closest('[role="tabpanel"]');
        if (panel) {
            const tab = sectionTabs.find(tab => tab.getAttribute('aria-controls') === panel.id);
            if (tab) selectSection(tab);
        }
        if (scroll) target.scrollIntoView();
    }

    // On clicks, just unhide the panel; the browser then handles the hash
    // update and scrolling
    document.addEventListener('click', event => {
        const anchor = (event.target as HTMLElement).closest('a[href^="#"]');
        if (anchor) revealHashTarget(anchor.getAttribute('href'), false);
    });
    window.addEventListener('hashchange', () => revealHashTarget(location.hash, true));

    const backToTop = document.querySelector('.back-to-top') as HTMLElement;
    const toggleBackToTop = () => {
        backToTop.hidden = window.scrollY < window.innerHeight;
    };
    backToTop.addEventListener('click', () => {
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    window.addEventListener('scroll', toggleBackToTop, { passive: true });
    toggleBackToTop();

    // Re-scroll to any linked entry once the tabs have settled the layout
    revealHashTarget(location.hash, true);
});
