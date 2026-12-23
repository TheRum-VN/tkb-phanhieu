# Triển khai TKB Phân hiệu trên Cloudflare Pages

Từ 1.1.0, Vercel là hướng dẫn mặc định ở README. Với Cloudflare, dùng `npm run dev:cloudflare` để chạy cục bộ và `npm run deploy:cloudflare` để deploy CLI. Các cấu hình binding D1/R2 bên dưới vẫn áp dụng.

## 1. Chuẩn bị

Cần Git, Node.js 22.19 trở lên, tài khoản GitHub sở hữu repository và tài khoản Cloudflare đã bật R2. Bản ứng dụng cần Workers Paid để đủ CPU cho scrypt và đọc/ghi Excel; cấu hình đặt trần 30.000 ms/request. Không tự bật gói trả phí bằng mã nguồn hoặc lệnh build.

Pages phục vụ `dist/`, Functions lấy mã từ `functions/`. Chỉ `/api/*` gọi Functions. `cloudflare/` chứa API và xử lý lịch; D1 lưu tài khoản, phiên, đề xuất và JSON lịch, còn R2 lưu Excel. Không dùng Flask/SQLite của máy cá nhân trong luồng deploy.

```powershell
npm ci
npx wrangler login
```

## 2. Tạo dữ liệu production và preview

```powershell
npx wrangler d1 create tkb-phanhieu
npx wrangler d1 create tkb-phanhieu-preview
npx wrangler r2 bucket create tkb-phanhieu-workbooks
npx wrangler r2 bucket create tkb-phanhieu-workbooks-preview
```

Lấy hai UUID D1 từ kết quả tạo, rồi chạy với giá trị thật:

```powershell
npm run configure -- --database-id <UUID-PRODUCTION> --preview-database-id <UUID-PREVIEW>
npm run db:migrate:remote
npx wrangler d1 migrations apply tkb-phanhieu-preview --env preview --remote
```

Không dùng chung D1 hoặc R2 giữa production và preview. `env.preview` trong `wrangler.jsonc` đã đặt tên tài nguyên riêng. Chưa tạo preview thì tắt preview deployment trong Pages; không thay UUID preview bằng UUID production.

Migrations phải được áp dụng chủ động trước khi đưa phiên bản yêu cầu schema mới vào sử dụng. Build không tự chạy migration vào production. ID D1 và tên bucket là cấu hình tài nguyên, có thể commit; `TKB_SETUP_TOKEN` là secret, không commit.

## 3. Đẩy mã lên GitHub

Repository cục bộ đã có nhánh `main` và remote `origin` trỏ đến `https://github.com/TheRum-VN/tkb-phanhieu.git`. Kiểm tra trước khi push:

```powershell
git status
git remote -v
npm run check
git add .
git commit -m "Configure Cloudflare Pages resources"
git push -u origin main
```

Nếu bản bàn giao đã có commit, chỉ cần commit phần cấu hình UUID vừa sửa rồi push. Không force push nếu repository có lịch sử mới. Không commit `data/`, `.dev.vars`, file sao lưu hoặc thông tin đăng nhập.

## 4. Kết nối Pages với GitHub

Trong Cloudflare dashboard: **Workers & Pages → Create application → Pages → Import an existing Git repository**, chọn `TheRum-VN/tkb-phanhieu` và đặt:

| Trường | Giá trị |
|---|---|
| Project name | `tkb-phanhieu` |
| Production branch | `main` |
| Framework | `None` |
| Root directory | Trống |
| Build command | `npm run build` |
| Output directory | `dist` |
| Environment variable | `NODE_VERSION=22` |

Giữ `wrangler.jsonc` ở gốc repository để Pages nhận binding `DB` và `WORKBOOKS`. Không chọn `static` làm output: đường dẫn tài nguyên và API của bản này cần kết quả build.

Trong **Settings → Variables and Secrets**, thêm secret **`TKB_SETUP_TOKEN`** cho production, giá trị ngẫu nhiên ít nhất 32 ký tự. Preview dùng secret khác. Không đặt secret này trong biến build công khai hoặc file JS giao diện. Sau khi đổi secret/binding, tạo deployment mới để cấu hình có hiệu lực.

