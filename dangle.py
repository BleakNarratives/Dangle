#!/usr/bin/env python3
"""
DANGLE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
one card. two states. point it at the thing.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
usage:
  python3 dangle.py https://github.com/owner/repo
  python3 dangle.py ~/path/to/file.txt
  python3 dangle.py 'raw text of your pitch or idea'
  cat README.md | python3 dangle.py
"""

import sys, re, json, datetime
from urllib.request import urlopen, Request
from urllib.error import URLError, HTTPError
from urllib.parse import urlparse

CARD_UP = """
     ┌─────────────┐
     │      ┃      │
     │   ───┸───   │
     │      │      │
     │    ┌─┴─┐    │
     │    │ ◉ │    │
     │    └───┘    │
     │    /   \\    │
     │   /     \\   │
     └─────────────┘"""

CARD_DOWN = """
     ┌─────────────┐
     │   \\     /   │
     │    \\   /    │
     │    ┌───┐    │
     │    │ ◉ │    │
     │    └─┬─┘    │
     │      │      │
     │   ───┰───   │
     │      ┃      │
     └─────────────┘"""


# ── INTAKE ────────────────────────────────────────────────────

def detect_input(raw):
    raw = raw.strip()
    if re.match(r'https?://', raw):
        if 'github.com' in raw:
            return 'github', raw
        return 'url', raw
    if re.match(r'^[~/.]|^/', raw):
        return 'path', raw
    return 'text', raw


# ── GITHUB ────────────────────────────────────────────────────

def fetch_github(url):
    url = url.rstrip('/').removesuffix('.git')
    parts = urlparse(url).path.strip('/').split('/')
    if len(parts) < 2:
        return None, "can't parse that URL"
    owner, repo = parts[0], parts[1]
    H = {'User-Agent': 'dangle/0.1'}
    sig = {}

    try:
        req = Request(f'https://api.github.com/repos/{owner}/{repo}', headers=H)
        with urlopen(req, timeout=10) as r:
            meta = json.loads(r.read())
        sig['description']   = bool(meta.get('description'))
        sig['stars']         = meta.get('stargazers_count', 0)
        sig['open_issues']   = meta.get('open_issues_count', 0)
        sig['fork']          = meta.get('fork', False)
        sig['size']          = meta.get('size', 0)
        sig['language']      = meta.get('language')
        pushed = meta.get('pushed_at', '')
        if pushed:
            last = datetime.datetime.fromisoformat(pushed.replace('Z', '+00:00'))
            sig['days_dark'] = (datetime.datetime.now(datetime.timezone.utc) - last).days
    except HTTPError as e:
        if e.code == 403:
            return None, "GitHub rate limit hit — wait a bit or add a token"
        return None, f"GitHub said {e.code}"
    except URLError as e:
        return None, f"network error: {e}"

    try:
        req = Request(f'https://api.github.com/repos/{owner}/{repo}/contents', headers=H)
        with urlopen(req, timeout=10) as r:
            contents = json.loads(r.read())
        names = [f['name'].lower() for f in contents if isinstance(f, dict)]
        sig['has_readme']   = any('readme' in n for n in names)
        sig['has_code']     = any(n.endswith(('.py','.js','.ts','.rs','.go','.rb','.java','.c','.cpp','.sh')) for n in names)
        sig['has_deps']     = any(n in names for n in ['requirements.txt','package.json','pyproject.toml','cargo.toml','go.mod'])
        sig['has_tests']    = any('test' in n for n in names)
        sig['has_ci']       = '.github' in names or any(n in names for n in ['.travis.yml','.circleci'])
        sig['file_count']   = len(contents)
    except (HTTPError, URLError):
        pass

    if sig.get('has_readme'):
        for branch in ['main', 'master']:
            for rname in ['README.md', 'readme.md', 'README']:
                try:
                    req = Request(f'https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{rname}', headers=H)
                    with urlopen(req, timeout=10) as r:
                        txt = r.read().decode('utf-8', errors='ignore')
                    sig['readme_lines'] = txt.count('\n')
                    raise StopIteration
                except (HTTPError, URLError):
                    pass
        try: pass
        except StopIteration: pass

    return sig, None


