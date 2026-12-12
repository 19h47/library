/**
 * The lowest rating filters the books, by the rating of each, and the readings of the diary, by the rating of each
 * reading: chosen in the sheet of the filters of either view, the same one in both, a reading without rating left out.
 */

import { test, expect } from '@wordpress/e2e-test-utils-playwright';
import { addBook, deleteAllBooks, openApp, waitForIdle } from './library.js';

test.describe( 'Ratings', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await deleteAllBooks( requestUtils );

		await addBook( requestUtils, {
			title: 'Ratings Nine',
			shelf: { readings: [ '/2024-01-10#9' ] },
		} );
		// Read twice: the book is rated 8, its latest reading; its first reading, rated 6, is left out of the diary.
		await addBook( requestUtils, {
			title: 'Ratings Read Again',
			shelf: { readings: [ '/2024-02-10#6', '/2024-05-10#8' ] },
		} );
		await addBook( requestUtils, {
			title: 'Ratings Unrated',
			shelf: { readings: [ '/2024-03-10' ] },
		} );
		await addBook( requestUtils, {
			title: 'Ratings Ten',
			shelf: { readings: [ '/2024-04-10#10' ] },
		} );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await deleteAllBooks( requestUtils );
	} );

	test( 'the books rated a rating or more, its pill removing it', async ( {
		page,
	} ) => {
		await openApp( page );
		await waitForIdle( page );

		const view = page.locator( 'library-view[name="books"]' );
		const filters = view.locator( 'library-filters' );
		const count = view.locator( 'library-count' );

		await expect( count ).toHaveText( '4 books' );

		await filters.getByRole( 'button', { name: 'Filters' } ).click();
		const sheet = filters.getByRole( 'dialog' );

		await sheet
			.getByRole( 'combobox', { name: 'Rating' } )
			.selectOption( { label: '8/10 or more' } );

		await expect( count ).toHaveText( '3 books' );
		await sheet.getByRole( 'button', { name: 'Show 3 books' } ).click();
		await expect(
			view.locator( 'library-list' ).getByText( 'Ratings Unrated' )
		).toHaveCount( 0 );

		await filters
			.getByRole( 'button', {
				name: 'Remove the filter: 8/10 or more',
			} )
			.click();
		await expect( count ).toHaveText( '4 books' );
	} );

	test( 'the readings of the diary rated a rating or more, each by its own, the same as the books', async ( {
		page,
	} ) => {
		await openApp( page, '&view=diary' );
		await waitForIdle( page );

		const view = page.locator( 'library-view[name="diary"]' );
		const filters = view.locator( 'library-filters' );
		const months = view.locator( '[data-list="months"] > section' );

		await expect( months ).toHaveCount( 5 );

		await filters.getByRole( 'button', { name: 'Filters' } ).click();
		const sheet = filters.getByRole( 'dialog' );

		await sheet
			.getByRole( 'combobox', { name: 'Rating' } )
			.selectOption( { label: '8/10 or more' } );
		await sheet.getByRole( 'button', { name: 'Show 3 readings' } ).click();

		await expect( months ).toHaveCount( 3 );
		await expect( view.locator( 'library-count' ) ).toHaveText(
			'3 readings'
		);
		await expect( months.getByText( 'Ratings Unrated' ) ).toHaveCount( 0 );

		// The books view keeps the same rating.
		await page
			.getByRole( 'navigation' )
			.getByRole( 'link', { name: 'Books' } )
			.click();
		await expect(
			page.locator( 'library-view[name="books"] library-count' )
		).toHaveText( '3 books' );
	} );
} );
