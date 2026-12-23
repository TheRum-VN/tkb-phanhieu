# Kết quả kiểm thử giao diện tối giản và lịch nháp

## Quyền Giáo viên và chọn quyền tài khoản · 23/12/2026

- Thêm vai trò lưu trong SQLite: Giáo viên (`teacher`) và Quản lý (`manager`); `thanhkthp2` luôn có quyền cao nhất. Dữ liệu cũ giữ quyền Quản lý; tài khoản mới mặc định Giáo viên.
- Giáo viên xem/lọc/tải lịch, tạo bản nháp, kiểm tra phương án và gửi đề xuất. Ẩn nhập Excel và các nút duyệt/từ chối, chặn cả API tương ứng bằng HTTP 403. Quản lý giữ quyền nhập và xử lý đề xuất; quản lý tài khoản vẫn chỉ dành cho `thanhkthp2`.
- Biểu mẫu tạo/sửa có trường Quyền tài khoản, hiển thị quyền đang lưu và giải thích quyền. Đổi quyền vô hiệu hóa phiên cũ; API sửa không gửi quyền sẽ giữ quyền hiện tại. Chặn quyền không hợp lệ và việc tự nâng quyền.
- Python: **37 passed**. Kiểm thử mới bao phủ giáo viên gửi đề xuất, chặn nhập/duyệt/từ chối, quản lý nhập/duyệt, chuyển quyền hai chiều và nâng cấp dữ liệu cũ. Kiểm tra cú pháp JavaScript đạt.
- Playwright/Edge: `tests/permissions_ui.cjs` đạt với chọn quyền lúc tạo và sửa, lưu quyền trên điện thoại, giáo viên gửi và xem chi tiết đề xuất, chặn nút/API nhập và duyệt, chuyển quyền rồi đăng nhập lại để quản lý xử lý đề xuất. `tests/ui_acceptance.cjs` cũng đạt toàn bộ các luồng bảng, bản nháp và cập nhật phiên bản. Chỉ ghi vào dữ liệu thử cổng 8090.

## Phân quyền và quản lý tài khoản · 23/12/2026

- Khách chỉ xem/lọc/tải lịch chính thức, không thấy side-menu hoặc điều khiển bản nháp. Nút đăng nhập nằm ở đầu trang. Các API đề xuất, kiểm tra phương án, lịch sử, nhập và duyệt yêu cầu đăng nhập; API tài khoản chỉ cho `thanhkthp2`.
- Quyền quản trị cao nhất gắn riêng với tên đăng nhập `thanhkthp2`, có thể tạo/sửa/đặt lại mật khẩu và khóa/mở khóa các tài khoản quản lý khác. Không cho đổi tên hoặc khóa tài khoản cao nhất; không cho gán quyền cao nhất cho tài khoản khác. Mật khẩu tiếp tục lưu bằng scrypt, có CSRF và giới hạn đăng nhập.
- Tự nâng cấp SQLite cũ bằng cột trạng thái và phiên bản xác thực; giữ nguyên mật khẩu. Đổi tên đăng nhập, đặt lại mật khẩu hoặc khóa/mở khóa vô hiệu hóa các phiên cũ, kể cả sau khi mở khóa lại. Phiên bản xác thực được kiểm tra trên mỗi API yêu cầu đăng nhập.
- Python: **33 passed**, gồm kiểm thử nâng cấp dữ liệu cũ, quyền tài khoản, CSRF, bảo vệ quản trị cao nhất và vô hiệu hóa phiên. JavaScript: kiểm tra cú pháp `app.js`, `editor.js` và script kiểm thử đạt.
- Playwright/Edge: `tests/ui_acceptance.cjs` đạt với dữ liệu giả lập riêng, bao phủ toàn bộ bảng/kéo thả/bản nháp/duyệt và đăng nhập trước các thao tác. `tests/permissions_ui.cjs` đạt với khách trên máy tính/điện thoại, chặn điều hướng trực tiếp, tạo và sửa tài khoản, quyền quản lý thường, đăng xuất và khóa phiên đang mở. Ảnh ở `tests/artifacts/permissions-*.png`.
- Các thao tác ghi để kiểm thử chỉ dùng `tests/artifacts/ui-rbac-data` trên cổng 8090. Tài khoản trường `thanhkthp2` giữ mật khẩu hiện tại, không tạo tài khoản kiểm thử trong dữ liệu trường.

