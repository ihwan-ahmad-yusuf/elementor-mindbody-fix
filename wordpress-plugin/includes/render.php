<?php
/**
 * Frontend rendering: shortcode + script registration.
 *
 * Why this fixes "shows in the editor, blank for visitors":
 *  - The Elementor editor preview runs the shortcode with the user's session
 *    and prints the embed immediately, so it looks fine while editing.
 *  - On the public page, the embed used to be pasted as raw HTML inside the
 *    editor, where the save pipeline (and several optimization/security
 *    layers) can strip or block scripts for non-logged-in users.
 *  - Here the page content contains only [mindbody_schedule]; the actual
 *    script tag is added on wp_enqueue_scripts for the frontend, and our own
 *    loader defers it until the container is in view.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

/**
 * Shortcode handler.
 *
 * @param array<string,string>|string $atts Optional overrides (site_id, type).
 * @return string HTML for the embed container (safe output, see embed-code.php).
 */
function mbembedfix_shortcode( $atts = array() ) {
	$atts    = shortcode_atts(
		array(
			'site_id' => '',
			'type'    => '',
		),
		$atts,
		'mindbody_schedule'
	);
	$sett    = mbembedfix_settings();

	$site_override = preg_replace( '/[^0-9]/', '', (string) $atts['site_id'] );
	if ( '' !== $site_override ) {
		$sett['mb_site_id'] = $site_override;
	}
	$type_override = sanitize_key( (string) $atts['type'] );
	if ( '' !== $type_override && in_array( $type_override, array( 'schedules', 'appointments', 'classes', 'enrollments' ), true ) ) {
		$sett['widget_type'] = $type_override;
	}

	// Flag for the enqueue hook: this page carries the embed.
	$GLOBALS['mbembedfix_needed'] = true;

	// Public pages only need the container; the script is enqueued separately
	// so it is never part of the saved Elementor JSON.
	return MBEmbedFix_Embed_Code::build( $sett );
}

/**
 * Frontend assets. Loaded on every public page render that contains the
 * shortcode (flag set during render), plus a tiny inline bootstrap that
 * reveals the fallback link if the widget script fails — the visitor-side
 * equivalent of an error log.
 *
 * @return void
 */
function mbembedfix_enqueue_assets() {
	$needed = ! empty( $GLOBALS['mbembedfix_needed'] )
		|| is_singular() && has_shortcode( (string) get_post_field( 'post_content', get_queried_object_id() ), 'mindbody_schedule' );

	// has_shortcode misses Elementor-rendered pages (content lives in
	// _elementor_data, not post_content). Elementor runs shortcodes late, so
	// the $GLOBALS flag from the shortcode handler covers that path; for
	// widget-rendered usage see elementor-widget.php, which enqueues its own
	// copy on elementor/frontend/after_enqueue_styles.
	if ( ! $needed && ! ( did_action( 'elementor/loaded' ) && is_singular() ) ) {
		return;
	}

	wp_enqueue_style( 'mbembedfix', MBEMBEDFIX_URL . 'assets/mbembedfix.css', array(), MBEMBEDFIX_VERSION );
	wp_enqueue_script( 'mbembedfix-loader', MBEMBEDFIX_URL . 'assets/mbembedfix-loader.js', array(), MBEMBEDFIX_VERSION, true );

	$sett = mbembedfix_settings();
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
}

add_shortcode( 'mindbody_schedule', 'mbembedfix_shortcode' );
add_action( 'wp_enqueue_scripts', 'mbembedfix_enqueue_assets' );
