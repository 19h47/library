/**
 * Read checkbox in the books list, then refresh the read date of its book and the reading percentage.
 *
 * Uses wp.apiFetch, which handles the REST root and nonce, wp.i18n, wp.date, which writes a date in the format of the
 * site, and wp.a11y, which says the new percentage, or that the reading could not be saved, the checkbox back as it was.
 * Checking a book without a read date reads it now and ends its reading in progress; unchecking it clears its read dates.
 */
( () => {
	'use strict';

	const { apiFetch } = window.wp;
	const { __, _n, sprintf } = window.wp.i18n;
	const { dateI18n, getSettings } = window.wp.date;
	const { speak } = window.wp.a11y;
	const percentSelector = '[data-part="read-percentage"]';
	/** @type {HTMLElement} */
	const readPercentageEl = document.querySelector( percentSelector );

	if ( ! readPercentageEl ) {
		return;
	}

	const checkboxes = document.querySelectorAll( '[data-part="read"]' );

	/**
	 * The read date of a book as its column says it, from the readings the API gives: its latest read date in the format
	 * of the site, or that it is unknown, and how many times it was read past one; a dash when it is not read.
	 *
	 * @param {Array<{start: string|null, end: string|null, abandoned: boolean}>} readings Its readings, in order.
	 * @return {string} What its column says.
	 */
	const readDateOf = ( readings ) => {
		// The readings finished, which read it: ended, and not abandoned.
		const finished = readings.filter(
			( reading ) => '..' !== reading.end && ! reading.abandoned
		);
		const latest = finished.at( -1 );

		if ( ! latest ) {
			return '—';
		}

		const count = finished.length;
		// Its day at noon, the same day in the time zone of the site.
		const date = latest.end
			? dateI18n(
					getSettings().formats.date,
					new Date( `${ latest.end.slice( 0, 10 ) }T12:00` )
			  )
			: __( 'Unknown date', 'library' );
		const readCount = sprintf(
			/* translators: %s: number of readings of a book. */
			_n( '%s reading', '%s readings', count, 'library' ),
			count.toLocaleString( document.documentElement.lang )
		);

		return count > 1 ? `${ date } · ${ readCount }` : date;
	};

	// The read date of the book, from the book saved, and the percentage, from the stats of the reader.
	const refresh = async ( checkbox, book ) => {
		const { percent } = await apiFetch( {
			path: '/library/v1/stats?_fields=percent',
		} );
		const label = sprintf(
			/* translators: %s: reading percentage. */
			__( '%s%% read', 'library' ),
			percent.toLocaleString( document.documentElement.lang )
		);
		const readDate = checkbox
			.closest( 'tr' )
			.querySelector( '[data-part="read-date"]' );

		if ( readDate ) {
			readDate.textContent = readDateOf( book.shelf.readings );
		}

		readPercentageEl.textContent = label;
		speak( label );
	};

	const handleChange = async ( event ) => {
		const checkbox = event.target;
		const id = checkbox.dataset.postId;

		if ( ! id ) {
			return;
		}

		const percentText = readPercentageEl.textContent;

		checkbox.disabled = true;
		readPercentageEl.textContent = readPercentageEl.dataset.loadingText;

		// Through the route of the shelf of the reader, as the reading app saves: marked as read without a read date, a book
		// is read now, its time with it, and its reading in progress ends.
		let book;

		try {
			book = await apiFetch( {
				path: `/library/v1/books/${ id }/shelf?_fields=shelf`,
				method: 'POST',
				data: { read: checkbox.checked },
			} );
		} catch ( error ) {
			const message =
				error.message ??
				__( 'The reading could not be saved.', 'library' );

			checkbox.checked = ! checkbox.checked;
			checkbox.disabled = false;
			readPercentageEl.textContent = percentText;
			speak( message, 'assertive' );
			return;
		}

		// Saved: what follows only shows it.
		try {
			await refresh( checkbox, book );
		} catch {
			readPercentageEl.textContent = '—';
		} finally {
			checkbox.disabled = false;
		}
	};

	checkboxes.forEach( ( checkbox ) =>
		checkbox.addEventListener( 'change', handleChange )
	);
} )();
