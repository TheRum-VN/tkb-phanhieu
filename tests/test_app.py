from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import sqlite3

from conftest import token
from test_schedule import SWAPS


def proposal(client,version=1,swaps=None,reason='Cần điều chỉnh lịch dạy để phù hợp công việc.'):
    return client.post('/api/proposals',json={'version':version,'swaps':swaps or SWAPS,'author':'Người góp ý','reason':reason},headers=token(client))


def test_empty_public_view_and_csrf(app):
    guest=app.test_client()
    assert guest.get('/').status_code==200
    assert guest.get('/api/session').json['setup_required']
    assert guest.get('/api/schedule').json['version'] is None
    assert guest.get('/api/export').status_code==404
    assert guest.post('/api/proposals',json={}).status_code==403
    assert guest.post('/api/import',headers=token(guest)).status_code==401
    assert guest.get('/').headers['Content-Security-Policy']


def test_setup_only_local_and_only_once(app,admin):
    guest=app.test_client()
    assert guest.post('/api/setup',json={},headers=token(guest),environ_overrides={'REMOTE_ADDR':'192.168.1.20'}).status_code==403
    response=guest.post('/api/setup',json={'username':'thanhkthp2','password':'a-long-password','name':'Khác','school':'Khác'},headers=token(guest))
    assert response.status_code==409
    assert admin.get('/api/session').json['manager']['name']=='Quản lý thử'


def test_guest_views_manager_proposes_approves_and_downloads(app,imported,workbook):
    guest=app.test_client()
    assert guest.get('/api/export').data==workbook
    response=proposal(imported)
    assert response.status_code==201
    pid=response.json['id']
    assert guest.get('/api/schedule').json['version']==1
    assert guest.post(f'/api/proposals/{pid}/review',json={'action':'approve','note':''},headers=token(guest)).status_code==401
    response=imported.post(f'/api/proposals/{pid}/review',json={'action':'approve','note':'Đồng ý đổi tiết.'},headers=token(imported))
    assert response.status_code==200, response.json
    assert guest.get('/api/schedule').json['version']==2
    assert guest.get('/api/export').data!=workbook
    assert guest.get('/api/export?version=1').data==workbook
    assert imported.get('/api/proposals').json['proposals'][0]['status']=='approved'
    assert len(imported.get('/api/versions').json['versions'])==2


def test_rejection_does_not_change_schedule(app,imported,workbook):
    guest=app.test_client();pid=proposal(imported).json['id']
    url=f'/api/proposals/{pid}/review'
    assert imported.post(url,json={'action':'reject','note':''},headers=token(imported)).status_code==400
    assert imported.post(url,json={'action':'reject','note':'Chưa phù hợp với lịch sinh hoạt.'},headers=token(imported)).status_code==200
    assert guest.get('/api/export').data==workbook
    assert imported.get('/api/proposals').json['proposals'][0]['status']=='rejected'


def test_old_proposals_cannot_overwrite_new_schedule(app,imported):
    guest=app.test_client()
    one=proposal(imported).json['id'];two=proposal(imported).json['id']
    assert imported.post(f'/api/proposals/{one}/review',json={'action':'approve','note':''},headers=token(imported)).status_code==200
    assert imported.post(f'/api/proposals/{two}/review',json={'action':'approve','note':''},headers=token(imported)).status_code==409
    assert proposal(imported,version=1).status_code==409
    assert imported.get('/api/proposals').json['proposals'][0]['status']=='stale'


def test_invalid_proposal_may_be_reviewed_but_never_approved(app,imported):
    guest=app.test_client()
    swaps=[{'source':'Khối 2!D6','target':'Khối 2!D16'}]
    response=proposal(imported,swaps=swaps)
    assert response.status_code==201
    assert response.json['audit']['issues']
    pid=response.json['id']
    result=imported.post(f'/api/proposals/{pid}/review',json={'action':'approve','note':''},headers=token(imported))
    assert result.status_code==422
    assert guest.get('/api/schedule').json['version']==1


def test_import_validation_and_revision_guard(app,imported,workbook):
    guest=app.test_client();pid=proposal(imported).json['id']
    invalid=imported.post('/api/import',data={'file':(BytesIO(b'bad'),'bad.xlsx'),'version':'1'},headers=token(imported))
    assert invalid.status_code==400
    assert guest.get('/api/schedule').json['version']==1
    stale=imported.post('/api/import',data={'file':(BytesIO(workbook),'source.xlsx'),'version':''},headers=token(imported))
    assert stale.status_code==409
    result=imported.post('/api/import',data={'file':(BytesIO(workbook),'source.xlsx'),'version':'1'},headers=token(imported))
    assert result.status_code==201
    assert imported.get('/api/proposals').json['proposals'][0]['status']=='stale'


def test_sessions_logout_and_login(app,admin):
    assert admin.post('/api/logout',headers=token(admin)).status_code==200
    assert not admin.get('/api/session').json['manager']
    assert admin.post('/api/login',json={'username':'thanhkthp2','password':'wrong'},headers=token(admin)).status_code==401
    assert admin.post('/api/login',json={'username':'thanhkthp2','password':'test-password-123'},headers=token(admin)).status_code==200
    assert admin.get('/api/session').json['manager']


def test_passwords_are_hashed_and_data_persists(app,admin):
    connection=sqlite3.connect(app.config['DATABASE'])
    password_hash=connection.execute('SELECT password_hash FROM managers').fetchone()[0]
    assert password_hash.startswith('scrypt:')
    assert 'test-password-123' not in password_hash
    connection.close()
    from app import create_app
    reopened=create_app({'TESTING':True,'DATA_DIR':app.config['DATA_DIR'],'DATABASE':app.config['DATABASE'],'SECRET_KEY':'another-test-secret'})
    assert not reopened.test_client().get('/api/session').json['setup_required']


def test_concurrent_managers_cannot_apply_two_old_proposals(app,imported):
    guest=app.test_client()
    ids=[proposal(imported).json['id'],proposal(imported).json['id']]
    clients=[app.test_client(),app.test_client()]
    for client in clients:
        assert client.post('/api/login',json={'username':'thanhkthp2','password':'test-password-123'},headers=token(client)).status_code==200
    headers=[token(client) for client in clients]
    def approve(index):
        return clients[index].post(f'/api/proposals/{ids[index]}/review',json={'action':'approve','note':''},headers=headers[index]).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(approve,[0,1]))
    assert sorted(results)==[200,409]
    assert len(imported.get('/api/versions').json['versions'])==2
