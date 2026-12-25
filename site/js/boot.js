// hypechess — start-up (AGPL-3.0-or-later)
import { boot } from './app.js';
// with the files already on this device the code can be here before the page itself has been read
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
