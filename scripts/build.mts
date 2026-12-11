import { load } from 'js-yaml';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { marked } from 'marked';
import { smartypants } from 'smartypants';
import mustache from 'mustache';
import { format } from 'prettier';
import slugify from 'slugify';
import { Cite, plugins } from '@citation-js/core';
import '@citation-js/plugin-csl';
import { parse as parseCslName } from '@citation-js/name';
import escapeHtml from 'escape-html';
import { parse as parseHtml, HTMLElement, TextNode } from 'node-html-parser';
import type { Entry, Container, Film, GlossaryEntry, Notes, TagGroup } from './types.js';
import type { CSL, CSLName, CSLDate } from '@citation-js/core';

// Get pretty quotes, dashes, and ellipses
marked.use({ hooks: { postprocess: html => smartypants(html, '2') } });

plugins.config.get('@csl').styles.add(
    'chicago-author-date',
    fs
        .readFileSync(new URL('./chicago-author-date-17th-edition.csl', import.meta.url), 'utf8')
        // Chicago replaces repeated authors in consecutive entries with a
        // 3-em dash, but our entries are displayed independently and in a
        // different order, so every entry needs its author spelled out.
        .replace(/\s+subsequent-author-substitute(-rule)?="[^"]*"/g, ''),
);

const collator = new Intl.Collator('en', { sensitivity: 'base', ignorePunctuation: true });
const compareText = (a: unknown, b: unknown) => collator.compare(String(a ?? ''), String(b ?? ''));
const byTitle = (a: { title: string }, b: { title: string }) => compareText(a.title, b.title);
const byName = (a: { name: string }, b: { name: string }) => compareText(a.name, b.name);
const byYear = (a: Film, b: Film) => (a.year || 0) - (b.year || 0) || byTitle(a, b);

function parseCslNames(source: Entry | Container, singular: string, plural: string): CSLName[] {
    const names = source as Record<string, string | string[] | undefined>;
    // The name may be a single string ("author:") or a list ("authors:")
    const raw = names[singular] ?? names[plural];
    if (!raw) return [];
    const values = Array.isArray(raw) ? raw : [raw];
    return values.filter(Boolean).map(value => parseCslName(String(value).trim()));
}

function toDateParts(value: string | number): CSLDate | null {
    const parts = String(value).split('-').map(Number);
    if (parts.some(Number.isNaN) || parts.length < 1 || parts.length > 3) return null;
    return { 'date-parts': [parts as [number] | [number, number] | [number, number, number]] };
}

function resolveContainer(item: Entry, refLookup: Map<string, Entry>): Container | null {
    if (!item || !item.in) return null;

    if (typeof item.in === 'string') {
        return refLookup.get(item.in) || null;
    }

    return item.in;
}

// Map a bibliography entry onto CSL-JSON so citeproc can format it
function toCslItem(item: Entry, id: string, refLookup: Map<string, Entry>): CSL {
    const container = resolveContainer(item, refLookup);
    const csl: CSL = { id, type: 'book', title: item.title };
    // citeproc applies English title-casing unless told otherwise, which
    // mangles French ("Cahiers Du Cinéma"); a language field opts out.
    if (item.language) csl.language = item.language;

    const authors = parseCslNames(item, 'author', 'authors');
    if (authors.length) csl.author = authors;
    const editors = parseCslNames(item, 'editor', 'editors');
    const translators = parseCslNames(item, 'translator', 'translators');
    if (translators.length) csl.translator = translators;

    let year = item.year;
    if (container) {
        csl['container-title'] = container.title || '';
        if (container.volume != null) csl.volume = String(container.volume);
        if (container.issue != null) csl.issue = String(container.issue);
        if (container.publisher) csl.publisher = container.publisher;
        const containerEditors = parseCslNames(container, 'editor', 'editors');
        if (containerEditors.length) csl.editor = containerEditors;
        csl.type = container.volume != null || container.issue != null ? 'article-journal' : 'chapter';
        year ??= container.year;
    } else if (item.url && !item.publisher) {
        csl.type = 'webpage';
    } else {
        csl.type = 'book';
        if (editors.length) csl.editor = editors;
    }

    if (item.publisher) csl.publisher = item.publisher;
    if (item.pages) csl.page = String(item.pages);
    if (item.url) csl.URL = item.url;
    if (item.accessed) {
        const accessed = toDateParts(item.accessed);
        if (accessed) csl.accessed = accessed;
    }
    if (year != null && !Number.isNaN(Number(year))) {
        csl.issued = { 'date-parts': [[Number(year)]] };
    }

    return csl;
}

function linkifyUrls(element: HTMLElement) {
    if (element.tagName === 'A') return;
    for (const node of [...element.childNodes]) {
        if (node instanceof HTMLElement) {
            linkifyUrls(node);
        } else if (node instanceof TextNode && node.rawText.includes('http')) {
            const linkified = node.rawText.replace(
                /https?:\/\/\S*[^\s.,;)]/g,
                url => `<a href="${url}" target="_blank" rel="noreferrer">${url}</a>`,
            );
            element.exchangeChild(node, parseHtml(linkified));
        }
    }
}