## Điều khiển trên điện thoại · 23/12/2026

- Với màn hình rộng tối đa 760 px: sáu tab sheet hiện theo lưới ba cột, bộ lọc có nhãn riêng và ô chọn phủ hết hàng, cao 52 px. Nút chính và bộ lọc trạng thái cao tối thiểu 48 px; nhóm nút cách nhau 8 px. Nút gửi đề xuất chiếm một hàng riêng. Tăng kích thước chữ và vùng bấm trong thanh bên, biểu mẫu, lịch sử và footer; bổ sung safe-area cho các mép trên/dưới.
- Bảng toàn khối/chuyên ban dùng hàng 48 px trên điện thoại; bảng một lớp giữ hàng 60 px. Máy tính giữ bố cục gọn. Bộ lọc đề xuất có `aria-pressed` phản ánh lựa chọn.
- Playwright/Edge với cảm ứng mô phỏng: đạt tại 320×740, 360×800, 375×812, 390×844 và 430×932; sáu tab đều hiện, điều khiển được đo đạt chiều cao tối thiểu 48 px và rộng tối thiểu 44 px, không tràn ngang trang. Đã kiểm tra chuyển sheet, lọc giáo viên, lọc trạng thái, lịch sử, đăng nhập và màn hình ngang 812×375; không có lỗi JavaScript. Kiểm tra thêm xác nhận bộ lọc lớp/giáo viên phủ hết chiều rộng tại 320/375/430 px.
- Toàn bộ `tests/ui_acceptance.cjs` đạt trên cơ sở dữ liệu riêng cổng 8090, gồm kéo thả, tiêu đề ghim, hoàn tác, gửi và nháp hết hiệu lực. Kiểm tra bổ sung chạm hai ô và nút Hoàn tác trên chế độ một lớp đạt. Kiểm tra cú pháp `app.js` và `editor.js` đạt.
- Đã xem ảnh: `tests/artifacts/phone-controls-schedule.png`, `phone-controls-proposals.png`, `phone-controls-login.png`. Không ghi dữ liệu trên ứng dụng cổng 8089.

## Tăng tương phản toàn giao diện · 23/12/2026

- Chuẩn hóa màu chữ, nền và đường viền trong `workspace.css`: thanh bên xanh đậm/chữ sáng, tab hiện hành xanh/chữ trắng, nền trang xám xanh tách khỏi khung trắng. Bộ lọc, nút, hộp thoại, trạng thái đề xuất và cảnh báo dùng cùng phân cấp. Giữ Times New Roman, chiều cao hàng gọn và bố cục bảng hiện tại.
- Tăng phân biệt Sáng/Chiều, tô xanh đậm ô đang chọn với chữ trắng, giữ dấu `*` và thêm vạch cạnh cho ô đã sửa. Viền bàn phím 3 px; nút bị vô hiệu hóa dùng màu riêng thay vì giảm độ trong suốt.
- Playwright/Edge: toàn bộ `tests/ui_acceptance.cjs` đạt trên dữ liệu thử riêng cổng 8090; gồm tiêu đề ghim/căn cột, bảng một lớp/chuyên ban, kéo thả, Ctrl+Z, gửi đề xuất, nháp hết hiệu lực và năm kích thước màn hình.
- Kiểm tra bổ sung màu chữ tính toán với nền tổng hợp từ các phần tử cha: trang lịch, thanh bên mở rộng, Đề xuất, Phiên bản, Kiểm tra, hộp đăng nhập, điện thoại và ô được chọn đều không có cặp chữ được kiểm tra dưới ngưỡng AA. Tỷ lệ thấp nhất ghi nhận 6,1:1. Phép đo bỏ qua nội dung ẩn và nút vô hiệu hóa; đây không phải kiểm toán WCAG toàn diện.
- Đã xem ảnh 1440×900 và 375×812 trên ứng dụng cổng 8089, không tràn ngang trang. Ảnh: `tests/artifacts/contrast-desktop.png`, `contrast-sidebar.png`, `contrast-mobile.png`. Các thao tác có ghi dữ liệu chỉ chạy trong cơ sở dữ liệu kiểm thử.

