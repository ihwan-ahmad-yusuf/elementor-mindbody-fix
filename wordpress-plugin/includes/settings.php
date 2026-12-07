<?php
/**
 * Plugin settings — one option, one screen.
 *
 * The embed payload (healcode/mindbody widget scripts) is stored here, in a
 * dedicated wp_option, instead of inside the Elementor page JSON. That is the
 * core of the fix: the page save payload stays clean of <script>/<iframe>
 * strings, so the WAF/mod_security rule that 500s the Elementor AJAX save has
 * nothing left to reject, and the frontend render does not depend on the
 * editor's sanitizer keeping the script tags alive.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

const MBEMBEDFIX_OPTION      = 'mbembedfix_settings';
const MBEMBEDFIX_NONCE       = 'mbembedfix_nonce';
const MBEMBEDFIX_CAPABILITY = 'manage_options';

/**
 * Defaults. mb_site_id is the MINDBODY site id; the widget types come from
 * the healcode widget URL structure.
 *
 * @return array<string,mixed>
 */
function mbembedfix_defaults() {
	return array(
		'mb_site_id'   => '',
		'widget_type'  => 'schedules',
		'height'       => 900,
		'lazy'         => true,
		'fallback_url' => '',
	);
}

/**
 * @return array<string,mixed> Settings merged over defaults.
 */
function mbembedfix_settings() {
	$stored = get_option( MBEMBEDFIX_OPTION, array() );
	if ( ! is_array( $stored ) ) {
		$stored = array();
	}
	return array_merge( mbembedfix_defaults(), $stored );
}

/**
 * Persist settings (admin POST handler, nonce + capability checked).
 *
 * @return void
 */
function mbembedfix_handle_save() {
	if ( ! isset( $_POST['action'] ) || 'mbembedfix_save' !== $_POST['action'] ) {
		return;
	}
	if ( ! current_user_can( MBEMBEDFIX_CAPABILITY ) ) {
		wp_die( 'Insufficient permissions.' );
	}
	check_admin_referer( 'mbembedfix_save', MBEMBEDFIX_NONCE );

	$settings = mbembedfix_settings();

	$site_id = isset( $_POST['mb_site_id'] ) ? sanitize_text_field( wp_unslash( $_POST['mb_site_id'] ) ) : '';
	$site_id = preg_replace( '/[^0-9]/', '', $site_id ) ?? '';

	$widget_type = isset( $_POST['widget_type'] ) ? sanitize_key( wp_unslash( $_POST['widget_type'] ) ) : 'schedules';
	if ( ! in_array( $widget_type, array( 'schedules', 'appointments', 'classes', 'enrollments' ), true ) ) {
		$widget_type = 'schedules';
	}

	$height = isset( $_POST['height'] ) ? absint( $_POST['height'] ) : 900;
	if ( $height < 200 ) {
		$height = 200;
	}
	if ( $height > 4000 ) {
		$height = 4000;
	}

	$fallback_url = isset( $_POST['fallback_url'] ) ? esc_url_raw( wp_unslash( $_POST['fallback_url'] ) ) : '';

	update_option(
		MBEMBEDFIX_OPTION,
		array(
			'mb_site_id'   => $site_id,
			'widget_type'  => $widget_type,
			'height'       => $height,
			'lazy'         => isset( $_POST['lazy'] ),
			'fallback_url' => $fallback_url,
		)
	);

	add_settings_error( 'mbembedfix', 'saved', 'Settings saved.', 'success' );
}

/**
 * Register the settings page under Settings → Mindbody Embed.
 *
 * @return void
 */
function mbembedfix_admin_menu() {
	add_options_page(
		'Mindbody Embed',
		'Mindbody Embed',
		MBEMBEDFIX_CAPABILITY,
		'mbembedfix',
		'mbembedfix_render_page'
	);
}

/**
 * Settings screen markup. No embed <script> is echoed here — only ids and
 * numbers, which is exactly why this screen never trips the WAF.
 *
 * @return void
 */
function mbembedfix_render_page() {
	if ( ! current_user_can( MBEMBEDFIX_CAPABILITY ) ) {
		return;
	}
	mbembedfix_handle_save();

	$s    = mbembedfix_settings();
	$errs = get_settings_errors( 'mbembedfix' );
	?>
	<div class="wrap">
		<h1>Mindbody Embed</h1>
		<?php foreach ( $errs as $e ) : ?>
			<div class="notice notice-<?php echo esc_attr( $e['type'] ); ?> is-dismissible"><p><?php echo esc_html( $e['message'] ); ?></p></div>
		<?php endforeach; ?>

		<p>
			Shortcode: <code>[mindbody_schedule]</code> — paste it into any Elementor text/HTML widget or shortcode widget.
			Because only the shortcode string is stored in the page, the Elementor save payload stays clean of script tags.
		</p>

		<form method="post">
			<?php wp_nonce_field( 'mbembedfix_save', MBEMBEDFIX_NONCE ); ?>
			<input type="hidden" name="action" value="mbembedfix_save" />
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="mb_site_id">MINDBODY site ID</label></th>
					<td>
						<input name="mb_site_id" id="mb_site_id" type="text" inputmode="numeric"
							value="<?php echo esc_attr( $s['mb_site_id'] ); ?>" class="regular-text" />
						<p class="description">Digits only. Find it in MINDBODY: Business → Reports or the number in your healcode widget URL (…/widgets/<type>/<site_id>.js).</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="widget_type">Widget type</label></th>
					<td>
						<select name="widget_type" id="widget_type">
							<?php foreach ( array( 'schedules', 'appointments', 'classes', 'enrollments' ) as $wt ) : ?>
								<option value="<?php echo esc_attr( $wt ); ?>" <?php selected( $s['widget_type'], $wt ); ?>><?php echo esc_html( $wt ); ?></option>
							<?php endforeach; ?>
						</select>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="height">Embed height (px)</label></th>
					<td>
						<input name="height" id="height" type="number" min="200" max="4000" step="50"
							value="<?php echo esc_attr( (string) $s['height'] ); ?>" />
					</td>
				</tr>
				<tr>
					<th scope="row">Lazy-load</th>
					<td>
						<label>
							<input type="checkbox" name="lazy" value="1" <?php checked( $s['lazy'] ); ?> />
							Render the embed only when it scrolls into view (keeps mobile fast; uses IntersectionObserver with an immediate fallback)
						</label>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="fallback_url">Fallback link</label></th>
					<td>
						<input name="fallback_url" id="fallback_url" type="url" class="regular-text"
							value="<?php echo esc_attr( $s['fallback_url'] ); ?>" placeholder="https://clients.mindbodyonline.com/…" />
						<p class="description">Shown to visitors if the embed script is blocked by their network/ad blocker. If empty, a generic link is derived from the site ID.</p>
					</td>
				</tr>
			</table>
			<?php submit_button( 'Save settings' ); ?>
		</form>
	</div>
	<?php
}

add_action( 'admin_menu', 'mbembedfix_admin_menu' );
