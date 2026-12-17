<?php
/**
 * REST API: the fields of the books and of the terms of core, and the routes of the plugin: a book added or edited, the
 * catalogue of the BnF, the photo of a cover, the reading stats, the readings by month, the reading idea, the achievements,
 * the recap of a year, and the pages of a person, a series and a collection.
 *
 * @link       https://github.com/19h47/library
 * @since      1.0.0
 *
 * @package    Library
 * @subpackage Library/includes
 */

namespace Library;

use WP_Error;
use WP_Post;
use WP_REST_Request;
use WP_REST_Response;
use WP_REST_Server;
use WP_Term;

/**
 * Adds the fields of the books and of the terms to the core REST API, and registers the routes of the plugin with their
 * schemas.
 *
 * @since      1.0.0
 * @package    Library
 * @subpackage Library/includes
 * @author     Jérémy Levron <jeremylevron@19h47.fr>
 */
class Rest_API {

	/**
	 * Register hooks.
	 *
	 * @return void
	 */
	public function hooks(): void {
		add_action( 'rest_api_init', array( $this, 'register_rest_routes' ) );
		add_action( 'rest_api_init', array( $this, 'register_rest_fields' ) );
		add_filter( 'rest_prepare_library_book', array( $this, 'hide_shelf' ), 10, 2 );
	}

	/**
	 * Register the fields added to the books of the core REST API: its credits, its main title, its shelf for the reader,
	 * their copy and their readings in order among them, and
	 * what a list of books, or the page of a book, shows of its cover and terms, so that it needs to embed neither the
	 * image nor the terms, whole; and to the series and the publishers, their path as a book types them, after their
	 * cycles or their collections, and the ID of the publisher of a collection.
	 *
	 * @return void
	 */
	public function register_rest_fields(): void {
		$fields = array(
			'credits'                => array(
				'get_callback' => fn( array $book ) => Books::get_credits( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Credits of the book, to show under its title: authors · publisher, collection · edition year.', 'library' ),
					'type'        => 'string',
				),
			),
			'main_title'             => array(
				'get_callback' => fn( array $book ) => Books::get_main_title( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Main title of the book, its title but its subtitle, with its series and its volume, to show above its subtitle, meta.library_subtitle: “Earthsea, vol. 3: The Farthest Shore”.', 'library' ),
					'type'        => 'string',
				),
			),
			'shelf'                  => array(
				'get_callback' => fn( array $book ) => Shelf::to_array( $book['id'], get_current_user_id() ),
				'schema'       => array( 'description' => __( 'The shelf of the book for the current user, and their copy of it.', 'library' ) ) + Rest_Schemas::get_shelf(),
			),
			'cover'                  => array(
				'get_callback' => fn( array $book ) => Books::get_image( (int) get_post_thumbnail_id( $book['id'] ) ),
				'schema'       => Rest_Schemas::get_image( __( 'The cover of the edition of the book, or null.', 'library' ) ),
			),
			'names'                  => array(
				'get_callback' => fn( array $book ) => self::get_names( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Names of the book, as named on it, each with its term ID and its role, as the route of the book form takes them; people gives their term IDs only.', 'library' ),
					'type'        => 'array',
					'items'       => Rest_Schemas::get_book_person(),
				),
			),
			'language_codes'         => array(
				'get_callback' => fn( array $book ) => wp_list_pluck( Taxonomies::get_book_terms( $book['id'], 'library_language' ), 'slug' ),
				'schema'       => array(
					'description' => __( 'Original languages of the book, as ISO 639 codes, the slugs of their terms.', 'library' ),
					'type'        => 'array',
					'items'       => array( 'type' => 'string' ),
				),
			),
			'edition_language_codes' => array(
				'get_callback' => fn( array $book ) => self::get_language_codes( Meta::get_edition_languages( $book['id'] ) ),
				'schema'       => array(
					'description' => __( 'Languages of the text of the book, as ISO 639 codes, the slugs of their terms.', 'library' ),
					'type'        => 'array',
					'items'       => array( 'type' => 'string' ),
				),
			),
			'series_name'            => array(
				'get_callback' => fn( array $book ) => Taxonomies::get_series_name( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Series of the book, after its cycles, in plain text, such as “Star Wars, Young Jedi Knights”, or empty.', 'library' ),
					'type'        => 'string',
				),
			),
			'form_name'              => array(
				'get_callback' => fn( array $book ) => self::get_form_name( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Name of the form of the book, such as a novel, or empty.', 'library' ),
					'type'        => 'string',
				),
			),
			'publisher_names'        => array(
				'get_callback' => fn( array $book ) => self::get_publisher_names( $book['id'] ),
				'schema'       => array(
					'description' => __( 'Publishers of the book, each followed by the collections it is in under it, from the widest, each once, with its term ID: a book of Folio’s Science-fiction gives Gallimard, Folio, then Science-fiction.', 'library' ),
					'type'        => 'array',
					'items'       => Rest_Schemas::get_book_publisher(),
				),
			),
		);

		foreach ( $fields as $name => $field ) {
			$field['schema'] += array(
				'context'  => array( 'view', 'edit' ),
				'readonly' => true,
			);

			register_rest_field( 'library_book', $name, $field );
		}

		// The names the form of a book suggests, as a book types them: a series after its cycles, a collection after the
		// collections it is part of, under the ID of its publisher.
		$term_fields = array(
			array( 'library_series', 'path', 'string', array( Taxonomies::class, 'get_series_path' ) ),
			array( 'library_publisher', 'path', 'string', array( Taxonomies::class, 'get_collection_name' ) ),
			array( 'library_publisher', 'publisher_id', 'integer', fn( WP_Term $term ) => current( Taxonomies::get_top_level_terms( array( $term ) ) )->term_id ?? $term->term_id ),
		);

		foreach ( $term_fields as [ $taxonomy, $name, $type, $callback ] ) {
			$field = array(
				'get_callback' => function ( array $item ) use ( $taxonomy, $callback ) {
					$term = get_term( $item['id'], $taxonomy );

					return $term instanceof WP_Term ? $callback( $term ) : null;
				},
				'schema'       => array(
					'type'     => $type,
					'context'  => array( 'view', 'edit' ),
					'readonly' => true,
				),
			);

			register_rest_field( $taxonomy, $name, $field );
		}
	}

