# Triển khai TKB Phân hiệu trên Vercel

## 1. Chọn đúng build

Phiên bản 1.0.0 nhắm Cloudflare. Vercel tự nhận `app.py` của bản Python, rồi báo thiếu Flask instance ở top-level. Từ 1.1.0, `vercel.json` đặt `framework: null`, dùng `api/index.mjs` nhận Web Standard Request và trả Response. Vercel không cần chạy Python hoặc các fixture trong `tests/`.

Trong project Vercel, vào **Settings → Build and Deployment**, đặt:

| Trường | Giá trị |
|---|---|
| Framework Preset | **Other** |
| Root Directory | Gốc repository, để trống nếu đang ở gốc |
| Install Command | `npm ci --include=dev` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Production Branch | `main` |

Không thêm entrypoint `tests.conftest:app` theo gợi ý của log cũ: đó là fixture kiểm thử. Không dùng SQLite trên `/tmp` làm kho dữ liệu production. Không khai báo Flask preset hoặc cấu hình `pyproject.toml` cho bản Node này.

## 2. Tạo cơ sở dữ liệu Turso

Tạo database Turso và auth token bằng tài khoản của bạn, lấy URL dạng `libsql://…` và token. Tham khảo [Turso TypeScript SDK](https://docs.turso.tech/sdk/ts/reference) để kết nối database.

Trong **Vercel → Project → Settings → Environment Variables**, đặt:

```text
TURSO_DATABASE_URL=libsql://<database>.turso.io
TURSO_AUTH_TOKEN=<token-của-database>
```

Preview và production cần database riêng. Không dùng chung dữ liệu của trường cho deployment thử nghiệm. Mã không tự tạo tài nguyên hoặc bật gói trả phí.

## 3. Tạo private Vercel Blob store

Vào **Storage → Create Database/Store → Blob**, chọn kho **Private**, rồi kết nối với project. Giữ tên biến kết nối mặc định **`BLOB_READ_WRITE_TOKEN`**. Chọn đúng môi trường Production/Preview khi kết nối.

Blob store phải là private: file nguồn và file tạm không được công khai trực tiếp. Khách vẫn tải được Excel chính thức thông qua `/api/export`. Dùng store riêng cho Preview.

Mã sử dụng token server để cấp token upload có hạn 10 phút, đúng một đường dẫn `uploads/<uuid>.xlsx`, không ghi đè và tối đa 15 MB. Token này không cho phép quản lý cả store. Trình duyệt gửi file trực tiếp tới Blob; request `/api/import` chỉ gửi mã lượt tải.

File tạm có TTL một ngày; sau khi công bố thành công, ứng dụng xóa file tạm. File chính thức nằm trong `versions/`, không có TTL và không được tự xóa theo lifecycle. Khi mất mạng giữa lưu Blob và commit SQL có thể có object chưa được tham chiếu; kiểm tra dữ liệu trước khi dọn.

## 4. Đặt secret thiết lập

Tạo chuỗi riêng tối thiểu 32 ký tự:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Thêm **`TKB_SETUP_TOKEN`** vào Environment Variables của Vercel. Không dùng tiền tố `NEXT_PUBLIC_`, không commit token vào repository. Production và preview dùng secret khác nhau.

Sau khi đã có quản trị đầu tiên, API không cho thiết lập lại. Có thể xóa secret này sau khi khởi tạo; một không gian trống mới cần cấu hình lại secret.

## 5. Áp dụng schema

Trên máy tại thư mục repository:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Sửa `.env.local` bằng URL/token của đúng database cần triển khai. Chạy:

```powershell
npm run db:migrate
```

Lệnh đọc lần lượt `migrations/*.sql`, áp dụng trong giao dịch write và lưu ledger/checksum ở `tkb_migrations`. Chạy lại không tạo trùng bảng hoặc xóa dữ liệu. Không sửa migration đã áp dụng; thêm migration mới cho thay đổi schema sau này.

Không chạy migration production trong build hoặc trên mỗi request. Không tự nhập `data/tkb.sqlite3`; nếu cần chuyển lịch sử SQLite/D1, phải lập bước chuyển dữ liệu riêng. Migrations hiện tạo users, sessions, settings, versions, proposals, rate_limits và upload_tickets.

## 6. Redeploy và khởi tạo

Sau khi có mã 1.1.0 trên `main`, đủ bốn biến môi trường và schema:

1. Trong **Deployments**, redeploy commit mới; không redeploy lại `ecf12d6`. Nếu project vẫn giữ Flask preset, đổi sang **Other** trước.
2. Kiểm tra log dùng `npm run build` và Node Function `api/index.mjs`, không còn tìm Flask entrypoint.
3. Mở URL HTTPS, chọn **Thiết lập ban đầu**, nhập secret và tạo `thanhkthp2` với mật khẩu mới.
4. Nhập Excel chính thức, kiểm tra đủ sáu tab và báo cáo lỗi/cảnh báo.
5. Tải lại Excel, đối chiếu nội dung/định dạng; tạo giáo viên và thử gửi/duyệt đề xuất.
6. Mở cửa sổ chưa đăng nhập, kiểm tra chỉ xem/tải lịch và không truy cập tài khoản/đề xuất.

Nếu giao diện báo chưa cấu hình kho dữ liệu, kiểm tra đủ biến môi trường trong **đúng môi trường của deployment**, store là Private và migrations đã chạy. Đổi env cần redeploy. Token/URL không được hiển thị trong trang lỗi.

## 7. Giới hạn và sao lưu

Upload trình duyệt trực tiếp tránh giới hạn request mặc định 4,5 MB của Functions. Excel tải xuống được stream, không gom file vào JSON hoặc response buffer. Ứng dụng vẫn giới hạn file 15 MB, 32 MB sau giải nén và 4 MB/phần XML. Trần thời gian function là 60 giây; kiểm tra file thực tế và tải dự kiến trên preview.

Sao lưu database Turso **và** toàn bộ Excel chính thức trong Blob. Database chỉ lưu khóa object; sao lưu riêng database không đủ khôi phục Excel. Rollback mã trên Vercel không khôi phục dữ liệu. Dữ liệu cũ Python/Cloudflare vẫn độc lập và không tự đồng bộ.

Các kiểm thử cục bộ dùng libSQL thực và dịch vụ Blob mô phỏng, cùng token do SDK chính thức phát hành. Chúng chưa xác minh quyền tài khoản, billing, quota hoặc mạng của project Vercel/Turso/Blob thực tế.

Tài liệu: [Vercel Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js), [vercel.json](https://vercel.com/docs/project-configuration/vercel-json), [giới hạn Functions](https://vercel.com/docs/functions/limitations), [Blob SDK](https://vercel.com/docs/vercel-blob/using-blob-sdk), [Turso SDK](https://docs.turso.tech/sdk/ts/reference).
