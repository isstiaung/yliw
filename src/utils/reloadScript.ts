/**
 * Makes `data-reload` buttons work before React does. The loading screen is
 * what people are left with when one of the app's scripts fails to arrive, so
 * its button cannot depend on those scripts.
 */
export const reloadScript = `document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-reload]'))location.reload();});`;
