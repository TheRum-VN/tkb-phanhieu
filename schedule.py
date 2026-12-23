"""Read the school's six-sheet layout; patch values without re-saving its artwork."""
from collections import Counter, defaultdict
from copy import deepcopy
from io import BytesIO
import posixpath
import re
import unicodedata
from zipfile import ZipFile, BadZipFile

from lxml import etree
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter, column_index_from_string

MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
NS = {'m': MAIN}
CLASSES = {f'{g}B{i}': ('Phân hiệu' if i <= (3 if g <= 3 else 2) else 'Điểm trường chính')
           for g in range(1, 6) for i in range(1, 6 if g <= 3 else 5)}
QUOTA = {1: (12, 3, 3, 2), 2: (10, 3, 5, 2), 3: (7, 2, 5, 2),
         4: (7, 1, 5, 1), 5: (7, 1, 5, 1)}
ALIASES = {
    'ta': 'english', 'tieng anh': 'english', 'cn': 'tech', 'cong nghe': 'tech',
    'gd tc': 'pe', 'gdtc': 'pe', 'giao duc the chat': 'pe',
    'mt': 'art', 'mi thuat': 'art', 'my thuat': 'art', 'an': 'music', 'am nhac': 'music',
    'tin': 'computing', 'tin hoc': 'computing', 'tv': 'viet', 't viet': 'viet',
    'tieng viet': 'viet', 'toan': 'math', 'tvbs': 'vietbs', 't viet bs': 'vietbs',
    'tieng viet bs': 'vietbs', 't viet bo sung': 'vietbs', 'tieng viet bo sung': 'vietbs',
    'toanbs': 'mathbs', 'toan bs': 'mathbs', 'toan bo sung': 'mathbs',
    'tnxh': 'nature', 'tu nhien va xa hoi': 'nature', 'dd': 'ethics', 'dao duc': 'ethics',
    'ls dl': 'history', 'lich su dia li': 'history', 'lich su va dia li': 'history',
    'lich su dia ly': 'history', 'khoa hoc': 'science', 'hdtn': 'experiential',
    'hoat dong trai nghiem': 'experiential',
}


def norm(value):
    text = unicodedata.normalize('NFD', str(value or '').replace('đ', 'd').replace('Đ', 'D'))
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in text if not unicodedata.combining(c)).lower()).strip()


def teacherkey(value):
    return ' '.join(unicodedata.normalize('NFC', str(value or '')).casefold().split())


def subject_code(value):
    text = norm(value)
    return ALIASES.get(text, text)


def class_code(value):
    match = re.search(r'([1-5]\s*[Bb]\s*[1-5])(?!\d)', str(value or ''))
    return re.sub(r'\s+', '', match[1]).upper() if match else None


def safe_package(raw):
    try:
        with ZipFile(BytesIO(raw)) as book:
            entries = book.infolist()
            if len(entries) > 2500 or sum(e.file_size for e in entries) > 80 * 1024 * 1024:
                raise ValueError('File Excel vượt giới hạn 80 MB sau giải nén hoặc có quá nhiều thành phần.')
            names = [e.filename for e in entries]
            if len(names) != len(set(names)):
                raise ValueError('File Excel có thành phần bị trùng tên.')
            if not {'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml'} <= set(names):
                raise ValueError('Đây không phải file .xlsx hợp lệ.')
            if any('vbaproject' in n.lower() for n in names):
                raise ValueError('Vui lòng dùng file .xlsx không chứa macro.')
            if book.testzip():
                raise ValueError('File Excel bị hỏng.')
    except (BadZipFile, RuntimeError) as exc:
        raise ValueError('Không đọc được file Excel. Vui lòng chọn file .xlsx không đặt mật khẩu.') from exc


