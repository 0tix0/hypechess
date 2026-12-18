// Hypechess — runs before the page draws: if this browser was signed in last time, hide the visitor
// landing page at once so reloading never flashes the logged-out view. app.js corrects it if the
// session has since ended.
try { if (localStorage.getItem('hc:in') === '1') document.documentElement.classList.add('signed-in'); } catch (e) { /* storage blocked */ }
