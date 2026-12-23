# TKB Cộng tác

Bản web chạy thử cho thời khóa biểu Kiến Hải 2. Ai có đường dẫn đều xem và tải lịch chính thức. Khách chưa đăng nhập không thấy side-menu và không được điều chỉnh hay gửi đề xuất. Giáo viên đăng nhập để xem lịch và gửi đề xuất; quản lý có thêm quyền nhập Excel, duyệt/từ chối đề xuất; tài khoản `thanhkthp2` có quyền quản trị cao nhất, được tạo và chỉnh sửa các tài khoản khác. Dữ liệu dùng chung được lưu bằng SQLite trên máy chạy ứng dụng.

## Mở ứng dụng

Cần Python 3.11 trở lên. Từ PowerShell tại thư mục này:

```powershell
.\start.ps1
```

Truy cập **http://127.0.0.1:8088**. Lần đầu, chọn **Thiết lập ban đầu**, tạo tài khoản quản trị `thanhkthp2` và tự đặt mật khẩu (ít nhất 10 ký tự), rồi nhập file Excel đang sử dụng. Không có tài khoản hoặc mật khẩu mặc định.

Để thử với nhiều máy trong cùng mạng nội bộ, thiết lập quản lý trên máy chủ trước, dừng lần chạy hiện tại, rồi chạy:

```powershell
.\stop.ps1
.\start.ps1 -Lan
```

Các máy khác truy cập `http://<IP-máy-chủ>:8088`. Máy chủ cần bật trong suốt quá trình sử dụng. Nếu Windows Firewall chặn kết nối, người vận hành cho phép cổng 8088 trên mạng nội bộ phù hợp. Cách chạy này chưa tạo đường dẫn Internet công khai.

`stop.ps1` chỉ dừng tiến trình TKB của thư mục này đang nghe trên cổng tương ứng; không xóa dữ liệu. Nếu đang chạy trực tiếp trong cửa sổ PowerShell, có thể dừng bằng Ctrl+C.

## Chạy dev trên Windows

Nhấp đúp `start-dev.bat` hoặc chạy từ PowerShell:

```powershell
.\start-dev.bat
```

Mở **http://127.0.0.1:8089**. Chế độ dev tự khởi động lại khi sửa Python hoặc các file trong `static/`; tải lại trình duyệt để thấy giao diện mới. Debugger được tắt. Dev dùng cùng thư mục `data/` hiện tại, nên thao tác nhập/duyệt vẫn thay đổi dữ liệu đang dùng.

Đổi cổng bằng `.\start-dev.bat -Port 8091`. Có thể chạy tương đương bằng `.\start.ps1 -Dev`. Dừng bằng Ctrl+C trong cửa sổ chạy dev hoặc `.\stop.ps1 -Port 8089`; script dừng cả tiến trình tự tải lại. Lệnh `.\start.ps1` thông thường vẫn chạy Waitress trên cổng 8088. Các script PowerShell được lưu UTF-8 có BOM để tương thích Windows PowerShell 5.1.

## Các luồng đã có

