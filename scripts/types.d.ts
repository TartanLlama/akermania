// The shapes of the YAML data in content/.

export interface Container {
    title?: string;
    volume?: number | string;
    issue?: number | string;
    year?: number | string;
    publisher?: string;
    editor?: string;
    editors?: string[];
}

export interface Entry {
    title: string;
    /** Optional explicit anchor and citation slug */
    slug?: string;
    /** Identifier other entries can reference via `in` */
    ref?: string;
    author?: string;
    authors?: string[];
    editor?: string;
    editors?: string[];
    translator?: string;
    translators?: string[];
    /** A `ref` of another entry, or an inline container description */
    in?: string | Container;
    year?: number | string;
    publisher?: string;
    pages?: number | string;
    url?: string;
    accessed?: string;
    /** BCP 47 tag; opts the title out of English title-casing */
    language?: string;
    tags?: string[];
    films?: string[];
    notes?: string;
    notes_file?: string;
}

export interface Film {
    title: string;
    year: number;
    tags?: string[];
    notes?: string;
}

export interface GlossaryEntry {
    name: string;
    definition?: string;
    notes?: string;
}

export interface TagGroup {
    name: string;
    tags: string[];
}

export interface Notes {
    bibliography: Entry[];
    films: Film[];
    glossary: GlossaryEntry[];
    to_read_list: Entry[];
    tag_groups: TagGroup[];
}
