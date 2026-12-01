/**
 * Keys for per-browser display preferences, and the script that applies them before
 * first paint (inlined by the root layout), so a dark theme, a collapsed sidebar or a
 * closed context panel never flashes in the wrong state. No React here: the server
 * layout imports this file.
 */
export const THEME_KEY = 'ax-workbench-theme';
export const SIDEBAR_KEY = 'ax-workbench-sidebar';
export const CONTEXT_KEY = 'ax-workbench-context-panel';
/** Which project-tree rows are open; read after hydration only, so it needs no pre-paint. */
export const TREE_KEY = 'ax-workbench-tree';

export const PRE_PAINT = `try{var d=document.documentElement,s=localStorage,t=s.getItem('${THEME_KEY}');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))d.classList.add('dark');if(s.getItem('${SIDEBAR_KEY}')==='collapsed')d.dataset.sidebar='collapsed';if(s.getItem('${CONTEXT_KEY}')==='closed')d.dataset.context='closed'}catch(e){try{if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}}`;