- Khách chỉ thấy lịch chính thức, các bộ lọc, nút tải Excel và nút **Đăng nhập** ở đầu trang. Sau khi đăng nhập, thanh bên mặc định thu gọn thành biểu tượng để dành diện tích cho bảng. Nút ở đầu thanh bên mở đầy đủ tên trường, điều hướng, thông tin phiên bản, nhập Excel và đăng nhập; lựa chọn được nhớ trên trình duyệt. Escape thu gọn thanh bên. Trên điện thoại, thanh bên mở phủ lên bảng và đóng khi chọn trang hoặc chạm vùng bên ngoài.
- Nút **Xuất Excel chính thức** nằm ở cuối trang thời khóa biểu.
- Bảng kéo dài dọc đến hết TKB; cuộn trang để xem các tiết phía dưới, không cuộn dọc trong khung bảng. Trên màn hình hẹp vẫn có thể cuộn ngang bảng để xem đủ các cột.
- Font Times New Roman, chữ đen và đường kẻ đậm theo bảng nguồn. Buổi Sáng dùng nền cam nhạt, buổi Chiều nền xám nhạt, có đường phân cách đậm; áp dụng ở toàn khối, một lớp và Chuyên ban. Ô đã đổi trong bản nháp có nền vàng riêng.
- Giao diện tăng tương phản: thanh bên xanh đậm, tab hiện hành nền xanh/chữ trắng, chữ phụ tối và viền bộ lọc/nút rõ hơn. Ô đang chọn nền xanh/chữ trắng; ô đã sửa nền vàng kèm dấu `*` và vạch cạnh. Nút bị vô hiệu hóa dùng nền xám, tiêu điểm bàn phím có viền 3 px.
- Trên điện thoại: hiện đủ sáu tab Khối/Chuyên ban theo lưới, bộ lọc lớp/giáo viên rộng hết hàng và cao 52 px. Nút thao tác và tab cao ít nhất 48 px, cách nhau 8 px; nút gửi nằm riêng một hàng. Bộ lọc đề xuất có hai cột, biểu mẫu dùng chữ 16 px trở lên. Hàng tiết ở bảng toàn khối/chuyên ban cao 48 px để dễ chạm; máy tính giữ hàng gọn.
- Hàng tiêu đề tự ghim ở đỉnh trang khi cuộn tới bảng: tên lớp trong chế độ toàn khối, các thứ khi xem một lớp và tên giáo viên ở Chuyên ban. Tiêu đề theo đúng cột khi cuộn ngang, cập nhật khi đổi kích thước/thanh bên và rời đỉnh khi cuộn qua hết bảng.
- Xem theo sheet Khối 1–5 và Chuyên ban, bố cục giống Excel: Thứ / Buổi / Tiết ở bên trái; mỗi lớp có cột môn và GV CB. Có thể lọc một lớp hoặc một giáo viên, tải Excel chính thức và các phiên bản cũ.
- Khi chọn một lớp, bảng chuyển sang thứ Hai–thứ Sáu nằm ngang; buổi Sáng (tiết 1–4) và Chiều (tiết 1–3) xếp dọc. Giáo viên chuyên ban hiển thị dưới môn học. Kéo thả, chọn hai ô và Ctrl+Z hoạt động như bảng toàn khối; chọn **Tất cả** để quay lại bố cục toàn khối.
- Kéo thả hai tiết đang có học trong cùng lớp để đổi chỗ trên bản nháp. Trên điện thoại hoặc bàn phím, chọn lần lượt hai ô (Enter hoặc Space); Escape để bỏ chọn. Không đổi sang lớp khác hoặc ô trống.
- Nhấn **Ctrl+Z** hoặc nút **Hoàn tác** để hoàn tác lượt đổi gần nhất; có thể bỏ toàn bộ bản nháp. Phím tắt không can thiệp khi nhập văn bản hoặc đang mở biểu mẫu. Ô thay đổi được đánh dấu `*`. Bản nháp theo tab được giữ khi tải lại bằng sessionStorage nếu trình duyệt cho phép; đóng tab có thể mất bản nháp. Chuyển sheet không mất các lượt đổi.
- Chọn **Xem & gửi đề xuất** để xem các ô trước/sau, kiểm tra tự động, nhập tên và lý do rồi gửi. Tối đa 20 lượt đổi có thể thuộc nhiều lớp. Đóng biểu mẫu để chỉnh tiếp vẫn giữ nội dung đã nhập trong phiên trang hiện tại. Tên người gửi do người dùng nhập; tên, lý do và phản hồi được hiển thị cho các tài khoản đã đăng nhập.
- Kiểm tra phương án trước khi gửi. Đề xuất có lỗi vẫn được gửi để quản lý xem, nhưng máy chủ chặn duyệt khi còn lỗi bắt buộc.
- Quản lý xem các ô trước/sau, duyệt hoặc từ chối kèm lý do. Chỉ khi duyệt thành công mới cập nhật lịch chính thức.
- Mỗi lần nhập hoặc duyệt tạo một phiên bản bất biến. Các đề xuất còn chờ trên lịch cũ được đánh dấu **Cần gửi lại**; người dùng cần tạo lại trên phiên bản mới.
- Giao diện kiểm tra cập nhật mỗi 15 giây khi đang mở. Khóa giao dịch trong cơ sở dữ liệu ngăn hai quản lý áp dụng đề xuất dựa trên cùng một bản cũ.
- Nếu lịch gốc đã đổi, bản nháp cũ được đánh dấu hết hiệu lực và chặn gửi. Bỏ bản nháp để bắt đầu trên phiên bản mới. Nút xuất Excel luôn tải lịch chính thức, kể cả khi đang chỉnh nháp.

