/**
 * Mindbody embed loader — frontend script.
 *
 * Responsibility: take the validated container div(s) the PHP side printed
 * and inject the real MINDBODY widget script, lazily when requested. If the
 * script does not materialize within the timeout, surface the fallback link
 * instead of an empty hole and ping the plugin's health endpoint so the
 * admin sees "blocked" rather than guessing.
 *
 * No framework, ~2 KB, works for logged-out visitors (no nonce needed for
 * reading; the status ping is nopriv by design).
 */
( function () {
	'use strict';

	var CFG = window.MBEmbedFix || {};

	function ready( fn ) {
		if ( document.readyState !== 'loading' ) {
			fn();
		} else {
			document.addEventListener( 'DOMContentLoaded', fn );
		}
	}

	function loadScript( src, onLoad, onError ) {
		var s = document.createElement( 'script' );
		s.src = src;
		s.async = true;
		s.setAttribute( 'data-mbembedfix', 'widget' );
		s.addEventListener( 'load', onLoad );
		s.addEventListener( 'error', onError );
		document.head.appendChild( s );
		return s;
	}

	function containerHasContent( el ) {
		return el.children.length > 0 || ( el.textContent || '' ).trim().length > 0;
	}

	function showFallback( el ) {
		if ( el.getAttribute( 'data-fallback-shown' ) ) {
			return;
		}
		el.setAttribute( 'data-fallback-shown', '1' );
		var url = CFG.fallback || 'https://clients.mindbodyonline.com';
		var box = document.createElement( 'p' );
		box.className = 'mbembedfix-fallback';
		box.innerHTML =
			'The interactive schedule could not load here. ' +
			'<a href="' + url + '" target="_blank" rel="noopener noreferrer">Open the live schedule on MINDBODY</a>.';
		el.appendChild( box );
	}

	function report( state ) {
		if ( ! CFG.checkUrl ) {
			return;
		}
		try {
			var img = new Image();
			img.src = CFG.checkUrl + 'wp-admin/admin-ajax.php?action=mbembedfix_status&state=' + encodeURIComponent( state ) + '&t=' + Date.now();
		} catch ( e ) {
			/* never break the page over telemetry */
		}
	}

	function activate( el ) {
		if ( el.getAttribute( 'data-mbembedfix-active' ) ) {
			return;
		}
		el.setAttribute( 'data-mbembedfix-active', '1' );

		var src = el.getAttribute( 'data-embed-src' );
		if ( ! src ) {
			return;
		}

		loadScript(
			src,
			function () {
				// Widget script landed; if it still renders nothing in a
				// reasonable window, the site id is the usual suspect.
				window.setTimeout( function () {
					if ( ! containerHasContent( el ) ) {
						showFallback( el );
						report( 'empty' );
					} else {
						report( 'ok' );
					}
				}, 8000 );
			},
			function () {
				showFallback( el );
				report( 'blocked' );
			}
		);
	}

	function init() {
		var containers = Array.prototype.slice.call(
			document.querySelectorAll( CFG.selector || '.mbembedfix-container' )
		);
		if ( ! containers.length ) {
			return;
		}

		var lazyList = containers.filter( function ( el ) {
			return el.getAttribute( 'data-lazy' ) === '1';
		} );
		var eager = containers.filter( function ( el ) {
			return el.getAttribute( 'data-lazy' ) !== '1';
		} );

		eager.forEach( activate );

		if ( lazyList.length && 'IntersectionObserver' in window ) {
			var io = new IntersectionObserver(
				function ( entries, observer ) {
					entries.forEach( function ( entry ) {
						if ( entry.isIntersecting ) {
							activate( entry.target );
							observer.unobserve( entry.target );
						}
					} );
				},
				{ rootMargin: '200px 0px' }
			);
			lazyList.forEach( function ( el ) {
				io.observe( el );
			} );
		} else {
			lazyList.forEach( activate );
		}
	}

	ready( init );
} )();
