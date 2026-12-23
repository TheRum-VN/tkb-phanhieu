# Kiểm chứng release

## Bổ sung cho 1.1.0 — Vercel

- `npm run test:vercel`: 18 kiểm thử API/libSQL/token/migration đạt; ca trình duyệt chạy riêng bằng Edge đã đạt.
- Luồng trình duyệt được kiểm tra với header CSP trong `vercel.json`, SDK Blob thật và transport Blob mô phỏng: thiết lập, cấp token, upload trực tiếp, nhập, dọn file tạm, tải lại Excel và bố cục 375 px.
- Kiểm thử thêm nhập/xuất file hơn 5 MB bằng JSON nhỏ, lượt tải thuộc tài khoản khác, lượt tải hết hạn/đã dùng, lịch gốc thay đổi, file hỏng, token hạn 10 phút/đúng đường dẫn/15 MB, batch rollback và migrations chạy lại.
- Bộ API dùng chung chạy cả trên libSQL và workerd/D1; 17 kiểm thử Cloudflare vẫn đạt. 37 kiểm thử Python vẫn được giữ.
- Các ca Node dùng libSQL thực trong bộ nhớ và SDK token chính thức. Chỉ transport Blob được mô phỏng; chưa xác minh kết nối tài nguyên production, billing hoặc quota.
- Vercel CLI trong môi trường kiểm thử yêu cầu đăng nhập lại, nên chưa xác minh build/deploy gắn với project thực tế. Cần đặt env/store và áp dụng schema theo `docs/VERCEL.md`.
- CI bổ sung ca Chromium cho upload Blob. Kết quả GitHub Actions/URL production chỉ xác minh sau khi push/deploy.

## Lịch sử kiểm chứng 1.0.0

## Môi trường và phạm vi

Kiểm chứng tại máy Windows bằng Node.js 26.8.1, Python 3.14.7, Edge/Playwright, Wrangler 4.177.0 và workerd qua Miniflare 5.20261217.1. Mục tiêu triển khai là Node 22.19 trở lên; CI cấu hình Node 22 và Python 3.11/3.14 trên Ubuntu. CI GitHub chưa chạy vì mã chưa được push.

Chỉ dùng dữ liệu giả lập trong fixture và D1/R2 cục bộ. Không đưa dữ liệu thật ở `data/` lên Cloudflare, không thay đổi lịch trường.

## Kết quả

| Kiểm tra | Kết quả |
|---|---|
| Python `pytest -q` | 37 passed |
| Cloudflare `npm run check` | 17 passed, bundle Functions và build assets thành công |
| D1 migrations `--local` | Khởi tạo schema thành công |
| `wrangler pages dev dist` | Giao diện và API chạy trên cùng origin |
| Khởi tạo qua giao diện | Mã thiết lập, tạo quản trị, upload Excel, đăng xuất và xem khách thành công |
| Giao diện `ui_acceptance.cjs` trên Pages cục bộ | Passed: desktop/mobile, bảng ghim, kéo thả, undo, sessionStorage, đề xuất, lỗi mạng và nháp hết hiệu lực |
| Quyền `permissions_ui.cjs` trên Pages cục bộ | Passed: khách, giáo viên, quản lý, tài khoản, đổi quyền và thu hồi phiên |
| npm audit production dependencies | 0 vulnerabilities tại thời điểm kiểm tra |

Các kiểm thử API chạy mã đã bundle trong workerd, dùng binding D1 và R2 thật của trình mô phỏng, không dùng mock SQL. Bao phủ CSRF/origin, secret thiết lập, scrypt tương thích Werkzeug, quyền theo vai trò, khóa/đổi quyền/mật khẩu, thu hồi cookie sau logout, đề xuất lỗi bị chặn duyệt, phiên bản cũ, giới hạn thao tác, hai lượt duyệt và hai lượt nhập đồng thời.

Đọc lịch và toàn bộ báo cáo audit trên fixture 23 lớp được đối chiếu với JSON do bản Python tạo. Kiểm thử sửa Excel so sánh bytes giải nén của từng phần trong gói: chỉ `sheet1.xml` và `sheet6.xml` thay đổi trong ca hoán đổi mẫu; các phần biểu đồ/hình vẽ/sheet phụ giữ nguyên. Có kiểm thử bổ sung cho ô Chuyên ban trống chưa tồn tại.

## Điều chỉnh khi chuyển đổi

- D1/R2 thay SQLite/file hệ thống. Người triển khai phải tạo tài nguyên, điền UUID và áp dụng migration.
- Khởi tạo từ Internet cần `TKB_SETUP_TOKEN` thay cho điều kiện localhost của Python.
- Phiên server được xóa khi logout; cookie sao chép trước logout cũng hết hiệu lực. Kiểm thử UI dùng một phiên quản trị đăng nhập độc lập.
- Sửa lỗi form đăng nhập có thể bị đóng khi người dùng mở ngay lúc phản hồi phiên khách đầu tiên chưa về.
- Preview có D1/R2 riêng. Dữ liệu Python không tự chuyển sang D1.
- Bản Cloudflare giới hạn giải nén 32 MB và 4 MB/phần XML để phù hợp bộ nhớ runtime; cần Workers Paid cho thao tác scrypt/Excel.

## Chưa xác minh

Chưa tạo tài nguyên trong tài khoản Cloudflare, chưa chạy trên URL production, chưa kiểm tra quota/thanh toán/tên miền thực tế. Chưa push mã, chạy GitHub Actions hoặc tạo GitHub Release từ tag trên remote. Chưa kiểm thử tải đồng thời trên Internet hoặc file Excel thực tế của trường trong runtime Cloudflare; làm bước xác nhận này ở preview trước khi dùng chính thức.