## Excel và quy tắc

Nhận file `.xlsx` tối đa 15 MB; đủ sheet `Khối 1`–`Khối 5` và `Chuyên ban`, kể cả biến thể khoảng trắng như ` Khối  5`. Bố cục hỗ trợ:

- Hàng 5: tên GVCN và mã lớp tại D, F, H, J, L; cột bên cạnh là GV chuyên ban.
- A/B/C: thứ, buổi, tiết; có thể gộp ô thứ và buổi. Buổi chiều chấp nhận tiết 5–7 hoặc 1–3.
- Chuyên ban: hàng 5 là tên giáo viên từ cột D trở đi; tiết ghi dạng `MT-1B1`, `TA-3B2`…
- Danh sách lớp và địa điểm áp dụng cho 23 lớp Kiến Hải 2 theo quy tắc trong `RULES.md`.
- Bố cục khác, công thức trong ô môn/GV, hoặc bảng vượt 300 hàng/120 cột được báo lỗi rõ ràng để điều chỉnh bộ đọc; không tự đoán và sửa nguồn.

Khi chưa có thay đổi, file tải xuống có nội dung giống hệt file nguồn. Sau khi duyệt, ứng dụng cập nhật trực tiếp giá trị ô trong XML của gói XLSX; đồng thời chuyển các ô GV chuyên và lịch Chuyên ban. Các phần ZIP khác giữ nguyên nội dung: ảnh, biểu đồ, shapes, styles, thiết lập in và công thức ở nơi khác. Ô trống đích chưa có trong XML chỉ được thêm vào một hàng học đã tồn tại; không thêm hàng hoặc khung giờ học.

Trước khi lưu phiên bản đã duyệt, ứng dụng mở lại XLSX và đối chiếu toàn bộ lịch lớp/chuyên ban với phương án. Nguồn có lỗi vẫn được nhập để rà soát; chỉ duyệt phương án khi không còn lỗi bắt buộc.

Định mức môn tham chiếu là cảnh báo cần đối chiếu với file/phân phối hiện hành, không tự áp phân công cũ edit7. Chất lượng sư phạm, hợp đồng, lịch nghỉ và ngoại lệ chưa cung cấp cần quản lý kiểm tra. Phần mềm hỗ trợ xếp bằng đề xuất hoán đổi; **chưa có bộ tự động sinh lịch tối ưu**.

## Dữ liệu và vận hành

`data/tkb.sqlite3` chứa tài khoản, các file Excel, lịch và đề xuất; `data/.session-key` ký phiên đăng nhập. Không đưa `data/` vào Git hoặc chia sẻ cùng mã nguồn. Sao lưu nguyên thư mục `data/` khi đã dừng máy chủ, hoặc dùng công cụ SQLite backup khi máy chủ đang chạy. Giữ `.session-key` để các phiên đăng nhập tiếp tục hợp lệ sau khởi động lại.

Biến môi trường `TKB_DATA_DIR` đổi nơi lưu dữ liệu. `TKB_HTTPS=1` bật cookie Secure khi chạy sau HTTPS. `TKB_COOKIE_NAME` đặt tên cookie riêng nếu chạy nhiều bản trên cùng một máy. Server dùng Waitress, mặc định chỉ nghe trên máy hiện tại. Có chống CSRF, mã hóa một chiều mật khẩu qua Werkzeug scrypt, kiểm tra vai trò ở máy chủ và giới hạn lượt đăng nhập/đề xuất theo IP. Thiết lập tài khoản quản lý ban đầu chỉ được thực hiện từ localhost.

