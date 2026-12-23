import sqlite3
from io import BytesIO

from app import create_app
from conftest import token
from werkzeug.security import generate_password_hash
from test_schedule import SWAPS


def create_account(admin, **overrides):
    data = dict(username='teacher', name='Giáo viên', password='teacher-password-123', active=True, role='manager')
    data.update(overrides)
    return admin.post('/api/users', json=data, headers=token(admin))


def login(app, username='teacher', password='teacher-password-123'):
    client = app.test_client()
    response = client.post('/api/login', json=dict(username=username, password=password), headers=token(client))
    assert response.status_code == 200, response.json
    return client


def test_guests_only_view_schedule_and_download(app, imported, workbook):
    guest = app.test_client()
    assert guest.get('/api/schedule').json['version'] == 1
    assert guest.get('/api/export').data == workbook
    for path in ('/api/proposals', '/api/versions', '/api/users'):
        assert guest.get(path).status_code == 401
    for method, path in [('post', '/api/preview'), ('post', '/api/proposals'),
                         ('post', '/api/users'), ('patch', '/api/users/1')]:
        assert getattr(guest, method)(path, json={}, headers=token(guest)).status_code == 401


def test_only_named_superadmin_can_manage_accounts(app, admin):
    assert admin.get('/api/session').json['manager']['role'] == 'superadmin'
    response = create_account(admin)
    assert response.status_code == 201
    member = login(app)
    assert member.get('/api/session').json['manager']['role'] == 'manager'
    assert member.get('/api/versions').status_code == 200
    assert member.get('/api/proposals').status_code == 200
    assert member.get('/api/users').status_code == 403
    assert create_account(member, username='unauthorized').status_code == 403
    assert member.patch(f'/api/users/{response.json["id"]}', json={}, headers=token(member)).status_code == 403
    users = admin.get('/api/users').json['users']
    assert len(users) == 2
    assert all('password_hash' not in user and 'auth_version' not in user for user in users)


def test_edit_password_lock_and_session_revocation(app, admin):
    user_id = create_account(admin).json['id']
    member = login(app)
    url = f'/api/users/{user_id}'
    data = dict(username='teacher', name='Tên mới', active=True, password='')
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert member.get('/api/session').json['manager']['name'] == 'Tên mới'
    data['password'] = 'new-teacher-password-123'
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert member.get('/api/session').json['manager'] is None
    assert member.get('/api/versions').status_code == 401
    assert member.post('/api/login', json=dict(username='teacher', password='teacher-password-123'), headers=token(member)).status_code == 401
    member = login(app, password=data['password'])
    data.update(active=False, password='')
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert member.get('/api/session').json['manager'] is None
    assert member.post('/api/login', json=dict(username='teacher', password='new-teacher-password-123'), headers=token(member)).status_code == 401
    data['active'] = True
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert member.get('/api/session').json['manager'] is None
    login(app, password='new-teacher-password-123')


def test_account_validation_and_superadmin_protection(app, admin):
    assert create_account(admin, password='short').status_code == 400
    assert create_account(admin, role='superadmin').status_code == 400
    assert create_account(admin, active='true').status_code == 400
    assert create_account(admin, role='invalid').status_code == 400
    assert create_account(admin, role=None).status_code == 400
    user_id = create_account(admin).json['id']
    assert create_account(admin, username='TEACHER').status_code == 409
    assert create_account(admin, username='THANHKTHP2').status_code == 409
    root = admin.get('/api/session').json['manager']
    data = dict(username='renamed', name='Tên khác', active=False)
    assert admin.patch(f'/api/users/{root["id"]}', json=data, headers=token(admin)).status_code == 403
    data.update(username='thanhkthp2', active=True)
    assert admin.patch(f'/api/users/{user_id}', json=data, headers=token(admin)).status_code == 403
    assert admin.get('/api/session').json['manager']['role'] == 'superadmin'
    assert admin.post('/api/users', json={}, headers={}).status_code == 403
    assert admin.patch('/api/users/999', json=dict(username='missing', name='Không có'), headers=token(admin)).status_code == 404


