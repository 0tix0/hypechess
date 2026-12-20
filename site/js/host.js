// hypechess — the site lives at hypechess.pro only: the free hypechess.pages.dev address sends everyone there.
// Test previews of work in progress (<branch>.hypechess.pages.dev, never indexed) stay where they are. (AGPL-3.0-or-later)
if (location.hostname === 'hypechess.pages.dev') location.replace('https://hypechess.pro' + location.pathname + location.search + location.hash);
