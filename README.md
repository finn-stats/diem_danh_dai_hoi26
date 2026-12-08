# Congress Check-in — Toán - Thống kê 2026

Bộ công cụ check-in cho **Đại hội Liên Chi hội Sinh viên khoa Toán - Thống kê 2026**, do **Đoàn - Hội khoa Toán - Thống kê** tổ chức.

Quy mô mục tiêu: khoảng 100 đại biểu.

## 1. Mô hình dữ liệu

- `Delegates` là **master list duy nhất** mà app Netlify đọc và cập nhật.
- Google Form ghi phản hồi vào một tab riêng trong cùng Google Spreadsheet. Apps Script đồng bộ phản hồi hợp lệ vào `Delegates`.
- Đại biểu đăng ký trực tiếp được BTC nhập thẳng vào `Delegates` với `registration_source = DIRECT`.
- Apps Script tạo `delegate_id` và `qr_token` cho từng dòng. QR chỉ chứa `qr_token`.
- Email automation hiện tại của BTC có thể tiếp tục sử dụng cột `qr_token` hoặc `qr_image_url`.

## 2. Các file trong project

- `public/`: giao diện web responsive, camera scanner, nhập mã thủ công, roster và dashboard.
- `netlify/functions/api.js`: Netlify Function làm cầu nối server-side đến Apps Script.
- `gas/Code.gs`: check-in API + tạo QR + đồng bộ Google Form.
- `delegates_template.csv`: hàng tiêu đề để tham khảo nếu chỉ cần tạo sheet nhanh.
- `netlify.toml`: cấu hình publish directory và Functions.

## 3. Tạo Google Sheet

1. Tải `Toan_Thong_Ke_Congress_Checkin_Template.xlsx` lên Google Drive.
2. Chọn **Open with → Google Sheets** và lưu thành Google Sheets.
3. Đổi tên tab danh sách master thành chính xác `Delegates` (ảnh hiện tại của bạn đang là `Delegates_Columns_Template.csv`; cần rename tab này).
4. Apps Script bản cập nhật chấp nhận cả header tiếng Anh (`delegate_id`) và các nhãn tiếng Việt thông dụng (`Mã đại biểu`). Không dùng hai cột khác tên nhưng cùng ý nghĩa trong một sheet.
5. `Delegates` là danh sách tổng. Các cột quan trọng với app gồm:

   `delegate_id`, `full_name`, `email`, `unit`, `position`, `delegate_type`, `qr_token`, `check_in_status`, `check_in_time`, `checked_in_by`.

Các cột bổ sung gồm `registration_source`, `registration_time`, `qr_image_url`, `qr_code`, `email_sent`, `email_sent_at`, `notes`. Nếu dùng tiếng Việt, các nhãn được hỗ trợ tương ứng là Nguồn đăng ký, Thời gian đăng ký, Đường dẫn QR, Ảnh QR, Đã gửi email, Thời gian gửi email, Ghi chú.

## 4. Nhận đăng ký từ Google Form

1. Mở Google Form → Responses → Link to Sheets / Select response destination.
2. Chọn **existing spreadsheet** vừa tạo ở bước 3.
3. Google Forms sẽ tạo một tab phản hồi, thường tên là `Form Responses 1`. Có thể đổi tên thành `Form_Responses`; Apps Script theo dõi sheet ID nên việc đổi tên không làm mất dấu các dòng đã đồng bộ.
4. Form nên bật thu thập email và có câu hỏi họ tên. Apps Script nhận diện các tiêu đề thông dụng:
   - Họ tên: `Full Name`, `Name`, `Họ và tên`, `Họ tên`, `Tên đại biểu`.
   - Email: `Email Address`, `Email`, `Địa chỉ email`, `Email liên hệ`.
   - Đơn vị: `Unit`, `Class`, `Đơn vị`, `Lớp`, `Đơn vị/Lớp`.
   - Chức vụ: `Position`, `Role`, `Chức vụ`, `Vai trò`.
   - Tư cách: `Delegate Type`, `Type`, `Tư cách`, `Tư cách đại biểu`, `Loại đại biểu`.
5. Nếu tiêu đề câu hỏi trong Form khác các tên trên, sửa danh sách alias trong `FORM_HEADERS` ở đầu `gas/Code.gs`.
6. Sau khi cài Apps Script, chạy `CONGRESS CHECK-IN → Install Form submit trigger`. Phản hồi mới sẽ được đồng bộ tự động.
7. Với phản hồi đã có trước đó, chạy `CONGRESS CHECK-IN → Sync Google Form responses now`.
8. Dòng thiếu họ tên/email hoặc trùng cả họ tên + email được ghi tại `Form_Import_Log`; nếu một email dùng cho nhiều họ tên khác nhau, các đại biểu vẫn được nhập nhưng có ghi chú để BTC rà soát người nhận email.

**Lưu ý:** Email automation của BTC nên đọc bản ghi đã đồng bộ trong `Delegates`, nơi `qr_token` đã được tạo. Không nên gửi mã QR từ raw response tab trước khi token được tạo.

## 5. Nhập đại biểu đăng ký trực tiếp

Nhập một dòng mới vào cuối tab `Delegates` và điền tối thiểu:

