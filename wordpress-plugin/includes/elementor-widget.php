<?php
/**
 * Elementor integration: a native "Mindbody Schedule" widget.
 *
 * The widget's controls store only the settings (site id, type, height) in
 * _elementor_data — plain scalars, no script tags — so updating the page in
 * the Elementor editor produces an AJAX save payload that no WAF/mod_security
 * rule finds interesting. This is the missing piece of the original bug: the
 * client had pasted the full MINDBODY <script> into an HTML widget, the save
 * payload then contained raw <script>/iframe strings, and the server error
 * followed.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

/**
 * Register the widget with Elementor.
 *
 * @param \Elementor\Widgets_Manager $widgets_manager Elementor widgets manager.
 * @return void
 */
function mbembedfix_register_widget( $widgets_manager ) {
	if ( ! class_exists( '\Elementor\Widget_Base' ) ) {
		return;
	}

	/**
	 * Mindbody schedule widget.
	 */
	final class MBEmbedFix_Elementor_Widget extends \Elementor\Widget_Base {

		public function get_name() {
			return 'mbembedfix_schedule';
		}

		public function get_title() {
			return __( 'Mindbody Schedule', 'mindbody-embed-fix' );
		}

		public function get_icon() {
			return 'eicon-calendar';
		}

		public function get_categories() {
			return array( 'general' );
		}

		public function get_keywords() {
			return array( 'mindbody', 'schedule', 'healcode', 'booking', 'fitness' );
		}

		protected function register_controls() {
			$this->start_controls_section(
				'mbembedfix_section',
				array(
					'label' => __( 'Mindbody Schedule', 'mindbody-embed-fix' ),
					'tab'   => \Elementor\Controls_Manager::TAB_CONTENT,
				)
			);

			$this->add_control(
				'mb_site_id',
				array(
					'label'       => __( 'MINDBODY site ID', 'mindbody-embed-fix' ),
					'type'        => \Elementor\Controls_Manager::TEXT,
					'description' => __( 'Digits only, from your MINDBODY business or healcode widget URL. The default comes from Settings → Mindbody Embed.', 'mindbody-embed-fix' ),
					'ai'          => array( 'active' => false ),
				)
			);

			$this->add_control(
				'widget_type',
				array(
					'label'   => __( 'Widget type', 'mindbody-embed-fix' ),
					'type'    => \Elementor\Controls_Manager::SELECT,
					'default' => 'schedules',
					'options' => array(
						'schedules'     => __( 'Schedules', 'mindbody-embed-fix' ),
						'appointments'  => __( 'Appointments', 'mindbody-embed-fix' ),
						'classes'       => __( 'Classes', 'mindbody-embed-fix' ),
						'enrollments'   => __( 'Enrollments', 'mindbody-embed-fix' ),
					),
				)
			);

			$this->add_control(
				'height',
				array(
					'label'   => __( 'Embed height (px)', 'mindbody-embed-fix' ),
					'type'    => \Elementor\Controls_Manager::NUMBER,
					'default' => 900,
					'min'     => 200,
					'max'     => 4000,
				)
			);

			$this->add_control(
				'lazy',
				array(
					'label'        => __( 'Lazy-load', 'mindbody-embed-fix' ),
					'type'         => \Elementor\Controls_Manager::SWITCHER,
					'default'      => 'yes',
					'return_value' => 'yes',
				)
			);

			$this->end_controls_section();
		}

		protected function render() {
			$sett = mbembedfix_settings();

			$site = $this->get_settings_for_display( 'mb_site_id' );
			$site = preg_replace( '/[^0-9]/', '', (string) $site );
			if ( '' !== $site ) {
				$sett['mb_site_id'] = $site;
			}

			$type = $this->get_settings_for_display( 'widget_type' );
			if ( in_array( $type, array( 'schedules', 'appointments', 'classes', 'enrollments' ), true ) ) {
				$sett['widget_type'] = $type;
			}

			$height = (int) $this->get_settings_for_display( 'height' );
			if ( $height >= 200 && $height <= 4000 ) {
				$sett['height'] = $height;
			}

			$sett['lazy'] = 'yes' === $this->get_settings_for_display( 'lazy' );

			$GLOBALS['mbembedfix_needed'] = true;
			wp_enqueue_style( 'mbembedfix', MBEMBEDFIX_URL . 'assets/mbembedfix.css', array(), MBEMBEDFIX_VERSION );
			wp_enqueue_script( 'mbembedfix-loader', MBEMBEDFIX_URL . 'assets/mbembedfix-loader.js', array(), MBEMBEDFIX_VERSION, true );
			wp_localize_script(
				'mbembedfix-loader',
				'MBEmbedFix',
				array(
					'fallback' => MBEmbedFix_Embed_Code::fallback_url( $sett ),
					'selector' => '.mbembedfix-container',
					'checkUrl' => esc_url( set_url_scheme( home_url( '/' ), 'relative' ) ),
					'debug'    => ( defined( 'WP_DEBUG' ) && WP_DEBUG ) ? 1 : 0,
				)
			);

			echo MBEmbedFix_Embed_Code::build( $sett ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- validated upstream, see embed-code.php.
		}
	}

	$widgets_manager->register( new MBEmbedFix_Elementor_Widget() );
}

add_action( 'elementor/widgets/register', 'mbembedfix_register_widget' );
