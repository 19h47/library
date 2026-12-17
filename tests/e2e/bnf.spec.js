/**
 * The form of a book to add takes the values of the catalogue of the BnF for the ISBN typed, in the fields left empty,
 * and says what the catalogue answered; a book of the catalogue with the ISBN typed, or without ISBN the title typed,
 * shows. The route of the catalogue answers as the plugin would: the catalogue itself is not asked. The route is
 * intercepted for the whole context, as the service worker sends the requests of the app.
 */

import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { addBook, deleteAllBooks, openApp } from './library.js';

// The route of the catalogue, in a pretty or a plain permalink.
const ROUTE = /books(\/|%2F)bnf/;

// A book of the catalogue, as the route gives it.
const BOOK = {
	title: 'Sentinelles',
	people: [
		{ name: 'Margaret Weis', role: 'author' },
		{ name: 'Simone Hilling', role: 'translator' },
	],
	publisher: 'Pocket',
	collection: '',
	series: 'Le bouclier des étoiles',
	languages: [],
	form: 0,
	meta: {
		subtitle: '',
		volume_number: 'Tome 01',
		collection_number: '5702',
		pages: '',
		edition_languages: [],
	},
};

test.describe( 'BnF', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await deleteAllBooks( requestUtils );
	} );

	test( 'the catalogue fills in the fields left empty', async ( {
		page,
	} ) => {
		await page
			.context()
			.route( ROUTE, ( route ) => route.fulfill( { json: BOOK } ) );
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );
		const title = form.locator( '[name="title"]' );

		await title.fill( 'Typed before' );
		await form.locator( '[name="isbn"]' ).fill( '978-2-266-08975-3' );
		await form.locator( '[name="isbn"]' ).press( 'Tab' );

		await expect(
			form.getByText( 'Filled in from the catalogue of the BnF' )
		).toBeVisible();
		// What was typed stays.
		await expect( title ).toHaveValue( 'Typed before' );
		// Each name in the group of its role.
		await expect(
			form
				.getByRole( 'group', { name: 'Authors' } )
				.locator( '[name="person"]' )
		).toHaveValue( 'Margaret Weis' );
		await expect(
			form
				.getByRole( 'group', { name: 'Translators' } )
				.locator( '[name="person"]' )
		).toHaveValue( 'Simone Hilling' );
		await expect( form.locator( '[name="publisher"]' ) ).toHaveValue(
			'Pocket'
		);
		await expect( form.locator( '[name="series"]' ) ).toHaveValue(
			'Le bouclier des étoiles'
		);
		await expect( form.locator( '[name="volume_number"]' ) ).toHaveValue(
			'Tome 01'
		);
		await expect(
			form.locator( '[name="collection_number"]' )
		).toHaveValue( '5702' );
	} );

	test( 'an ISBN already added links to its book', async ( {
		page,
		requestUtils,
	} ) => {
		const book = await addBook( requestUtils, {
			title: 'Added before',
			meta: { isbn: '9782070360024' },
		} );

		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );

		await form.locator( '[name="isbn"]' ).fill( '978-2-07-036002-4' );
		await form.locator( '[name="isbn"]' ).press( 'Tab' );
		await form.getByRole( 'link', { name: 'Added before' } ).click();

		// The page of the book, the form closed over it.
		await expect( page ).toHaveURL( new RegExp( `book=${ book.id }` ) );
		await expect(
			page.getByRole( 'dialog', { name: 'Add New Book' } )
		).toBeHidden();
	} );

	test( 'a title of the catalogue, without ISBN, puts its book in the library', async ( {
		page,
		requestUtils,
	} ) => {
		const book = await addBook( requestUtils, {
			title: 'L’Écume des jours',
		} );

		// On none of the shelves of the reader: a book of the catalogue.
		await requestUtils.rest( {
			method: 'DELETE',
			path: `/library/v1/books/${ book.id }/shelf`,
		} );
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );

		await form.locator( '[name="title"]' ).fill( "l'écume des jours" );
		await form.locator( '[name="title"]' ).press( 'Tab' );

		await expect(
			form.getByText( 'This book is in the catalogue:' )
		).toBeVisible();
		await form
			.getByRole( 'button', { name: 'Put it in my library' } )
			.click();

		// The page of the book, in the library, the form closed over it.
		await expect( page ).toHaveURL( new RegExp( `book=${ book.id }` ) );
		await expect(
			page.getByRole( 'dialog', { name: 'Add New Book' } )
		).toBeHidden();
		expect(
			await page.evaluate(
				( id ) => window.store.get().books[ id ].status,
				book.id
			)
		).toBe( 'in-library' );
	} );

	test( 'an ISBN the catalogue does not know leaves the form as it is', async ( {
		page,
	} ) => {
		await page.context().route( ROUTE, ( route ) =>
			route.fulfill( {
				status: 404,
				json: {
					code: 'library_not_in_bnf',
					message:
						'The catalogue of the BnF has no book of this ISBN.',
					data: { status: 404 },
				},
			} )
		);
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );

		await form.locator( '[name="isbn"]' ).fill( '978-2-266-08975-3' );
		await form.locator( '[name="isbn"]' ).press( 'Tab' );

		await expect(
			form.getByText(
				'The catalogue of the BnF has no book of this ISBN.'
			)
		).toBeVisible();
		await expect( form.locator( '[name="title"]' ) ).toHaveValue( '' );
	} );

	test( 'an ISBN whose check digit is wrong is refused', async ( {
		page,
	} ) => {
		// The route of the plugin itself, which refuses the ISBN before the catalogue is asked.
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );

		await form.locator( '[name="isbn"]' ).fill( '7671400895' );
		await form.locator( '[name="isbn"]' ).press( 'Tab' );

		await expect(
			form.getByText(
				'The last digit of the ISBN, its check digit, does not match the others: check them.'
			)
		).toBeVisible();
	} );

	test( 'an ISBN the search had not found shows its book once refused', async ( {
		page,
		requestUtils,
	} ) => {
		const book = await addBook( requestUtils, {
			title: 'Added meanwhile',
			meta: { isbn: '9782070360246' },
		} );

		// The search of the ISBN finds nothing, as before the book was added; the catalogue has none.
		await page
			.context()
			.route( /isbn(:|%3A)/, ( route ) => route.fulfill( { json: [] } ) );
		await page.context().route( ROUTE, ( route ) =>
			route.fulfill( {
				status: 404,
				json: { code: 'library_not_in_bnf', message: '', data: {} },
			} )
		);
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );

		await form.locator( '[name="title"]' ).fill( 'Typed again' );
		await form.locator( '[name="isbn"]' ).fill( '978-2-07-036024-6' );
		await form.locator( '[name="form"]' ).selectOption( { index: 1 } );
		await form.getByRole( 'button', { name: 'Save' } ).click();

		await expect(
			form.getByRole( 'link', { name: 'Added meanwhile' } )
		).toHaveAttribute( 'href', new RegExp( `book=${ book.id }` ) );
	} );

	test( 'the searches of an ISBN typed before leave the form to the one typed last', async ( {
		page,
	} ) => {
		// The search of the ISBN typed first answers after the one typed last; the catalogue has its book alone.
		await page
			.context()
			.route( /isbn(:|%3A)9782266089753/, async ( route ) => {
				await new Promise( ( resolve ) => setTimeout( resolve, 1000 ) );
				await route.fulfill( { json: [] } );
			} );
		await page.context().route( ROUTE, ( route ) =>
			route.request().url().includes( '9782266089753' )
				? route.fulfill( { json: BOOK } )
				: route.fulfill( {
						status: 404,
						json: {
							code: 'library_not_in_bnf',
							message: '',
							data: {},
						},
				  } )
		);
		await openApp( page );
		await page.getByRole( 'button', { name: 'Add New Book' } ).click();

		const form = page.locator( 'library-edit' );
		const isbn = form.locator( '[name="isbn"]' );

		await isbn.fill( '978-2-266-08975-3' );
		await isbn.press( 'Tab' );
		await isbn.fill( '978-2-84538-965-6' );
		await isbn.press( 'Tab' );

		await expect(
			form.getByText(
				'The catalogue of the BnF has no book of this ISBN.'
			)
		).toBeVisible();
		// What is checked is that nothing happens once the search typed first answers.
		// eslint-disable-next-line playwright/no-wait-for-timeout
		await page.waitForTimeout( 1500 );
		await expect( form.locator( '[name="title"]' ) ).toHaveValue( '' );
	} );
} );