def time_rows(ws):
    day, session = None, None
    seen = set()
    days = {'hai': 2, 'ba': 3, 'tu': 4, 'nam': 5, 'sau': 6,
            'thu hai': 2, 'thu ba': 3, 'thu tu': 4, 'thu nam': 5, 'thu sau': 6,
            **{f'thu {i}': i for i in range(2, 7)}}
    for row in range(6, ws.max_row + 1):
        value = norm(ws.cell(row, 1).value)
        if value in days:
            day, session = days[value], None
        value = norm(ws.cell(row, 2).value)
        if value in ('sang', 'chieu'):
            session = value
        p = ws.cell(row, 3).value
        if isinstance(p, str) and p.strip().isdigit():
            p = int(p.strip())
        if day and isinstance(p, (int, float)) and p == int(p) and 1 <= p <= 7:
            p = int(p)
            if session == 'chieu' and p <= 3:
                p += 4
            if session == 'sang' and p > 4:
                raise ValueError(f'{ws.title}: tiết sáng không hợp lệ tại hàng {row}.')
            if (day, p) in seen:
                raise ValueError(f'{ws.title}: lặp thứ {day}, tiết {p}; cần kiểm tra cấu trúc mẫu.')
            seen.add((day, p))
            yield row, day, p


def parse_workbook(raw):
    safe_package(raw)
    try:
        book = load_workbook(BytesIO(raw), data_only=False, keep_links=False)
    except Exception as exc:
        raise ValueError('Không mở được bảng tính. Vui lòng kiểm tra file .xlsx.') from exc
    try:
        grade_sheets = {}
        specialist = None
        for ws in book:
            match = re.fullmatch(r'khoi\s*([1-5])', norm(ws.title))
            if match:
                grade = int(match[1])
                if grade in grade_sheets:
                    raise ValueError(f'Trùng sheet Khối {grade}.')
                grade_sheets[grade] = ws
            if norm(ws.title) == 'chuyen ban':
                if specialist is not None:
                    raise ValueError('Trùng sheet Chuyên ban.')
                specialist = ws
        if set(grade_sheets) != set(range(1, 6)) or specialist is None:
            raise ValueError('Cần đủ 5 sheet Khối 1–5 và sheet Chuyên ban (chấp nhận khoảng trắng trong tên).')
        selected = [*grade_sheets.values(), specialist]
        if any(ws.max_row > 300 or ws.max_column > 120 for ws in selected):
            raise ValueError('Bố cục vượt phạm vi mẫu đang hỗ trợ: tối đa 300 hàng, 120 cột mỗi sheet TKB.')
        lessons, classes, structural = [], {}, []
        for grade, ws in sorted(grade_sheets.items()):
            headers = {}
            for col in range(4, ws.max_column + 1, 2):
                header = str(ws.cell(5, col).value or '')
                cls = class_code(header)
                if not cls:
                    continue
                if cls in classes or int(cls[0]) != grade or cls not in CLASSES:
                    raise ValueError(f'Lớp {cls} trùng, sai khối hoặc ngoài danh sách lớp tại {ws.title}.')
                name = re.sub(r'[1-5]\s*[Bb]\s*[1-5]', '', header).replace('\n', ' ').strip(' -–—,:\n')
                name = re.sub(r'(?i)GV\s*chủ\s*nhiệm\s*[:\-–—]?', '', name).strip(' -–—,:')
                if not name:
                    raise ValueError(f'Chưa đọc được tên GVCN của {cls} trong tiêu đề hàng 5.')
                classes[cls] = {'name': cls, 'grade': grade, 'gvc': name, 'location': CLASSES[cls]}
                headers[col] = cls
            if not headers:
                raise ValueError(f'{ws.title}: không thấy mã lớp tại D5, F5, H5… theo mẫu hiện hành.')
            for row, day, period in time_rows(ws):
                for col, cls in headers.items():
                    cell, teacher = ws.cell(row, col), ws.cell(row, col + 1)
                    if cell.data_type == 'f' or teacher.data_type == 'f':
                        raise ValueError(f'{ws.title}!{cell.coordinate}: ô lịch có công thức; cần dùng giá trị môn/GV trực tiếp.')
                    subject = str(cell.value or '').strip()
                    if not subject:
                        continue
                    if 'sinh hoat chuyen mon' in norm(subject):
                        continue
                    lessons.append({
                        'id': f'{ws.title}!{cell.coordinate}', 'class': cls, 'grade': grade,
                        'day': day, 'period': period, 'subject': subject, 'code': subject_code(subject),
                        'teacher_cell': str(teacher.value or '').strip(), 'teacher_addr': teacher.coordinate,
                        'subject_cell': cell.coordinate, 'sheet': ws.title, 'gvc': classes[cls]['gvc'],
                        'location': CLASSES[cls],
                    })
        columns = {}
        for col in range(4, specialist.max_column + 1):
            teacher = str(specialist.cell(5, col).value or '').strip()
            if teacher and norm(teacher) != 'gv cb':
                if teacherkey(teacher) in {teacherkey(t) for t in columns}:
                    raise ValueError(f'Tên GV chuyên bị trùng: {teacher}.')
                columns[teacher] = col
        rows, specials = {}, []
        for row, day, period in time_rows(specialist):
            rows[f'{day}:{period}'] = row
            for teacher, col in columns.items():
                cell = specialist.cell(row, col)
                if cell.data_type == 'f':
                    raise ValueError(f'Chuyên ban!{cell.coordinate}: ô lịch có công thức.')
                value = str(cell.value or '').strip()
                if not value:
                    continue
                cls = class_code(value)
                if not cls:
                    structural.append({'rule': 'unknown_specialist', 'message': f'Chuyên ban!{cell.coordinate}: chưa hiểu “{value}”.'})
                    continue
                match = re.search(r'[1-5]\s*[Bb]\s*[1-5]', value)
                code = value[:match.start()].rstrip(' -–—:')
                specials.append({'class': cls, 'day': day, 'period': period, 'teacher': teacher,
                                 'code': subject_code(code), 'raw_code': code, 'entry': value,
                                 'location': CLASSES.get(cls, ''), 'cell': cell.coordinate})
        if not lessons:
            raise ValueError('File chưa có tiết học để hiển thị.')
        return {'lessons': lessons, 'classes': classes, 'specialists': specials,
                'specialist_columns': columns, 'specialist_rows': rows,
                'specialist_sheet': specialist.title, 'sheets': book.sheetnames,
                'structural': structural}
    finally:
        book.close()


