from copy import deepcopy
from collections import defaultdict
from io import BytesIO
from zipfile import ZipFile

import pytest
from openpyxl import load_workbook

from schedule import parse_workbook, audit, propose, apply_proposal, subject_code

SWAPS=[{'source':'Khối 1!D6','target':'Khối 1!D7'}]


def test_all_sheets_and_school_rules(workbook):
    parsed=parse_workbook(workbook)
    assert len(parsed['classes'])==23
    assert len(parsed['lessons'])==23*32
    assert ' Khối  5' in parsed['sheets']
    assert audit(parsed)['issues']==[]
    assert audit(parsed)['warnings']  # Synthetic fixture does not claim real subject quotas.


def test_swap_updates_specialist_and_preserves_package(workbook):
    parsed=parse_workbook(workbook)
    out,actual,changes,report=apply_proposal(workbook,parsed,SWAPS)
    assert not report['issues']
    assert len(changes)==2
    special=actual['specialists'][0]
    assert (special['day'],special['period'],special['class'])==(2,2,'1B1')
    with ZipFile(BytesIO(workbook)) as original, ZipFile(BytesIO(out)) as changed:
        assert original.namelist()==changed.namelist()
        differing=[n for n in original.namelist() if original.read(n)!=changed.read(n)]
        assert set(differing)=={'xl/worksheets/sheet1.xml','xl/worksheets/sheet6.xml'}
        assert any('drawings/' in n for n in original.namelist())
    before=load_workbook(BytesIO(workbook)); after=load_workbook(BytesIO(out))
    assert after['Khối 1']['D6'].value=='Đạo đức'
    assert after['Khối 1']['D7'].value=='Mĩ thuật'
    assert after['Khối 1']['E6'].value is None
    assert after['Khối 1']['E7'].value=='GV chuyên thử nghiệm'
    assert after['Chuyên ban']['D6'].value is None
    assert after['Chuyên ban']['D7'].value=='MT-1B1'
    assert str(before['Khối 1'].merged_cells)==str(after['Khối 1'].merged_cells)
    assert before['Khối 1']['D6']._style==after['Khối 1']['D6']._style
    assert before['Khối 1'].print_area==after['Khối 1'].print_area
    assert after['Khối 1'].column_dimensions['D'].width==23
    assert after['Khối 1'].row_dimensions[6].height==35
    assert after['Thống kê mẫu']['B4'].value=='=SUM(B2:B3)'
    assert after['Thống kê mẫu'].sheet_state=='hidden'


def test_multiple_pairs_preserve_subject_counts(workbook):
    source=parse_workbook(workbook)
    desired,changes,report=propose(source,[*SWAPS,{'source':'Khối 1!D7','target':'Khối 1!D8'}])
    assert not report['issues']
    assert desired['specialists'][0]['period']==3
    assert source['specialists'][0]['period']==1


def test_invalid_and_noop_swaps_are_rejected(workbook):
    parsed=parse_workbook(workbook)
    for swaps in ([],[{'source':'Khối 1!D6','target':'Khối 1!F6'}],[{'source':'absent','target':'Khối 1!D6'}],SWAPS*2):
        with pytest.raises(ValueError):
            propose(parsed,swaps)


def test_specialist_overlap_blocks_approval(workbook):
    parsed=parse_workbook(workbook)
    parsed['specialists'].append({'class':'1B2','day':2,'period':2,'teacher':'GV chuyên thử nghiệm','code':'ethics','raw_code':'ĐĐ','entry':'ĐĐ-1B2','location':'Phân hiệu','cell':'D7'})
    assert audit(parsed)['issues']==[]
    _,_,report=propose(parsed,SWAPS)
    assert 'teacher_overlap' in report['counts']
    with pytest.raises(ValueError):
        apply_proposal(workbook,parsed,SWAPS)


def test_forbidden_travel_detected(workbook):
    parsed=parse_workbook(workbook)
    parsed['specialists'].append({'class':'1B4','day':2,'period':2,'teacher':'GV chuyên thử nghiệm','code':'ethics','raw_code':'ĐĐ','entry':'ĐĐ-1B4','location':'Điểm trường chính','cell':'D7'})
    assert 'forbidden_move' in audit(parsed)['counts']


