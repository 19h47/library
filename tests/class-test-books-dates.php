<?php
/**
 * Tests of the dates of a book: the work first published, its edition and its copy printed.
 *
 * @package Library
 */

namespace Library\Tests;

use Library\Books;
use Library\Shelf;
use WP_REST_Request;

/**
 * Three dates, each a year, a month or a day: the work, the edition of its ISBN, then the copy in hand.
 */
class Test_Books_Dates extends TestCase {

	/**
	 * Each date keeps a year, a month or a day; anything else is dropped.
	 *
	 * @return void
	 */
	public function test_each_date_is_a_year_a_month_or_a_day(): void {
		$book_id = $this->add_book(
			array(
				'meta'  => array(
					'published_date' => '1949',
					'edition_date'   => '1972-11',
				),
				'shelf' => array( 'printed_date' => '2014-02-30' ),
			)
		);

		$this->assertSame( '1949', get_post_meta( $book_id, 'library_published_date', true ) );
		$this->assertSame( '1972-11', get_post_meta( $book_id, 'library_edition_date', true ) );
		$this->assertSame( '', Shelf::get_printed_date( $book_id, get_current_user_id() ) );
	}

	/**
	 * A date sent that is none is refused, rather than clearing the one saved; one sent empty clears it.
	 *
	 * @return void
	 */
	public function test_a_meta_sent_wrong_is_refused(): void {
		$book_id = $this->add_book(
			array(
				'meta' => array(
					'edition_date' => '1972-11',
					'pages'        => 120,
				),
			)
		);
		$edit    = function ( array $meta ) use ( $book_id ) {
			$request = new WP_REST_Request( 'POST', "/library/v1/books/$book_id" );
			$request->set_body_params( array( 'meta' => $meta ) );

			return rest_do_request( $request );
		};

		$this->assertSame( 'library_invalid_meta', $edit( array( 'edition_date' => '2024-13' ) )->get_data()['code'] );
		$this->assertSame( 400, $edit( array( 'pages' => -3 ) )->get_status() );
		$this->assertSame( '1972-11', get_post_meta( $book_id, 'library_edition_date', true ) );
		$this->assertSame( '120', get_post_meta( $book_id, 'library_pages', true ) );

		$this->assertSame( 200, $edit( array( 'edition_date' => '' ) )->get_status() );
		$this->assertSame( '', get_post_meta( $book_id, 'library_edition_date', true ) );
	}

	/**
	 * The credits give the year of the edition, never the year a copy was printed: they are the same for every reader.
	 *
	 * @return void
	 */
	public function test_the_credits_give_the_edition_year_never_the_printing_year(): void {
		$edition = $this->add_book(
			array(
				'meta'  => array( 'edition_date' => '1972' ),
				'shelf' => array( 'printed_date' => '2014-04-23' ),
			)
		);
		$printed = $this->add_book( array( 'shelf' => array( 'printed_date' => '2014-04-23' ) ) );

		$this->assertSame( '1972', Books::get_credits( $edition ) );
		$this->assertSame( '', Books::get_credits( $printed ) );
	}

	/**
	 * The date of a book is the one of its work, else of its edition, never of a copy: it is the same for every reader.
	 *
	 * @return void
	 */
	public function test_the_date_of_a_book_is_the_oldest_record_it_has(): void {
		$work    = $this->add_book(
			array(
				'meta'  => array(
					'published_date' => '1949',
					'edition_date'   => '1972',
				),
				'shelf' => array( 'printed_date' => '2014' ),
			)
		);
		$edition = $this->add_book(
			array(
				'meta'  => array( 'edition_date' => '1972' ),
				'shelf' => array( 'printed_date' => '2014' ),
			)
		);
		$printed = $this->add_book( array( 'shelf' => array( 'printed_date' => '2014' ) ) );
		$none    = $this->add_book();
		$books   = Books::get_books();

		$this->assertSame( '1949', $books[ $work ]->get_date() );
		$this->assertSame( '1972', $books[ $edition ]->get_date() );
		$this->assertSame( '', $books[ $printed ]->get_date() );
		$this->assertSame( '', $books[ $none ]->get_date() );
	}

	/**
	 * A date shows as precise as it is known.
	 *
	 * @return void
	 */
	public function test_a_date_shows_as_precise_as_it_is_known(): void {
		update_option( 'date_format', 'F j, Y' );

		$this->assertSame( '1972', Books::format_partial_date( '1972' ) );
		$this->assertSame( 'April 2014', Books::format_partial_date( '2014-04' ) );
		$this->assertSame( 'April 23, 2014', Books::format_partial_date( '2014-04-23' ) );
	}
}
