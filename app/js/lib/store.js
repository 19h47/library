/**
 * Store of the reading app: the state every brick reads, and the actions that change it.
 *
 * What shows comes from the URL, as the router reads it, through show(). The parts of the state the API fills are
 * resources: each loads the first time it shows, or again once it failed, and loads again in place once a book changed,
 * if it was loaded: at once if it shows, else the next time it does. The books to buy load at once, whatever the view,
 * and again at once: kept by the service worker, they show without network, as in a bookshop. A book saved, its reading
 * or its form, loads the resources loaded again so; a book added loads them all again.
 */

import {
	__,
	appUrl,
	forms,
	icons,
	inLibrary,
	maxPerPage,
	perPage,
	serviceWorkerUrl,
	statuses,
	storageKey,
	toBuy,
} from 'library-app/app';
import { Store } from 'library-app/state';
import * as api from 'library-app/api';
import {
	readingOf,
	readingsOf,
	sortedOf,
	toApiReading,
	toApiReadingInProgress,
} from 'library-app/readings';
import { getReference, tryRoute } from 'library-app/reference';
import {
	achievements,
	calendar,
	calendarOf,
	editing,
	idea,
	page,
	pages,
	recap,
	reference,
	saving,
	terms,
	volumes,
} from 'library-app/parts';

/**
 * @import { Achievements, Book, BookValues, EndedReading, Idea, Month, PageView, Recap, ShelfValues, Stats } from 'library-app/api'
 * @import { Route } from 'library-app/router'
 * @import { BookReading } from 'library-app/readings'
 * @import { Catalog, DiaryCalendar, Editing, RecapPage, Loading, Pages, PersonPage, PublisherPage, Reference, Saving, SeriesPage, Terms, Volumes } from 'library-app/parts'
 */

/**
 * What an action done says, such as a reading saved, with the action that undoes it, if any.
 *
 * @typedef {Object} Notice
 * @property {string}                           text     What it says.
 * @property {{label: string, run: () => void}} [action] The action, its label and what it does.
 */

/** @typedef {'search'|'inProgress'|'toBuy'} List The lists of books loaded by pages. */

/**
 * The parts of the state that change part by part: the resources, the books of the series of the book open, the
 * saving of its reading, the form of a book and the names it suggests.
 *
 * @typedef {List|'diary'|'calendar'|'idea'|'achievements'|PageView|'recap'|'volumes'|'saving'|'editing'|'terms'|'reference'} Part
 */

/**
 * A resource: how its state starts, how it loads the first time, and how it loads again in place, after the book `id`
 * was saved, or after a while away, without one.
 *
 * @typedef {Object} Resource
 * @property {() => Object}            empty  Its state, empty.
 * @property {() => void}              load   Loads it the first time.
 * @property {( id?: number ) => void} reload Loads it again in place.
 */

/**
 * The app state: see LibraryStore.
 *
 * @typedef {Object} State
 * @property {'light'|'dark'}         theme        The theme shown.
 * @property {boolean}                themeChosen  Whether the theme was chosen over the system one.
 * @property {string}                 read         The read state of the books shown: "", "yes", "no" or "progress".
 * @property {string}                 shelf        The shelf of the books shown: "" for any of the reader, or a status.
 * @property {string[]}               forms        The term IDs of the forms of the books and the readings shown, none for any.
 * @property {string}                 rating       The lowest rating of the books and the readings shown, out of 10, "" for any.
 * @property {string}                 sort         The order of the books, "" for the latest added.
 * @property {boolean}                covers       Whether the lists of books show as a grid of their covers.
 * @property {string}                 view         The view shown, none until the router shows the one of the URL.
 * @property {string}                 query        The search of the books.
 * @property {Object<number, Book>}   books        Every book loaded, by ID.
 * @property {Stats|null}             stats        The reading stats, none until loaded.
 * @property {number}                 book         The book open, 0 for none.
 * @property {Volumes}                volumes      The books of the series of the book open.
 * @property {Saving}                 saving       The saving of its reading.
 * @property {Editing}                editing      The form of a book.
 * @property {Terms}                  terms        The names the form suggests.
 * @property {Notice|null}            notice       What an action done says, once.
 * @property {string}                 moved        How the view shown came: "forward", "back", or "".
 * @property {Pages}                  search       The books found.
 * @property {Pages}                  inProgress   The books being read.
 * @property {Pages}                  toBuy        The books to buy.
 * @property {Pages<Month>}           diary        The readings by month.
 * @property {DiaryCalendar}          calendar     The days of reading of a year, the calendar open, the year, a month or a day.
 * @property {Idea & Loading}         idea         The reading idea.
 * @property {Achievements & Loading} achievements The achievements.
 * @property {PersonPage}             person       The person open.
 * @property {SeriesPage}             series       The series open.
 * @property {PublisherPage}          publisher    The collection open.
 * @property {RecapPage}              recap        The recap of the year open, with the days of its calendar.
 * @property {Reference & Loading}    reference    The reference of the API.
 */

// Kept between visits, under the key of the config. The query, the view and the page open are in the URL only, which the router reads.
const SAVED = [
	'theme',
	'themeChosen',
	'read',
	'shelf',
	'forms',
	'rating',
	'sort',
	'covers',
];
// Every status, which the config gives separated with commas, as the API takes them.
const STATUSES = statuses.split( ',' );
// The orders of the books besides the latest added, as the API names them: by title from A, the others highest or latest first.
const SORTS = [ 'title', 'rating', 'read' ];
// The filters of the books, none chosen, and their order: see load().
const NO_FILTERS = { read: '', shelf: '', forms: [], rating: '', sort: '' };
const FILTERS = Object.keys( NO_FILTERS );
// The filters of the books that filter the readings of the diary and of its calendar too.
const READING_FILTERS = [ 'forms', 'rating' ];
// Every form, which the config gives separated with commas, by term ID.
const FORMS = forms.split( ',' );
// The page of a book, opened from its card, its cover or a link.
const BOOK_VIEW = 'book';
// The recap of a year, opened from the diary or, in January, from the home.
const RECAP_VIEW = 'recap';
// The calendar, opened from the diary, its year, its month or its day in its URL.
const CALENDAR_VIEW = 'calendar';
// The reference of the API, for development, opened by searching its name: it loads as it first shows, and never goes stale.
const API_VIEW = 'api';
// The home, the books view without a query, shows the books being read, the latest readings, the reading idea and the achievements close to be earned.
/** @type {string[]} */
const HOME = [ 'inProgress', 'diary', 'idea', 'achievements' ];
// The resources each view shows; the page of a book shows the book open.
/** @type {Object<string, string|string[]>} */
const VIEW_RESOURCES = {
	books: 'search',
	diary: 'diary',
	calendar: 'calendar',
	idea: 'idea',
	achievements: 'achievements',
	'to-buy': 'toBuy',
	...Object.fromEntries( api.PAGE_VIEWS.map( ( view ) => [ view, view ] ) ),
	[ RECAP_VIEW ]: 'recap',
};
// A search waits for a pause in the typing.
const SEARCH_DELAY = 250;
// Back to the app after this long, as from another app, its data load again: they may have changed in the admin or on another device.
const REFRESH_AFTER_MS = 5 * 60 * 1000;

