# TKB Phân hiệu · v1.0.0

Ứng dụng thời khóa biểu Kiến Hải 2 chạy toàn bộ trên **Cloudflare Pages + Pages Functions + D1 + R2**. Không cần máy chủ Python khi triển khai Cloudflare.

- Khách xem, lọc và tải Excel chính thức.
- Giáo viên đăng nhập, đổi tiết trên bản nháp, kiểm tra và gửi đề xuất.
- Quản lý nhập Excel, duyệt hoặc từ chối đề xuất. Lịch chính thức chỉ đổi sau khi duyệt thành công.
- Quản trị `thanhkthp2` tạo, sửa, khóa tài khoản và phân quyền.
- Mỗi lần nhập/duyệt lưu một phiên bản Excel riêng. Duyệt đồng thời được bảo vệ bằng giao dịch D1.
- Giữ các thành phần OOXML ngoài ô cần sửa, gồm định dạng, biểu đồ, công thức ở sheet phụ, hình vẽ và cấu hình in.

Mã nguồn: [TheRum-VN/tkb-phanhieu](https://github.com/TheRum-VN/tkb-phanhieu).

## Chạy bản Cloudflare tại máy

Cần **Node.js 22.19 trở lên** và Git. Từ thư mục dự án:

```powershell
npm ci
Copy-Item .dev.vars.example .dev.vars
```

Sửa `.dev.vars`, đặt `TKB_SETUP_TOKEN` thành chuỗi riêng có ít nhất 32 ký tự. Có thể tạo bằng:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Sau đó:

```powershell
npm run db:migrate:local
npm run dev
```

Mở **http://localhost:8788**, chọn **Thiết lập ban đầu**, nhập mã vừa đặt, tạo tài khoản `thanhkthp2` và nhập Excel. D1/R2 cục bộ lưu trong `.wrangler/`, tách biệt dữ liệu Python ở `data/`. Không có mật khẩu mặc định.

## Triển khai từ GitHub

Hướng dẫn đầy đủ tại **[docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)**, gồm tạo D1/R2, đặt secret, cấu hình preview, sao lưu và kiểm tra sau deploy.

| Cấu hình Pages | Giá trị |
|---|---|
| Repository | `TheRum-VN/tkb-phanhieu` |
| Production branch | `main` |
| Framework preset | `None` |
| Root directory | Để trống |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node.js | `22` |
| D1 binding | `DB` |
| R2 binding | `WORKBOOKS` |
| Secret | `TKB_SETUP_TOKEN` |

Điền ID D1 thật trong `wrangler.jsonc` trước khi deploy. File hiện chứa vị trí đánh dấu vì tài nguyên chưa được tạo trong tài khoản Cloudflare của người triển khai. Bản này cần **Workers Paid** cho thao tác scrypt và xử lý Excel; không thiết kế cho giới hạn CPU của Workers Free. Xem [giới hạn Workers](https://developers.cloudflare.com/workers/platform/limits/) và [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/).

## Kiểm thử và đóng gói

```powershell
npm run check
npm run release
```

Kiểm thử chạy API đã bundle trên **workerd với D1/R2 cục bộ**, kiểm tra phân quyền, CSRF, phiên đăng nhập, đề xuất lỗi, duyệt/nhập đồng thời và phiên bản cũ. Bộ Excel đối chiếu kết quả JavaScript với bản tham chiếu Python trên dữ liệu giả lập 23 lớp. Các file trong `tests/cloudflare/fixtures/` chỉ là dữ liệu kiểm thử.

Kiểm thử giao diện bằng Edge đã cài: trong một cửa sổ chạy `npm run dev -- --port 8799`, cửa sổ khác chạy `npm run test:ui`. Chỉ dùng D1/R2 cục bộ dành cho dữ liệu giả lập; lần đầu script tạo không gian kiểm thử và nhập fixture. Các lần chạy lặp lại nhanh có thể chạm giới hạn đăng nhập. Tái tạo fixture từ Python bằng `python tests/cloudflare/generate_fixtures.py`.

Lệnh release tạo `releases/tkb-phanhieu-1.0.0-source.zip` và `SHA256SUMS.txt` từ danh sách file Git đã được stage/theo dõi. Không kèm cơ sở dữ liệu, file thật của trường, secret, môi trường Python hoặc `node_modules`. Push tag `v1.0.0` sẽ chạy workflow tạo GitHub Release sau khi kiểm thử đạt; tag không tự triển khai hoặc thay đổi D1.

## Excel và dữ liệu

Nhận `.xlsx` tối đa **15 MB**, tối đa **32 MB sau giải nén**, mỗi phần XML tối đa **4 MB**; các sheet TKB tối đa 300 hàng × 120 cột. File cần đủ Khối 1–5 và Chuyên ban theo bố cục cũ, chấp nhận tên sheet có khoảng trắng. Quy tắc tại [RULES.md](RULES.md).

Giới hạn giải nén của bản Cloudflare là 32 MB, giảm từ 80 MB của bản Python để phù hợp bộ nhớ runtime. Không tự thêm tiết ở ô trống hoặc đổi phân công chuyên ban. Lỗi lịch nguồn vẫn được hiển thị; không coi việc nhập thành công là xác nhận lịch đạt mọi quy tắc.

Dữ liệu Python hiện có trong `data/` không được tự tải lên Cloudflare hoặc đưa vào release. Khi triển khai không gian mới, tải Excel chính thức từ bản cũ rồi nhập vào bản mới; tạo lại tài khoản và lưu bản sao dữ liệu cũ nếu cần tra cứu lịch sử. Bản phát hành này chưa có công cụ chuyển toàn bộ SQLite/lịch sử đề xuất sang D1.

## Bản Python giữ để tham chiếu

`app.py`, `schedule.py`, các script Windows và bộ kiểm thử Python vẫn được giữ. Hướng dẫn cũ tại [docs/LOCAL_PYTHON.md](docs/LOCAL_PYTHON.md). Python và Cloudflare dùng hai kho dữ liệu riêng, không đồng bộ tự động.

Chi tiết thay đổi: [CHANGELOG.md](CHANGELOG.md). Phạm vi đã kiểm chứng: [docs/RELEASE_VERIFICATION.md](docs/RELEASE_VERIFICATION.md).
