#!/usr/bin/env python3
"""Compare the API paths this app is typed against with the backend contract.

`src/api/generated/types.ts` is generated from a tdf-app OpenAPI file. When it
is generated from a tdf-app branch that has not merged, the app can ship a call
to an endpoint the backend does not serve. This check names every such path.

A path that is ahead of the given contract must be listed in
`contracts/ahead-of-backend.json` with the reason. Only paths are compared;
request and response shapes are not.
"""
import argparse
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
TYPES = ROOT / 'src/api/generated/types.ts'
ALLOWED = ROOT / 'contracts/ahead-of-backend.json'
SOURCE_DIRS = ('app', 'src')
SOURCE_SUFFIXES = {'.ts', '.tsx'}


def typed_paths(types_source):
    """Paths declared in the generated `paths` interface."""
    start = types_source.find('export interface paths {')
    end = types_source.find('export type webhooks', start)
    if start < 0 or end < 0:
        raise ValueError('Generated types have no paths interface')
    return set(re.findall(r'^    "(/[^"]*)": \{$', types_source[start:end], re.M))


def contract_paths(contract_source):
    """Top-level keys of the OpenAPI `paths` object in the bundled YAML entry file."""
    lines = contract_source.splitlines()
    try:
        start = lines.index('paths:')
    except ValueError:
        raise ValueError('Contract has no top-level paths object') from None
    found = set()
    for line in lines[start + 1:]:
        if line and not line.startswith((' ', '#')):
            break
        match = re.fullmatch(r"  ['\"]?(/[^'\":\s]*)['\"]?:(\s.*)?", line)
        if match:
            found.add(match[1])
    if not found:
        raise ValueError('Contract paths object is empty')
    return found


def allowed_paths(allowed_source):
    data = json.loads(allowed_source)
    entries = data.get('aheadOfBackend')
    if not isinstance(entries, dict) or not all(
            isinstance(path, str) and path.startswith('/') and isinstance(reason, str) and reason.strip()
            for path, reason in entries.items()):
        raise ValueError('aheadOfBackend must map each path to a non-empty reason')
    return entries


def call_pattern(path):
    """A quoted string or template literal spelling this path, parameters filled in any way."""
    parts = re.split(r'\{[^}]*\}', path)
    body = r'(?:\$\{[^}]*\}|[^/\'"`?$\s]+)'.join(re.escape(part) for part in parts)
    return re.compile(r'[\'"`]' + body + r'(?=[\'"`?])')


def callers(path, sources):
    """Files with a string literal for this path; a hint, not proof of a call."""
    pattern = call_pattern(path)
    return sorted(name for name, text in sources.items() if pattern.search(text))


def read_sources(root):
    sources = {}
    for directory in SOURCE_DIRS:
        for file in sorted((root / directory).rglob('*')):
            relative = file.relative_to(root).as_posix()
            if (file.suffix in SOURCE_SUFFIXES and file.is_file() and 'generated' not in file.parts
                    and '.test.' not in file.name and '__tests__' not in file.parts):
                sources[relative] = file.read_text(encoding='utf-8')
    return sources


def compare(typed, contract, allowed, sources):
    ahead = sorted(typed - contract)
    return {
        'typedPaths': len(typed),
        'contractPaths': len(contract),
        'aheadOfBackend': [{'path': path, 'allowed': path in allowed, 'mentionedIn': callers(path, sources)}
                           for path in ahead],
        'unlisted': [path for path in ahead if path not in allowed],
        'staleAllowances': sorted(path for path in allowed if path not in ahead),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--contract', required=True, type=Path, help='tdf-app tdf-hq/docs/openapi/api.yaml')
    args = parser.parse_args(argv)
    report = compare(typed_paths(TYPES.read_text(encoding='utf-8')),
                     contract_paths(args.contract.read_text(encoding='utf-8')),
                     allowed_paths(ALLOWED.read_text(encoding='utf-8')),
                     read_sources(ROOT))
    print(json.dumps(report, indent=2))
    for entry in report['aheadOfBackend']:
        if entry['mentionedIn']:
            print(f"::warning::{entry['path']} is not in the backend contract and is mentioned in "
                  f"{', '.join(entry['mentionedIn'])}")
    for path in report['staleAllowances']:
        print(f'::warning::{path} is now in the backend contract; remove it from contracts/ahead-of-backend.json')
    if report['unlisted']:
        print('::error::API paths ahead of the backend contract and not listed in '
              f"contracts/ahead-of-backend.json: {', '.join(report['unlisted'])}")
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
