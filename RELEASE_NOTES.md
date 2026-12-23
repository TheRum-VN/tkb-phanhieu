# TKB Phân hiệu v1.1.0

Hỗ trợ triển khai Vercel bằng Node.js Functions, Turso và private Vercel Blob, xử lý lỗi `FLASK_ENTRYPOINT_NOT_FOUND` của bản 1.0.0.

- API Node riêng, build rõ ràng trong `vercel.json`; giữ các luồng tài khoản, phân quyền, bản nháp, đề xuất, duyệt và lịch sử.
- Giao dịch libSQL giữ cơ chế kiểm tra phiên bản gốc khi nhập/duyệt đồng thời.
- Excel upload trực tiếp từ trình duyệt vào Blob bằng token ngắn hạn, đúng đường dẫn và giới hạn 15 MB; tải xuống streaming.
- Migrations có ledger/checksum; preview cần database và store riêng.
- Vẫn hỗ trợ Cloudflare D1/R2 bằng adapter và script riêng.

Đọc `docs/VERCEL.md`: chọn Framework **Other**, đặt `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `BLOB_READ_WRITE_TOKEN` của private store và `TKB_SETUP_TOKEN`, rồi chạy `npm run db:migrate` trước khi dùng. Không tự chuyển dữ liệu SQLite/D1 sang Turso/Blob.

Đã kiểm thử API trên libSQL cục bộ, token SDK, giao dịch đồng thời và luồng trình duyệt với Blob mô phỏng. Chưa xác minh deployment hoặc quyền truy cập tài nguyên trong tài khoản production.