Để triển khai Internet cần cấu hình tên miền/HTTPS, máy chủ chạy liên tục, sao lưu và tên miền truy cập phù hợp. Bản thử chưa cấu hình các dịch vụ đó. Tài khoản `thanhkthp2` mở mục **Tài khoản** trong side-menu để tạo tài khoản, chọn quyền **Giáo viên** hoặc **Quản lý**, chỉnh sửa họ tên/tên đăng nhập, đặt lại mật khẩu hoặc khóa/mở khóa tài khoản khác. Giáo viên được xem/lọc/tải lịch, tạo bản nháp và gửi đề xuất; không được nhập Excel, duyệt hoặc từ chối đề xuất. Quyền mặc định khi tạo tài khoản mới là Giáo viên; tài khoản cũ giữ quyền Quản lý. Để trống mật khẩu khi sửa để giữ nguyên mật khẩu. Đổi quyền, tên đăng nhập, đặt lại mật khẩu hoặc khóa/mở khóa sẽ vô hiệu hóa các phiên cũ; đăng nhập lại để dùng quyền mới. Quyền cao nhất được gắn riêng với `thanhkthp2`; tài khoản này được bảo vệ khỏi đổi tên/khóa qua giao diện và API. Dữ liệu cũ được nâng cấp tự động, giữ nguyên mật khẩu hiện có. Danh sách hiển thị 300 đề xuất và 100 phiên bản gần nhất; các bản cũ vẫn được giữ trong cơ sở dữ liệu và có thể tải theo ID.

## Kiểm thử

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
node --check static/app.js
node --check static/editor.js
```

Fixture tạo lịch giả lập 23 lớp và một sheet phụ có biểu đồ/công thức. Không dùng fixture làm dữ liệu trường. Kiểm thử bao phủ khách chỉ xem/tải lịch, quyền quản lý và quản trị tài khoản, từ chối, duyệt, lỗi chuyên môn, nhập file, phiên bản cũ, duyệt đồng thời và việc giữ các thành phần XLSX ngoài những sheet cần sửa.

Giao diện đã được đối chiếu với file `TKB. Phân hiệu - Phương án điều chỉnh 2.xlsx` trên cơ sở dữ liệu kiểm thử riêng. Việc đối chiếu bố cục không xác nhận lịch nguồn đạt mọi quy tắc; các lỗi phát hiện được hiển thị trong mục Kiểm tra.

Kiểm thử trình duyệt dùng Playwright và Edge đã cài trên máy. Trong một cửa sổ riêng, chạy `.\.venv\Scripts\python.exe tests/prepare_ui.py` (hoặc thêm đường dẫn file mẫu làm tham số). Máy chủ thử chỉ dùng `tests/artifacts/ui-rbac-data` trên cổng 8090. Sau đó chạy `node tests/ui_acceptance.cjs` và `node tests/permissions_ui.cjs` với Playwright trong `NODE_PATH`, hoặc đặt `TKB_PLAYWRIGHT_MODULE` trỏ đến module Playwright đã có. Bài kiểm thử gửi đề xuất và nhập lại Excel **chỉ trong dữ liệu thử**, bao phủ kéo thả, bàn phím, lưu nháp, kiểm tra lỗi mạng, gửi, kích thước màn hình và phiên bản hết hiệu lực. Bộ kiểm thử quyền kiểm tra khách, đăng nhập/đăng xuất, tạo/sửa/đặt lại mật khẩu, giao diện quản lý trên điện thoại, chọn quyền khi tạo/sửa, giáo viên gửi đề xuất nhưng không nhập/duyệt, quản lý xử lý đề xuất, chặn tài khoản thường quản lý người dùng và kết thúc phiên khi đổi quyền/khóa.
