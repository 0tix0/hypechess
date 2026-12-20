// hypechess — the site lives at hypechess.pro only: the free *.pages.dev address sends everyone there (AGPL-3.0-or-later)
if (/\.pages\.dev$/.test(location.hostname)) location.replace('https://hypechess.pro' + location.pathname + location.search + location.hash);
