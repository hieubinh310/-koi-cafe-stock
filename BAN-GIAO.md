# KOI KAFÉ – Bàn giao (cập nhật mới nhất)

## Cài đặt Supabase
1. Sao lưu database, thử trước trên một project test.
2. SQL Editor, chạy theo thứ tự: `schema.sql` (CHỈ với project mới) → `20261223_..._additions.sql` → `20261223_..._followup.sql` → `20261224_koi_security.sql` → `20261225_koi_payroll_reports.sql` → `20261226_koi_ops.sql`.
   File additions xoá và tạo lại policy: nếu đã chạy rồi thì KHÔNG chạy lại, chỉ chạy các file còn thiếu.
3. Tạo user trong Authentication, rồi thêm dòng `profiles` (id, full_name, role owner/manager/staff, branch_id).
4. Tạo `.env` từ `.env.example` (chỉ dùng anon key).

## Cập nhật GitHub từ iPhone
Trong app Tệp, chạm vào ZIP để giải nén. Trên Safari mở repo → Add file → Upload files, chọn file theo đúng thư mục (`src`, `supabase/migrations`), rồi Commit.

## Cloudflare Pages (đẩy mã bằng Git trên máy tính)
`git add . && git commit -m "KOI update" && git push`. Pages: build `npm run build`, output `dist`, khai báo 2 biến `VITE_SUPABASE_*`.
Nếu mã nằm trong thư mục con của repo thì đặt Root directory tương ứng.

## Cài trên iPhone
Mở link bằng Safari → Chia sẻ → Thêm vào MH chính.

**Trạng thái SQL:** mình không truy cập được Supabase của bạn nên không biết file nào đã chạy. Kiểm tra bằng câu này trong SQL Editor (true = đã chạy):
```sql
select to_regclass('public.branch_item_stock') is not null as additions,
 to_regclass('public.payroll_rate_periods') is not null as followup,
 to_regclass('public.audit_logs') is not null as security_1224,
 to_regclass('public.payslips') is not null as payroll_1225,
 to_regclass('public.transfers') is not null as ops_1226;
```
Chỉ chạy các file còn false, đúng thứ tự. Không chạy lại file additions. Chạy SQL xong mới đẩy code mới.

## Thay đổi database của 20261226
Thêm cột hồ sơ trong `profiles`, số điện thoại chi nhánh, trạng thái lịch; bảng `availability`, `transfers`; hàm lưu nhân viên, công bố lịch, chuyển kho; chặn tài khoản đã khoá.

## Tài khoản
Tạo/đặt lại mật khẩu trong Supabase → Authentication → Users (trong app không làm được vì cần service role key). Sau đó Admin vào "Nhân viên & tài khoản" liên kết theo email; mức lương đặt ở "Tính lương". Khoá trong app chặn mọi dữ liệu; muốn chặn cả đăng nhập thì ban user trong Supabase. Nên tắt tự đăng ký (Allow new users to sign up).

## Đã làm
Báo cáo ca (Rev 4 khoản, sửa, lịch sử, duyệt), chấm công, lương, ứng lương; lịch (đăng ký, gợi ý, cảnh báo, gửi duyệt, công bố); hồ sơ nhân viên, phân quyền, khoá; chuyển kho; báo cáo giờ công; Excel; PWA.
Quy tắc: công bố yêu cầu mỗi khung tối thiểu 2 người; sửa ca đã công bố sẽ đưa ca về nháp (cần công bố lại). Đăng ký rảnh và lịch cũ kiểu "Thứ" vẫn còn trong database nhưng không hiển thị.

## Kiểm thử
- Local: `npm run build` thành công; hàm tạo Excel được mở lại bằng openpyxl (tiêu đề, tổng, định dạng VND) với dữ liệu thử.
- PostgreSQL local (auth giả lập): các migration chạy được; phép thử phân quyền, lương, lịch, chuyển kho, khoá tài khoản.
- CHƯA: Supabase thật, bấm thử giao diện, iPhone, file Excel xuất từ dữ liệu thật.

## Hạn chế còn lại
- Danh sách trên màn hình kho/báo cáo vẫn giới hạn 150 dòng (Excel thì lấy đủ).
- Chấm công không có bước "duyệt" riêng; nhân viên vốn không sửa được giờ, quản lý sửa phải ghi lý do.
- Lịch sử đổi lịch lưu trong `audit_logs`, chưa có màn hình xem.
- Yêu cầu đổi lịch được duyệt không tự sửa lịch; quản lý sửa ca rồi công bố lại.
- Chưa có nút "điều chỉnh kho" riêng (dùng kiểm kho hoặc phiếu nhập/xuất kèm ghi chú).