	/**
	 * Publishers of a book, each followed by the collections it is in under it, from the widest, each once, with its term
	 * ID, as its page in the app takes it: the terms of the book and the ones they are under.
	 *
	 * @param int $book_id Book ID.
	 * @return array<int,array{id:int,name:string}>
	 */
	private static function get_publisher_names( int $book_id ): array {
		$terms = array();

		foreach ( Taxonomies::get_book_terms( $book_id, 'library_publisher' ) as $term ) {
			foreach ( array( ...array_reverse( get_ancestors( $term->term_id, 'library_publisher', 'taxonomy' ) ), $term->term_id ) as $term_id ) {
				$terms[ $term_id ] ??= get_term( $term_id, 'library_publisher' );
			}
		}

		$terms = array_filter( $terms, fn( $term ) => $term instanceof WP_Term );

		return array_values(
			array_map(
				fn( WP_Term $term ) => array(
					'id'   => $term->term_id,
					'name' => Taxonomies::get_plain_name( $term ),
				),
				$terms
			)
		);
	}

	/**
	 * The name of the form of a book, such as a novel, or empty.
	 *
	 * @param int $book_id Book ID.
	 * @return string
	 */
	private static function get_form_name( int $book_id ): string {
		$form = current( Taxonomies::get_book_terms( $book_id, 'library_form' ) );

		return $form instanceof WP_Term ? Taxonomies::get_plain_name( $form ) : '';
	}

	/**
	 * Codes of languages, the slugs of their terms, in the order of their term IDs: those the library still has.
	 *
	 * @param int[] $term_ids Term IDs of languages.
	 * @return string[]
	 */
	private static function get_language_codes( array $term_ids ): array {
		$terms = array_filter( array_map( fn( int $term_id ) => get_term( $term_id, 'library_language' ), $term_ids ), fn( $term ) => $term instanceof WP_Term );

		return array_values( wp_list_pluck( $terms, 'slug' ) );
	}

	/**
	 * Leave out of a book what only its readers see, its shelf, which a visitor, or a user who shelves no book, does not
	 * get.
	 *
	 * @param WP_REST_Response $response Response of a book.
	 * @param WP_Post          $post     Book.
	 * @return WP_REST_Response
	 */
	public function hide_shelf( WP_REST_Response $response, WP_Post $post ): WP_REST_Response {
		if ( current_user_can( 'shelve_book', $post->ID ) ) {
			return $response;
		}

		$data = $response->get_data();

		unset( $data['shelf'] );
		$response->set_data( $data );

		return $response;
	}

	/**
	 * Register the routes of the plugin, then the schema of each one, from Rest_Schemas, which the index gives asked for
	 * help.
	 *
	 * @since  1.0.0
	 * @return void
	 */
	public function register_rest_routes() {
		// Each route takes the schema of what it gives, which the index shows asked for help, as an option of its own.
		register_rest_route(
			'library/v1',
			'books',
			array(
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_book' ),
					'permission_callback' => fn() => current_user_can( get_post_type_object( 'library_book' )->cap->publish_posts ),
					'args'                => $this->get_book_args( true ),
				),
				'schema' => array( Rest_Schemas::class, 'get_book' ),
			),
		);

		// A book that does not exist is not found, before any right is checked, as core does: 404 rather than 403.
		$can_edit_book   = fn( WP_REST_Request $request ) => self::check_book( $request['id'] ) ?? current_user_can( 'edit_post', $request['id'] );
		$can_shelve_book = fn( WP_REST_Request $request ) => self::check_book( $request['id'] ) ?? current_user_can( 'shelve_book', $request['id'] );
		$book_id_args    = array(
			'id' => array(
				'description' => __( 'ID of the book.', 'library' ),
				'type'        => 'integer',
				'minimum'     => 1,
			),
		);