Có thể tạo chuỗi trên máy bằng:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Pages tạo URL `https://tkb-phanhieu.pages.dev` nếu tên khả dụng. Mỗi lần push `main`, Pages tự build và deploy. Pull request/nhánh preview dùng dữ liệu riêng theo cấu hình preview. Cloudflare phải được cấp quyền truy cập repository này trong GitHub integration.

## 5. Khởi tạo và kiểm tra sau deploy

1. Mở URL deployment bằng HTTPS. Trang khách tải được, không có side-menu chỉnh sửa.
2. Chọn **Thiết lập ban đầu**, nhập `TKB_SETUP_TOKEN`, tên trường, người quản lý và mật khẩu mới cho `thanhkthp2`.
3. Nhập Excel chính thức của trường. Kiểm tra đủ sáu tab và đọc các lỗi/cảnh báo từ lịch nguồn.
4. Tải lại Excel chính thức, mở bằng Excel và đối chiếu nội dung/định dạng.
5. Tạo tài khoản giáo viên; xác nhận được gửi đề xuất, không được nhập/duyệt/quản lý tài khoản.
6. Tạo đề xuất nhỏ hợp lệ, duyệt bằng quản lý, kiểm tra phiên bản tăng và file cũ vẫn tải được.
7. Mở cửa sổ riêng chưa đăng nhập; xác nhận lịch mới đã cập nhật và không thấy dữ liệu đề xuất/tài khoản.

Khi đã có tài khoản đầu tiên, API không cho thiết lập lại không gian. Có thể xóa secret thiết lập sau đó; lần triển khai không gian trống mới cần đặt lại. Cookie production là HttpOnly, Secure, SameSite=Lax; API chống CSRF, kiểm tra quyền tại máy chủ và không cache phản hồi riêng tư.

## 6. Sao lưu và vận hành

- Sao lưu D1 và **toàn bộ object R2** cùng một mốc dữ liệu. D1 chỉ giữ khóa R2; sao lưu riêng D1 không đủ để phục hồi Excel. Dùng D1 export/Time Travel và công cụ R2 phù hợp tài khoản. Không bật lifecycle tự xóa thư mục `versions/`.
- Các object Excel không bị ghi đè. Mỗi bản mới có UUID riêng, D1 công bố phiên bản bằng giao dịch có kiểm tra phiên bản gốc. Hai lượt duyệt/nhập cùng gốc chỉ có một lượt thành công.
- R2 và D1 không có giao dịch chung. Nếu lỗi mạng sau khi lưu R2 nhưng trước khi xác nhận D1, có thể tồn tại object chưa được tham chiếu; giữ lại để đối chiếu trước khi dọn. API không xóa object khi chưa biết D1 đã commit hay chưa.
- Đổi quyền, tên đăng nhập, mật khẩu hoặc khóa tài khoản sẽ vô hiệu hóa phiên cũ. Phiên có hạn tối đa 8 giờ.
- Rollback deployment chỉ đổi mã, không phục hồi D1/R2. Kiểm tra tương thích migration trước khi rollback. Từ 1.1.0 có thêm migration upload_tickets; Cloudflare vẫn dùng luồng multipart và không phát token Blob.
- Thử file thật và tải dự kiến trên staging/preview trước khi dùng chính thức; kiểm thử cục bộ không xác minh quota, tên miền hay cấu hình tài khoản production.

## 7. Tạo GitHub Release

```powershell
npm run release
git tag -a v1.1.0 -m "TKB Phân hiệu v1.1.0"
git push origin v1.1.0
```

Workflow `release.yml` kiểm tra tag khớp `package.json`, chạy kiểm thử và tạo GitHub Release kèm ZIP mã nguồn/checksum. ZIP là **mã nguồn**, không phải gói upload bằng Pages dashboard. Để deploy dùng Git integration ở trên hoặc `npm run deploy:cloudflare` sau khi đã cấu hình tài nguyên; đừng tạo project Direct Upload nếu đang cần Git integration.

Tài liệu gốc: [Pages static deployment](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/), [Functions configuration](https://developers.cloudflare.com/pages/functions/wrangler-configuration/), [D1 batch transactions](https://developers.cloudflare.com/d1/worker-api/d1-database/), [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/).
