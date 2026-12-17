<?php
/**
 * The row of a book, an .app-item: its cover, small, its title, a link to its page, then its authors and its status, as
 * the reading idea on the home shows it. renderRow() fills its fields; the place that holds it, such as the item of a
 * list, sets where it goes.
 *
 * @link       https://github.com/19h47/library
 * @since      9.41.0
 *
 * @package    Library
 * @subpackage Library/app/components
 *
 * @var array{level?: int} $args
 */

use Library\Markup;

$args    = wp_parse_args( $args, array( 'level' => 4 ) );
$heading = Markup::get_heading( $args['level'] );
?>
<article class="app-item library-book-row" data-part="card">
	<?php Markup::render_component( 'book-cover', array( 'attributes' => array( 'aria-hidden' => 'true' ) ) ); ?>
	<div class="library-book-row__body">
		<<?php echo esc_html( $heading ); ?> class="library-card-title">
			<a class="library-card-link" data-part="link">
				<span class="library-clamp library-book-row__name" data-field="title"></span>
			</a>
		</<?php echo esc_html( $heading ); ?>>
		<p class="app-item__meta">
			<span data-field="authors"></span>
			<span class="library-tag library-tag--status" data-field="status" hidden></span>
		</p>
	</div>
</article>
