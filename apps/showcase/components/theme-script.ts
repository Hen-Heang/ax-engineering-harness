/**
 * The theme storage key and the script the layout inlines to apply the stored choice
 * before first paint, so a dark page never flashes light. No React: the server layout
 * imports this file.
 */
export const THEME_KEY = 'axweft-showcase-theme';

export const THEME_SCRIPT = `(function(){var d=document.documentElement,m=window.matchMedia('(prefers-color-scheme: dark)'),t=null;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}function s(){var p=d.getAttribute('data-theme')||t;d.classList.toggle('dark',p==='dark'||(p!=='light'&&m.matches))}if(t==='light'||t==='dark')d.setAttribute('data-theme',t);s();m.addEventListener('change',s)})();`;