function buildCitations(cslItems: CSL[]) {
    if (!cslItems.length) return new Map<string, string>();
    const entries = new Cite(cslItems).format('bibliography', {
        format: 'html',
        style: 'chicago-author-date',
        lang: 'en-US',
        asEntryArray: true,
    });
    return new Map(
        entries.map(([id, html]) => {
            // citeproc wraps each entry in <div class="csl-entry">...</div>, but
            // the citation is placed in our own markup, so keep only the contents
            const entry = parseHtml(html).querySelector('.csl-entry');
            if (!entry) throw new Error(`citeproc returned no .csl-entry wrapper for "${id}"`);
            linkifyUrls(entry);
            return [id, entry.innerHTML.trim()];
        }),
    );
}

function sectionCount(count: number, singular: string, plural = `${singular}s`, attributes = '') {
    return `<div class="section-count"${attributes}>${count} ${count === 1 ? singular : plural}</div>`;
}

function generateGlossaryHtml(glossary: GlossaryEntry[]) {
    if (!glossary || !glossary.length) return '';

    return `
      ${sectionCount(glossary.length, 'entry', 'entries')}
      <div id="glossary">
        ${glossary
            .map(entry => {
                const notesHtml = entry.notes ? marked.parse(entry.notes) : '';

                return `
              <article class="glossary-card">
                <h3>${escapeHtml(entry.name)}</h3>
                <p>${escapeHtml(entry.definition || '')}</p>
                ${notesHtml}
              </article>
            `;
            })
            .join('\n')}
      </div>
    `;
}

const entrySlug = (item: { title: string; slug?: string }) =>
    item.slug || slugify(item.title, { lower: true, strict: true });

function validateEntrySlugs(bibliography: Entry[], toReadList: Entry[]) {
    const usedIds = new Map<string, string>();
    for (const item of [...bibliography, ...toReadList]) {
        const entryId = entrySlug(item);
        const existingTitle = usedIds.get(entryId);
        if (existingTitle) {
            throw new Error(`Duplicate entry slug "${entryId}" for "${existingTitle}" and "${item.title}"`);
        }
        usedIds.set(entryId, item.title);
    }
}

function generateToReadListHtml(reading_list: Entry[], citations: Map<string, string>) {
    return (
        sectionCount(reading_list.length, 'entry', 'entries') +
        reading_list
            .map(item => {
                const entryId = entrySlug(item);

                const entryNotes = resolveEntryNotes(item);
                const notesHtml = entryNotes
                    ? `<details class="notes-panel" open>
                <summary>Notes</summary>
                <div class="notes">${marked.parse(entryNotes)}</div>
              </details>`
                    : '';

                return `
            <article class="entry">
                <h3 class="title" id="${entryId}"><a class="title-anchor" href="#${entryId}">${escapeHtml(item.title)}</a></h3>
                <p class="citation">${citations.get(entryId)}</p>
                ${notesHtml}
            </article>
        `;
            })
            .join('\n')
    );
}

function generateFilmographyHtml(films: Film[]) {
    if (!Array.isArray(films)) throw new Error('films must be a list');

    return (
        sectionCount(films.length, 'film') +
        films
            .map(film => {
                const title = escapeHtml(film.title);
                const tagsHtml = film.tags?.length
                    ? `<p class="tags">Tags: ${film.tags.map(escapeHtml).join(', ')}</p>`
                    : '';
                const notesHtml = film.notes ? marked.parse(film.notes) : '';
                return `
            <article class="film-record">
                <h3>${title} (${film.year})</h3>
                ${tagsHtml}
                ${notesHtml}
            </article>
        `;
            })
            .join('\n')
    );
}

// I support two ways of specifying notes: `notes` and `notes_file`
function resolveEntryNotes(item: Entry) {
    if (item.notes_file) {
        return fs.readFileSync(item.notes_file, 'utf8').trim();
    }

    return item.notes || '';
}

function validateInternalAnchors(html: string) {
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
    const brokenAnchors = [...html.matchAll(/\bhref="#([^"]+)"/g)]
        .map(match => match[1])
        .filter(anchor => !ids.has(anchor));
    if (brokenAnchors.length) {
        throw new Error(
            `Internal links to missing anchors: ${[...new Set(brokenAnchors)].map(a => `#${a}`).join(', ')}`,
        );
    }
}

function generateBibliographyHtml(bibliography: Entry[], citations: Map<string, string>) {
    return (
        sectionCount(bibliography.length, 'result', 'results', ' id="results-count" aria-live="polite"') +
        bibliography
            .map(item => {
                const entryId = entrySlug(item);

                const entryNotes = resolveEntryNotes(item);
                const notesHtml = entryNotes
                    ? `<details class="notes-panel" open>
                <summary>Notes</summary>
                <div class="notes">${marked.parse(entryNotes)}</div>
              </details>`
                    : '';

                const tagsHtml = item.tags ? `<p class="tags">Tags: ${item.tags.map(escapeHtml).join(', ')}</p>` : '';
                const filmsHtml = item.films
                    ? `<p class="films">Films: ${item.films.map(escapeHtml).join(', ')}</p>`
                    : '';

                const tagsData = item.tags ? escapeHtml(item.tags.join('|')) : '';
                const filmsData = item.films ? escapeHtml(item.films.join('|')) : '';

                return `
            <article class="entry" data-tags="${tagsData}" data-films="${filmsData}">
                <h3 class="title" id="${entryId}"><a class="title-anchor" href="#${entryId}">${escapeHtml(item.title)}</a></h3>
                <p class="citation">${citations.get(entryId)}</p>
                ${tagsHtml}
                ${filmsHtml}
                ${notesHtml}
            </article>
        `;
            })
            .join('\n')
    );
}

