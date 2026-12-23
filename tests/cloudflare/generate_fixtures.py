"""Regenerate synthetic Cloudflare fixtures using the unchanged Python reference.

Run from the repository root with requirements-dev.txt installed. No school data
or database is read by this script.
"""
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root))
sys.path.insert(0, str(root / 'tests'))
from conftest import make_workbook
from schedule import parse_workbook, audit

target = Path(__file__).parent / 'fixtures'
target.mkdir(exist_ok=True)
raw = make_workbook()
parsed = parse_workbook(raw)
(target / 'synthetic.xlsx').write_bytes(raw)
(target / 'expected.json').write_text(
    json.dumps({'schedule': parsed, 'audit': audit(parsed)}, ensure_ascii=False), encoding='utf-8')
print('Generated synthetic workbook and Python reference result.')
