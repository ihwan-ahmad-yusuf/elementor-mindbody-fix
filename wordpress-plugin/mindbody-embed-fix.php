<?php
/**
 * Plugin Name:       Mindbody Schedule Embed — Frontend-Safe
 * Plugin URI:        https://github.com/ihwan-ahmad-yusuf/elementor-mindbody-fix
 * Description:       Renders the MINDBODY schedule inside Elementor pages so it works for logged-out visitors: embed code lives in a controlled PHP template (never passes through the Elementor editor save that trips SiteGround's WAF), scripts are loaded on the frontend only, and the iframe is lazy-loaded with a proper fallback for logged-out users.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Ihwan Ahmad Yusuf
 * Author URI:        https://github.com/ihwan-ahmad-yusuf
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 *
 * This file is the loader only. All logic lives in includes/ so each piece
 * is independently reviewable.
 *
 * @package MindbodyEmbedFix
 */

defined( 'ABSPATH' ) || exit;

define( 'MBEMBEDFIX_VERSION', '1.0.0' );
define( 'MBEMBEDFIX_FILE', __FILE__ );
define( 'MBEMBEDFIX_DIR', plugin_dir_path( __FILE__ ) );
define( 'MBEMBEDFIX_URL', plugin_dir_url( __FILE__ ) );

require_once MBEMBEDFIX_DIR . 'includes/settings.php';
require_once MBEMBEDFIX_DIR . 'includes/embed-code.php';
require_once MBEMBEDFIX_DIR . 'includes/render.php';
require_once MBEMBEDFIX_DIR . 'includes/elementor-widget.php';
require_once MBEMBEDFIX_DIR . 'includes/health.php';
