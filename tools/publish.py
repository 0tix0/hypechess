#!/usr/bin/env python3
"""Hypechess: put your changes online (AGPL-3.0-or-later).

  python tools/publish.py "a few words about the change"     save it and put it online
  python tools/publish.py --undo                              take the last change back

In VS Code: Ctrl+Shift+B, "Put it online". It sends the change to GitHub; GitHub checks it
(.github/workflows/publish.yml) and Cloudflare puts it on hypechess.pro. That takes about a minute.
"""
import os, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def git(*a, show=False, ok=False):
    r = subprocess.run(['git', *a], cwd=HERE, text=True, encoding='utf-8', errors='replace', capture_output=not show)
    if r.returncode and not ok:
        print((r.stderr or r.stdout or '').strip() if not show else '')
        sys.exit('This did not work. Nothing was put online.')
    return (r.stdout or '').strip(), r.returncode


def version():
    try:
        q = urllib.request.Request(f'https://hypechess.pro/version.txt?{time.time()}', headers={'User-Agent': 'hypechess-publish'})
        return urllib.request.urlopen(q, timeout=10).read().decode().strip()
    except OSError:
        return ''


def main():
    undo, words = '--undo' in sys.argv, ' '.join(a for a in sys.argv[1:] if not a.startswith('--')).strip()
    if not git('config', 'user.email', ok=True)[0]:  # the first time: who the changes are from
        git('config', 'user.name', 'tix')
        git('config', 'user.email', '0tix0@users.noreply.github.com')
    if git('rev-parse', '--abbrev-ref', 'HEAD')[0] != 'main':
        sys.exit('This copy is not on "main". In VS Code press the name at the bottom left and choose main.')
    before = version()
    if undo:
        if git('status', '--porcelain')[0]:
            sys.exit('You have changes that are not online yet. Put them online or discard them first.')
        git('pull', '--rebase', '--quiet')
        mine = [x for x in git('log', '-12', '--format=%H %s')[0].splitlines() if 'Files list for' not in x]
        print('Taking back: ' + mine[0].split(' ', 1)[1])
        git('revert', '--no-edit', mine[0].split(' ', 1)[0])
    else:
        changed = git('status', '--porcelain')[0].splitlines()
        if changed:
            print(f'{len(changed)} file{"" if len(changed) == 1 else "s"} changed:')
            for c in changed[:12]:
                print('  ' + c[3:])
            git('add', '-A')
            git('commit', '--quiet', '-m', words or 'Small change')
        git('pull', '--rebase', '--autostash', '--quiet')
        if not git('log', '--oneline', '@{u}..')[0]:
            sys.exit('Nothing new to put online.')
    print('Sending it to GitHub. The first time a window asks you to sign in.')
    git('push', '--quiet', 'origin', 'HEAD:main', show=True)
    print('Sent. Waiting until it is on the site', end='', flush=True)
    for _ in range(60):
        time.sleep(4)
        print('.', end='', flush=True)
        v = version()
        if v and v != before:
            git('pull', '--rebase', '--autostash', '--quiet', ok=True)
            print('\nIt is online: https://hypechess.pro')
            return
    print('\nNot there yet. The dashboard shows what happened: https://hypechess.pro/admin/code')


if __name__ == '__main__':
    main()