const $root = document.documentElement;
/** @type {HTMLMetaElement} */
const $themeColor = document.querySelector( 'meta[name="theme-color"]' );
/** @type {HTMLLinkElement} */
const $favicon = document.querySelector( 'link[rel="icon"]' );
const darkQuery = matchMedia( '(prefers-color-scheme: dark)' );

/**
 * What localStorage holds, checked: anything else falls back. The theme chosen is the one the theme script read from
 * it before the first paint, on <html data-theme>.
 *
 * @return {Pick<State, 'theme'|'themeChosen'|'read'|'shelf'|'forms'|'rating'|'sort'|'covers'>} What it holds.
 */
function load() {
	let saved = null;

	try {
		saved = JSON.parse( localStorage.getItem( storageKey ) );
	} catch {}

	const theme = /** @type {State['theme']|undefined} */ (
		$root.dataset.theme
	);

	return {
		// The theme shown, and whether it was chosen over the system one.
		theme: theme ?? ( darkQuery.matches ? 'dark' : 'light' ),
		themeChosen: undefined !== theme,
		// "", "yes" or "no", the search keyword read:, or "progress", the keyword progress:.
		read: [ 'yes', 'no', 'progress' ].includes( saved?.read )
			? saved.read
			: '',
		// "" for any shelf of the reader, or the status of the books shown, such as not kept.
		shelf: STATUSES.includes( saved?.shelf ) ? saved.shelf : '',
		// None for any, or the term IDs of the forms of the books shown, such as comics.
		forms: Array.isArray( saved?.forms )
			? FORMS.filter( ( form ) => saved.forms.includes( form ) )
			: [],
		// "" for any, or the lowest rating of the books shown, out of 10, such as 8.
		rating: isRating( saved?.rating ) ? saved.rating : '',
		// "" for the latest added, or one of SORTS.
		sort: SORTS.includes( saved?.sort ) ? saved.sort : '',
		covers: true === saved?.covers,
	};
}

/**
 * Whether `value` is a rating, out of 10, as a string: from 1 to 10, by half points.
 *
 * @param {unknown} value The value.
 * @return {boolean} Whether it is one.
 */
function isRating( value ) {
	const rating = Number( value );

	return (
		'string' === typeof value &&
		'' !== value &&
		rating >= 1 &&
		rating <= 10 &&
		Number.isInteger( rating * 2 )
	);
}

/**
 * SAVED goes to localStorage.
 *
 * @param {State} state The state.
 */
function save( state ) {
	try {
		localStorage.setItem(
			storageKey,
			JSON.stringify(
				Object.fromEntries(
					SAVED.map( ( key ) => [ key, state[ key ] ] )
				)
			)
		);
	} catch {}
}

/**
 * Whether the home shows: the books view, without a query.
 *
 * @param {State} state The state.
 * @return {boolean} Whether it shows.
 */
export function isHome( state ) {
	return 'books' === state.view && ! state.query.trim();
}

/**
 * The search sent to the API: the query, the read state as the keyword read:, or the reading in progress as progress:,
 * and the lowest rating as rating:.
 *
 * @param {State} state The state, its query, its read state and its rating.
 * @return {string} The search.
 */
function searchOf( { query, read, rating } ) {
	const keyword =
		'progress' === read ? 'progress:yes' : read && `read:${ read }`;

	return [ query.trim(), keyword, rating && `rating:${ rating }` ]
		.filter( Boolean )
		.join( ' ' );
}

/**
 * What a list asks the API for: `search` the books the search finds on the shelf chosen, else on any shelf of the
 * reader but the books to buy for the books to read, which are not at hand, and of the form chosen, in the order chosen;
 * `toBuy` the books to buy; `inProgress` the books being read, the latest started first. The app lists the books of the
 * reader, never the whole catalogue.
 *
 * @param {List}  list  The list.
 * @param {State} state The state, its search and filters.
 * @return {Object<string, string>} The query of the books.
 */
function queryOf( list, state ) {
	if ( 'toBuy' === list ) {
		return { shelf: toBuy };
	}

	if ( 'inProgress' === list ) {
		return { search: 'progress:yes', shelf: statuses, orderby: 'started' };
	}

	const search = searchOf( state );
	const atHand = STATUSES.filter( ( item ) => toBuy !== item ).join();
	const shelf = state.shelf || ( 'no' === state.read ? atHand : statuses );
	const order = state.sort && {
		orderby: state.sort,
		order: 'title' === state.sort ? 'asc' : 'desc',
	};

	return {
		...( search && { search } ),
		shelf,
		...( state.forms.length && { forms: state.forms.join() } ),
		...order,
	};
}

/**
 * The app state. Every brick reads and writes it, none knows the others.
 * `books` holds every book loaded, by ID; the views refer to them by ID:
 * `search` the books found, `inProgress` the books being read, `diary` the readings by month, `idea` the reading idea, `toBuy` the books to buy, latest added first,
 * `person` the person open, `series` the series open, `publisher` the collection open, `recap` the recap of the year open, `book` the book open, `volumes` the books of its series,
 * `saving` the saving of its reading, `editing` the form of a book, to add or edit, `terms` the names it suggests,
 * `reference` the reference of the API and the requests tried from it,
 * `notice` what an action done says, such as a reading saved, with the `action` that undoes it if any, once: a new object each time,
 * `view` the view shown, none until the router shows the one of the URL, `query` the search of the books,
 * `moved` how the view shown came, "forward" opened or "back" through the history, for the bricks to place the focus.
 *
 * @augments {Store<State>}
 */
class LibraryStore extends Store {
	/**
	 * The search waiting for a pause in the typing, 0 for none.
	 *
	 * @type {number}
	 */
	#timeout = 0;
	/**
	 * The request running of each resource: another one cancels it.
	 *
	 * @type {Object<string, AbortController>}
	 */
	#controllers = {};
	/**
	 * The resources loaded, hidden as a book changed: they load again in place the next time they show.
	 *
	 * @type {Set<string>}
	 */
	#stale = new Set();
	/**
	 * The title typed last in the form of a book to add, whose search alone fills it.
	 *
	 * @type {string}
	 */
	#title = '';

	/**
	 * The digits of the ISBN typed last in the form of a book to add, whose searches alone fill it.
	 *
	 * @type {string}
	 */
	#isbn = '';

