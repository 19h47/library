/**
 * The Read checkbox of the books list of the admin saves the reading of its book, then writes again its read date and
 * the percentage read, from the API, without loading the list again.
 */

import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { addBook, deleteAllBooks } from './library.js';

test.describe( 'Read checkbox', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await deleteAllBooks( requestUtils );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await deleteAllBooks( requestUtils );
	} );

	test( 'a book checked read shows its read date and the percentage read', async ( {
		page,
		requestUtils,
	} ) => {
		const book = await addBook( requestUtils, { title: 'Checked Read' } );

		await addBook( requestUtils, { title: 'Left Unread' } );
		// The columns of the list beside the title show beyond a phone.
		await page.setViewportSize( { width: 1280, height: 800 } );
		await page.goto( '/wp-admin/edit.php?post_type=library_book' );

		const row = page.locator( `#post-${ book.id }` );
		const percentage = page.locator( '[data-part="read-percentage"]' );
		const today = await page.evaluate( () =>
			window.wp.date.dateI18n(
				window.wp.date.getSettings().formats.date,
				new Date()
			)
		);
		/** @type {string[]} */
		const pages = [];

		page.on( 'request', ( request ) => {
			if ( request.url().includes( '/wp-admin/edit.php' ) ) {
				pages.push( request.url() );
			}
		} );

		await expect( row.locator( '[data-part="read-date"]' ) ).toHaveText(
			'—'
		);
		await expect( percentage ).toHaveText( '0% read' );

		await row
			.getByRole( 'checkbox', { name: 'Read: Checked Read' } )
			.check();

		await expect( row.locator( '[data-part="read-date"]' ) ).toHaveText(
			today
		);
		await expect( percentage ).toHaveText( '50% read' );
		await expect(
			row.getByRole( 'checkbox', { name: 'Read: Checked Read' } )
		).toBeEnabled();
		expect( pages ).toEqual( [] );
	} );
} );