## Thanh bên thu gọn và bảng toàn cảnh · 23/12/2026

- Thu gọn hàng: toàn khối từ 44 xuống 38 px; chế độ một lớp từ khoảng 73 xuống 60 px, giảm đệm và khoảng cách tên giáo viên. Giữ Times New Roman 18 px, nền Sáng/Chiều và phân cách 2 px. Kiểm tra trực tiếp trên ứng dụng đang chạy ở 1440×900 và 375×812: ba chế độ đều gọn hơn, chữ không bị cắt, tên GV CB không xuống dòng, không cuộn dọc trong bảng, tiêu đề ghim vẫn khớp cột và chọn ô không làm tăng chiều cao hàng. Ảnh `compact-rows-desktop.png`, `compact-rows-single-class.png` trong `tests/artifacts/`.
- Theo ảnh tham chiếu: đổi toàn bộ giao diện sang Times New Roman; bảng dùng chữ đen 18 px, tiêu đề đậm, đường kẻ xám đậm và phân cách buổi/ngày 2 px. Buổi Sáng nền cam nhạt, buổi Chiều nền xám nhạt, gồm cả ô GV CB và ô trống; ô nháp đã đổi vẫn nổi nền vàng. Áp dụng ở toàn khối, một lớp và Chuyên ban. Đã xem ảnh desktop/mobile và chạy đạt toàn bộ `tests/ui_acceptance.cjs`, gồm tiêu đề ghim, căn cột, cuộn trang, kéo thả và Ctrl+Z.
- Ghim hàng tiêu đề khi đầu bảng chạm đỉnh trang, áp dụng cho toàn khối, một lớp và Chuyên ban. Đồng bộ cuộn ngang hai chiều, độ rộng cột và cột cố định bên trái; tự căn lại khi thay đổi kích thước/thanh bên, dừng ở cuối bảng và dọn tiêu đề khi chuyển trang. Playwright/Edge đạt toàn bộ kiểm thử, bao gồm vị trí ghim, nội dung/độ thẳng cột, giới hạn cuối bảng và điện thoại; giữ bảng đủ chiều cao, kéo thả và Ctrl+Z. Ảnh: `sticky-header-desktop.png`, `sticky-header-single-class.png`, `sticky-header-mobile.png` trong `tests/artifacts/`.
- Bỏ giới hạn chiều cao của `schedule-panel` và `table-scroll` trên mọi kích thước màn hình. Bảng kéo dài hết các hàng; chỉ cuộn ngang bên trong bảng, cuộn dọc bằng trang. Playwright/Edge đạt: không có phần nội dung bị cuộn dọc trong khung ở toàn khối, một lớp, chuyên ban và năm kích thước màn hình; con lăn trên bảng cuộn trang. Toàn bộ kiểm thử giao diện, kéo thả và Ctrl+Z tiếp tục đạt.
- Xem một lớp: chuyển sang 5 cột thứ Hai–thứ Sáu, 2 nhóm hàng Sáng/Chiều, đánh số tiết riêng từng buổi và hiển thị GV chuyên ban dưới môn học. Playwright/Edge đạt: đối chiếu đủ 35 vị trí môn/ô trống theo ngày và tiết, kéo thả giữa hai ngày và hai buổi, chọn hai ô, Ctrl+Z, giữ nháp khi chuyển bố cục, tên giáo viên và cuộn riêng trên điện thoại. Toàn bộ kiểm thử giao diện đạt; ảnh `single-class-desktop.png` và `single-class-mobile.png` trong `tests/artifacts/`.
- Bổ sung **Ctrl+Z** để hoàn tác từng lượt đổi trong bản nháp bằng cùng thao tác với nút Hoàn tác. Kiểm thử Edge đạt: hoàn tác liên tiếp, lịch sử có hai lượt đổi triệt tiêu nhau, lưu kết quả sau tải lại, không can thiệp khi nhập văn bản/chọn bộ lọc, không xử lý Ctrl+Shift+Z và không hoàn tác nháp hết hiệu lực. Toàn bộ `tests/ui_acceptance.cjs` vẫn đạt sau thay đổi.
- Chuyển header, điều hướng, tên trường, thông tin phiên bản, nhập Excel và đăng nhập vào thanh bên. Mặc định rộng 64 px trên máy tính, 56 px trên điện thoại; có nút mở rộng và nhớ lựa chọn bằng localStorage khi khả dụng.
- Đưa nút xuất Excel chính thức xuống footer. Bảng bắt đầu gần đầu trang và kéo dài đến hết TKB; giữ cuộn ngang riêng cùng các cột cố định bên trái.
- Playwright/Edge: đạt toàn bộ `tests/ui_acceptance.cjs`, bổ sung kiểm tra mở/thu gọn, lưu trạng thái sau tải lại, Escape, vị trí xuất Excel, thanh bên phủ trên điện thoại và tự đóng khi chuyển trang. Giữ các kiểm tra đổi tiết, lọc, gửi đề xuất, nháp hết hiệu lực và không tràn ngang trên năm kích thước màn hình.
- `python -m pytest -q`: **28 passed**. Kiểm tra cú pháp ba file JavaScript đạt. Kiểm thử có ghi dữ liệu chỉ chạy trên máy chủ riêng cổng 8090; bản đang chạy cổng 8089 được kiểm tra đọc và trả CSS mới thành công.
- Ảnh trong `tests/artifacts/`: `minimal-desktop.png`, `minimal-mobile.png`, `sidebar-expanded-desktop.png`, `sidebar-expanded-mobile.png`.

