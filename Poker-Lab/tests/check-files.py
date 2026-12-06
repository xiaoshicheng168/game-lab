#!/usr/bin/env python3
"""Offline delivery checks. Writes evidence only under Poker-Lab/tests/evidence."""
import ast
import hashlib
import importlib.util
import json
import re
import sys
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
checks = []


def check(label, fn):
    try:
        detail = fn()
        checks.append({'label': label, 'passed': True, 'detail': detail})
        print('PASS', label)
    except Exception as exc:
        checks.append({'label': label, 'passed': False, 'error': str(exc)})
        print('FAIL', label, str(exc))


def python_syntax():
    files = ['server.py', 'tests/check-files.py']
    for filename in files:
        ast.parse((ROOT / filename).read_text())
    return files


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []
        self.ids = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            self.ids.append(attrs['id'])
        for key in ('src', 'href'):
            if attrs.get(key):
                self.paths.append(attrs[key])


def local_references():
    checked = []
    for filename in ['index.html', 'tests/browser.html']:
        path = ROOT / filename
        parser = References()
        parser.feed(path.read_text())
        assert len(parser.ids) == len(set(parser.ids)), f'{filename}: duplicate ID'
        for ref in parser.paths:
            url = urlsplit(ref)
            if not url.scheme and url.path:
                dest = (path.parent / unquote(url.path)).resolve()
                assert dest.is_relative_to(ROOT) and dest.exists(), f'{filename}: missing {ref}'
                checked.append(f'{filename} -> {ref}')
    for path in sorted(ROOT.rglob('*.js')):
        for ref in re.findall(r'\bfrom\s+[\'"](\.[^\'"]+)[\'"]', path.read_text()):
            dest = (path.parent / ref).resolve()
            assert dest.is_relative_to(ROOT) and dest.is_file(), f'{path.name}: missing {ref}'
            checked.append(f'{path.relative_to(ROOT)} -> {ref}')
    for path in [ROOT / 'README.md', ROOT / 'DELIVERY.md']:
        if not path.exists():
            raise AssertionError(f'Missing delivery document: {path.name}')
        for ref in re.findall(r'\[[^\]]*\]\(([^)]+)\)', path.read_text()):
            url = urlsplit(ref)
            if not url.scheme and url.path:
                dest = (path.parent / unquote(url.path)).resolve()
                assert dest.is_relative_to(ROOT) and dest.exists(), f'{path.name}: missing {ref}'
                checked.append(f'{path.name} -> {ref}')
    return checked


def static_server_guards():
    spec = importlib.util.spec_from_file_location('poker_lab_checked_server', ROOT / 'server.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    handler = object.__new__(module.Handler)
    handler.directory = str(ROOT)
    errors = []
    handler.send_error = lambda code, message: errors.append((code, message))
    for path in ['/../AGENTS.md', '/%2e%2e/AGENTS.md', '/.git/config']:
        handler.path = path
        handler.send_head()
        assert errors[-1][0] == 403
    handler.list_directory(str(ROOT / 'js'))
    assert errors[-1][0] == 403
    assert module.ROOT == ROOT
    return {'method': 'Direct handler calls; no sockets opened, no HTTP request performed.', 'rejections': errors}


def file_scope():
    files = [p for p in ROOT.rglob('*') if p.is_file()]
    assert all(not p.is_symlink() and p.resolve().is_relative_to(ROOT) for p in files)
    return {'root': str(ROOT), 'filesChecked': len(files)}


check('Python AST syntax', python_syntax)
check('HTML resources, delivery document links, JavaScript imports and static IDs', local_references)
check('Static server hidden/traversal/directory-list guards (offline)', static_server_guards)
check('Project files resolve inside Poker-Lab without file symlinks', file_scope)

product_files = ['index.html', 'styles.css', 'favicon.svg', 'server.py', 'js/app.js', 'js/engine.js', 'js/questions.js', 'js/storage.js', 'js/reports.js']
report = {
    'scope': 'Offline static file and direct Python handler checks; no server startup, HTTP or browser verification.',
    'executedAt': datetime.now(timezone.utc).isoformat(),
    'pythonVersion': sys.version.split()[0],
    'totals': {'checks': len(checks), 'passed': sum(item['passed'] for item in checks)},
    'checks': checks,
    'productManifest': [{'path': name, 'bytes': (ROOT / name).stat().st_size, 'sha256': hashlib.sha256((ROOT / name).read_bytes()).hexdigest()} for name in product_files],
}
evidence = ROOT / 'tests/evidence'
evidence.mkdir(exist_ok=True)
(evidence / 'file-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(report['totals']))
sys.exit(0 if all(item['passed'] for item in checks) else 1)