def audit(schedule, baseline=None):
    issues = list(schedule.get('structural', []))
    warnings = []

    def flag(rule, message):
        issues.append({'rule': rule, 'message': message})

    lessons, specials = schedule['lessons'], schedule['specialists']
    by_class, by_slot, spec_slot, teacher_slot = defaultdict(list), defaultdict(list), defaultdict(list), defaultdict(list)
    for lesson in lessons:
        by_class[lesson['class']].append(lesson)
        by_slot[lesson['class'], lesson['day'], lesson['period']].append(lesson)
    for special in specials:
        slot = (special['class'], special['day'], special['period'])
        spec_slot[slot].append(special)
        teacher_slot[teacherkey(special['teacher']), special['day'], special['period']].append(special['class'])
        matching = by_slot[slot]
        if not matching or matching[0]['code'] != special['code']:
            flag('subject_mismatch', f"{special['teacher']} · {special['class']} · thứ {special['day']}, tiết {special['period']}: môn ở Chuyên ban không khớp sheet lớp.")
        elif matching[0]['teacher_cell'] and teacherkey(matching[0]['teacher_cell']) != teacherkey(special['teacher']):
            flag('teacher_mismatch', f"{special['class']} · thứ {special['day']}, tiết {special['period']}: tên GV giữa hai sheet không khớp.")
    for slot, values in by_slot.items():
        if len(values) > 1:
            flag('class_overlap', f'{slot[0]} · thứ {slot[1]}, tiết {slot[2]}: nhiều môn cùng giờ.')
    for slot, values in spec_slot.items():
        if len(values) > 1:
            flag('specialist_overlap', f'{slot[0]} · thứ {slot[1]}, tiết {slot[2]}: nhiều GV chuyên cùng lớp.')
    for lesson in lessons:
        slot = lesson['class'], lesson['day'], lesson['period']
        if lesson['teacher_cell'] and not spec_slot[slot]:
            flag('missing_specialist', f"{lesson['class']} · thứ {lesson['day']}, tiết {lesson['period']}: có GV CB nhưng thiếu trên Chuyên ban.")
        if not spec_slot[slot]:
            teacher_slot[teacherkey(lesson['teacher_cell'] or lesson['gvc']), lesson['day'], lesson['period']].append(lesson['class'])
    for (teacher, day, period), values in teacher_slot.items():
        if len(values) > 1:
            flag('teacher_overlap', f'{teacher} · thứ {day}, tiết {period}: trùng lịch tại {", ".join(values)}.')
    travel = defaultdict(list)
    for special in specials:
        travel[teacherkey(special['teacher']), special['day']].append(special)
    for (teacher, day), values in travel.items():
        for a, b in ((1, 2), (3, 4), (5, 6), (6, 7)):
            left = [s for s in values if s['period'] == a]
            right = [s for s in values if s['period'] == b]
            if any(x['location'] != y['location'] for x in left for y in right):
                flag('forbidden_move', f'{teacher} · thứ {day}: đổi điểm trường giữa tiết {a} và {b}.')
    for cls, values in by_class.items():
        slots = {(x['day'], x['period']): x for x in values}
        for lesson in values:
            if lesson['code'] not in ('vietbs', 'mathbs'):
                continue
            if lesson['day'] == 2 or lesson['period'] <= 4:
                flag('supplementary_time', f"{cls} · thứ {lesson['day']}, tiết {lesson['period']}: tiết bổ sung chỉ được học chiều thứ Ba–Sáu.")
            following = slots.get((lesson['day'], lesson['period'] + 1))
            if following and following['code'] in ('vietbs', 'mathbs'):
                flag('supplementary_adjacent', f"{cls} · thứ {lesson['day']}: hai tiết bổ sung liền nhau ({lesson['period']}–{following['period']}).")
        grade = int(cls[0])
        if grade == 2:
            for day in range(2, 7):
                count = Counter(x['code'] for x in values if x['day'] == day)
                if count['viet'] != 2 or count['math'] != 1:
                    flag('grade2_core', f'{cls} · thứ {day}: cần 2 tiết Tiếng Việt chính và 1 tiết Toán chính.')
        if grade >= 3:
            periods = {x['period'] for x in values if x['day'] == 4 and x['period'] <= 4 and x['code'] == 'viet'}
            if not any(p in periods and p + 1 in periods for p in (1, 2, 3)):
                flag('wednesday_viet', f'{cls}: sáng thứ Tư cần 2 tiết Tiếng Việt chính liên tiếp.')
        count = Counter(x['code'] for x in values)
        for code, expected in zip(('viet', 'vietbs', 'math', 'mathbs'), QUOTA[grade]):
            if count[code] != expected:
                warnings.append({'rule': 'reference_quota', 'message': f'{cls} · {code}: {count[code]} tiết; định mức tham chiếu {expected}. Cần đối chiếu phân phối được duyệt.'})
    missing = set(CLASSES) - set(schedule['classes'])
    if missing:
        warnings.append({'rule': 'missing_classes', 'message': 'Chưa thấy các lớp theo danh sách tham chiếu: ' + ', '.join(sorted(missing))})
    if baseline:
        def totals(s):
            return Counter((x['class'], x['code']) for x in s['lessons'])
        def assignments(s):
            return Counter((x['class'], x['code'], teacherkey(x['teacher'])) for x in s['specialists'])
        if totals(schedule) != totals(baseline):
            flag('lesson_count', 'Phương án thay đổi số tiết/môn/lớp so với bản đang áp dụng.')
        if assignments(schedule) != assignments(baseline):
            flag('assignment_changed', 'Phương án thay đổi phân công giáo viên chuyên so với bản đang áp dụng.')
    return {'issues': issues, 'warnings': warnings, 'passed': not issues,
            'counts': dict(Counter(i['rule'] for i in issues)),
            'scope': 'Kiểm tra trùng giờ, đồng bộ 6 sheet, tiết bổ sung, di chuyển, chính khóa khối 2 và sáng thứ Tư khối 3–5. Định mức tham chiếu và chất lượng sư phạm cần quản lý đối chiếu.'}