@pytest.mark.parametrize('text',['T.Việt-BS','Tiếng Việt bổ sung','TVbs','T. Việt bs'])
def test_supplementary_aliases(text):
    assert subject_code(text)=='vietbs'


def test_supplementary_and_grade_constraints(workbook):
    parsed=parse_workbook(workbook)
    next(x for x in parsed['lessons'] if x['id']=='Khối 1!D7').update(subject='Toán bs',code='mathbs')
    assert 'supplementary_time' in audit(parsed)['counts']
    next(x for x in parsed['lessons'] if x['id']=='Khối 2!D6')['code']='ethics'
    assert 'grade2_core' in audit(parsed)['counts']
    next(x for x in parsed['lessons'] if x['class']=='3B1' and x['day']==4 and x['period']==1)['code']='math'
    assert 'wednesday_viet' in audit(parsed)['counts']


def test_rejects_corrupt_excel_and_missing_sheets(workbook):
    with pytest.raises(ValueError): parse_workbook(b'not an Excel file')
    book=load_workbook(BytesIO(workbook)); del book['Chuyên ban']; stream=BytesIO();book.save(stream)
    with pytest.raises(ValueError,match='đủ 5 sheet'): parse_workbook(stream.getvalue())


def test_preserves_baseline_allocations(workbook):
    parsed=parse_workbook(workbook)
    changed=deepcopy(parsed)
    changed['lessons'][0]['code']='math'
    assert 'lesson_count' in audit(changed,parsed)['counts']
    changed=deepcopy(parsed)
    changed['specialists'][0]['teacher']='Giáo viên khác'
    assert 'assignment_changed' in audit(changed,parsed)['counts']


def test_merged_days_and_local_afternoon_periods(workbook):
    book=load_workbook(BytesIO(workbook))
    for ws in list(book)[:6]:
        groups=defaultdict(list)
        for row in range(6,38):
            groups[ws.cell(row,1).value].append(row)
            if ws.cell(row,3).value>4:
                ws.cell(row,3).value-=4
        for rows in groups.values():
            ws.merge_cells(start_row=rows[0],start_column=1,end_row=rows[-1],end_column=1)
            ws.merge_cells(start_row=rows[0],start_column=2,end_row=rows[0]+3,end_column=2)
            if len(rows)>4:
                ws.merge_cells(start_row=rows[4],start_column=2,end_row=rows[-1],end_column=2)
    stream=BytesIO();book.save(stream)
    parsed=parse_workbook(stream.getvalue())
    assert not audit(parsed)['issues']
    assert any(x['day']==6 and x['period']==7 for x in parsed['lessons'])


def test_can_patch_absent_blank_specialist_cell(workbook):
    from lxml import etree
    from schedule import MAIN
    out=BytesIO()
    with ZipFile(BytesIO(workbook)) as source, ZipFile(out,'w') as target:
        for entry in source.infolist():
            raw=source.read(entry.filename)
            if entry.filename=='xl/worksheets/sheet6.xml':
                root=etree.fromstring(raw)
                cell=root.find(f'.//{{{MAIN}}}c[@r="D7"]')
                if cell is not None:
                    cell.getparent().remove(cell)
                raw=etree.tostring(root)
            target.writestr(entry,raw)
    source=out.getvalue()
    patched,parsed,_,report=apply_proposal(source,parse_workbook(source),SWAPS)
    assert not report['issues']
    assert parsed['specialists'][0]['period']==2


def test_adjacent_supplementary_is_a_hard_failure(workbook):
    parsed=parse_workbook(workbook)
    for lesson in parsed['lessons']:
        if lesson['class']=='1B1' and lesson['day']==3 and lesson['period'] in (5,6):
            lesson.update(subject='T. Việt bs',code='vietbs')
    assert 'supplementary_adjacent' in audit(parsed)['counts']


@pytest.mark.parametrize('swaps',[[{'source':[],'target':'Khối 1!D6'}],[{'source':None,'target':None}]])
def test_malformed_slot_ids_have_clear_errors(workbook,swaps):
    with pytest.raises(ValueError,match='Mã tiết'):
        propose(parse_workbook(workbook),swaps)
