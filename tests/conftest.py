from io import BytesIO
from pathlib import Path
import sys

import pytest
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import PatternFill, Font, Border, Side

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from schedule import CLASSES


def make_workbook():
    """Synthetic fixture only. Never installed as the school's current timetable."""
    book = Workbook()
    book.remove(book.active)
    days = {2:'Hai',3:'Ba',4:'Tư',5:'Năm',6:'Sáu'}
    times = {}
    row = 6
    for day in range(2,7):
        for period in range(1,8):
            if day == 4 and period > 4:
                continue
            times[day,period] = row
            row += 1
    for grade in range(1,6):
        ws = book.create_sheet(' Khối  5' if grade == 5 else f'Khối {grade}')
        ws.merge_cells('A1:L2')
        ws['A1'] = 'DỮ LIỆU GIẢ LẬP CHỈ DÙNG KIỂM THỬ'
        ws.print_options.horizontalCentered = True
        ws.print_area = f'A1:L{row-1}'
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.orientation = 'landscape'
        ws.column_dimensions['D'].width = 23
        ws.row_dimensions[6].height = 35
        classes = [c for c in CLASSES if c.startswith(str(grade))]
        for i, cls in enumerate(classes):
            col = 4 + i*2
            ws.cell(5,col,f'Giáo viên khối {grade} số {i+1}–{cls}')
            ws.cell(5,col+1,'GV CB')
            for (day,period), r in times.items():
                ws.cell(r,1,days[day])
                ws.cell(r,2,'Sáng' if period<=4 else 'Chiều')
                ws.cell(r,3,period)
                subject = 'Đạo đức'
                if grade==2:
                    subject = 'Tiếng Việt' if period in (1,2) else 'Toán' if period==3 else 'Đạo đức'
                elif grade>=3 and day==4 and period in (1,2):
                    subject = 'Tiếng Việt'
                cell=ws.cell(r,col,subject)
                cell.fill=PatternFill('solid',fgColor='EAF0DE')
                cell.font=Font(name='Times New Roman',size=11)
                cell.border=Border(bottom=Side(style='thin',color='AAAAAA'))
                ws.cell(r,col+1,'')
    specialist=book.create_sheet('Chuyên ban')
    specialist.cell(5,4,'GV chuyên thử nghiệm')
    for (day,period),r in times.items():
        specialist.cell(r,1,days[day])
        specialist.cell(r,2,'Sáng' if period<=4 else 'Chiều')
        specialist.cell(r,3,period)
        specialist.cell(r,4,'')
    book['Khối 1']['D6']='Mĩ thuật'
    book['Khối 1']['E6']='GV chuyên thử nghiệm'
    book['Khối 1']['D17']='Toán'  # A distinct lesson across days/sessions for UI drag checks.
    specialist['D6']='MT-1B1'
    report=book.create_sheet('Thống kê mẫu')
    report.append(['Chỉ số','Giá trị'])
    report.append(['Một',1])
    report.append(['Hai',2])
    report['B4']='=SUM(B2:B3)'
    chart=BarChart()
    chart.add_data(Reference(report,min_col=2,min_row=1,max_row=3),titles_from_data=True)
    report.add_chart(chart,'D2')
    report.sheet_state='hidden'
    out=BytesIO()
    book.save(out)
    return out.getvalue()


@pytest.fixture
def workbook():
    return make_workbook()


@pytest.fixture
def app(tmp_path):
    return create_app({'TESTING':True,'DATA_DIR':tmp_path,'DATABASE':tmp_path/'test.sqlite3','SECRET_KEY':'only-a-test-secret'})


def token(client):
    return {'X-CSRF-Token':client.get('/api/session').json['csrf']}


@pytest.fixture
def admin(app):
    client=app.test_client()
    result=client.post('/api/setup',json={'username':'thanhkthp2','password':'test-password-123','name':'Quản lý thử','school':'Không gian kiểm thử'},headers=token(client))
    assert result.status_code==201
    return client


@pytest.fixture
def imported(admin,workbook):
    result=admin.post('/api/import',data={'file':(BytesIO(workbook),'kiem_thu.xlsx'),'version':''},headers=token(admin))
    assert result.status_code==201, result.json
    return admin