def public_schedule(schedule):
    result = deepcopy(schedule)
    spec = {(s['class'], s['day'], s['period']): s for s in schedule['specialists']}
    for lesson in result['lessons']:
        special = spec.get((lesson['class'], lesson['day'], lesson['period']))
        lesson['teacher'] = special['teacher'] if special else (lesson['teacher_cell'] or lesson['gvc'])
        lesson['specialist'] = bool(special)
    return result


def propose(schedule, swaps):
    if not isinstance(swaps, list) or not 1 <= len(swaps) <= 20:
        raise ValueError('Một đề xuất cần từ 1 đến 20 cặp đổi tiết.')
    result = deepcopy(schedule)
    lookup = {x['id']: x for x in result['lessons']}
    payload = ('subject', 'code', 'teacher_cell')
    for swap in swaps:
        if not isinstance(swap, dict):
            raise ValueError('Cặp đổi tiết không hợp lệ.')
        if not isinstance(swap.get('source'), str) or not isinstance(swap.get('target'), str):
            raise ValueError('Mã tiết trong cặp đổi không hợp lệ.')
        a, b = lookup.get(swap.get('source')), lookup.get(swap.get('target'))
        if a is None or b is None or a['id'] == b['id'] or a['class'] != b['class']:
            raise ValueError('Chọn hai tiết đang có học, khác vị trí và cùng một lớp.')
        old_a, old_b = (a['day'], a['period']), (b['day'], b['period'])
        for special in result['specialists']:
            if special['class'] != a['class']:
                continue
            slot = special['day'], special['period']
            destination = old_b if slot == old_a else old_a if slot == old_b else None
            if destination:
                if f'{destination[0]}:{destination[1]}' not in result['specialist_rows']:
                    raise ValueError('Sheet Chuyên ban không có khung giờ đích tương ứng.')
                special['day'], special['period'] = destination
        for key in payload:
            a[key], b[key] = b[key], a[key]
    changes = []
    original = {x['id']: x for x in public_schedule(schedule)['lessons']}
    for lesson in public_schedule(result)['lessons']:
        before = original[lesson['id']]
        if any(before[k] != lesson[k] for k in ('subject', 'teacher', 'teacher_cell')):
            changes.append({'id': lesson['id'], 'class': lesson['class'], 'day': lesson['day'],
                            'period': lesson['period'], 'before': before['subject'], 'after': lesson['subject'],
                            'teacher_before': before['teacher'], 'teacher_after': lesson['teacher']})
    if not changes:
        raise ValueError('Các cặp đổi này không tạo thay đổi. Vui lòng chọn lại.')
    return result, changes, audit(result, schedule)