def pulse_github(sig):
    score = 0
    flags = []

    if sig.get('size', 0) == 0:
        return 'REVERSED', "repo is empty", []

    if sig.get('fork') and sig.get('stars', 0) < 2:
        flags.append("fork you never diverged from")

    if sig.get('description'):       score += 1
    else: flags.append("no description — doesn't know what it is yet")

    readme_lines = sig.get('readme_lines', 0)
    if readme_lines > 20:            score += 2
    elif readme_lines > 5:           score += 1
    elif sig.get('has_readme'):      flags.append("README exists but says almost nothing")
    else:                            flags.append("no README")

    if sig.get('has_code'):          score += 2
    else: flags.append("no recognizable code files at root")

    if sig.get('has_deps'):          score += 1
    if sig.get('has_tests'):         score += 1
    if sig.get('has_ci'):            score += 1
    if sig.get('open_issues', 0) > 0: score += 1
    if sig.get('language'):          score += 1
    if sig.get('stars', 0) > 5:     score += 1

    days = sig.get('days_dark', 0)
    if days < 90:                    score += 1
    elif days > 365: flags.append(f"last touched {days} days ago")

    verdict = 'UPRIGHT' if score >= 7 else 'REVERSED'
    reason = flags[0] if flags else ("structure is there, motion is there" if verdict == 'UPRIGHT' else "nothing here that says it wants to live")
    return verdict, reason, flags


# ── TEXT / FILE ───────────────────────────────────────────────

VAPOR = {'innovative','revolutionary','disruptive','synergy','leverage','seamless',
         'ecosystem','paradigm','holistic','cutting-edge','next-gen','robust',
         'scalable','solution','platform','empower','transform','utilize'}

WHO   = ['user','customer','people','developers','founders','lawyers','writers',
         'designers','teams','anyone','patients','students','owners','creators']

PROB  = ['because','problem','broken','waste','slow','painful','hard','impossible',
         "fail","miss","lose","cost","can't","without","instead","friction","gap"]

ACTION = ['build','create','track','find','detect','analyze','generate','convert',
          'connect','automate','replace','reduce','eliminate','send','receive','parse']


def pulse_text(text):
    flags = []
    score = 0
    words = text.split()
    wc = len(words)

    if wc < 15:
        return 'REVERSED', "this is a note, not an idea", []

    lower = text.lower()
    vapor_hits = sum(1 for w in words if w.lower().strip('.,!?') in VAPOR)
    if vapor_hits > 2:   flags.append(f"{vapor_hits} vague words carrying the whole weight")
    elif vapor_hits == 0: score += 2

    if re.search(r'\b\d+[%$kmb]?\b', text): score += 2
    else: flags.append("no numbers — nothing anchored")

    if any(w in lower for w in WHO):   score += 1
    else: flags.append("no one in here — who is this for")

    if any(w in lower for w in ACTION): score += 1
    if any(w in lower for w in PROB):   score += 2
    else: flags.append("no problem stated — just a thing that exists")

    sentences = [s.strip() for s in re.split(r'[.!?]', text) if s.strip()]
    if len(sentences) >= 3: score += 1
    if wc > 60: score += 1

    verdict = 'UPRIGHT' if score >= 6 else 'REVERSED'
    reason = flags[0] if flags else ("specific, grounded, has a reason to exist" if verdict == 'UPRIGHT' else "abstract, unanchored, talking about itself")
    return verdict, reason, flags


# ── RENDER ────────────────────────────────────────────────────

def render(verdict, reason, flags, label=''):
    art = CARD_UP if verdict == 'UPRIGHT' else CARD_DOWN
    v_line = "⬆  UPRIGHT — pulse detected" if verdict == 'UPRIGHT' else "⬇  REVERSED — no pulse"

    print()
    print("━" * 46)
    print("  D A N G L E")
    if label: print(f"  {label}")
    print("━" * 46)
    print(art)
    print(f"\n  {v_line}")
    print(f"\n  {reason}")
    if flags and len(flags) > 1:
        print("\n  signal:")
        for f in flags[1:4]:
            print(f"    · {f}")
    print()
    print("━" * 46)
    print()


# ── MAIN ──────────────────────────────────────────────────────

def main():
    if len(sys.argv) > 1:
        raw = ' '.join(sys.argv[1:])
    elif not sys.stdin.isatty():
        raw = sys.stdin.read()
    else:
        print("usage: dangle <github_url | file_path | 'pitch text'>")
        print("       cat file.md | dangle")
        sys.exit(1)

    kind, val = detect_input(raw)

    if kind == 'github':
        sys.stderr.write(f"  fetching {val}...\n")
        sig, err = fetch_github(val)
        if err:
            print(f"error: {err}"); sys.exit(1)
        v, r, f = pulse_github(sig)
        parts = urlparse(val).path.strip('/').split('/')
        render(v, r, f, '/'.join(parts[:2]))

    elif kind == 'path':
        try:
            with open(val, 'r', errors='ignore') as fh:
                text = fh.read()
            v, r, f = pulse_text(text)
            render(v, r, f, val)
        except FileNotFoundError:
            print(f"error: no file at {val}"); sys.exit(1)

    else:
        v, r, f = pulse_text(val)
        render(v, r, f)


if __name__ == '__main__':
    main()