- `full_name`
- `email`
- `unit`
- `position`
- `delegate_type`
- `registration_source` = `DIRECT`

Có thể để trống `delegate_id`, `qr_token`, `qr_image_url`, `qr_code`, `check_in_status` và `registration_time`. Sau đó chạy menu **CONGRESS CHECK-IN → Generate missing IDs + QR tokens** để tạo tự động.

## 6. Tạo QR Code

Trong Google Sheets, sau khi cài script:

1. Reload trang Google Sheets.
2. Chọn menu **CONGRESS CHECK-IN → Generate missing IDs + QR tokens**.
3. Script sinh `DB001`, `DB002`... nếu chưa có ID; sinh một token ngẫu nhiên 20 ký tự nếu chưa có token.
4. Script điền `qr_image_url` và công thức `IMAGE()` vào cột `qr_code` để hiển thị QR preview.
5. QR code chỉ chứa token, không chứa tên, email, đơn vị hoặc thông tin riêng của đại biểu.

QR preview dùng API ảnh của goQR.me tại `api.qrserver.com`. QR token là chuỗi định danh ngẫu nhiên, không phải thông tin cá nhân. Nếu không muốn gọi dịch vụ QR bên thứ ba, email automation có thể tự render QR từ `qr_token` bằng thư viện tạo QR đang dùng.

**Không đổi `qr_token` sau khi đã gửi email.** Nếu cần cấp lại mã, phải cập nhật đồng thời dữ liệu master và gửi lại email mới.

## 7. Cài Apps Script

1. Trong Google Sheets, mở **Extensions → Apps Script**.
2. Dán toàn bộ nội dung `gas/Code.gs` vào `Code.gs`, lưu lại.
3. Quay lại spreadsheet và reload để thấy menu `CONGRESS CHECK-IN`.
4. Chạy `CONGRESS CHECK-IN → Generate missing IDs + QR tokens` lần đầu và cấp quyền khi được hỏi.
5. Nếu dùng Google Form, chạy thêm `Install Form submit trigger` và cấp quyền.
6. Trong Apps Script → Project Settings → Script Properties, thêm:
   - `SPREADSHEET_ID`: ID của Google Spreadsheet.
   - `SHEET_NAME`: `Delegates`.
   - `BRIDGE_KEY`: chuỗi bí mật ngẫu nhiên dài tối thiểu 32 ký tự.
   - `STAFF_PIN`: mã PIN riêng cho nhân viên check-in.
7. Chọn hàm `testSheetConnection` trong Apps Script và Run để kiểm tra kết nối.
8. Deploy → New deployment → Web app:
   - Execute as: **Me**.
   - Who has access: **Anyone**.
9. Sao chép URL `/exec` để cấu hình Netlify.

## 8. Kết nối app Netlify

**Lưu ý:** Kéo thả riêng thư mục `public/` lên Netlify Drop chỉ xuất bản giao diện demo tĩnh. Ảnh camera có thể hoạt động nhưng dữ liệu vẫn chỉ lưu trong trình duyệt; chưa ghi vào Google Sheets.

Để chạy LIVE MODE:

1. Trong `public/app.js`, đổi `DEMO_MODE: true` thành `DEMO_MODE: false`.
2. Deploy **project root** bằng Git hoặc Netlify CLI để Netlify triển khai cả `netlify/functions/api.js`; không chỉ deploy riêng `public/`.
3. Trong Netlify Site configuration → Environment variables, khai báo:
   - `GAS_WEB_APP_URL`: URL Web App `/exec` vừa triển khai.
   - `GAS_BRIDGE_KEY`: trùng với `BRIDGE_KEY` trong Apps Script.
4. Redeploy site.
5. Mở app, nhập `STAFF_PIN`. Roster sẽ được tải từ `Delegates`; mỗi lần quét QR hoặc nhập `delegate_id` / `qr_token`, Apps Script sẽ cập nhật `check_in_status`, `check_in_time`, `checked_in_by`.

## 9. Kiểm thử trước đại hội

- Dùng 3–5 đại biểu thử nghiệm trước khi nhập toàn bộ danh sách.
- Kiểm tra QR token và mã đại biểu đều check-in được.
- Quét cùng một QR hai lần: lần hai phải báo đã check-in, không ghi nhận lại.
- Mở app trên hai điện thoại và quét cùng một mã gần như đồng thời.
- Test mã không tồn tại, camera bị từ chối quyền và mạng yếu.
- Xuất một bản Excel dự phòng từ `Delegates` trước ngày tổ chức.

## 10. Lưu ý vận hành

- Google Sheets + Apps Script đủ phù hợp cho quy mô khoảng 100 đại biểu và vài thiết bị check-in, nhưng cần kiểm thử mạng tại địa điểm tổ chức.
- Chỉ BTC có quyền chỉnh sửa spreadsheet. Nhân viên check-in chỉ cần URL Netlify và `STAFF_PIN`.
- Không chia sẻ `BRIDGE_KEY` hoặc `STAFF_PIN` trong frontend, email đại biểu hay tài liệu công khai.
- Giữ nguyên tab `Delegates` và các header chính xác vì Apps Script và Netlify API cùng sử dụng cấu trúc này.