def patch_cells(raw, edits):
    """Only modified worksheet XML is serialized. Every other ZIP part stays identical."""
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    with ZipFile(BytesIO(raw)) as source:
        workbook = etree.fromstring(source.read('xl/workbook.xml'), parser)
        relationships = etree.fromstring(source.read('xl/_rels/workbook.xml.rels'), parser)
        targets = {r.get('Id'): r.get('Target') for r in relationships if r.get('Type', '').endswith('/worksheet')}
        sheets = {}
        for sheet in workbook.find(f'{{{MAIN}}}sheets'):
            target = targets.get(sheet.get(f'{{{REL}}}id'))
            if target:
                sheets[sheet.get('name')] = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join('xl', target))
        grouped = defaultdict(dict)
        for sheet, address, value in edits:
            grouped[sheets[sheet]][address] = value
        replacements = {}
        for path, changes in grouped.items():
            root = etree.fromstring(source.read(path), parser)
            sheet_data = root.find(f'{{{MAIN}}}sheetData')
            for address, value in changes.items():
                row_number = re.search(r'\d+', address)[0]
                row = sheet_data.find(f'{{{MAIN}}}row[@r="{row_number}"]')
                if row is None:
                    raise ValueError(f'Không có hàng đích {row_number}; không tự tạo giờ học mới.')
                cell = row.find(f'{{{MAIN}}}c[@r="{address}"]')
                if cell is None:
                    cell = etree.Element(f'{{{MAIN}}}c', r=address)
                    index = column_index_from_string(re.match(r'[A-Z]+', address)[0])
                    insert_at = len(row)
                    for i, existing in enumerate(row):
                        ref = existing.get('r', '')
                        if ref and column_index_from_string(re.match(r'[A-Z]+', ref)[0]) > index:
                            insert_at = i
                            break
                    row.insert(insert_at, cell)
                if cell.find(f'{{{MAIN}}}f') is not None:
                    raise ValueError(f'Không được thay công thức tại {address}.')
                for child in list(cell):
                    if child.tag in (f'{{{MAIN}}}v', f'{{{MAIN}}}is'):
                        cell.remove(child)
                cell.attrib.pop('t', None)
                if value:
                    cell.set('t', 'inlineStr')
                    text = etree.SubElement(etree.SubElement(cell, f'{{{MAIN}}}is'), f'{{{MAIN}}}t')
                    text.text = str(value)
                    if str(value) != str(value).strip():
                        text.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
            replacements[path] = etree.tostring(root, encoding='UTF-8', xml_declaration=False)
        out = BytesIO()
        with ZipFile(out, 'w') as target:
            target.comment = source.comment
            for entry in source.infolist():
                target.writestr(entry, replacements.get(entry.filename, source.read(entry.filename)))
        return out.getvalue()


