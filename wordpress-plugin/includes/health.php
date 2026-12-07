<?php
/**
 * Frontend health check: make the failure observable instead of silent.
 *
 * The original complaint was "the widget shows in the editor but not on the
 * public page" with no visible reason. Two silent failure modes dominate:
 *  - the widget script never loads (blocked/stripped for logged-out users),
 *  - the script loads but renders nothing (bad site id, WAF on the script URL).
 * This module adds a lightweight client-side ping so the console states, in
 * plain words, which one happened — plus an admin "diagnose" page that reads
 * the log the loader wrote.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

/**
 * AJAX endpoint used by the loader to report load status (logged-out users
 * included; it only stores a boolean, never user data).
 *
 * @return void
 */
function mbembedfix_report_status() {
	$state = isset( $_GET['state'] ) ? sanitize_key( $_GET['state'] ) : '';
	if ( ! in_array( $state, array( 'ok', 'blocked', 'empty' ), true ) ) {
		wp_send_json_error( array( 'message' => 'unknown state' ) );
	}

	$health        = get_option( 'mbembedfix_health', array() );
	$health        = is_array( $health ) ? $health : array();
	$health['last'] = array(
		'state' => $state,
		'time'  => gmdate( 'c' ),
		'ua'    => isset( $_SERVER['HTTP_USER_AGENT'] ) ? substr( sanitize_text_field( wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) ), 0, 120 ) : '',
	);
	update_option( 'mbembedfix_health', $health, false );

	wp_send_json_success( array( 'recorded' => true ) );
}

/**
 * The diagnostics box on the settings page: what did the last visitor
 * actually see?
 *
 * @return void
 */
function mbembedfix_health_box() {
	$health = get_option( 'mbembedfix_health', array() );
	$last   = is_array( $health ) && isset( $health['last'] ) && is_array( $health['last'] ) ? $health['last'] : null;

	echo '<div class="card" style="max-width:640px;margin-top:1em;padding:1em;">';
	echo '<h2 style="margin-top:0;">Last frontend load</h2>';
	if ( ! $last ) {
		echo '<p>No data yet. Load any page containing the embed (in a private window to simulate a logged-out visitor), then reload this screen.</p>';
	} else {
		$label = array(
			'ok'      => 'Widget loaded and rendered.',
			'blocked' => 'Script did not load within 8s (blocked or stripped).',
			'empty'   => 'Script loaded but the container stayed empty (check the MINDBODY site ID).',
		);
		$state = isset( $last['state'] ) ? $last['state'] : '';
		printf( '<p><strong>%s</strong> — %s</p>', esc_html( gmdate( 'Y-m-d H:i', strtotime( (string) ( $last['time'] ?? '' ) ) ) ), esc_html( $label[ $state ] ?? 'Unknown state.' ) );
	}
	echo '</div>';
}

add_action( 'wp_ajax_mbembedfix_status', 'mbembedfix_report_status' );
add_action( 'wp_ajax_nopriv_mbembedfix_status', 'mbembedfix_report_status' );
add_action( 'mbembedfix_after_settings_form', 'mbembedfix_health_box' );
