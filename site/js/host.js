// hypechess — runs before anything is drawn: your theme, board and pieces (AGPL-3.0-or-later)
// The site lives at hypechess.pro: the free hypechess.pages.dev address sends everyone there. Previews of work in progress (<branch>.hypechess.pages.dev) stay.
if (location.hostname === 'hypechess.pages.dev') location.replace('https://hypechess.pro' + location.pathname + location.search + location.hash);
(function () {
  var D = document.documentElement, known = { theme: ['dark', 'light'], board: ['brown', 'blue', 'green'], piece: ['cburnett', 'merida'] };
  for (var k in known) { var v = null; try { v = JSON.parse(localStorage.getItem('hc_' + k)); } catch (e) { /* private window */ } if (known[k].indexOf(v) >= 0) D.dataset[k] = v; }
})();
