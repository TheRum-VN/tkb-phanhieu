# TKB Phân hiệu · v1.1.0

Ứng dụng thời khóa biểu Kiến Hải 2 triển khai trên **Vercel Functions + Turso + Vercel Blob**. Giữ xem/lọc/tải lịch cho khách, bản nháp đổi tiết, đề xuất, duyệt/từ chối, quản lý tài khoản và lịch sử Excel. Không cần chạy Flask trên Vercel.

Repository: [TheRum-VN/tkb-phanhieu](https://github.com/TheRum-VN/tkb-phanhieu).

## Deploy Vercel

Hướng dẫn từng bước: **[docs/VERCEL.md](docs/VERCEL.md)**.

| Cấu hình | Giá trị |
|---|---|
| Framework Preset | **Other** |
| Root Directory | Gốc repository |
| Install Command | `npm ci --include=dev` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| API | `api/index.mjs`, Node.js |

Đặt các biến môi trường sau trong Vercel, rồi áp dụng migration Turso trước khi sử dụng:

| Biến | Mục đích |
|---|---|
| `TURSO_DATABASE_URL` | URL cơ sở dữ liệu bền vững, dạng `libsql://…` |
| `TURSO_AUTH_TOKEN` | Token truy cập Turso |
| `BLOB_READ_WRITE_TOKEN` | Token **private Blob store** đã kết nối project |
| `TKB_SETUP_TOKEN` | Chuỗi ngẫu nhiên ít nhất 32 ký tự, dùng khi tạo quản trị lần đầu |

`vercel.json` đặt `framework: null` để Vercel sử dụng build và API Node, xử lý lỗi `FLASK_ENTRYPOINT_NOT_FOUND`. Không chọn `tests/conftest.py` làm entrypoint, không thêm `app = create_app()` để chạy bản SQLite cũ trên Vercel.

## Chạy tại máy với cấu hình Vercel

Cần Node.js 22.19 trở lên và Git:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Sửa `.env.local` bằng cấu hình **database và Blob dành riêng cho thử nghiệm**, rồi chạy:

```powershell
npm run db:migrate
npm run dev
```

Mở **http://127.0.0.1:3000**. Chọn **Thiết lập ban đầu**, nhập `TKB_SETUP_TOKEN`, tạo quản trị `thanhkthp2` và mật khẩu mới, sau đó nhập Excel. Không có mật khẩu mặc định. Chế độ này sử dụng Turso/Blob được khai báo trong `.env.local`; không tự thay bằng dữ liệu tạm.

## Dữ liệu và Excel

- Turso lưu tài khoản, phiên đăng nhập, JSON lịch và đề xuất. Excel lưu trong private Blob store, mỗi phiên bản có khóa riêng, không ghi đè.
- Khi nhập, trình duyệt tải trực tiếp lên Blob bằng token hạn 10 phút, chỉ được ghi đúng một đường dẫn, tối đa 15 MB. Máy chủ kiểm tra file và phiên bản gốc trước khi công bố. File tạm hết hạn sau một ngày; file chính thức không có TTL.
- Tải Excel chính thức qua API streaming. Các phần OOXML ngoài những sheet được chỉnh sửa được giữ nguyên bytes sau giải nén.
- Giới hạn: 15 MB/file, 32 MB sau giải nén, 4 MB/phần XML, tối đa 300 hàng × 120 cột ở các sheet TKB. Cần đủ Khối 1–5 và Chuyên ban; chấp nhận khoảng trắng trong tên sheet.
- Lỗi lịch nguồn được hiển thị sau nhập; đề xuất còn lỗi bắt buộc không được duyệt. Quy tắc tại [RULES.md](RULES.md).
- Giao dịch SQL kiểm tra phiên bản gốc để hai lượt duyệt/nhập đồng thời chỉ có một lượt thành công. File Excel cũ vẫn tải được theo phiên bản.

Không dùng filesystem hoặc SQLite cục bộ trong Vercel production. Dữ liệu Python ở `data/` và dữ liệu Cloudflare D1/R2 không tự chuyển sang Turso/Blob. Khi tạo không gian mới, nhập Excel chính thức và tạo lại tài khoản; giữ bản sao dữ liệu cũ để tra lịch sử.

## Kiểm thử và release

```powershell
npm run check
npm run release
```

Bộ kiểm thử bao gồm API trên libSQL, giao dịch đồng thời, quyền, thu hồi phiên, token upload ngắn hạn và Excel lớn hơn giới hạn request Vercel. Bộ tham chiếu Cloudflare vẫn chạy trên workerd với D1/R2; bộ Excel đối chiếu với Python trên dữ liệu giả lập 23 lớp. Chi tiết tại [docs/RELEASE_VERIFICATION.md](docs/RELEASE_VERIFICATION.md).

Kiểm thử luồng tải Blob bằng Edge tại máy:

```powershell
npm run build
$env:TKB_BROWSER_CHANNEL='msedge'
node --test tests/vercel/browser-upload.test.mjs
```

Ca này tạo libSQL và kho Blob mô phỏng riêng, không truy cập dữ liệu trường. CI dùng Chromium. Không đặt `TKB_BROWSER_CHANNEL` thì ca trình duyệt được bỏ qua; các kiểm thử API vẫn chạy.

Release tạo ZIP mã nguồn và checksum trong `releases/`, không kèm dữ liệu thật, secret, `node_modules` hoặc môi trường Python. Push tag khớp phiên bản package sẽ tạo GitHub Release; push nhánh `main` kích hoạt deploy nếu project Vercel đã kết nối repository.

## Các bản triển khai khác

Cloudflare Pages vẫn được hỗ trợ: [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md), dùng `npm run dev:cloudflare`, các lệnh `db:migrate:local`/`db:migrate:remote`, và `npm run deploy:cloudflare`. Cloudflare dùng D1/R2 riêng; Vercel dùng Turso/Blob riêng.

Bản Python giữ để chạy tại máy và tham chiếu, theo [docs/LOCAL_PYTHON.md](docs/LOCAL_PYTHON.md). Xem thay đổi tại [CHANGELOG.md](CHANGELOG.md).
