"""Run a separate acceptance-test server; never change the school's database."""
from io import BytesIO
from pathlib import Path
import os
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from conftest import make_workbook, token
from waitress import serve

root = Path(__file__).parent / 'artifacts' / 'ui-rbac-data'
os.environ['TKB_DATA_DIR'] = str(root)
os.environ['TKB_COOKIE_NAME'] = 'tkb_ui_acceptance'
app = create_app()
client = app.test_client()
if client.get('/api/session').json['setup_required']:
    assert client.post('/api/setup', json={
        'username': 'thanhkthp2', 'password': 'ui-acceptance-only-123',
        'name': 'Quản lý kiểm thử', 'school': 'Không gian kiểm thử giao diện',
    }, headers=token(client)).status_code == 201
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    raw = source.read_bytes() if source else make_workbook()
    result = client.post('/api/import', data={
        'file': (BytesIO(raw), source.name if source else 'KIEM_THU.xlsx'), 'version': '',
    }, headers=token(client))
    assert result.status_code == 201, result.json
print('Isolated UI test server: http://127.0.0.1:8090', flush=True)
serve(app, host='127.0.0.1', port=8090, threads=4)
