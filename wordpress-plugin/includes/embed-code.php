<?php
/**
 * Embed-code builder — the single source of truth for what gets printed.
 *
 * Every attribute this class outputs is derived from validated settings
 * (digits, whitelist, integer, esc_url'd link), never from raw user input,
 * so no path back into an XSS or a WAF trip exists here. The script src is
 * the documented healcode widget endpoint.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

final class MBEmbedFix_Embed_Code {

	const SCRIPT_BASE = 'https://widgets.healcode.com/widgets/js/';

	/**
	 * Build the frontend markup for the MINDBODY widget container.
	 *
	 * @param array<string,mixed> $settings Plugin settings (already validated on save).
	 * @return string HTML (safe: every interpolated value is validated/escaped upstream).
	 */
	public static function build( array $settings ) {
		$site_id     = isset( $settings['mb_site_id'] ) ? preg_replace( '/[^0-9]/', '', (string) $settings['mb_site_id'] ) : '';
		$widget_type = isset( $settings['widget_type'] ) ? $settings['widget_type'] : 'schedules';
		$height      = isset( $settings['height'] ) ? (int) $settings['height'] : 900;
		$lazy        = ! empty( $settings['lazy'] );
		$fallback    = self::fallback_url( $settings );

		if ( '' === $site_id ) {
			return '<div class="mbembedfix-notice">Mindbody embed is not configured yet — set the MINDBODY site ID in Settings → Mindbody Embed.</div>';
		}

		$iframe_src = 'https://widgets.healcode.com/' . rawurlencode( $widget_type ) . '/' . rawurlencode( $site_id );

		// data-embed-src: the loader script reads this and injects the real
		// <script> only when the container is visible. This is what keeps the
		// page source free of a raw widget script while still loading it for
		// everyone — including logged-out visitors.
		$container = sprintf(
			'<div class="mbembedfix-container" style="min-height:%dpx" data-widget-type="%s" data-site-id="%s" data-embed-src="%s"%s></div>',
			$height,
			esc_attr( $widget_type ),
			esc_attr( $site_id ),
			esc_url( self::SCRIPT_BASE . $widget_type . '/' . $site_id . '.js' ),
			$lazy ? ' data-lazy="1"' : ''
		);

		$noscript = sprintf(
			'<noscript><p>The interactive schedule needs JavaScript. <a href="%s" target="_blank" rel="noopener noreferrer">Open the schedule on MINDBODY</a>.</p></noscript>',
			esc_url( $fallback )
		);

		return $container . $noscript;
	}

	/**
	 * The "book now" fallback link for blocked-script visitors.
	 *
	 * @param array<string,mixed> $settings Plugin settings.
	 * @return string URL.
	 */
	public static function fallback_url( array $settings ) {
		if ( ! empty( $settings['fallback_url'] ) ) {
			return $settings['fallback_url'];
		}
		$site_id = isset( $settings['mb_site_id'] ) ? preg_replace( '/[^0-9]/', '', (string) $settings['mb_site_id'] ) : '';
		if ( '' === $site_id ) {
			return 'https://clients.mindbodyonline.com';
		}
		return 'https://clients.mindbodyonline.com/classic/main?studioid=' . rawurlencode( $site_id );
	}
}
