# Changelog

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
