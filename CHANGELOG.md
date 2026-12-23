# Changelog

## 1.1.0

- Thêm entrypoint Vercel Node.js, chọn framework Other và build assets rõ ràng, xử lý lỗi nhận diện Flask.
- Thêm Turso/libSQL adapter giữ giao dịch và kiểm tra phiên bản gốc; private Blob adapter lưu Excel bền vững.
- Upload Excel trực tiếp qua SDK trình duyệt, token đúng đường dẫn/hạn 10 phút/15 MB, gắn tài khoản và auth_version, chỉ dùng một lần.
- Xác minh file trước khi công bố; file tạm có TTL một ngày và được dọn sau thành công; file chính thức không có TTL.
- Tải Excel xuống streaming. Thêm migration upload_tickets và runner Turso có ledger/checksum.
- Bộ kiểm thử API dùng chung cho D1/libSQL, thêm kiểm thử upload lớn, token, migration, rollback và luồng SDK trên trình duyệt.
- `npm run dev` dùng cấu hình Vercel; các lệnh Cloudflare chuyển thành `dev:cloudflare` và `deploy:cloudflare`.
- Dữ liệu các nền tảng không tự chuyển/đồng bộ. Cần cấu hình Turso, private Blob, secret thiết lập và áp dụng migrations.

## 1.0.0

- Chạy toàn bộ ứng dụng trên Cloudflare Pages, Functions, D1 và R2.
- Giữ giao diện, luồng tài khoản và phân quyền, bản nháp, đề xuất, duyệt/từ chối, lịch sử và tải Excel.
- Chuyển đọc/kiểm tra/hoán đổi lịch sang JavaScript, đối chiếu với bản Python.
- Cập nhật ô worksheet XML, giữ nguyên bytes của các thành phần OOXML ngoài sheet thay đổi; kiểm tra lại file sau cập nhật.
- Duyệt/nhập dùng compare-and-swap trong một D1 batch; R2 lưu từng Excel bất biến.
- Tài khoản dùng scrypt qua thư viện `@noble/hashes`; phiên đăng nhập lưu tại máy chủ, hỗ trợ thu hồi khi đổi quyền/mật khẩu/trạng thái.
- Khởi tạo quản trị yêu cầu secret triển khai; thêm CSRF, cookie Secure/HttpOnly, chống cache API và giới hạn thao tác.
- Cấu hình riêng dữ liệu production/preview, migration, build, CI, đóng gói ZIP và GitHub Release theo tag.
- Giữ mã Python cũ để chạy tại máy và tham chiếu. Chưa chuyển dữ liệu SQLite thật sang D1; cần nhập Excel/tạo lại tài khoản khi triển khai không gian mới.
- Bản Cloudflare giới hạn 15 MB/file, 32 MB sau giải nén, 4 MB/phần XML, 300 hàng × 120 cột/sheet TKB; cần Workers Paid cho CPU xử lý.