// Each content/*.yaml file holds distinct top-level keys of the site data
function loadContent(): Notes {
    const notes = {} as Notes;
    for (const file of fs.readdirSync('content').sort()) {
        if (!file.endsWith('.yaml')) continue;
        Object.assign(notes, load(fs.readFileSync(`content/${file}`, 'utf8')));
    }
    return notes;
}

// Entries with a `ref` can be pointed at by other entries' `in` fields
function buildRefLookup(bibliography: Entry[]): Map<string, Entry> {
    const refLookup = new Map<string, Entry>();
    for (const item of bibliography) {
        if (item.ref) {
            refLookup.set(item.ref, item);
        }
    }
    return refLookup;
}

// The tag and film filter buttons are derived from what entries actually use
function collectFilterValues(bibliography: Entry[]) {
    const tags = new Set<string>();
    const films = new Set<string>();
    for (const item of bibliography) {
        item.tags?.forEach(tag => tags.add(tag));
        item.films?.forEach(film => films.add(film));
    }
    return { tags, films };
}

function generateTagFilterHtml(tagGroups: TagGroup[], tags: Set<string>): string {
    const assignedTags = new Set(tagGroups.flatMap(group => group.tags));
    const unassignedTags = Array.from(tags).filter(tag => !assignedTags.has(tag));
    if (unassignedTags.length) {
        throw new Error(`Tags not assigned to a group: ${unassignedTags.join(', ')}`);
    }

    return `
        <div id="tag-list">
          ${tagGroups
              .map(
                  group => `
            <section class="tag-group">
              <h4>${escapeHtml(group.name)}</h4>
              <div class="filter-list">
                ${group.tags
                    .filter(tag => tags.has(tag))
                    .sort(compareText)
                    .map(
                        tag =>
                            `<button type="button" class="tag" data-tag="${escapeHtml(tag)}" aria-pressed="false">${escapeHtml(tag)}</button>`,
                    )
                    .join('\n')}
              </div>
            </section>
          `,
              )
              .join('\n')}
        </div>
    `;
}

function generateFilmFilterHtml(films: Set<string>): string {
    return `
        <div class="filter-list">
          ${Array.from(films)
              .sort(compareText)
              .map(
                  film =>
                      `<button type="button" class="film" data-film="${escapeHtml(film)}" aria-pressed="false">${escapeHtml(film)}</button>`,
              )
              .join('\n')}
        </div>
    `;
}

function writeStaticAssets() {
    fs.mkdirSync('dist', { recursive: true });

    for (const asset of ['style.css', 'images', 'fonts']) {
        fs.cpSync(`src/${asset}`, `dist/${asset}`, { recursive: true });
    }

    execFileSync(process.execPath, ['node_modules/typescript/lib/tsc.js', '-p', 'tsconfig.app.json'], {
        stdio: 'inherit',
    });
}

async function buildSite() {
    const notes = loadContent();
    const bibliography = [...notes.bibliography].sort(byTitle);
    const toReadList = [...notes.to_read_list].sort(byTitle);
    const glossary = [...notes.glossary].sort(byName);
    const filmography = [...notes.films].sort(byYear);
    validateEntrySlugs(bibliography, toReadList);
    const refLookup = buildRefLookup([...notes.bibliography, ...notes.to_read_list]);
    const { tags, films } = collectFilterValues(bibliography);

    const citations = buildCitations([
        ...bibliography.map(item => toCslItem(item, entrySlug(item), refLookup)),
        ...toReadList.map(item => toCslItem(item, entrySlug(item), refLookup)),
    ]);

    writeStaticAssets();

    const template = fs.readFileSync('src/templates/index.html', 'utf8');
    const generated = mustache.render(template, {
        tags: generateTagFilterHtml(notes.tag_groups || [], tags),
        films: generateFilmFilterHtml(films),
        glossary: generateGlossaryHtml(glossary),
        filmography: generateFilmographyHtml(filmography),
        to_read_list: generateToReadListHtml(toReadList, citations),
        bibliography: generateBibliographyHtml(bibliography, citations),
    });

    const formatted = await format(generated, { parser: 'html' });
    validateInternalAnchors(formatted);

    fs.writeFileSync('dist/index.html', formatted);
    console.log(
        `Built dist/index.html: ${bibliography.length} bibliography entries, ${filmography.length} films, ${glossary.length} glossary terms, ${toReadList.length} to read.`,
    );
}

try {
    await buildSite();
} catch (e) {
    console.error(e);
    process.exitCode = 1;
}
