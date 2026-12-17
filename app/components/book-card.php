<?php
/**
 * The card of a book, an .app-item: its cover, its credits, its title without its subtitle, a link to its page, its
 * excerpt, then its state and its tags, its form, its original language and its status. fillBook() fills its fields; the
 * place that holds it, such as the item of a list, sets where it goes.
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

$args    = wp_parse_args( $args, array( 'level' => 3 ) );
$heading = Markup::get_heading( $args['level'] );
?>
<article class="app-item library-book-card" data-part="card">
	<?php Markup::render_component( 'book-cover', array( 'attributes' => array( 'aria-hidden' => 'true' ) ) ); ?>
	<div class="library-book-card__body">
		<p class="app-item__meta" data-field="credits"></p>
		<<?php echo esc_html( $heading ); ?> class="library-card-title library-book-card__title">
			<a class="library-card-link" data-part="link" data-field="title"></a>
		</<?php echo esc_html( $heading ); ?>>
		<p class="library-excerpt library-clamp" data-field="excerpt" hidden></p>
		<p class="app-item__meta">
			<span data-field="state"></span>
			<span class="library-tag" data-field="form" hidden></span>
			<span class="library-tag" data-field="original" hidden></span>
			<span class="library-tag library-tag--status" data-field="status" hidden></span>
		</p>
	</div>
</article>