## Kiểm tra trước đó

Kiểm tra bổ sung script Windows: `start.ps1` và `stop.ps1` lưu UTF-8 có BOM, parse và chạy thành công trên Windows PowerShell 5.1. `start-dev.bat -Port 8091` được chạy từ thư mục khác với dữ liệu thử riêng: HTTP hoạt động, debugger tắt, thay đổi file JavaScript kích hoạt tự khởi động lại. Cổng đang dùng được phát hiện và báo bằng tiếng Việt đúng mã hóa. Đã dừng máy chủ thử sau kiểm tra; bộ kiểm thử Python vẫn **28 passed**.

Ngày kiểm tra: 22/12/2026. Đã đọc bố cục file `TKB. Phân hiệu - Phương án điều chỉnh 2.xlsx` và kiểm tra trình duyệt trên cơ sở dữ liệu riêng ở cổng 8090.

- Giữ 28 kiểm thử máy chủ hiện có: **28 passed**. Không sửa logic phê duyệt, quy tắc hay dữ liệu đang dùng trên cổng 8088.
- `node --check static/app.js` và `node --check static/editor.js`: đạt.
- Trình duyệt Edge: bảng Thứ/Buổi/Tiết, các cặp cột môn–GV CB, sheet Khối 1–5 và Chuyên ban; kéo thả, hoàn tác, chặn đổi khác lớp, chọn bằng Enter/Space, Escape, lọc lớp/giáo viên, giữ nháp khi chuyển sheet và tải lại.
- Gửi thử: kiểm tra máy chủ lỗi tạm thời thì khóa gửi và cho thử lại; xem trước không lặp danh sách thay đổi; đóng biểu mẫu giữ tên/lý do; gửi thành công xóa bản nháp nhưng giữ nguyên phiên bản và file Excel chính thức.
- Đồng thời: lịch chính thức đổi khi đang mở biểu mẫu thì chặn gửi; đóng biểu mẫu hiện cảnh báo nháp cũ; tải lại vẫn chặn; bỏ nháp rồi có thể chỉnh phiên bản mới.
- Responsive: 375×812, 812×375, 768×1024, 1024×768 và 1440×1000; trang không tràn ngang, bảng được cuộn riêng. Có chế độ reduced-motion, focus bàn phím và thao tác thay thế kéo thả.
- Kiểm tra đọc trên ứng dụng đang chạy ở cổng 8088: cả bốn trang hoạt động, không có lỗi JavaScript hoặc CSP. Không gửi đề xuất thử hay nhập lại dữ liệu trên cổng này.
- Các ảnh đối chiếu nằm trong `tests/artifacts/`: `final-desktop.png`, `minimal-mobile.png`, `proposal-review.png`. Script lặp lại: `tests/prepare_ui.py` và `tests/ui_acceptance.cjs`.