		register_rest_route(
			'library/v1',
			'books/(?P<id>\d+)',
			array(
				'args'   => $book_id_args,
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_book' ),
					'permission_callback' => $can_edit_book,
				),
				array(
					'methods'             => WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_book' ),
					'permission_callback' => $can_edit_book,
					'args'                => $this->get_book_args( false ),
				),
				'schema' => array( Rest_Schemas::class, 'get_book_form' ),
			),
		);

		register_rest_route(
			'library/v1',
			'books/(?P<id>\d+)/shelf',
			array(
				'args'   => $book_id_args,
				array(
					'methods'             => WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'shelve_book' ),
					'permission_callback' => $can_shelve_book,
					'args'                => self::get_shelf_args(),
				),
				array(
					'methods'             => WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'unshelve_book' ),
					'permission_callback' => $can_shelve_book,
				),
				'schema' => array( Rest_Schemas::class, 'get_book' ),
			),
		);

		register_rest_route(
			'library/v1',
			'covers',
			array(
				array(
					'methods'             => WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_cover' ),
					'permission_callback' => fn() => current_user_can( 'upload_files' ),
					'args'                => array_intersect_key( $this->get_book_args( true ), array_flip( array( 'title', 'people', 'series', 'meta' ) ) ),
				),
				'schema' => array( Rest_Schemas::class, 'get_cover' ),
			),
		);

		register_rest_route(
			'library/v1',
			'books/bnf',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_bnf_book' ),
					'permission_callback' => fn() => current_user_can( get_post_type_object( 'library_book' )->cap->publish_posts ),
					'args'                => array(
						'isbn' => array(
							'description' => __( 'ISBN of the book, with or without hyphens.', 'library' ),
							'type'        => 'string',
							// The shape of an ISBN, as the field of the form takes it; its check digit is checked by the route.
							'pattern'     => Meta::get_pattern( 'library_isbn' ),
							'required'    => true,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_book_form' ),
			),
		);

		register_rest_route(
			'library/v1',
			'stats',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					// The counts of the forms as objects, by term ID, even when there are none.
					'callback'            => fn() => rest_ensure_response( Stats::get_reading_stats() + array( 'year_to_date' => Stats::get_reading_year_to_date() ) + array_map( fn( array $counts ) => (object) $counts, Stats::get_form_counts() ) ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
				),
				'schema' => array( Rest_Schemas::class, 'get_stats' ),
			),
		);

		register_rest_route(
			'library/v1',
			'readings',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_readings' ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'page'     => array(
							'description' => __( 'Page of the months.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
							'default'     => 1,
						),
						'per_page' => array(
							'description' => __( 'Number of months per page.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
							'maximum'     => 12,
							'default'     => 3,
						),
					) + self::get_reading_filter_args(),
				),
				'schema' => array( Rest_Schemas::class, 'get_readings' ),
			),
		);

		register_rest_route(
			'library/v1',
			'idea',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_reading_idea' ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'position' => array(
							'description' => __( 'Position in the week\'s list of ideas, 0 for the idea of the week.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 0,
							'default'     => 0,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_idea' ),
			),
		);

		register_rest_route(
			'library/v1',
			'achievements',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => fn() => rest_ensure_response( new Achievements()->get_achievements() ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
				),
				'schema' => array( Rest_Schemas::class, 'get_achievements' ),
			),
		);

		register_rest_route(
			'library/v1',
			'calendars/(?P<year>\d{4})',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => fn( WP_REST_Request $request ) => rest_ensure_response( Calendar::get_diary_calendar( (int) $request['year'], $request['forms'], $request['rating'] ) ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'year' => array(
							'description' => __( 'Year of the calendar.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
						),
					) + self::get_reading_filter_args(),
				),
				'schema' => array( Rest_Schemas::class, 'get_calendar' ),
			),
		);

		register_rest_route(
			'library/v1',
			'recaps/(?P<year>\d{4})',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => fn( WP_REST_Request $request ) => rest_ensure_response( Recap::get_recap( (int) $request['year'] ) ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'year' => array(
							'description' => __( 'Year of the recap.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_recap' ),
			),
		);

		register_rest_route(
			'library/v1',
			'series/(?P<id>\d+)',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_series' ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'id' => array(
							'description' => __( 'Term ID of the series, or of the cycle.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_series' ),
			),
		);

		register_rest_route(
			'library/v1',
			'publishers/(?P<id>\d+)',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_publisher' ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'id' => array(
							'description' => __( 'Term ID of the collection, or of the publisher.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_publisher' ),
			),
		);

		register_rest_route(
			'library/v1',
			'people/(?P<id>\d+)',
			array(
				array(
					'methods'             => WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_person' ),
					'permission_callback' => fn() => current_user_can( Roles::SHELVE ),
					'args'                => array(
						'id' => array(
							'description' => __( 'Term ID of the person, or of one of their other names.', 'library' ),
							'type'        => 'integer',
							'minimum'     => 1,
						),
					),
				),
				'schema' => array( Rest_Schemas::class, 'get_person' ),
			),
		);
	}

	/**
	 * Arguments of a book as its form sends them: adding a book takes them all, with their defaults, and needs a title;
	 * editing a book takes the ones sent, and leaves the others as they are. Its status is chosen when it is added,
	 * then with its reading.
	 *
	 * @param bool $adding Whether the book is added.
	 * @return array<string,array<string,mixed>>
	 */
	private function get_book_args( bool $adding ): array {
		$schema = Rest_Schemas::get_book_form();

		// Its meta are checked by Meta::check_values(): the form sends a value empty to clear it, whatever its type.
		unset( $schema['properties']['meta']['properties'] );

		$args = rest_get_endpoint_args_for_schema( $schema, $adding ? WP_REST_Server::CREATABLE : WP_REST_Server::EDITABLE ) + array(
			'featured_media' => array(
				'description' => __( 'ID of the image uploaded as the cover, 0 for none.', 'library' ),
				'type'        => 'integer',
			) + ( $adding ? array( 'default' => 0 ) : array() ),
		);

		if ( ! $adding ) {
			return $args;
		}

		// A book added is on a shelf of the reader who adds it, the library unless they say otherwise, with their copy; its
		// shelf then changes through its own route, as the reader of a book may not edit it.
		return $args + array(
			'shelf' => array(
				'description' => __( 'The shelf of the current user to put the book on, and their copy of it, as the shelf endpoint accepts them.', 'library' ),
				'type'        => 'object',
				'properties'  => self::get_shelf_args(),
				'default'     => array( 'status' => Status::In_Library->value ),
			),
		);
	}


	/**
	 * Whether `$id` is the ID of a book: none if it is, else an error, 404, as an ID of the right type no book has is not found
	 * rather than an invalid parameter, which an ID of another type is.
	 *
	 * @param int $id ID of the book.
	 * @return WP_Error|null
	 */
	private static function check_book( int $id ): ?WP_Error {
		return 'library_book' === get_post_type( $id ) ? null : self::no_book();
	}

	/**
	 * The error of an ID no book has: not found.
	 *
	 * @return WP_Error
	 */
	private static function no_book(): WP_Error {
		return new WP_Error( 'library_no_book', __( 'No book has this ID.', 'library' ), array( 'status' => 404 ) );
	}

	/**
	 * Add a book, as the book form does: its post, whose slug is built from its title and ISBN, then its meta, terms
	 * and cover, as save_book() saves them.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function create_book( WP_REST_Request $request ) {
		$meta  = Meta::from_names( (array) $request['meta'] );
		$shelf = (array) $request['shelf'];
		$error = Meta::check_values( $meta )
			?? Meta::check_isbn( 0, (string) ( $meta['library_isbn'] ?? '' ) )
			?? self::check_edition_cover( $request['featured_media'] )
			?? self::check_copy_cover( (int) ( $shelf['cover'] ?? 0 ) );

		if ( $error ) {
			return $error;
		}

		// The names first, so that a book is never left half added.
		$roles = $this->get_roles( $request );
		$terms = $this->get_terms( $request, $roles );
		$post  = array(
			'post_type'    => 'library_book',
			'post_status'  => 'publish',
			'post_title'   => $request['title'],
			'post_excerpt' => $request['excerpt'],
		) + Posts::get_slug_fields( 0, $meta );

		// The hooks after the book is written wait for its meta and terms, as the REST API of core does: its revision among them.
		$book_id = wp_insert_post( wp_slash( $post ), true, false );

		if ( is_wp_error( $book_id ) ) {
			return $book_id;
		}

		$this->save_book( $book_id, $request, $meta, $terms, $roles );
		Shelf::set_status( $book_id, get_current_user_id(), Status::tryFrom( (string) ( $shelf['status'] ?? '' ) ) ?? Status::In_Library );
		Shelf::save( $book_id, get_current_user_id(), Shelf::from_names( $shelf ) );
		wp_after_insert_post( $book_id, false, null );

		$response = $this->get_book_response( $book_id );
		$response->set_status( 201 );

		return $response;
	}

	/**
	 * A book as its form edits it, as the route that edits it takes it back: its title and excerpt as typed, the names of
	 * its names as the book gives them, each with its role, its publisher and collection, its original languages, its form and its meta by their names, its edition languages among them; the copy
	 * of the reader apart, which the form of their reading edits.
	 *
	 * The form edits one publisher and one collection, after the collections it is part of: a book given more gives its first
	 * collection, or else publisher.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_book( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$book = get_post( $request['id'] );

		if ( ! $book instanceof WP_Post ) {
			return self::no_book();
		}

		$collection = current( Taxonomies::get_collections( $book->ID ) );
		$publishers = $collection ? array( $collection ) : Taxonomies::get_book_terms( $book->ID, 'library_publisher' );
		$publisher  = current( Taxonomies::get_top_level_terms( $publishers ) );
		$languages  = wp_get_post_terms( $book->ID, 'library_language', array( 'fields' => 'ids' ) );
		$forms      = wp_get_post_terms( $book->ID, 'library_form', array( 'fields' => 'ids' ) );
		$meta       = Meta::get_values( $book->ID );

		return rest_ensure_response(
			array(
				'id'         => $book->ID,
				'title'      => $book->post_title,
				'excerpt'    => $book->post_excerpt,
				'people'     => self::get_names( $book->ID ),
				'publisher'  => $publisher instanceof WP_Term ? Taxonomies::get_plain_name( $publisher ) : '',
				'collection' => $collection ? Taxonomies::get_collection_name( $collection ) : '',
				'series'     => Taxonomies::get_series_name( $book->ID ),
				'languages'  => $languages,
				'form'       => (int) current( $forms ),
				'meta'       => Meta::to_names( $meta ),
			)
		);
	}

	/**
	 * A book to add as the catalogue of the BnF describes it, from its ISBN, as its form takes it: its title, its people
	 * with their roles, its publisher, collection and series, its original languages, its form and its meta by their names, its
	 * edition languages among them, with the names of the library. An ISBN whose check digit is wrong is refused before
	 * the catalogue is asked, as the forms of a book refuse it.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_bnf_book( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$error = Meta::check_isbn_check_digit( $request['isbn'] );

		if ( $error ) {
			return $error;
		}

		$book = BnF::get_book( $request['isbn'] );

		if ( null === $book ) {
			return new WP_Error( 'library_not_in_bnf', __( 'The catalogue of the BnF has no book of this ISBN.', 'library' ), array( 'status' => 404 ) );
		}

		if ( is_array( $book ) ) {
			$book['meta'] = Meta::to_names( $book['meta'] );
		}

		return rest_ensure_response( $book );
	}

	/**
	 * Edit a book, as the book form does: only what is sent changes. Its post first, whose slug follows its title and
	 * ISBN as in the book form, then its meta, terms and cover, as save_book() saves them.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function update_book( WP_REST_Request $request ) {
		$book_id = $request['id'];
		$meta    = Meta::from_names( (array) $request['meta'] );
		$error   = Meta::check_values( $meta )
			?? Meta::check_isbn( $book_id, (string) ( $meta['library_isbn'] ?? '' ) )
			?? self::check_edition_cover( (int) $request['featured_media'] );

		if ( $error ) {
			return $error;
		}

		// The names first, so that a book is never left half edited.
		$roles = $this->get_roles( $request );
		$terms = $this->get_terms( $request, $roles );
		$post  = array( 'ID' => $book_id ) + Posts::get_slug_fields( $book_id, $meta );

		if ( $request->has_param( 'title' ) ) {
			$post['post_title'] = $request['title'];
		}

		if ( $request->has_param( 'excerpt' ) ) {
			$post['post_excerpt'] = $request['excerpt'];
		}

		$before  = get_post( $book_id );
		$updated = wp_update_post( wp_slash( $post ), true, false );

		if ( is_wp_error( $updated ) ) {
			return $updated;
		}

		$this->save_book( $book_id, $request, $meta, $terms, $roles );
		wp_after_insert_post( $book_id, true, $before );

		return $this->get_book_response( $book_id );
	}

	/**
	 * The filters of the readings the routes of the diary and of its calendar take: the forms of their books, and the
	 * lowest rating, a reading without rating left out with one.
	 *
	 * @return array<string,array<string,mixed>>
	 */
	private static function get_reading_filter_args(): array {
		return array(
			'forms'  => array(
				'description' => __( 'Term IDs of forms: only the readings of the books of one of them; all of them, none given.', 'library' ),
				'type'        => 'array',
				'items'       => array( 'type' => 'integer' ),
				'default'     => array(),
			),
			'rating' => array(
				'description' => __( 'Rating out of 10: only the readings rated it or more; all of them, rated or not, none given.', 'library' ),
				'type'        => 'number',
				'minimum'     => Readings::RATING_LIMITS['minimum'],
				'maximum'     => Readings::RATING_LIMITS['maximum'],
			),
		);
	}

	/**
	 * What the route of a shelf takes, each optional: where the book goes for the reader, and their copy, by the names of
	 * Shelf::NAMES, as a book gives them in its shelf.
	 *
	 * @return array<string,array<string,mixed>>
	 */
	private static function get_shelf_args(): array {
		return array(
			'status' => array(
				'description' => __( 'The shelf to put the book on for the current user: in-library, not-kept or to-buy.', 'library' ),
				'type'        => 'string',
				'enum'        => Status::get_values(),
			),
		) + Rest_Schemas::get_copy( true );
	}

	/**
	 * Refuse an image as the cover of an edition unless it is an image the reader uploaded, or may edit: a reader may not
	 * edit the posts, its cover included, which a cover they uploaded is, see Roles. 0, no cover, passes.
	 *
	 * @param int $cover_id Attachment ID, 0 for none.
	 * @return WP_Error|null
	 */
	private static function check_edition_cover( int $cover_id ): ?WP_Error {
		$is_theirs = get_current_user_id() === (int) get_post_field( 'post_author', $cover_id ) || current_user_can( 'edit_post', $cover_id );

		return 0 === $cover_id || ( wp_attachment_is_image( $cover_id ) && $is_theirs ) ? null : self::cannot_cover();
	}

	/**
	 * Refuse an image as the photo of the copy of the reader unless Shelf::can_cover() lets them give it.
	 *
	 * @param int $image_id Attachment ID, 0 for none.
	 * @return WP_Error|null
	 */
	private static function check_copy_cover( int $image_id ): ?WP_Error {
		return Shelf::can_cover( $image_id, get_current_user_id() ) ? null : self::cannot_cover();
	}

	/**
	 * The error of an image that may not be a cover.
	 *
	 * @return WP_Error
	 */
	private static function cannot_cover(): WP_Error {
		return new WP_Error( 'library_cannot_cover', __( 'This image cannot be the cover of this book.', 'library' ), array( 'status' => 403 ) );
	}

	/**
	 * Put a book on a shelf of the current reader with their copy, only what is sent changing, and give it back, as
	 * `wp/v2/books` gives it: see Shelf.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function shelve_book( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$reader = get_current_user_id();
		$error  = $request->has_param( 'cover' ) ? self::check_copy_cover( (int) $request['cover'] ) : null;

		if ( $error ) {
			return $error;
		}

		if ( $request->has_param( 'status' ) ) {
			Shelf::set_status( $request['id'], $reader, Status::from( $request['status'] ) );
		}

		Shelf::save( $request['id'], $reader, Shelf::from_names( $request->get_params() ) );

		return $this->get_book_response( $request['id'] );
	}

	/**
	 * Take a book off the shelves of the current reader, unless they read it, and give it back, as `wp/v2/books` gives it.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function unshelve_book( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		if ( ! Shelf::set_status( $request['id'], get_current_user_id(), null ) ) {
			return Shelf::stays_read();
		}

		return $this->get_book_response( $request['id'] );
	}

	/**
	 * Term IDs of a book by taxonomy, from the names sent, for the taxonomies sent only: its people, the terms of their
	 * roles, its collection, or else its publisher, its original languages and its form. A name not found adds a term.
	 *
	 * A collection is under its publisher, a sub-collection under its collection, and goes with them: a book in a collection
	 * has the narrowest one only.
	 *
	 * @param WP_REST_Request   $request Request.
	 * @param array<int,string> $roles   Roles of the names sent, by term ID, from get_roles().
	 * @return array<string,int[]>
	 */
	private function get_terms( WP_REST_Request $request, array $roles ): array {
		$terms = array();

		if ( $request->has_param( 'people' ) ) {
			$terms['library_person'] = array_keys( $roles );
		}

		if ( $request->has_param( 'publisher' ) ) {
			$publisher_id  = Taxonomies::get_term_id( 'library_publisher', $request['publisher'] );
			$collection_id = $publisher_id ? Taxonomies::get_path_id( 'library_publisher', (string) $request['collection'], true, $publisher_id ) : 0;

			$terms['library_publisher'] = array_filter( array( $collection_id ? $collection_id : $publisher_id ) );
		}

		if ( $request->has_param( 'languages' ) ) {
			$terms['library_language'] = array_filter( $request['languages'] );
		}

		if ( $request->has_param( 'form' ) ) {
			$terms['library_form'] = array_filter( array( $request['form'] ) );
		}

		return $terms;
	}

	/**
	 * Roles of the names sent, by term ID, in their order: a name stands for the term its tag box gives it, a new name
	 * for a person added. Each name is looked up once, for the terms of the book and for their roles.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return array<int,string>
	 */
	private function get_roles( WP_REST_Request $request ): array {
		$roles = array();

		foreach ( $request->has_param( 'people' ) ? $request['people'] : array() as $person ) {
			foreach ( Taxonomies::sanitize_person_names( 'library_person', $person['name'] ) as $term_id ) {
				$roles[ $term_id ] = $person['role'];
			}
		}

		return $roles;
	}

	/**
	 * Save what is sent for a book, after its post: its meta through Meta, its terms, its series, and its cover, the
	 * featured_media sent, which becomes an image of the book; 0 removes it.
	 *
	 * @param int                 $book_id Book ID.
	 * @param WP_REST_Request     $request Request.
	 * @param array<string,mixed> $meta    Meta sent, by key, from Meta::from_names().
	 * @param array<string,int[]> $terms   Term IDs by taxonomy, from get_terms().
	 * @param array<int,string>   $roles   Roles of the names sent, by term ID, from get_roles().
	 * @return void
	 */
	private function save_book( int $book_id, WP_REST_Request $request, array $meta, array $terms, array $roles ): void {
		if ( $request->has_param( 'meta' ) ) {
			Meta::save( $book_id, $meta );
		}

		foreach ( $terms as $taxonomy => $term_ids ) {
			wp_set_object_terms( $book_id, $term_ids, $taxonomy );
		}

		if ( $request->has_param( 'series' ) ) {
			Taxonomies::set_series( $book_id, $request['series'] );
		}

		if ( $request->has_param( 'people' ) ) {
			Meta::save_roles( $book_id, $roles );
		}

		if ( ! $request->has_param( 'featured_media' ) ) {
			return;
		}

		$cover_id = $request['featured_media'];

		if ( ! $cover_id ) {
			delete_post_thumbnail( $book_id );
			return;
		}

		// Checked before the book is written: see check_edition_cover().
		wp_update_post(
			array(
				'ID'          => $cover_id,
				'post_parent' => $book_id,
			)
		);
		set_post_thumbnail( $book_id, $cover_id );
	}

	/**
	 * The response of a book added or edited: the book as it is now, as `/wp/v2/books/<id>` gives it, so that a client
	 * shows it without asking for it again; `_fields` keeps the fields it reads, as for the core route.
	 *
	 * @param int $book_id Book ID.
	 * @return WP_REST_Response
	 */
	private function get_book_response( int $book_id ): WP_REST_Response {
		return rest_ensure_response( rest_do_request( new WP_REST_Request( 'GET', '/wp/v2/books/' . $book_id ) ) );
	}

	/**
	 * Upload the photo of a cover, named after its book from the fields of its form, its first author and the title to
	 * show, as Books::build_cover_name() names it, and titled after its book: the route of the media of core uploads it,
	 * checks it and makes its sizes, and gives it back, as `wp/v2/media` does.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function create_cover( WP_REST_Request $request ): WP_REST_Response|WP_Error {
		$photo = $request->get_file_params()['file'] ?? null;

		if ( ! is_array( $photo ) ) {
			return new WP_Error( 'library_no_photo', __( 'No photo was sent, in the file field.', 'library' ), array( 'status' => 400 ) );
		}

		$authors = wp_list_filter( $request['people'], array( 'role' => 'author' ) );
		$name    = Books::build_cover_name( $request['title'], array_column( $authors, 'name' ), (string) $request['series'], Meta::from_names( (array) $request['meta'] ), $photo['name'] );
		$media   = new WP_REST_Request( 'POST', '/wp/v2/media' );

		// A photo without name keeps none.
		$photo['name'] = '' !== $name ? $name : $photo['name'];

		$media->set_file_params( array( 'file' => $photo ) );
		$media->set_param( 'title', $request['title'] );

		return rest_ensure_response( rest_do_request( $media ) );
	}

	/**
	 * The readings by month, latest first, each with the ID of its book: one per read date, so a book read again comes once
	 * per reading, kept or not; with forms, only those of the books of one of them; with a rating, only those rated it or
	 * more.
	 *
	 * A page holds whole months, so a month never goes on in the next one; the totals in the X-WP-Total and
	 * X-WP-TotalPages headers count months, X-Library-Reading-Count the readings of every page.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response
	 */
	public function get_readings( WP_REST_Request $request ): WP_REST_Response {
		$per_page = $request['per_page'];
		$forms    = $request['forms'];
		$rating   = $request['rating'];
		$readings = Stats::filter_readings( Stats::get_dated_readings(), $forms, $rating );
		$months   = array();

		foreach ( $readings as $reading ) {
			$months[ substr( $reading->read_date, 0, 7 ) ][] = array(
				'date'    => $reading->read_date,
				'book_id' => $reading->id,
			);
		}

		$total    = count( $months );
		$by_month = array_slice( $months, ( $request['page'] - 1 ) * $per_page, $per_page, true );

		$response = rest_ensure_response(
			array_map(
				fn( string $month, array $month_readings ) => array(
					'month'    => $month,
					'readings' => $month_readings,
				),
				array_keys( $by_month ),
				$by_month
			)
		);

		$response->header( 'X-WP-Total', (string) $total );
		$response->header( 'X-WP-TotalPages', (string) (int) ceil( $total / $per_page ) );
		$response->header( 'X-Library-Reading-Count', (string) count( $readings ) );

		return $response;
	}

	/**
	 * A person under the name they are known by, with their other names, such as a pseudonym or their birth name,
	 * their description, their series, their books and their reading: the books read, the average rating, the pages of
	 * their books and the completion their books count for.
	 *
	 * The description is the one of the term, as a theme shows it: its paragraphs and line breaks become HTML,
	 * among the few tags core keeps when it saves a description.
	 *
	 * The pages add up those of the books with a number of pages, read or not, each book once: 0 when none has one.
	 *
	 * The books are those of the person on the shelves of the reader, under any of their names, whatever their role, author
	 * or another one, such as colorist, as IDs of the core API: in the order they first came out, then by title, those
	 * without date last. Their wishes, books to buy without a reading, are apart, in the same order: the rest counts none
	 * of them.
	 *
	 * The series are those of these books, each one the narrowest, named after its cycles, with its description and how
	 * many of these books it holds and are read: those with the most first, then by name.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_person( WP_REST_Request $request ) {
		$term   = get_term( $request['id'], 'library_person' );
		$person = $term instanceof WP_Term ? current( Taxonomies::get_top_level_terms( array( $term ) ) ) : null;

		if ( ! $person instanceof WP_Term ) {
			return self::no_term( 'library_person' );
		}

		[ $books, $wishes ] = self::split_wishes( array_filter( Books::get_shelved(), fn( Book $book ) => in_array( $person->term_id, array( ...$book->author_ids, ...$book->contributor_ids ), true ) ) );

		$other_names = get_terms(
			array(
				'taxonomy'   => 'library_person',
				'parent'     => $person->term_id,
				'hide_empty' => false,
			)
		);
		$book_count  = array_count_values( array_filter( array_column( $books, 'series_id' ) ) );
		$read_count  = array_count_values( array_filter( array_column( array_filter( $books, fn( Book $book ) => $book->read ), 'series_id' ) ) );
		$series      = $book_count ? get_terms(
			array(
				'taxonomy'   => 'library_series',
				'include'    => array_keys( $book_count ),
				'hide_empty' => false,
			)
		) : array();
		$series      = is_array( $series ) ? $series : array();

		usort(
			$series,
			function ( WP_Term $a, WP_Term $b ) use ( $book_count ): int {
				$order = $book_count[ $b->term_id ] <=> $book_count[ $a->term_id ];

				return 0 !== $order ? $order : strnatcasecmp( Taxonomies::get_series_path( $a ), Taxonomies::get_series_path( $b ) );
			}
		);

		$by_date = function ( Book $a, Book $b ): int {
			$a_date = $a->get_date();
			$b_date = $b->get_date();
			$order  = array( '' === $a_date, $a_date ) <=> array( '' === $b_date, $b_date );

			return 0 !== $order ? $order : strnatcasecmp( $a->full_title, $b->full_title );
		};

		usort( $books, $by_date );
		usort( $wishes, $by_date );

		return rest_ensure_response(
			self::build_page( $person, $books, $wishes, 'author' ) + array(
				'name'        => Taxonomies::get_plain_name( $person ),
				'other_names' => array_map( array( Taxonomies::class, 'get_plain_name' ), is_array( $other_names ) ? $other_names : array() ),
				'series'      => array_map(
					fn( WP_Term $term ) => array(
						'id'          => $term->term_id,
						'name'        => Taxonomies::get_series_path( $term ),
						'description' => term_description( $term->term_id ),
						'book_count'  => $book_count[ $term->term_id ],
						'read_count'  => $read_count[ $term->term_id ] ?? 0,
					),
					$series
				),
				'rating'      => Books::get_average_rating( $books ),
			)
		);
	}

	/**
	 * A series, or a cycle: its name after its cycles, its cycle, its ISSN for a magazine, its description, its parts, the
	 * series of a cycle, its authors, its books on the shelves of the reader in reading order, those of its series with them,
	 * its wishes apart, books to buy without a reading, in the same order, how many of its books are read, their pages, and
	 * the completion they count for.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_series( WP_REST_Request $request ) {
		$series = get_term( $request['id'], 'library_series' );

		if ( ! $series instanceof WP_Term ) {
			return self::no_term( 'library_series' );
		}

		[ $books, $wishes ] = self::split_wishes( Books::sort_in_reading_order( array_filter( Books::get_shelved(), fn( Book $book ) => in_array( $series->term_id, $book->series_ids, true ) ) ) );

		$cycle = $series->parent ? get_term( $series->parent, 'library_series' ) : null;
		$parts = get_terms(
			array(
				'taxonomy'   => 'library_series',
				'parent'     => $series->term_id,
				'hide_empty' => false,
			)
		);

		return rest_ensure_response(
			self::build_page( $series, $books, $wishes, 'series' ) + array(
				'name'    => Taxonomies::get_series_path( $series ),
				'cycle'   => self::build_term_link( $cycle, array( Taxonomies::class, 'get_series_path' ) ),
				'issn'    => Taxonomies::get_issn( $series->term_id ),
				'parts'   => array_map( fn( WP_Term $part ) => self::build_term_link( $part ), is_array( $parts ) ? $parts : array() ),
				'authors' => self::get_authors_of( $books ),
			)
		);
	}

	/**
	 * A collection, or a publisher: its name, a sub-collection after the collections it is part of, its publisher and the
	 * collection it is part of, its description, its collections, its authors, its books on the shelves of the reader, those
	 * of its collections with them, its wishes apart, books to buy without a reading, in the same order, how many of its
	 * books are read, their pages, and the completion they count for.
	 *
	 * The books are grouped by collection, each one followed by its own collections, by name: those of the publisher, or of
	 * the collection, first; in each one, in the order of their number in it, those without number last, in reading order.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_publisher( WP_REST_Request $request ) {
		$publisher = get_term( $request['id'], 'library_publisher' );

		if ( ! $publisher instanceof WP_Term ) {
			return self::no_term( 'library_publisher' );
		}

		$places = array_flip( self::get_collection_order( $publisher ) );
		// Every term of a book and every one it is under: its publishers and its collections.
		$terms_of    = fn( Book $book ): array => array( ...$book->publisher_ids, ...$book->collection_ids );
		$books       = array_filter( Books::get_shelved(), fn( Book $book ) => in_array( $publisher->term_id, $terms_of( $book ), true ) );
		$books       = Books::sort_in_reading_order( $books );
		$ancestors   = array_map( fn( int $term_id ) => get_term( $term_id, 'library_publisher' ), get_ancestors( $publisher->term_id, 'library_publisher', 'taxonomy' ) );
		$top         = end( $ancestors );
		$parent      = count( $ancestors ) > 1 ? $ancestors[0] : null;
		$collections = get_terms(
			array(
				'taxonomy'   => 'library_publisher',
				'parent'     => $publisher->term_id,
				'hide_empty' => false,
			)
		);
		$path        = array( Taxonomies::class, 'get_collection_name' );
		// A book is in the narrowest of its collections here: the last one in their order, after those it is part of.
		$place = fn( Book $book ): int => max( 0, ...array_intersect_key( $places, array_flip( $terms_of( $book ) ) ) );

		// A stable sort: the books without number stay in reading order.
		usort(
			$books,
			function ( Book $a, Book $b ) use ( $place ): int {
				$order = array( $place( $a ), '' === $a->collection_number ) <=> array( $place( $b ), '' === $b->collection_number );

				return 0 !== $order ? $order : strnatcasecmp( $a->collection_number, $b->collection_number );
			}
		);

		[ $books, $wishes ] = self::split_wishes( $books );

		return rest_ensure_response(
			self::build_page( $publisher, $books, $wishes, 'collection' ) + array(
				'name'        => Taxonomies::get_collection_name( $publisher ),
				'publisher'   => self::build_term_link( $top, $path ),
				'collection'  => self::build_term_link( $parent, $path ),
				'collections' => array_map( fn( WP_Term $collection ) => self::build_term_link( $collection ), is_array( $collections ) ? $collections : array() ),
				'authors'     => self::get_authors_of( $books ),
			)
		);
	}

	/**
	 * The error of a term of a page that does not exist: not found, as its taxonomy says it.
	 *
	 * @param 'library_person'|'library_series'|'library_publisher' $taxonomy Taxonomy name.
	 * @return WP_Error
	 */
	private static function no_term( string $taxonomy ): WP_Error {
		$code = 'library_no_' . substr( $taxonomy, strlen( 'library_' ) );

		return new WP_Error( $code, get_taxonomy( $taxonomy )->labels->not_found, array( 'status' => 404 ) );
	}

	/**
	 * The books of a page and its wishes apart, books to buy without a reading, each in their order: the rest of the page
	 * counts none of the wishes.
	 *
	 * @param array<int,Book> $books Books, in their order.
	 * @return array{0:array<int,Book>,1:array<int,Book>}
	 */
	private static function split_wishes( array $books ): array {
		$wishes = array_filter( $books, fn( Book $book ) => $book->is_wish() );

		return array( array_diff_key( $books, $wishes ), $wishes );
	}

	/**
	 * What the pages of a person, a series and a publisher share, see Rest_Schemas::page(): the ID of their term, its
	 * description, their books and wishes, as IDs of the core API, how many of the books are read, their pages, and the
	 * completion they count for.
	 *
	 * @param WP_Term         $term       Term of the page.
	 * @param array<int,Book> $books      Books, from split_wishes().
	 * @param array<int,Book> $wishes     Wishes, from split_wishes().
	 * @param string          $completion Kind of completion, such as series: see Achievements::get_completion().
	 * @return array<string,mixed>
	 */
	private static function build_page( WP_Term $term, array $books, array $wishes, string $completion ): array {
		return array(
			'id'          => $term->term_id,
			'description' => term_description( $term->term_id ),
			'books'       => array_column( $books, 'id' ),
			'wishes'      => array_column( $wishes, 'id' ),
			'read_count'  => Books::count_read( $books ),
			'page_count'  => array_sum( array_column( $books, 'pages' ) ),
			'completion'  => new Achievements()->get_completion( $completion, $term->term_id ),
		);
	}

	/**
	 * A term as a page links to it: its ID and its name, in plain text unless `$name` says it otherwise, such as a series
	 * after its cycles; none for no term.
	 *
	 * @param WP_Term|mixed $term Term, or what get_term() gives for none.
	 * @param callable|null $name Name of the term, from the term.
	 * @return array{id:int,name:string}|null
	 */
	private static function build_term_link( $term, ?callable $name = null ): ?array {
		if ( ! $term instanceof WP_Term ) {
			return null;
		}

		return array(
			'id'   => $term->term_id,
			'name' => $name ? $name( $term ) : Taxonomies::get_plain_name( $term ),
		);
	}

	/**
	 * A publisher, or a collection, then each of its collections by name, each one followed by its own: the order of their books.
	 *
	 * @param WP_Term $publisher Term of the publishers.
	 * @return list<int> Term IDs.
	 */
	private static function get_collection_order( WP_Term $publisher ): array {
		// Every collection under it, at any depth, by name.
		$parents  = get_terms(
			array(
				'taxonomy'   => 'library_publisher',
				'child_of'   => $publisher->term_id,
				'hide_empty' => false,
				'fields'     => 'id=>parent',
			)
		);
		$children = array();

		foreach ( is_array( $parents ) ? $parents : array() as $term_id => $parent_id ) {
			$children[ $parent_id ][] = $term_id;
		}

		$order = array();
		$next  = array( $publisher->term_id );

		while ( $next ) {
			$term_id = array_shift( $next );
			$order[] = $term_id;
			$next    = array( ...( $children[ $term_id ] ?? array() ), ...$next );
		}

		return $order;
	}

	/**
	 * The names of a book, as named on it, each with its term ID and its role: author, unless a role meta names it.
	 *
	 * @param int $book_id Book ID.
	 * @return array<int,array{id:int,name:string,role:string}>
	 */
	private static function get_names( int $book_id ): array {
		$roles = Meta::get_roles( $book_id );

		return array_map(
			fn( WP_Term $term ) => array(
				'id'   => $term->term_id,
				'name' => Taxonomies::get_plain_name( $term ),
				'role' => $roles[ $term->term_id ] ?? 'author',
			),
			Taxonomies::get_book_terms( $book_id, 'library_person' )
		);
	}

	/**
	 * The authors of books under the name they are known by, other roles left out, with their description and how many
	 * of the books they wrote: those who wrote the most first, then by name.
	 *
	 * @param array<int,Book> $books Books, from Books::get_shelved().
	 * @return array<int,array{id:int,name:string,description:string,book_count:int}>
	 */
	private static function get_authors_of( array $books ): array {
		$book_count = array_count_values( array_merge( ...array_column( $books, 'author_ids' ) ) );
		$authors    = $book_count ? get_terms(
			array(
				'taxonomy'   => 'library_person',
				'include'    => array_keys( $book_count ),
				'hide_empty' => false,
			)
		) : array();
		$authors    = is_array( $authors ) ? $authors : array();

		usort(
			$authors,
			function ( WP_Term $a, WP_Term $b ) use ( $book_count ): int {
				$order = $book_count[ $b->term_id ] <=> $book_count[ $a->term_id ];

				return 0 !== $order ? $order : strnatcasecmp( $a->name, $b->name );
			}
		);

		return array_map(
			fn( WP_Term $author ) => array(
				'id'          => $author->term_id,
				'name'        => Taxonomies::get_plain_name( $author ),
				'description' => term_description( $author->term_id ),
				'book_count'  => $book_count[ $author->term_id ],
			),
			$authors
		);
	}

	/**
	 * The reading idea of the week, or the one at the given position.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return WP_REST_Response|WP_Error
	 */
	public function get_reading_idea( WP_REST_Request $request ) {
		$idea = new Reading_Idea()->get_idea( $request['position'] );

		if ( ! $idea ) {
			return new WP_Error( 'library_no_idea', __( 'No book to read.', 'library' ), array( 'status' => 404 ) );
		}

		return rest_ensure_response( $idea );
	}
}