	/**
	 * The resources: the parts of the state the API fills, each with its state `empty`, how it loads the first time, and
	 * how it loads again in place, `reload( id )`, after the book `id` was saved, or after a while away, without one.
	 *
	 * @type {Object<string, Resource>}
	 */
	#resources = {
		search: {
			empty: pages,
			load: () => this.#fetchList( 'search' ),
			// A book saved leaves the books found if the search no longer finds it; back after a while, as many load again.
			reload: ( id ) =>
				id
					? this.#refreshList( 'search', id )
					: this.#fetchList( 'search', {
							count: this.get().search.items.length,
							inPlace: true,
					  } ),
		},
		inProgress: {
			empty: pages,
			load: () => this.#fetchList( 'inProgress' ),
			reload: () => this.#fetchList( 'inProgress', { inPlace: true } ),
		},
		toBuy: {
			empty: pages,
			load: () => this.#fetchList( 'toBuy' ),
			reload: () =>
				this.#fetchList( 'toBuy', {
					count: this.get().toBuy.items.length,
					inPlace: true,
				} ),
		},
		diary: {
			empty: pages,
			load: () => this.#fetchDiary( 1 ),
			reload: () => this.#refreshDiary(),
		},
		calendar: {
			empty: calendar,
			load: () => this.#fetchCalendar(),
			reload: () => this.#fetchCalendar(),
		},
		idea: {
			empty: idea,
			load: () => this.#fetchIdea( 0 ),
			reload: () => this.#fetchIdea( this.get().idea.position ),
		},
		achievements: {
			empty: achievements,
			load: () => this.#fetchAchievements(),
			reload: () => this.#fetchAchievements(),
		},
		...Object.fromEntries(
			api.PAGE_VIEWS.map( ( view ) => [
				view,
				{
					empty: () => page( view ),
					load: () => this.#fetchPage( view ),
					reload: () => this.#fetchPage( view ),
				},
			] )
		),
		recap: {
			empty: recap,
			load: () => this.#fetchRecap(),
			reload: () => this.#fetchRecap(),
		},
	};

	constructor() {
		// The resources come right after, from their private field.
		super(
			/** @type {State} */ ( {
				...load(),
				view: '',
				query: '',
				books: {},
				stats: null,
				book: 0,
				volumes: volumes(),
				saving: saving(),
				editing: editing(),
				terms: terms(),
				reference: reference(),
				notice: null,
				moved: '',
			} )
		);

		this.set( ( state ) => ( { ...state, ...this.#emptyResources() } ) );

		darkQuery.addEventListener( 'change', ( { matches } ) => {
			this.set( ( state ) =>
				state.themeChosen
					? state
					: { ...state, theme: matches ? 'dark' : 'light' }
			);
		} );

		this.subscribe( ( state, previous ) => {
			if ( SAVED.some( ( key ) => state[ key ] !== previous[ key ] ) ) {
				save( state );
			}
		} );

		let hiddenAt = 0;

		document.addEventListener( 'visibilitychange', () => {
			if ( document.hidden ) {
				hiddenAt = Date.now();
			} else if ( hiddenAt && Date.now() - hiddenAt > REFRESH_AFTER_MS ) {
				this.#refresh();
			}
		} );

		// Back online, what could not load loads again, if it shows.
		addEventListener( 'online', () => this.#loadShown() );

		this.#fetchStats();
		this.#load( 'toBuy' );
	}

	/**
	 * Shows what the URL says, as the router reads it: its view, the book or the page open, and the search of the books;
	 * the data of a view load the first time it shows. `navigationType` is how it came, as the Navigation API names it:
	 * a link to a search, pushed, shows all the books it finds, whatever the filters chosen; gone back to, through the
	 * history, a view gives back the focus it had.
	 *
	 * @param {Route}  route            What the URL shows.
	 * @param {string} [navigationType] How it came: "push", "replace", "traverse" or "reload".
	 */
	show( { view, id, query }, navigationType = '' ) {
		const isSearchLink =
			'books' === view &&
			'push' === navigationType &&
			query &&
			query !== this.get().query;

		this.set( ( state ) => ( {
			...state,
			moved:
				{ push: 'forward', replace: 'forward', traverse: 'back' }[
					navigationType
				] ?? '',
			// The books found load again once the books view shows.
			...( 'books' === view &&
				query !== state.query && { query, search: pages() } ),
			...( isSearchLink && NO_FILTERS ),
		} ) );
		this.#show( view, id );
	}

	/**
	 * Tries a GET request from the reference of the API, for the endpoint `key`: its answer replaces the one before.
	 *
	 * @param {string} key  The key of the endpoint.
	 * @param {string} path The path, with its arguments.
	 */
	async tryRoute( key, path ) {
		const tried = ( update ) =>
			this.#update( 'reference', ( current ) => ( {
				tries: {
					...current.tries,
					[ key ]: { ...current.tries[ key ], ...update },
				},
			} ) );

		tried( { loading: true } );
		tried( { ...( await tryRoute( path ) ), loading: false } );
	}

	/**
	 * The search of the books, as typed: it waits for a pause in the typing, unless it is submitted, `now`.
	 *
	 * @param {string}  query         The search.
	 * @param {Object}  [options]     Options.
	 * @param {boolean} [options.now] Whether it searches at once.
	 */
	setQuery( query, { now = false } = {} ) {
		this.set( ( state ) => ( { ...state, query } ) );
		this.#loadHome();

		clearTimeout( this.#timeout );
		this.#timeout = setTimeout(
			() => this.#fetchList( 'search' ),
			now ? 0 : SEARCH_DELAY
		);
	}

	/**
	 * A filter of the books, or their order, one of FILTERS, "" or none for none: the books found load again, and the
	 * diary and the calendar loaded, as one of READING_FILTERS changes.
	 *
	 * @param {string}          filter The filter.
	 * @param {string|string[]} value  Its value, "" for none; the values of the forms, none for any.
	 */
	setFilter( filter, value ) {
		if ( ! FILTERS.includes( filter ) ) {
			return;
		}

		this.set( ( state ) => ( { ...state, [ filter ]: value } ) );
		this.#fetchList( 'search' );

		if ( ! READING_FILTERS.includes( filter ) ) {
			return;
		}

		const { diary, calendar: days } = this.get();

		if ( diary.page || diary.loading ) {
			this.#fetchDiary( 1 );
		}

		if ( days.loaded || days.loading ) {
			this.#fetchCalendar();
		}
	}

	/**
	 * The next books of a list, `search` or `toBuy`, unless some are loading or none is left.
	 *
	 * @param {List} list The list.
	 */
	loadMoreBooks( list ) {
		const { loading, items, total } = this.get()[ list ];
		// The books found are those of the search before the one typed, which replaces them: none loads after them.
		const isWaiting = 'search' === list && this.#timeout;

		if ( ! loading && ! isWaiting && items.length < total ) {
			this.#fetchList( list, { offset: items.length } );
		}
	}

	/**
	 * The next page of the books of the page `key`, `person`, `series` or `publisher`, unless one is loading or none is left.
	 *
	 * @param {PageView} key The page.
	 */
	loadMorePageBooks( key ) {
		const { loading, page: current, books } = this.get()[ key ];

		if ( ! loading && current * perPage < books.length ) {
			this.#fetchPageBooks( key, current + 1 );
		}
	}

	/** The next page of the diary, unless one is loading or none is left. */
	loadMoreDiary() {
		const { loading, page: current, pages: last } = this.get().diary;

		if ( ! loading && current < last ) {
			this.#fetchDiary( current + 1 );
		}
	}

	/** The next idea of the week, back to the first one after the last. */
	nextIdea() {
		const { position, idea_count: total, loading } = this.get().idea;

		if ( ! loading && total ) {
			this.#fetchIdea( ( position + 1 ) % total );
		}
	}

	/**
	 * Opens the form of a book: of the book `id`, its values loaded first, or of a book to add, empty.
	 * The names it suggests load the first time.
	 *
	 * @param {number} [id] The book to edit, 0 for a book to add.
	 */
	async openEdit( id = 0 ) {
		const { view, book: shown } = this.get();
		let book = null;
		let error = '';

		if ( id ) {
			try {
				book = await api.getForm( id );
			} catch ( fetchError ) {
				error = api.errorMessage( fetchError );
			}

			// The reader may have left the page meanwhile: the form does not open over another one.
			if ( view !== this.get().view || shown !== this.get().book ) {
				return;
			}
		}

		this.set( ( state ) => ( {
			...state,
			editing: { ...editing( id, book ), open: true, error },
		} ) );

		const { loaded, loading } = this.get().terms;

		if ( ! loaded && ! loading ) {
			this.#fetchTerms();
		}
	}

	closeEdit() {
		this.set( ( state ) =>
			state.editing.open ? { ...state, editing: editing() } : state
		);
	}

	/**
	 * Looks for the book that has the ISBN typed in the form of a book to add, such as a book to buy found in a bookshop;
	 * for a book not added yet, looks for it in the catalogue of the BnF, whose values the form takes. An ISBN has 10 or
	 * 13 digits, hyphens aside. An ISBN typed again leaves the search of the one before.
	 *
	 * @param {string} isbn The ISBN typed.
	 */
	async checkIsbn( isbn ) {
		const digits = isbn.replace( /[\s-]/g, '' );
		const isIsbn = [ 10, 13 ].includes( digits.length );
		let duplicate = 0;

		this.#isbn = digits;

		if ( isIsbn ) {
			try {
				const found = await api.findIsbn( digits );

				await this.#fetchBooks( found ? [ found ] : [] );
				duplicate = found;
			} catch {
				// Searched in the catalogue of the BnF all the same: saving refuses an ISBN another book has, and shows that book.
			}
		}

		// An ISBN typed again meanwhile has its own searches.
		if ( digits !== this.#isbn ) {
			return;
		}

		/** @type {Catalog} */
		const searching = {
			isbn: digits,
			status: isIsbn && ! duplicate ? 'searching' : '',
			book: null,
		};

		this.#update( 'editing', ( current ) =>
			current.open && ! current.id
				? { duplicate, catalog: searching }
				: {}
		);

		if ( ! isIsbn || duplicate ) {
			return;
		}

		const answer = await api.findInBnf( digits );
		/** @type {Catalog} */
		const catalog = { isbn: digits, ...answer };

		this.#update( 'editing', ( current ) =>
			current.open && ! current.id && digits === this.#isbn
				? { catalog }
				: {}
		);
	}

	/**
	 * Looks for a book of the catalogue with the title typed in the form of a book to add without ISBN, such as a book
	 * printed before ISBNs: the reader puts it on their shelves rather than adding it twice. A title typed again leaves
	 * the search of the one before.
	 *
	 * @param {string} title The title typed.
	 */
	async checkTitle( title ) {
		const typed = title.trim();
		let duplicate = 0;

		this.#title = typed;

		if ( typed ) {
			try {
				duplicate = await api.findTitle( typed );
				await this.#fetchBooks( duplicate ? [ duplicate ] : [] );
			} catch {
				duplicate = 0;
			}
		}

		this.#update( 'editing', ( current ) =>
			current.open &&
			! current.id &&
			! current.catalog.isbn &&
			typed === this.#title
				? { duplicate }
				: {}
		);
	}

	/**
	 * The book `id`, to buy or on none of the shelves of the reader, kept: it joins their library. What was loaded loads
	 * again, in place, as after a book saved. Returns its ID once kept, for its page to open, which then closes the form
	 * of a book to add, else 0.
	 *
	 * @param {number} id The book to keep.
	 * @return {Promise<number>} Its ID once kept, else 0.
	 */
	async keepBook( id ) {
		this.#update( 'editing', () => ( { loading: true, error: '' } ) );

		try {
			this.#addBooks( [
				await api.saveShelf( id, { status: inLibrary } ),
			] );
			this.#reloadAdded();

			return id;
		} catch ( error ) {
			this.#update( 'editing', () => ( {
				loading: false,
				error: api.errorMessage( error ),
			} ) );

			return 0;
		}
	}

	/**
	 * Adds a book, the image of its cover uploaded first. What was loaded loads again, in place, so the book comes first
	 * among the books, and so do the names to suggest, with the ones it added. Returns its ID, for its page to open, for
	 * its reading, which then closes the form, else 0.
	 *
	 * @param {BookValues & {cover: File|null}} values The values of the form, and the photo of its cover, if any.
	 * @return {Promise<number>} Its ID once added, else 0.
	 */
	async addBook( { cover, ...book } ) {
		this.#update( 'editing', () => ( { loading: true, error: '' } ) );

		try {
			const coverId = cover ? await api.uploadCover( cover, book ) : 0;
			const [ id ] = this.#addBooks( [
				await api.addBook( { ...book, featured_media: coverId } ),
			] );

			this.#reloadAdded();

			return id;
		} catch ( error ) {
			// An ISBN the search had not found, such as one of a book added meanwhile: its book shows, as one found.
			const duplicate = api.takenBook( error );

			if ( duplicate ) {
				await this.#fetchBooks( [ duplicate ] ).catch( () => {} );
			}

			this.#update( 'editing', () => ( {
				loading: false,
				error: api.errorMessage( error ),
				...( duplicate && { duplicate } ),
			} ) );

			return 0;
		}
	}

	/**
	 * Saves the form of the book open, which then shows its new values. Only what changed is sent: the publisher
	 * with its collection, the meta one by one; a photo picked is uploaded first, a cover removed is sent as 0.
	 * The views load again as after a reading, and so do the names to suggest, with the ones it added.
	 *
	 * @param {BookValues & {cover: File|null, coverRemoved: boolean}} values The values of the form, the photo of its cover, if any, and whether the cover was removed.
	 */
	async editBook( { cover, coverRemoved, meta, ...values } ) {
		const { books, editing: form } = this.get();
		const { id, book } = form;
		// Compared as JSON: the people are objects, each name with its role, and the languages lists.
		const changes = /** @type {Partial<BookValues>} */ (
			Object.fromEntries(
				Object.entries( values ).filter(
					( [ key, value ] ) =>
						JSON.stringify( value ) !==
						JSON.stringify( book[ key ] )
				)
			)
		);
		const changedMeta = Object.fromEntries(
			Object.entries( meta ).filter(
				( [ key, value ] ) =>
					JSON.stringify( value ) !==
					JSON.stringify( book.meta[ key ] )
			)
		);

		// A collection is under its publisher: they go together.
		if ( 'publisher' in changes || 'collection' in changes ) {
			changes.publisher = values.publisher;
			changes.collection = values.collection;
		}

		if ( Object.keys( changedMeta ).length ) {
			changes.meta = changedMeta;
		}

		if ( coverRemoved && ! cover && books[ id ].edition_cover ) {
			changes.featured_media = 0;
		}

		if ( ! cover && ! Object.keys( changes ).length ) {
			this.closeEdit();
			return;
		}

		this.#update( 'editing', () => ( { loading: true, error: '' } ) );

		try {
			if ( cover ) {
				changes.featured_media = await api.uploadCover( cover, {
					...values,
					meta,
				} );
			}

			this.#addBooks( [ await api.saveBook( id, changes ) ] );
			// The form closes on the book; the names to suggest load again the next time it opens.
			this.set( ( state ) => ( {
				...state,
				editing: editing(),
				terms: terms(),
			} ) );
			this.#reloadLoaded( id );
		} catch ( error ) {
			this.#update( 'editing', () => ( {
				loading: false,
				error: api.errorMessage( error ),
			} ) );
		}
	}

	/**
	 * Says that the reading of the book `id` was saved, in a notice whose action Undo puts it back as it was, `before`.
	 *
	 * @param {number}      id     The book.
	 * @param {BookReading} before Its reading before.
	 */
	#noticeSaved( id, before ) {
		const undo = async () => {
			try {
				this.#addBooks( [ await this.#writeReading( id, before ) ] );
				this.#reloadLoaded( id );
				this.set( ( state ) => ( {
					...state,
					notice: { text: __( 'Reading undone.', 'library' ) },
				} ) );
			} catch ( error ) {
				this.set( ( state ) => ( {
					...state,
					notice: { text: api.errorMessage( error ) },
				} ) );
			}
		};

		this.set( ( state ) => ( {
			...state,
			notice: {
				text: __( 'Reading saved.', 'library' ),
				action: { label: __( 'Undo', 'library' ), run: undo },
			},
		} ) );
	}

	/**
	 * Writes the reading of the book `id` through the route of its shelf, which a reader may use on a book they cannot
	 * edit: their copy and where it goes at once, then off their shelves when they took it off, once their readings are
	 * written, as a book read stays on them; a copy given to a book on none of them puts it on one. Returns the book as it
	 * is now.
	 *
	 * @param {number}      id      The book.
	 * @param {BookReading} reading Its reading: the copy to write, and where it goes.
	 * @return {Promise<Book>} The book.
	 */
	async #writeReading( id, { copy, status } ) {
		const before = this.get().books[ id ];
		const values = {
			...copy,
			...( status && status !== before.status && { status } ),
		};
		const book = Object.keys( values ).length
			? await api.saveShelf( id, values )
			: before;

		return status || ! before.status ? book : api.removeShelf( id );
	}

	/**
	 * Saves the reading of the book open, which says so, with Undo. Only what changed is sent, so a value the form
	 * cannot show stays as it is; marked as unread, the book loses its readings ended on the server.
	 * It goes through the route of the shelf, which writes the readings at once: the core API, which removes a meta
	 * value by value, would remove two readings of unknown dates, the same, together.
	 *
	 * @param {Object}         reading              The reading, as the form gives it.
	 * @param {boolean}        reading.read         Whether the book is read.
	 * @param {boolean}        reading.inProgress   Whether it is being read.
	 * @param {string}         reading.started      The day its reading in progress started, or empty.
	 * @param {EndedReading[]} reading.readings     Its readings ended, by their days, each with its rating.
	 * @param {string}         reading.printedDate  When the copy of the reader was printed, or empty.
	 * @param {string}         reading.notes        Their notes, as typed.
	 * @param {File|null}      reading.photo        The photo of their copy picked, uploaded first, if any.
	 * @param {boolean}        reading.photoRemoved Whether the photo of their copy is removed.
	 * @param {string}         reading.status       Where it is for the reader, empty on none of their shelves.
	 */
	async saveReading( {
		read,
		inProgress,
		started,
		readings,
		printedDate,
		notes,
		photo,
		photoRemoved,
		status,
	} ) {
		const { book: id, books } = this.get();
		const book = books[ id ];
		const ended = readings.map( toApiReading );
		const given = inProgress
			? [ ...ended, toApiReadingInProgress( started ) ]
			: ended;
		/** @type {ShelfValues} */
		const copy = {};

		if ( read !== book.read ) {
			copy.read = read;
		}

		if ( inProgress !== book.in_progress ) {
			copy.in_progress = inProgress;
		}

		// By their days, as the form gives them, in any order.
		if ( sortedOf( given ) !== sortedOf( readingsOf( book ) ) ) {
			copy.readings = given;
		}

		if ( printedDate !== book.printed_date ) {
			copy.printed_date = printedDate;
		}

		if ( notes !== book.notes ) {
			copy.notes = notes;
		}

		if ( photoRemoved && ! photo && book.copy_cover ) {
			copy.cover = 0;
		}

		if (
			! photo &&
			! Object.keys( copy ).length &&
			status === book.status
		) {
			return;
		}

		this.#update( 'saving', () => ( { loading: true, error: '' } ) );

		try {
			// Named after the book, as the cover of its edition.
			if ( photo ) {
				copy.cover = await api.uploadCover( photo, {
					title: book.title,
					people: book.people,
					series: '',
					meta: { isbn: book.isbn },
				} );
			}

			this.#addBooks( [
				await this.#writeReading( id, { copy, status } ),
			] );
			this.set( ( state ) => ( { ...state, saving: saving() } ) );
			this.#reloadLoaded( id );
			this.#noticeSaved( id, readingOf( book ) );
		} catch ( error ) {
			this.#update( 'saving', () => ( {
				loading: false,
				error: api.errorMessage( error ),
			} ) );
		}
	}

	toggleTheme() {
		this.set( ( state ) => ( {
			...state,
			theme: 'dark' === state.theme ? 'light' : 'dark',
			themeChosen: true,
		} ) );
	}

	/**
	 * The lists of books show as a grid of their covers, or as cards.
	 *
	 * @param {boolean} covers Whether they show as a grid of their covers.
	 */
	setCovers( covers ) {
		this.set( ( state ) => ( { ...state, covers } ) );
	}

	/**
	 * Every resource, empty.
	 *
	 * @return {Object<string, Object>} The resources, by key.
	 */
	#emptyResources() {
		return Object.fromEntries(
			Object.entries( this.#resources ).map( ( [ key, resource ] ) => [
				key,
				resource.empty(),
			] )
		);
	}

	/**
	 * Loads the resource `key` as it shows: the first time, or again once it failed; again in place if a book changed
	 * while it was hidden. Not while it loads.
	 *
	 * @param {string} key The resource.
	 */
	#load( key ) {
		const { loaded, loading, error } = this.get()[ key ];
		// eslint-disable-next-line @wordpress/no-unused-vars-before-return -- No longer stale either way, even while it loads.
		const isStale = this.#stale.delete( key );

		if ( loading ) {
			return;
		}

		if ( ! loaded || error ) {
			this.#resources[ key ].load();
		} else if ( isStale ) {
			this.#resources[ key ].reload();
		}
	}

	/**
	 * The resources the view shown shows, the books to buy with them: see VIEW_RESOURCES and HOME.
	 *
	 * @return {string[]} The resources.
	 */
	#shownResources() {
		const state = this.get();
		const shown = [
			'toBuy',
			...[ VIEW_RESOURCES[ state.view ] ].flat(),
			...( isHome( state ) ? HOME : [] ),
		];

		return shown.filter( Boolean );
	}

	/** Loads what the view shown shows, as it shows. */
	#loadShown() {
		this.#shownResources().forEach( ( key ) => this.#load( key ) );
	}

	/** Loads what the home shows, when it shows. */
	#loadHome() {
		if ( isHome( this.get() ) ) {
			HOME.forEach( ( key ) => this.#load( key ) );
		}
	}

	/**
	 * Shows a view, and loads its data the first time: the page of a person, a series or a collection starts again for another `id`,
	 * as the recap for another year, the page of a book shows the book `id`, its reading not saved left behind.
	 *
	 * @param {string} view The view.
	 * @param {number} [id] The ID of its book or its term, or the year of the recap, 0 for none.
	 */
	#show( view, id = 0 ) {
		const book = BOOK_VIEW === view ? id : 0;
		const current = this.get();
		const fresh =
			( api.PAGE_VIEWS.includes( /** @type {PageView} */ ( view ) ) &&
				id !== current[ view ].id && { [ view ]: page( view, id ) } ) ||
			( RECAP_VIEW === view &&
				id !== current.recap.year && { recap: recap( id ) } );
		const period = CALENDAR_VIEW === view && calendarOf( id );
		// Another year of the calendar loads its days; the same one shows another of its months or days.
		const shownCalendar =
			period &&
			( period.year === current.calendar.year
				? { calendar: { ...current.calendar, ...period } }
				: {
						calendar: calendar(
							period.year,
							period.scale,
							period.month,
							period.day
						),
				  } );

		this.set( ( state ) => {
			const next =
				state.view === view && state.book === book
					? state
					: { ...state, view, book, saving: saving() };

			return { ...next, ...fresh, ...shownCalendar };
		} );

		if ( BOOK_VIEW === view ) {
			this.#loadBook( id );
		}

		if ( API_VIEW === view ) {
			this.#loadReference();
		}

		this.#loadShown();
	}

	/**
	 * Loads the book `id` of the page of a book, unless it is loaded, then its series. A book not found, as from a link
	 * to a book deleted, or that could not load, leaves its page for the home, which says why.
	 *
	 * @param {number} id The book.
	 */
	async #loadBook( id ) {
		let failure = null;

		try {
			await this.#fetchBooks( [ id ] );
		} catch ( error ) {
			failure = error;
		}

		// The URL may have changed meanwhile.
		if ( BOOK_VIEW !== this.get().view || id !== this.get().book ) {
			return;
		}

		if ( id in this.get().books ) {
			this.#loadVolumes();
			return;
		}

		const text = failure
			? api.errorMessage( failure )
			: __( 'No book found.', 'library' );

		navigation.navigate( appUrl, { history: 'replace' } );
		this.set( ( state ) => ( { ...state, notice: { text } } ) );
	}

	/** Loads the books of the series of the book open, unless they are loaded or loading. */
	#loadVolumes() {
		const { books, book, volumes: current } = this.get();
		const name = books[ book ]?.series ?? '';

		if ( name && name !== current.name ) {
			this.#fetchVolumes( name );
		}
	}

	/**
	 * What was loaded, again in place, after the book `id` was saved, or after a while away, without one: the stats, the
	 * series of the book open, and every resource loaded, at once if it shows, else the next time it does, so that a
	 * view gone back to shows the books as they are, where it was.
	 *
	 * @param {number} [id] The book saved, 0 for none.
	 */
	#reloadLoaded( id = 0 ) {
		const state = this.get();
		const shown = this.#shownResources();
		// Its reading states may have changed, or its series.
		const series = state.books[ state.book ]?.series ?? '';

		this.#fetchStats();

		if ( series ) {
			this.#fetchVolumes( series );
		} else {
			this.set( ( current ) => ( { ...current, volumes: volumes() } ) );
		}

		Object.entries( this.#resources )
			.filter( ( [ key ] ) => state[ key ].loaded )
			.forEach( ( [ key, resource ] ) =>
				shown.includes( key )
					? resource.reload( id )
					: this.#stale.add( key )
			);
	}

	/**
	 * Back to the app after a while: what was loaded loads again in place, as after a book saved, the books found as
	 * many as they were, and so do the book open, the books of the page open and the names to suggest.
	 */
	#refresh() {
		const { book } = this.get();
		const pageBooks = api.PAGE_VIEWS.flatMap( ( view ) => [
			...this.get()[ view ].items,
			...this.get()[ view ].wishes,
		] );

		this.set( ( state ) => ( { ...state, terms: terms() } ) );
		this.#reloadLoaded();
		// The book open with them, though they are loaded, as they may have changed elsewhere.
		this.#fetchBooks( [ ...( book ? [ book ] : [] ), ...pageBooks ], {
			fresh: true,
		} ).catch( () => {} );
	}

	/**
	 * After a book was added or bought: what was loaded loads again in place, as after a book saved, rather than
	 * emptied, which made what shows go and come back; the names to suggest load again the next time the form opens.
	 */
	#reloadAdded() {
		this.set( ( state ) => ( { ...state, terms: terms() } ) );
		this.#reloadLoaded();
	}

	/**
	 * Changes the part `key` of the state with what `update` returns from it.
	 *
	 * @template {Part} K
	 * @param {K}                                          key    The part of the state.
	 * @param {( current: State[K] ) => Partial<State[K]>} update What changes, from the part as it is.
	 */
	#update( key, update ) {
		this.set( ( state ) => ( {
			...state,
			[ key ]: { ...state[ key ], ...update( state[ key ] ) },
		} ) );
	}

	/**
	 * Cancels the request running of the resource `key`, if any, and returns the signal of the next one.
	 *
	 * @param {string} key The resource.
	 * @return {AbortSignal} The signal of the next request.
	 */
	#signal( key ) {
		this.#controllers[ key ]?.abort();
		this.#controllers[ key ] = new AbortController();

		return this.#controllers[ key ].signal;
	}

	/**
	 * Loads the resource `key` through `request`, which returns what its state takes, from the state as it is then: it is
	 * loading meanwhile, then loaded, or says why it could not. It cancels the request of the resource running, if any,
	 * whose state it then leaves to it: `request` takes the signal that cancels it. `start` is what its state takes as it
	 * starts, `end` as it ends, either way. Returns whether it loaded.
	 *
	 * @template {Part} K
	 * @param {K}                                                                              key             The resource.
	 * @param {( signal: AbortSignal ) => Promise<( current: State[K] ) => Partial<State[K]>>} request         The request.
	 * @param {Object}                                                                         [options]       Options.
	 * @param {Partial<State[K]>}                                                              [options.start] What its state takes as it starts.
	 * @param {Partial<State[K]>}                                                              [options.end]   What its state takes as it ends.
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	async #request( key, request, { start = {}, end = {} } = {} ) {
		const signal = this.#signal( key );

		this.#update( key, () => ( { loading: true, error: '', ...start } ) );

		try {
			const update = await request( signal );

			this.#update( key, ( current ) => ( {
				...update( current ),
				loading: false,
				loaded: true,
				...end,
			} ) );

			return true;
		} catch ( error ) {
			if ( 'AbortError' !== error?.name ) {
				this.#update( key, () => ( {
					loading: false,
					loaded: true,
					error: api.errorMessage( error ),
					...end,
				} ) );
			}

			return false;
		}
	}

	/**
	 * Adds books to the ones loaded, and returns their IDs. A book loaded again as it was stays the one loaded, so what
	 * shows it, such as its reading form being filled, is not drawn again.
	 *
	 * @param {Book[]} books The books.
	 * @return {number[]} Their IDs.
	 */
	#addBooks( books ) {
		this.set( ( state ) => {
			const changed = books.filter(
				( book ) =>
					JSON.stringify( book ) !==
					JSON.stringify( state.books[ book.id ] )
			);

			return changed.length
				? {
						...state,
						books: {
							...state.books,
							...Object.fromEntries(
								changed.map( ( book ) => [ book.id, book ] )
							),
						},
				  }
				: state;
		} );

		return books.map( ( book ) => book.id );
	}

	/**
	 * Loads the books not loaded yet among `ids`, or all of them when `fresh`.
	 *
	 * @param {number[]}    ids              Book IDs.
	 * @param {Object}      [options]        Options.
	 * @param {AbortSignal} [options.signal] Cancels the requests.
	 * @param {boolean}     [options.fresh]  Whether to load them all.
	 */
	async #fetchBooks( ids, { signal, fresh = false } = {} ) {
		const { books } = this.get();
		const missing = ids.filter( ( id ) => fresh || ! ( id in books ) );

		if ( missing.length ) {
			this.#addBooks( await api.getBooks( missing, { signal } ) );
		}
	}

	/**
	 * The books of a list from `offset`, `search`, `inProgress` or `toBuy`: from 0 they replace the books of the list, from further they
	 * add to them. An offset rather than a page, as a book may have left the list. A new request of the list cancels the
	 * one running; for the search, it cancels the one waiting for a pause in the typing. `count` books at least load, up to
	 * a page of the API, so that a list loaded again keeps its length; `inPlace`, the list loads again as it is, such as
	 * after a book saved, rather than for another search, which it shows faded until then.
	 *
	 * @param {List}    list              The list.
	 * @param {Object}  [options]         Options.
	 * @param {number}  [options.offset]  The first book, from 0.
	 * @param {number}  [options.count]   How many books at least.
	 * @param {boolean} [options.inPlace] Whether the list loads again as it is.
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchList( list, { offset = 0, count = perPage, inPlace = false } = {} ) {
		if ( 'search' === list ) {
			clearTimeout( this.#timeout );
			this.#timeout = 0;
		}

		const query = queryOf( list, this.get() );
		const size = Math.min( Math.max( count, perPage ), maxPerPage );

		return this.#request(
			list,
			async ( signal ) => {
				const { books, total } = await api.findBooks( query, {
					offset,
					count: size,
					signal,
				} );
				const ids = this.#addBooks( books );

				return ( current ) => ( {
					items: offset ? [ ...current.items, ...ids ] : ids,
					total,
				} );
			},
			{
				start: { renewing: ! offset && ! inPlace },
				end: { renewing: false },
			}
		);
	}

	/**
	 * Takes the book `id` out of a list when it no longer finds it, such as a book read with the filter "To read",
	 * a book bought with the filter "To buy", or a book to buy bought.
	 *
	 * @param {List}   list The list.
	 * @param {number} id   The book.
	 */
	async #refreshList( list, id ) {
		const query = queryOf( list, this.get() );

		try {
			const isFound = await api.finds( query, id );
			// Another search, shelf or form may have replaced the books found meanwhile.
			const isListed =
				JSON.stringify( queryOf( list, this.get() ) ) ===
					JSON.stringify( query ) &&
				this.get()[ list ].items.includes( id );

			if ( ! isFound && isListed ) {
				this.#update( list, ( current ) => ( {
					items: current.items.filter( ( item ) => item !== id ),
					total: current.total - 1,
				} ) );
			}
		} catch {}
	}

	/**
	 * A page of the diary, of the forms and the rating chosen, with the books of its readings. `fresh`, they load all, as the page
	 * preloads them the first time, rather than the ones not loaded yet.
	 *
	 * @param {number}      number           The page, from 1.
	 * @param {Object}      [options]        Options.
	 * @param {boolean}     [options.fresh]  Whether its books load all.
	 * @param {AbortSignal} [options.signal] Cancels the requests.
	 * @return {Promise<{months: Month[], total: number, pages: number}>} Its months, how many readings in all, and how many pages.
	 */
	async #fetchReadings( number, { fresh = false, signal } = {} ) {
		const { forms: chosen, rating } = this.get();
		const readings = await api.getReadings(
			number,
			{ forms: chosen, rating },
			{ signal }
		);

		await this.#fetchBooks(
			readings.months.flatMap( ( { readings: items } ) =>
				items.map( ( reading ) => reading.id )
			),
			{ fresh, signal }
		);

		return readings;
	}

	/**
	 * A page of the diary: the next one, or the first one, as the page preloads it or as the forms chosen change, which
	 * replaces the months shown. A new request cancels the one running.
	 *
	 * @param {number} number The page, from 1.
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchDiary( number ) {
		return this.#request( 'diary', async ( signal ) => {
			const {
				months,
				total,
				pages: last,
			} = await this.#fetchReadings( number, {
				fresh: ! this.get().diary.loaded,
				signal,
			} );

			return ( current ) => ( {
				items: 1 === number ? months : [ ...current.items, ...months ],
				total,
				pages: last,
				page: number,
			} );
		} );
	}

	/**
	 * The pages of the diary loaded so far, again, as a book was saved: its readings added or removed take their
	 * place, and the next page follows on.
	 */
	async #refreshDiary() {
		const { page: loaded } = this.get().diary;

		if ( ! loaded ) {
			return;
		}

		const signal = this.#signal( 'diary' );

		try {
			const all = await Promise.all(
				Array.from( { length: loaded }, ( value, index ) =>
					this.#fetchReadings( index + 1, { signal } )
				)
			);
			const { total, pages: last } = all.at( -1 );

			this.#update( 'diary', () => ( {
				items: all.flatMap( ( { months } ) => months ),
				total,
				pages: last,
				page: loaded,
			} ) );
		} catch {}
	}

	/**
	 * The idea at `position` in the week's list, with its book; none, as it could not load.
	 *
	 * @param {number} position Its position, from 0.
	 */
	async #fetchIdea( position ) {
		const isLoaded = await this.#request( 'idea', async ( signal ) => {
			const found = await api.getIdea( position, { signal } );

			await this.#fetchBooks( [ found.book_id ], { signal } );

			return () => ( {
				book_id: found.book_id,
				reason: found.reason,
				position: found.position,
				idea_count: found.idea_count,
			} );
		} );

		// Cancelled, it leaves the idea to the one loading.
		if ( ! isLoaded && ! this.get().idea.loading ) {
			this.#update( 'idea', () => ( { book_id: 0 } ) );
		}
	}

	/**
	 * The page `key` open, `person`, `series` or `publisher`, then the first page of its books, unless it is loaded
	 * already: loaded again, its books show as many pages as they did, those of now, such as a book saved into it or out
	 * of it. Another person, series or collection cancels the one loading.
	 *
	 * @param {PageView} key The page.
	 */
	async #fetchPage( key ) {
		const isLoaded = await this.#request( key, async ( signal ) => {
			const data = await api.getPage( key, this.get()[ key ].id, {
				signal,
			} );
			const items = data.books.slice(
				0,
				this.get()[ key ].page * perPage
			);

			await this.#fetchBooks( [ ...items, ...data.wishes ], { signal } );

			return () => ( { ...data, items } );
		} );

		if ( isLoaded && ! this.get()[ key ].page ) {
			await this.#fetchPageBooks( key, 1 );
		}
	}

	/**
	 * A page of the books of the page `key` open, from their IDs.
	 *
	 * @param {PageView} key    The page.
	 * @param {number}   number The page of its books, from 1.
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchPageBooks( key, number ) {
		const ids = this.get()[ key ].books.slice(
			( number - 1 ) * perPage,
			number * perPage
		);

		return this.#request( key, async ( signal ) => {
			await this.#fetchBooks( ids, { signal } );

			return ( current ) => ( {
				items: [ ...current.items, ...ids ],
				page: number,
			} );
		} );
	}

	/**
	 * The days of reading of the year of the calendar, of the forms and the rating chosen, with the books finished on them.
	 * Another year cancels the one loading.
	 *
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchCalendar() {
		const { calendar: current, forms: chosen, rating } = this.get();

		return this.#request( 'calendar', async ( signal ) => {
			const loaded = await api.getCalendar(
				current.year,
				{ forms: chosen, rating },
				{ signal }
			);

			await this.#fetchBooks(
				[ ...new Set( Object.values( loaded.ends ).flat() ) ],
				{ signal }
			);

			return () => loaded;
		} );
	}

	/**
	 * The recap of the year open, with its books and the days of its calendar. Another year cancels the one loading.
	 *
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchRecap() {
		const { year } = this.get().recap;

		return this.#request( 'recap', async ( signal ) => {
			// Its days, of every form and every rating, are the ones of its calendar.
			const [ loaded, days ] = await Promise.all( [
				api.getRecap( year, { signal } ),
				api.getCalendar( year, {}, { signal } ),
			] );

			await this.#fetchBooks( loaded.books, { signal } );

			return () => ( { ...loaded, calendar: days } );
		} );
	}

	/**
	 * The books of the series `name`, in reading order. Another series cancels the one loading, and starts empty; the
	 * same one, loaded again, shows its books until the new ones come.
	 *
	 * @param {string} name The series, after its cycles.
	 * @return {Promise<boolean>} Whether it loaded.
	 */
	#fetchVolumes( name ) {
		if ( name !== this.get().volumes.name ) {
			this.set( ( state ) => ( { ...state, volumes: volumes( name ) } ) );
		}

		return this.#request( 'volumes', async ( signal ) => {
			const ids = this.#addBooks(
				await api.getVolumes( name, { signal } )
			);

			return () => ( { items: ids } );
		} );
	}

	/**
	 * The achievements earned and close to be earned.
	 *
	 * @return {Promise<boolean>} Whether they loaded.
	 */
	#fetchAchievements() {
		return this.#request( 'achievements', async ( signal ) => {
			const { earned, close } = await api.getAchievements( { signal } );

			return () => ( { earned, close } );
		} );
	}

	/** The reference of the API, unless it is loading or loaded: once it could not, it loads again as it shows. */
	#loadReference() {
		const { loading, loaded, error } = this.get().reference;

		if ( ! loading && ( ! loaded || error ) ) {
			this.#request( 'reference', async () => {
				const routes = await getReference();

				return () => ( { routes } );
			} );
		}
	}

	/** The names the form of a book suggests. */
	async #fetchTerms() {
		this.#update( 'terms', () => ( { loading: true } ) );

		try {
			const found = await api.getTerms();

			this.#update( 'terms', () => ( {
				...found,
				loading: false,
				loaded: true,
			} ) );
		} catch {
			this.#update( 'terms', () => ( { loading: false } ) );
		}
	}

	/** The reading stats; they stay as they were if they could not load. */
	async #fetchStats() {
		try {
			const stats = await api.getStats( {
				signal: this.#signal( 'stats' ),
			} );

			this.set( ( state ) => ( { ...state, stats } ) );
		} catch {}
	}
}

export const store = new LibraryStore();

// The document follows the store: CSS reads this attribute.
store.select(
	( state ) => state.theme,
	( theme ) => {
		$root.dataset.theme = theme;
		$themeColor.content = getComputedStyle( $root ).backgroundColor;
		$favicon.href = icons[ theme ];
	}
);

// The app and what it loaded, kept for a visit without network: the URL of the app is the scope of its service worker.
navigator.serviceWorker
	?.register( serviceWorkerUrl, { scope: appUrl } )
	.catch( reportError );
