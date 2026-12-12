<?php
/**
 * Tests of the Reading widget of the dashboard: its chart of the books read by year.
 *
 * @package Library
 */

namespace Library\Tests;

use DOMDocument;
use DOMElement;
use DOMXPath;
use Library\Admin\Dashboard;

/**
 * The years of the chart: those with readings and the current year, the axis broken where years are left out, labelled
 * sparsely past twenty years.
 */
class Test_Dashboard_Reading extends TestCase {

	/**
	 * Read in 1990, then every year from 2000 to 2021: the years without readings are left out, the axis broken before
	 * 2000 and before the current year; too many years to label each, only the first, those after a break, each fifth
	 * year and the last are, all of them in the data table.
	 *
	 * @return void
	 */
	public function test_years_without_readings_left_out(): void {
		$current = (int) wp_date( 'Y' );
		$years   = array( 1990, ...range( 2000, 2021 ) );

		$this->add_reads( array_map( fn( int $year ) => "$year-06-15", $years ) );

		$chart = $this->get_chart( 'Books read by year' );

		$this->assertSame( array_map( 'strval', array( ...$years, $current ) ), $chart['years'] );
		$this->assertSame( array( '2000', (string) $current ), $chart['breaks'] );
		$this->assertSame( array( '’90', '’00', '’05', '’10', '’15', '’20', '’' . substr( (string) $current, -2 ) ), array_values( array_filter( $chart['labels'] ) ) );
	}

	/**
	 * A chart of the widget: the years of its data table, the years of the bars that break its axis and the labels of its
	 * bars.
	 *
	 * @param string $title Title of the chart.
	 * @return array{years:string[],breaks:string[],labels:string[]}
	 */
	private function get_chart( string $title ): array {
		ob_start();
		new Dashboard()->render_reading();

		$document = new DOMDocument();
		$document->loadHTML( '<?xml encoding="utf-8"?>' . ob_get_clean(), LIBXML_NOERROR );
		$xpath  = new DOMXPath( $document );
		$figure = "//figure[figcaption='$title']";
		$texts  = fn( string $query ) => array_map( fn( DOMElement $node ) => trim( wp_strip_all_tags( $document->saveHTML( $node ) ) ), iterator_to_array( $xpath->query( $figure . $query ) ) );

		return array(
			'years'  => $texts( '//tbody/tr/th' ),
			'breaks' => array_map( fn( DOMElement $bar ) => strtok( $bar->getAttribute( 'title' ), ':' ), iterator_to_array( $xpath->query( "$figure//div[contains(@class, 'library-graph-bar--break')]" ) ) ),
			'labels' => $texts( "//span[@class='library-graph-bar-label']" ),
		);
	}
}