Các phép kiểm tra hiện hành phát hiện **42 lỗi bắt buộc trong file mẫu** (gồm đối chiếu chuyên ban, trùng giờ, điều kiện di chuyển và tiết bổ sung). Đây là kết quả kiểm tra nguồn, không phải lỗi trình duyệt. Giao diện vẫn cho xem và đề xuất; phê duyệt tiếp tục bị chặn nếu phương án còn lỗi. Phiên này chỉ chỉnh giao diện và luồng lập nháp, không tự sửa lịch mẫu.

## Kiểm tra nền tảng ban đầu

Ngày kiểm tra: 22/12/2026. Không có file Excel thật của trường trong workspace tại thời điểm kiểm tra.

- `python -m pytest -q`: **28 passed**.
- `node --check static/app.js`: đạt.
- `python -m pip check`: không có thư viện xung đột/thiếu.
- Trình duyệt: mở trang chưa nhập dữ liệu; mở lịch giả lập trong cơ sở dữ liệu riêng; khách chọn tiết, kiểm tra phương án, gửi; quản lý đăng nhập, xem và duyệt; đề xuất hiển thị Đã duyệt cùng phản hồi; lịch hiển thị phiên bản 2. Không có lỗi/warning console trong lượt kiểm tra cuối.
- Kiểm tra Excel: 23 lớp, tên sheet khối 5 có khoảng trắng, thứ/buổi gộp ô, tiết chiều đánh số cục bộ 1–3; di chuyển môn, ô GV và lịch chuyên đồng thời; hỗ trợ ô chuyên ban đích chưa tồn tại trong XML.
- Đối chiếu gói XLSX: chỉ XML của hai sheet cần đổi có nội dung khác; các phần khác giữ nguyên, bao gồm drawing/chart. Kiểm tra lại font, fill, border, ô gộp, độ rộng cột, chiều cao hàng, vùng in, sheet phụ ẩn và công thức ở sheet phụ.
- Kiểm tra quyền và đồng thời: khách không được nhập/duyệt; thiếu CSRF bị chặn; đề xuất có lỗi bị chặn duyệt; hai lượt duyệt trên cùng phiên bản có một lượt thành công và một lượt nhận xung đột; đề xuất cũ không ghi đè lịch mới.

Bản trên cổng 8088 để trống dữ liệu trường và chưa tạo tài khoản quản lý. Dữ liệu giả lập chỉ ở `tests/artifacts/browser-data`, được bỏ qua bởi Git. Máy chủ kiểm thử cổng 8089 được dừng sau kiểm tra. Mẫu Excel thật cần được nhập và đối chiếu trước khi sử dụng cho lịch chính thức.