def test_existing_database_migrates_without_password_changes(tmp_path):
    database = tmp_path / 'legacy.sqlite3'
    original_hash = generate_password_hash('original-password-123')
    with sqlite3.connect(database) as connection:
        connection.execute('CREATE TABLE managers (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL)')
        connection.execute('INSERT INTO managers VALUES (1, ?, ?, ?)', ('thanhkthp2', 'Quản trị', original_hash))
        connection.execute('INSERT INTO managers VALUES (2, ?, ?, ?)', ('legacy-manager', 'Quản lý cũ', original_hash))
    config = dict(TESTING=True, DATA_DIR=tmp_path, DATABASE=database, SECRET_KEY='test-key')
    app = create_app(config)
    client = login(app, 'THANHKTHP2', 'original-password-123')
    assert client.get('/api/session').json['manager']['role'] == 'superadmin'
    assert client.get('/api/users').status_code == 200
    assert login(app, 'legacy-manager', 'original-password-123').get('/api/session').json['manager']['role'] == 'manager'
    create_app(config)  # Migration is safe to repeat.
    with sqlite3.connect(database) as connection:
        assert connection.execute('SELECT password_hash FROM managers').fetchone()[0] == original_hash


def test_teacher_can_propose_but_cannot_import_or_review(app, imported, workbook):
    assert create_account(imported, role='teacher').status_code == 201
    teacher = login(app)
    assert teacher.get('/api/session').json['manager']['role'] == 'teacher'
    assert teacher.get('/api/schedule').json['version'] == 1
    assert teacher.get('/api/export').data == workbook
    preview = dict(version=1, swaps=SWAPS)
    assert teacher.post('/api/preview', json=preview, headers=token(teacher)).status_code == 200
    response = teacher.post('/api/proposals', json={**preview, 'author':'Giáo viên', 'reason':'Đề xuất điều chỉnh lịch dạy.'}, headers=token(teacher))
    assert response.status_code == 201
    proposal_id = response.json['id']
    assert teacher.get('/api/proposals').json['proposals'][0]['id'] == proposal_id
    for action in ('approve', 'reject'):
        assert teacher.post(f'/api/proposals/{proposal_id}/review', json={'action':action,'note':'Kiểm thử quyền giáo viên.'}, headers=token(teacher)).status_code == 403
    assert teacher.post('/api/import', data={'file':(BytesIO(workbook),'source.xlsx'),'version':'1'}, headers=token(teacher)).status_code == 403
    assert create_account(teacher, username='not-allowed').status_code == 403
    assert teacher.get('/api/users').status_code == 403
    assert teacher.get('/api/schedule').json['version'] == 1
    assert teacher.get('/api/proposals').json['proposals'][0]['status'] == 'pending'


def test_manager_retains_import_and_review_permissions(app, imported, workbook):
    create_account(imported, role='manager')
    member = login(app)
    response = member.post('/api/proposals', json=dict(version=1, swaps=SWAPS, author='Quản lý', reason='Điều chỉnh lịch dạy phù hợp.'), headers=token(member))
    proposal_id = response.json['id']
    assert member.post(f'/api/proposals/{proposal_id}/review', json=dict(action='approve', note=''), headers=token(member)).status_code == 200
    assert member.post('/api/import', data={'file':(BytesIO(workbook),'source.xlsx'),'version':'2'}, headers=token(member)).status_code == 201


def test_role_changes_revoke_sessions_and_omitted_role_is_preserved(app, admin):
    user_id = create_account(admin).json['id']
    member = login(app)
    url = f'/api/users/{user_id}'
    data = dict(username='teacher', name='Giáo viên', active=True, role='teacher')
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert member.get('/api/session').json['manager'] is None
    assert member.post('/api/import', headers=token(member)).status_code == 401
    teacher = login(app)
    assert teacher.get('/api/session').json['manager']['role'] == 'teacher'
    del data['role']
    assert admin.patch(url, json=data, headers=token(admin)).status_code == 200
    assert teacher.get('/api/session').json['manager']['role'] == 'teacher'
    assert teacher.patch(url, json={**data,'role':'manager'}, headers=token(teacher)).status_code == 403
    assert admin.patch(url, json={**data,'role':'superadmin'}, headers=token(admin)).status_code == 400
    assert admin.patch(url, json={**data,'role':'manager'}, headers=token(admin)).status_code == 200
    assert teacher.get('/api/session').json['manager'] is None
    assert login(app).get('/api/session').json['manager']['role'] == 'manager'
    assert admin.get('/api/session').json['manager']['role'] == 'superadmin'


def test_new_accounts_default_to_teacher(app, admin):
    data = dict(username='new-teacher', name='Giáo viên mới', password='teacher-password-123')
    assert admin.post('/api/users', json=data, headers=token(admin)).status_code == 201
    assert login(app, username='new-teacher').get('/api/session').json['manager']['role'] == 'teacher'
