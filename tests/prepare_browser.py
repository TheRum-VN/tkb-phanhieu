"""Build an isolated synthetic workspace for browser acceptance checks."""
from io import BytesIO
from pathlib import Path
import os
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conftest import make_workbook, token
from app import create_app

root = Path(__file__).parent / 'artifacts' / 'browser-rbac-data'
os.environ['TKB_DATA_DIR'] = str(root)
os.environ['TKB_COOKIE_NAME'] = 'tkb_browser_test_session'
app = create_app()
client = app.test_client()
if client.get('/api/session').json['setup_required']:
    response = client.post('/api/setup', json={'username':'thanhkthp2','password':'browser-test-only-123','name':'Quan ly kiem thu','school':'DU LIEU GIA LAP - KHONG PHAI LICH NHA TRUONG'}, headers=token(client))
    assert response.status_code == 201, response.json
    response = client.post('/api/import', data={'file':(BytesIO(make_workbook()),'DU_LIEU_GIA_LAP.xlsx'),'version':''}, headers=token(client))
    assert response.status_code == 201, response.json
print('Isolated browser fixture ready.')
