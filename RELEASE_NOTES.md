# TKB Phân hiệu v1.0.0

Bản phát hành chuyển toàn bộ ứng dụng thời khóa biểu sang Cloudflare Pages + Functions + D1 + R2, giữ luồng xem lịch, tài khoản, phân quyền, đề xuất, duyệt và xuất Excel.

- D1 bảo vệ hai lượt duyệt/nhập đồng thời; R2 lưu từng phiên bản Excel riêng.
- Bộ kiểm thử Cloudflare chạy trên workerd với D1/R2 cục bộ; đọc/kiểm tra lịch được đối chiếu với Python trên mẫu giả lập 23 lớp.
- ZIP mã nguồn và SHA256SUMS đi kèm không chứa cơ sở dữ liệu, file trường hoặc secret.

Triển khai: đọc `docs/CLOUDFLARE.md`, tạo D1/R2, điền UUID trong `wrangler.jsonc`, áp dụng migration và đặt secret `TKB_SETUP_TOKEN`. Pages dùng `npm run build`, output `dist`, nhánh `main`, Node 22.19 trở lên. Cần Workers Paid cho xử lý Excel/scrypt.

Dữ liệu `data/` của bản Python không được tự chuyển lên Cloudflare. Khi khởi tạo mới cần nhập Excel chính thức và tạo lại tài khoản; lịch sử SQLite cũ được giữ tại máy. Giới hạn Cloudflare: 15 MB/file, 32 MB sau giải nén và 4 MB/phần XML.

Chưa xác minh trên tài khoản Cloudflare production; cần kiểm tra sau deploy theo hướng dẫn.
