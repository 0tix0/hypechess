#!/usr/bin/env python3
"""Hypechess static pages (AGPL-3.0-or-later).

Turns the Markdown in content/ into plain HTML pages that search engines and AdSense can read:
  content/learn/<slug>.md  ->  site/learn/<slug>.html   (served at /learn/<slug>)
  content/pages/<name>.md  ->  site/<name>.html         (served at /privacy, /terms, …)
plus site/learn/index.html, site/sitemap.xml and site/robots.txt.

Each .md file starts with a few lines of settings, then a blank line, then the text:
  title: How to use premoves
  description: One sentence shown in Google results.
  order: 3
Run:  pip install markdown   then   python tools/build-pages.py
Change SITE below when you move to your own domain.
"""
import html, json, pathlib, re, datetime, markdown

SITE = 'https://hypechess.pages.dev'
ROOT = pathlib.Path(__file__).resolve().parent.parent
ADSENSE = 'ca-pub-7909574345368664'
TODAY = datetime.date.today().isoformat()

def read(p):
    raw = p.read_text(encoding='utf-8'); head, _, body = raw.partition('\n\n')
    meta = dict(l.split(':', 1) for l in head.splitlines() if ':' in l)
    meta = {k.strip(): v.strip() for k, v in meta.items()}
    meta['slug'] = p.stem; meta['body'] = body
    return meta

def page(title, desc, path, body, kind='article', extra_head=''):
    t, d = html.escape(title), html.escape(desc)
    return f'''<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{t} · Hypechess</title>
<meta name="description" content="{d}">
<link rel="canonical" href="{SITE}{path}">
<meta property="og:title" content="{t}"><meta property="og:description" content="{d}"><meta property="og:type" content="{kind}"><meta property="og:url" content="{SITE}{path}"><meta property="og:site_name" content="Hypechess">
<meta name="theme-color" content="#22201d">
<link rel="icon" href="/img/logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/css/app.css">
<link rel="stylesheet" href="/css/static.css">
{extra_head}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={ADSENSE}" crossorigin="anonymous"></script>
</head>
<body class="static">
<header id="top">
  <div class="site-title"><a href="/" aria-label="Hypechess home"><img src="/img/logo.svg" alt=""><b style="font-weight:400">Hype<span>chess</span></b></a></div>
  <nav id="nav" aria-label="Main"><a href="/">Play</a><a href="/clone">Clone</a><a href="/analysis">Analysis</a><a href="/profile">Profile</a></nav>
  <div class="site-buttons"><a class="button button-empty signin" href="/login">Log in</a><a class="button signup" href="/signup">Sign up</a></div>
</header>
<main id="main" class="static-main">
{body}
</main>
{FOOTER}
</body>
</html>
'''

FOOTER = '''<footer id="foot">
  <span>Hypechess by <b>Tix</b></span>
  <a href="/learn">Guides</a>
  <a href="/about">About</a>
  <a href="/privacy">Privacy</a>
  <a href="/terms">Terms</a>
  <span>Contact: Discord <b>@benthecreatord</b></span>
  <a href="https://github.com/0tix0/hypechess" target="_blank" rel="noopener">Source (AGPL-3.0)</a>
</footer>'''

def md(text): return markdown.markdown(text, extensions=['tables', 'sane_lists'])

def main():
    out_learn = ROOT / 'site' / 'learn'; out_learn.mkdir(exist_ok=True)
    arts = sorted((read(p) for p in (ROOT / 'content' / 'learn').glob('*.md')), key=lambda a: int(a.get('order', 99)))
    urls = [('/', '1.0'), ('/learn', '0.9')]
    for i, a in enumerate(arts):
        nxt = arts[(i + 1) % len(arts)]
        words = len(re.findall(r'\w+', a['body'])); mins = max(2, round(words / 220))
        ld = '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@type': 'Article', 'headline': a['title'], 'description': a['description'],
              'author': {'@type': 'Person', 'name': 'Tix'}, 'publisher': {'@type': 'Organization', 'name': 'Hypechess'}, 'dateModified': TODAY}).replace('</', '<\\/') + '</script>\n'
        body = f'''<article class="prose">
<p class="crumbs"><a href="/learn">Learn</a> · {mins} min read</p>
<h1>{html.escape(a['title'])}</h1>
<p class="lead">{html.escape(a['description'])}</p>
{md(a['body'])}
<aside class="cta"><h2>Put it into practice</h2><p>Play 15-second to 2-minute games against bots that aim at your own weak spots, then train on the exact positions you lost.</p><p><a class="button big" href="/signup">Create a free account</a></p></aside>
<p class="next">Next: <a href="/learn/{nxt['slug']}">{html.escape(nxt['title'])}</a></p>
</article>'''
        (out_learn / f"{a['slug']}.html").write_text(page(a['title'], a['description'], f"/learn/{a['slug']}", body, extra_head=ld), encoding='utf-8')
        urls.append((f"/learn/{a['slug']}", '0.8'))
    cards = '\n'.join(f'<a class="card" href="/learn/{a["slug"]}"><h2>{html.escape(a["title"])}</h2><p>{html.escape(a["description"])}</p></a>' for a in arts)
    idx = f'''<section class="prose wide"><h1>Learn bullet chess</h1>
<p class="lead">Free guides to 15-second, 30-second, 1-minute and 2-minute chess: premoves, flagging, openings, time scrambles and how to actually get better.</p>
<div class="cards">{cards}</div></section>'''
    (out_learn / 'index.html').write_text(page('Learn bullet chess', 'Free guides to bullet and hyperbullet chess: premoves, flagging, openings, time management, scrambles and training plans.', '/learn', idx, kind='website'), encoding='utf-8')
    for p in (ROOT / 'content' / 'pages').glob('*.md'):
        a = read(p)
        body = f'<article class="prose"><h1>{html.escape(a["title"])}</h1>\n{md(a["body"])}</article>'
        (ROOT / 'site' / f"{a['slug']}.html").write_text(page(a['title'], a['description'], '/' + a['slug'], body, kind='website'), encoding='utf-8')
        urls.append(('/' + a['slug'], '0.3'))
    sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(
        f'  <url><loc>{SITE}{u}</loc><lastmod>{TODAY}</lastmod><priority>{pr}</priority></url>\n' for u, pr in urls) + '</urlset>\n'
    (ROOT / 'site' / 'sitemap.xml').write_text(sm, encoding='utf-8')
    (ROOT / 'site' / 'robots.txt').write_text(f'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\n\nSitemap: {SITE}/sitemap.xml\n', encoding='utf-8')
    print(f'{len(arts)} guides, {len(urls)} urls')

if __name__ == '__main__':
    main()
