// hypechess — start-up (AGPL-3.0-or-later)
// Until 19 Dec 2026 browsers were told to keep the site's code for 4 hours, so some still hold old files.
// Once per version, re-download every code file so nobody runs a mix of old and new.
const V = '2026-12-20c5';
const FILES = ["/js/account.js", "/js/accuracy.js", "/js/app.js", "/js/board.js", "/js/brain/book5.js", "/js/brain/clone-build-worker.js", "/js/brain/clone.js", "/js/brain/clone5.js", "/js/brain/features.js", "/js/brain/hunter.js", "/js/brain/maia-encode.js", "/js/brain/maia-worker.js", "/js/brain/maia.js", "/js/brain/persona.js", "/js/brain/persona5.js", "/js/brain/time5.js", "/js/charts.js", "/js/chesslib.js", "/js/config.js", "/js/core.js", "/js/ctx.js", "/js/data.js", "/js/engine.js", "/js/features.js", "/js/hint.js", "/js/host.js", "/js/openingbook.js", "/js/shared/botcore.js", "/js/shared/config.js", "/js/shared/freemove.js", "/js/shared/glicko2.js", "/js/sound.js", "/js/stats.js", "/js/streak.js", "/js/textedit.js", "/js/themes.js", "/js/util.js", "/js/views/about.js", "/js/views/admin.js", "/js/views/clone.js", "/js/views/convert.js", "/js/views/daily.js", "/js/views/dash.js", "/js/views/drills.js", "/js/views/games.js", "/js/views/gameview.js", "/js/views/home.js", "/js/views/landing.js", "/js/views/lobby.js", "/js/views/login.js", "/js/views/nav.js", "/js/views/openings.js", "/js/views/playbook.js", "/js/views/players.js", "/js/views/profile.js", "/js/views/puzzles.js", "/js/views/rated.js", "/js/views/reset.js", "/js/views/settings.js", "/js/views/start.js", "/js/views/user.js"];
try {
  if (localStorage.getItem('jsv') !== V) {
    await Promise.all(FILES.map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
    await fetch('/css/app.css?v=9', { cache: 'reload' }).catch(() => {});
    localStorage.setItem('jsv', V);
  }
} catch (e) {}
await import('/js/app.js');