def apply_proposal(raw, schedule, swaps):
    desired, changes, report = propose(schedule, swaps)
    if report['issues']:
        raise ValueError('Phương án còn vi phạm điều kiện bắt buộc; chưa thể duyệt.')
    edits = []
    old = {x['id']: x for x in schedule['lessons']}
    for lesson in desired['lessons']:
        for key, address in (('subject', 'subject_cell'), ('teacher_cell', 'teacher_addr')):
            if lesson[key] != old[lesson['id']][key]:
                edits.append((lesson['sheet'], lesson[address], lesson[key]))
    def specialist_cells(s):
        return {(x['teacher'], x['day'], x['period']): x['entry'] for x in s['specialists']}
    before, after = specialist_cells(schedule), specialist_cells(desired)
    for teacher, day, period in before.keys() | after.keys():
        slot = teacher, day, period
        if before.get(slot, '') != after.get(slot, ''):
            row = desired['specialist_rows'][f'{day}:{period}']
            col = desired['specialist_columns'][teacher]
            edits.append((desired['specialist_sheet'], f'{get_column_letter(col)}{row}', after.get(slot, '')))
    patched = patch_cells(raw, edits)
    actual = parse_workbook(patched)
    final_report = audit(actual, schedule)
    def signature(s):
        return sorted((x['id'], x['subject'], x['teacher_cell']) for x in s['lessons'])
    def spec_signature(s):
        return sorted((x['teacher'], x['class'], x['day'], x['period'], x['code']) for x in s['specialists'])
    if final_report['issues'] or signature(actual) != signature(desired) or spec_signature(actual) != spec_signature(desired):
        raise ValueError('Kiểm tra Excel sau cập nhật không đạt. Lịch chính thức chưa được thay đổi.')
    return patched, actual, changes, final_report
