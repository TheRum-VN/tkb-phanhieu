"""Public timetable viewing, authenticated collaboration and account administration."""
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from functools import wraps
from io import BytesIO
import json
import os
from pathlib import Path
import secrets
import sqlite3
import time

from flask import Flask, g, jsonify, request, send_file, session
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

from schedule import parse_workbook, audit, public_schedule, propose, apply_proposal

SUPERADMIN_USERNAME = 'thanhkthp2'


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def encoded(value):
    return json.dumps(value, ensure_ascii=False)


def create_app(test_config=None):
    app = Flask(__name__, static_folder='static')
    data_dir = Path(os.environ.get('TKB_DATA_DIR', Path(__file__).parent / 'data'))
    app.config.update(
        DATA_DIR=data_dir, DATABASE=data_dir / 'tkb.sqlite3',
        MAX_CONTENT_LENGTH=15 * 1024 * 1024, MAX_FORM_PARTS=10,
        SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
        SESSION_COOKIE_NAME=os.environ.get('TKB_COOKIE_NAME', 'tkb_session'),
        SESSION_COOKIE_SECURE=os.environ.get('TKB_HTTPS') == '1',
        PERMANENT_SESSION_LIFETIME=timedelta(hours=8),
    )
    if test_config:
        app.config.update(test_config)
    Path(app.config['DATA_DIR']).mkdir(parents=True, exist_ok=True)
    if not app.config.get('SECRET_KEY'):
        key_file = Path(app.config['DATA_DIR']) / '.session-key'
        try:
            with key_file.open('x', encoding='ascii') as handle:
                handle.write(secrets.token_hex(32))
        except FileExistsError:
            pass
        app.secret_key = key_file.read_text(encoding='ascii').strip()

    def db():
        if 'db' not in g:
            g.db = sqlite3.connect(app.config['DATABASE'], timeout=20, isolation_level=None)
            g.db.row_factory = sqlite3.Row
            g.db.execute('PRAGMA foreign_keys=ON')
            g.db.execute('PRAGMA busy_timeout=20000')
        return g.db

    @app.teardown_appcontext
    def close_db(error=None):
        connection = g.pop('db', None)
        if connection:
            connection.close()

    with app.app_context():
        db().execute('PRAGMA journal_mode=WAL')
        db().executescript('''
          CREATE TABLE IF NOT EXISTS managers (
            id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL, password_hash TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS versions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL,
            workbook BLOB NOT NULL, schedule TEXT NOT NULL, audit TEXT NOT NULL,
            created_at TEXT NOT NULL, author TEXT NOT NULL, description TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS proposals (
            id INTEGER PRIMARY KEY AUTOINCREMENT, base_version INTEGER NOT NULL REFERENCES versions(id),
            author TEXT NOT NULL, reason TEXT NOT NULL, swaps TEXT NOT NULL, changes TEXT NOT NULL,
            audit TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL,
            reviewer TEXT, review_note TEXT, reviewed_at TEXT,
            result_version INTEGER REFERENCES versions(id));
          CREATE TABLE IF NOT EXISTS rate_limits (
            bucket TEXT NOT NULL, client TEXT NOT NULL, happened REAL NOT NULL);
          CREATE INDEX IF NOT EXISTS rate_lookup ON rate_limits(bucket, client, happened);
        ''')
        # Upgrade existing workspaces without changing accounts or passwords.
        connection = db()
        connection.execute('BEGIN IMMEDIATE')
        try:
            columns = {row['name'] for row in connection.execute('PRAGMA table_info(managers)')}
            if 'active' not in columns:
                connection.execute('ALTER TABLE managers ADD COLUMN active INTEGER NOT NULL DEFAULT 1')
            if 'auth_version' not in columns:
                connection.execute('ALTER TABLE managers ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0')
            if 'role' not in columns:
                connection.execute("ALTER TABLE managers ADD COLUMN role TEXT NOT NULL DEFAULT 'manager' CHECK(role IN ('manager', 'teacher'))")
            connection.commit()
        except BaseException:
            connection.rollback()
            raise

    @contextmanager
    def transaction():
        connection = db()
        connection.execute('BEGIN IMMEDIATE')
        try:
            yield connection
            connection.commit()
        except BaseException:
            connection.rollback()
            raise

    def fail(message, status=400, **extra):
        return jsonify(error=message, **extra), status

    def body():
        value = request.get_json(silent=True)
        if not isinstance(value, dict):
            raise ValueError('Dữ liệu gửi lên phải là JSON hợp lệ.')
        return value

    def text_field(data, key, minimum=1, maximum=500):
        value = data.get(key, '')
        if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
            raise ValueError(f'Trường {key} cần từ {minimum} đến {maximum} ký tự.')
        return value.strip()

    def manager():
        user = db().execute('SELECT id, name, username, active, auth_version, role FROM managers WHERE id=?',
                            (session.get('manager_id'),)).fetchone()
        if not user or not user['active'] or user['auth_version'] != session.get('auth_version', 0):
            return None
        return public_user(user)

    def public_user(user):
        return {key: user[key] for key in ('id', 'username', 'name', 'active')} | {
            'role': 'superadmin' if user['username'].casefold() == SUPERADMIN_USERNAME else user['role']}

    def authenticated_only(fn):
        @wraps(fn)
        def wrapped(*args, **kwargs):
            if not manager():
                return fail('Vui lòng đăng nhập để sử dụng chức năng này.', 401)
            return fn(*args, **kwargs)
        return wrapped

    def managers_only(fn):
        @wraps(fn)
        @authenticated_only
        def wrapped(*args, **kwargs):
            if manager()['role'] not in ('manager', 'superadmin'):
                return fail('Chỉ quản lý được nhập Excel và xử lý đề xuất.', 403)
            return fn(*args, **kwargs)
        return wrapped

    def superadmin_only(fn):
        @wraps(fn)
        @authenticated_only
        def wrapped(*args, **kwargs):
            if manager()['role'] != 'superadmin':
                return fail('Chỉ tài khoản quản trị cao nhất được quản lý tài khoản.', 403)
            return fn(*args, **kwargs)
        return wrapped

    def latest():
        return db().execute('SELECT * FROM versions ORDER BY id DESC LIMIT 1').fetchone()

    def required_version(data):
        current = latest()
        if not current:
            raise ValueError('Quản lý cần nhập Excel trước khi gửi đề xuất.')
        if data.get('version') != current['id']:
            return None
        return current

    def rate_limit(bucket, limit, window=3600):
        # A server-side IP window survives cookie resets. No raw IP is exposed by the API.
        client = request.remote_addr or 'unknown'
        stamp = time.time()
        with transaction() as connection:
            connection.execute('DELETE FROM rate_limits WHERE happened < ?', (stamp - 86400,))
            count = connection.execute('SELECT COUNT(*) FROM rate_limits WHERE bucket=? AND client=? AND happened>?',
                                       (bucket, client, stamp - window)).fetchone()[0]
            if count >= limit:
                return False
            connection.execute('INSERT INTO rate_limits VALUES (?, ?, ?)', (bucket, client, stamp))
        return True

    @app.before_request
    def protect_mutations():
        if request.path.startswith('/api/') and request.method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            token = session.get('csrf')
            supplied = request.headers.get('X-CSRF-Token', '')
            if not token or not secrets.compare_digest(token.encode(), supplied.encode()):
                return fail('Phiên làm việc đã thay đổi. Vui lòng tải lại trang.', 403)

    @app.after_request
    def headers(response):
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['X-Frame-Options'] = 'DENY'
        response.headers['Referrer-Policy'] = 'same-origin'
        response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        if request.path.startswith('/api/'):
            response.headers['Cache-Control'] = 'no-store'
        return response

    @app.errorhandler(ValueError)
    def invalid(error):
        return fail(str(error))

    @app.errorhandler(HTTPException)
    def http_error(error):
        if request.path.startswith('/api/'):
            return fail('File quá lớn (tối đa 15 MB).' if error.code == 413 else error.description, error.code)
        return error

    @app.errorhandler(sqlite3.OperationalError)
    def database_busy(error):
        app.logger.error('Database operation failed: %s', error)
        return fail('Dữ liệu đang được cập nhật. Vui lòng thử lại.', 503)

    @app.get('/')
    def index():
        return app.send_static_file('index.html')

    @app.get('/api/session')
    def current_session():
        if 'csrf' not in session:
            session['csrf'] = secrets.token_urlsafe(32)
        user = manager()
        school = db().execute("SELECT value FROM settings WHERE key='school'").fetchone()
        return jsonify(csrf=session['csrf'], manager=dict(user) if user else None,
                       setup_required=not db().execute('SELECT 1 FROM managers LIMIT 1').fetchone(),
                       school=school[0] if school else 'Không gian thời khóa biểu', public_proposals=False)

    @app.post('/api/setup')
    def setup():
        # Initial ownership must be established on this computer before sharing the server.
        if request.remote_addr not in ('127.0.0.1', '::1'):
            return fail('Hãy tạo tài khoản quản lý trên máy đang chạy ứng dụng trước khi chia sẻ.', 403)
        data = body()
        name = text_field(data, 'name', maximum=100)
        username = text_field(data, 'username', minimum=3, maximum=80).casefold()
        if username != SUPERADMIN_USERNAME:
            raise ValueError(f'Tài khoản quản trị ban đầu phải là {SUPERADMIN_USERNAME}.')
        password = text_field(data, 'password', minimum=10, maximum=200)
        school = text_field(data, 'school', maximum=150)
        password_hash = generate_password_hash(password)
        with transaction() as connection:
            if connection.execute('SELECT 1 FROM managers LIMIT 1').fetchone():
                return fail('Ứng dụng đã có tài khoản quản lý.', 409)
            cursor = connection.execute('INSERT INTO managers(username, name, password_hash) VALUES (?, ?, ?)',
                                        (username, name, password_hash))
            connection.execute("INSERT INTO settings VALUES ('school', ?)", (school,))
            session.clear()
            session.update(manager_id=cursor.lastrowid, auth_version=0, csrf=secrets.token_urlsafe(32))
            session.permanent = True
        return jsonify(ok=True), 201

    @app.post('/api/login')
    def login():
        if not rate_limit('login', 12, 900):
            return fail('Đã thử đăng nhập nhiều lần. Vui lòng thử lại sau 15 phút.', 429)
        data = body()
        username = text_field(data, 'username', minimum=1, maximum=80).casefold()
        password = text_field(data, 'password', minimum=1, maximum=200)
        user = db().execute('SELECT * FROM managers WHERE username=?', (username,)).fetchone()
        if not user or not check_password_hash(user['password_hash'], password) or not user['active']:
            return fail('Tên đăng nhập hoặc mật khẩu chưa đúng.', 401)
        session.clear()
        session.update(manager_id=user['id'], auth_version=user['auth_version'], csrf=secrets.token_urlsafe(32))
        session.permanent = True
        return jsonify(ok=True)

    @app.post('/api/logout')
    def logout():
        session.clear()
        session['csrf'] = secrets.token_urlsafe(32)
        return jsonify(ok=True)

    @app.get('/api/users')
    @superadmin_only
    def users():
        rows = db().execute('SELECT id, username, name, active, role FROM managers ORDER BY id').fetchall()
        return jsonify(users=[public_user(row) for row in rows])

    def account_fields(data):
        username = text_field(data, 'username', minimum=3, maximum=80).casefold()
        name = text_field(data, 'name', maximum=100)
        active = data.get('active', True)
        if not isinstance(active, bool):
            raise ValueError('Trạng thái tài khoản không hợp lệ.')
        role = data.get('role')
        if 'role' in data and role not in ('manager', 'teacher'):
            raise ValueError('Chỉ được chọn quyền Giáo viên hoặc Quản lý. Quyền cao nhất dành riêng cho thanhkthp2.')
        return username, name, active, role

    @app.post('/api/users')
    @superadmin_only
    def create_user():
        data = body()
        username, name, active, role = account_fields(data)
        password = text_field(data, 'password', minimum=10, maximum=200)
        password_hash = generate_password_hash(password)
        with transaction() as connection:
            if connection.execute('SELECT 1 FROM managers WHERE username=? COLLATE NOCASE', (username,)).fetchone():
                return fail('Tên đăng nhập đã được sử dụng.', 409)
            cursor = connection.execute('INSERT INTO managers(username, name, password_hash, active, role) VALUES (?, ?, ?, ?, ?)',
                                        (username, name, password_hash, active, role or 'teacher'))
        return jsonify(ok=True, id=cursor.lastrowid), 201

    @app.patch('/api/users/<int:user_id>')
    @superadmin_only
    def update_user(user_id):
        data = body()
        username, name, active, role = account_fields(data)
        password = data.get('password', '')
        if not isinstance(password, str):
            raise ValueError('Mật khẩu không hợp lệ.')
        password_hash = generate_password_hash(text_field(data, 'password', minimum=10, maximum=200)) if password else None
        with transaction() as connection:
            user = connection.execute('SELECT * FROM managers WHERE id=?', (user_id,)).fetchone()
            if not user:
                return fail('Không tìm thấy tài khoản.', 404)
            if user['username'].casefold() == SUPERADMIN_USERNAME:
                return fail('Tài khoản quản trị cao nhất được bảo vệ; chỉ chỉnh sửa các tài khoản khác.', 403)
            if username == SUPERADMIN_USERNAME:
                return fail('Tên đăng nhập này dành riêng cho quản trị cao nhất.', 403)
            if connection.execute('SELECT 1 FROM managers WHERE username=? COLLATE NOCASE AND id!=?', (username, user_id)).fetchone():
                return fail('Tên đăng nhập đã được sử dụng.', 409)
            role = role or user['role']
            # Role changes also revoke old sessions so previous privileges cannot persist.
            revoke = bool(password_hash or username != user['username'] or active != bool(user['active']) or role != user['role'])
            connection.execute('UPDATE managers SET username=?, name=?, active=?, role=?, password_hash=?, auth_version=auth_version+? WHERE id=?',
                               (username, name, active, role, password_hash or user['password_hash'], int(revoke), user_id))
        return jsonify(ok=True)

    @app.get('/api/schedule')
    def schedule():
        version = latest()
        if not version:
            return jsonify(version=None, schedule=None)
        return jsonify(version=version['id'], filename=version['filename'], created_at=version['created_at'],
                       description=version['description'], schedule=public_schedule(json.loads(version['schedule'])),
                       audit=json.loads(version['audit']))

    @app.post('/api/import')
    @managers_only
    def import_workbook():
        upload = request.files.get('file')
        if not upload or not upload.filename or not upload.filename.lower().endswith('.xlsx'):
            raise ValueError('Vui lòng chọn file .xlsx theo mẫu TKB hiện tại.')
        base_version = request.form.get('version', '')
        raw = upload.read()
        parsed = parse_workbook(raw)
        report = audit(parsed)
        filename = upload.filename.replace('\\', '/').split('/')[-1][:180]
        with transaction() as connection:
            current = latest()
            if str(current['id'] if current else '') != base_version:
                return fail('Lịch đã thay đổi trong lúc nhập file. Vui lòng tải lại và kiểm tra trước khi nhập lại.', 409)
            cursor = connection.execute('INSERT INTO versions(filename, workbook, schedule, audit, created_at, author, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
                                        (filename, raw, encoded(parsed), encoded(report), now(), manager()['name'], 'Nhập từ Excel'))
            connection.execute("UPDATE proposals SET status='stale', review_note='Lịch gốc đã được cập nhật. Cần tạo đề xuất mới.' WHERE status='pending'")
        return jsonify(ok=True, version=cursor.lastrowid, audit=report), 201

    @app.post('/api/preview')
    @authenticated_only
    def preview():
        if not rate_limit('preview', 120, 600):
            return fail('Có nhiều lượt kiểm tra. Vui lòng thử lại sau ít phút.', 429)
        data = body()
        current = required_version(data)
        if current is None:
            return fail('Lịch đã cập nhật. Vui lòng tải lại để đề xuất trên phiên bản mới.', 409)
        _, changes, report = propose(json.loads(current['schedule']), data.get('swaps'))
        return jsonify(changes=changes, audit=report, version=current['id'])

    @app.post('/api/proposals')
    @authenticated_only
    def submit_proposal():
        if not rate_limit('proposal', 30):
            return fail('Đã đạt giới hạn 30 đề xuất/giờ từ đường mạng này. Vui lòng thử lại sau.', 429)
        data = body()
        author = text_field(data, 'author', minimum=2, maximum=100)
        reason = text_field(data, 'reason', minimum=5, maximum=1500)
        with transaction() as connection:
            current = required_version(data)
            if current is None:
                return fail('Lịch đã cập nhật. Vui lòng tải lại để tạo đề xuất mới.', 409)
            _, changes, report = propose(json.loads(current['schedule']), data.get('swaps'))
            cursor = connection.execute('INSERT INTO proposals(base_version, author, reason, swaps, changes, audit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                                        (current['id'], author, reason, encoded(data['swaps']), encoded(changes), encoded(report), now()))
        return jsonify(ok=True, id=cursor.lastrowid, audit=report), 201

    @app.get('/api/proposals')
    @authenticated_only
    def proposals():
        # Names here are self-declared. There is deliberately no claim of verified identity.
        result = []
        for row in db().execute('SELECT id, base_version, author, reason, changes, audit, status, created_at, reviewer, review_note, reviewed_at, result_version FROM proposals ORDER BY id DESC LIMIT 300'):
            item = dict(row)
            item['changes'] = json.loads(item['changes'])
            item['audit'] = json.loads(item['audit'])
            result.append(item)
        return jsonify(proposals=result)

    @app.post('/api/proposals/<int:proposal_id>/review')
    @managers_only
    def review(proposal_id):
        data = body()
        action = data.get('action')
        if action not in ('approve', 'reject'):
            raise ValueError('Thao tác duyệt không hợp lệ.')
        note = text_field(data, 'note', minimum=5 if action == 'reject' else 0, maximum=1500)
        with transaction() as connection:
            proposal = connection.execute('SELECT * FROM proposals WHERE id=?', (proposal_id,)).fetchone()
            if not proposal:
                return fail('Không tìm thấy đề xuất.', 404)
            if proposal['status'] != 'pending':
                return fail('Đề xuất đã được xử lý hoặc đã cũ. Vui lòng tải lại.', 409)
            current = latest()
            if not current or proposal['base_version'] != current['id']:
                return fail('Đề xuất thuộc phiên bản cũ; cần tạo lại trên lịch đang áp dụng.', 409)
            version_id = None
            if action == 'approve':
                base = json.loads(current['schedule'])
                swaps = json.loads(proposal['swaps'])
                _, _, report = propose(base, swaps)
                if report['issues']:
                    return fail('Phương án còn lỗi bắt buộc nên chưa thể duyệt.', 422, audit=report)
                raw, parsed, _, report = apply_proposal(current['workbook'], base, swaps)
                cursor = connection.execute('INSERT INTO versions(filename, workbook, schedule, audit, created_at, author, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
                                            (current['filename'], raw, encoded(parsed), encoded(report), now(), manager()['name'], f'Duyệt đề xuất #{proposal_id}'))
                version_id = cursor.lastrowid
                connection.execute("UPDATE proposals SET status='stale', review_note='Lịch đã thay đổi sau khi duyệt đề xuất khác. Cần tạo lại.' WHERE status='pending' AND id != ?", (proposal_id,))
            connection.execute('UPDATE proposals SET status=?, reviewer=?, review_note=?, reviewed_at=?, result_version=? WHERE id=?',
                               ('approved' if action == 'approve' else 'rejected', manager()['name'], note, now(), version_id, proposal_id))
        return jsonify(ok=True, version=version_id)

    @app.get('/api/versions')
    @authenticated_only
    def versions():
        rows = db().execute('SELECT id, filename, created_at, author, description FROM versions ORDER BY id DESC LIMIT 100').fetchall()
        return jsonify(versions=[dict(row) for row in rows])

    @app.get('/api/export')
    def export():
        version_id = request.args.get('version', type=int)
        version = db().execute('SELECT * FROM versions WHERE id=?', (version_id,)).fetchone() if version_id else latest()
        if not version:
            return fail('Chưa có file Excel để tải.', 404)
        return send_file(BytesIO(version['workbook']), as_attachment=True,
                         download_name=f'TKB_phien_ban_{version["id"]}.xlsx',
                         mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', max_age=0)

    return app


if __name__ == '__main__':
    import argparse
    from waitress import serve
    parser = argparse.ArgumentParser(description='Web cộng tác xếp thời khóa biểu')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8088)
    parser.add_argument('--dev', action='store_true', help='Development server with automatic reload; debugger disabled')
    args = parser.parse_args()
    print(f'TKB serving at http://{args.host}:{args.port}', flush=True)
    if args.dev:
        print('Development mode: automatic reload enabled; debugger disabled.', flush=True)
        create_app().run(host=args.host, port=args.port, debug=False, use_reloader=True, use_debugger=False,
                         extra_files=[str(path) for path in (Path(__file__).parent / 'static').iterdir() if path.is_file()])
    else:
        serve(create_app(), host=args.host, port=args.port, threads=6, max_request_body_size=15 * 1024 * 1024)
