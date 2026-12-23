# Café Stock – Website quản lý kho quán cà phê

Starter project cho 3 chi nhánh, kiểm kho hàng tuần, nhân viên/quản lý nhập liệu và xuất Excel.

## Chạy thử giao diện
1. Cài Node.js LTS.
2. Giải nén thư mục.
3. Chạy:
   ```bash
   npm install
   npm run dev
   ```
4. Mở URL Vite in ra (thường là http://localhost:5173).

Mặc định khi chưa cấu hình Supabase, website chạy **chế độ demo** với dữ liệu mẫu. Dữ liệu demo chỉ nằm trong bộ nhớ trình duyệt và mất khi tải lại.

## Kết nối dữ liệu dùng chung
1. Tạo project tại https://supabase.com.
2. Mở SQL Editor, chạy toàn bộ `supabase/schema.sql`.
3. Vào Authentication > Users, tạo tài khoản cho nhân viên.
4. Thêm profile cho từng tài khoản trong SQL Editor, ví dụ:
   ```sql
   insert into public.profiles(id, full_name, role, branch_id)
   select id, 'Quản lý chi nhánh 1', 'manager',
          (select id from public.branches where name='Chi nhánh 1')
   from auth.users where email='manager@example.com';
   ```
   `role`: `owner`, `manager`, `staff`.
5. Sao chép Project URL và anon/publishable key vào `.env` (tạo từ `.env.example`).
6. Chạy lại `npm run dev`.

## Đưa website lên Internet
- Đẩy mã nguồn lên GitHub.
- Import repository trên Vercel hoặc Cloudflare Pages.
- Khai báo `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` trong Environment Variables.
- Deploy. Mọi người truy cập bằng URL được cấp.

## Tính năng trong bản khởi đầu
- Dashboard và cảnh báo dưới/ngang mức tồn tối thiểu.
- Danh mục nguyên liệu/vật tư.
- Kiểm kho tuần, tính chênh lệch và lưu lịch sử.
- Phiếu nhập/xuất, chặn xuất vượt tồn.
- Xuất Excel `.xlsx` gồm 3 sheet: Tồn kho, Lịch sử kiểm, Nhập xuất.
- Responsive cho điện thoại và máy tính.

## Lưu ý trước khi dùng thật
Đây là **bản khởi đầu để chạy thử**, chưa phải hệ thống production đã kiểm thử. Schema hiện tại dùng tồn kho dùng chung để minh họa; để vận hành 3 chi nhánh độc lập, cần hoàn thiện tồn theo từng chi nhánh (`branch_item_stock`) và chính sách RLS theo vai trò/chi nhánh. Cần kiểm thử quyền truy cập, backup, quy trình khóa kỳ kiểm kho và đối soát trước khi nhập dữ liệu thật. Không đưa service-role key lên frontend.
Cloudflare rebuild

## KOI KAFÉ – cập nhật vận hành
- Giao diện vận hành chính nằm trong ứng dụng React tại `/` (không dùng prototype `ui-preview` làm trang chính).
- Đã bổ sung màn hình đăng ký lịch rảnh và phiếu tổng kết lương; đã bỏ mục yêu cầu xin nghỉ khỏi menu mà không xóa bảng cũ trong database.
- SQL bổ sung nằm tại `supabase/migrations/20261223_koi_operations_additions.sql`. Sao lưu Supabase trước khi chạy migration. Migration chỉ bổ sung bảng/trigger/chính sách và đổi tên ba chi nhánh demo theo tên KOI; không xóa dữ liệu.
- Không chạy migration bằng frontend và tuyệt đối không đưa `service_role` key vào ứng dụng.

## SQL migration safety note

The migration in `supabase/migrations/20261223_koi_operations_additions.sql` is additive and preserves existing inventory values. The old `inventory_items.stock` is a shared legacy balance; it is snapshotted into `koi_legacy_stock_snapshot` and is deliberately not copied into all three branches. Branch balances start at zero and must be reconciled from real branch counts before normal branch stock operations. Do not run this migration over a database where a previous draft migration has already been applied without first comparing the live schema and policies.

## Bổ sung nghiệp vụ – follow-up migration
- File `supabase/migrations/20261223_koi_operations_followup.sql` bổ sung 4 thành phần đối soát doanh thu, tiền két, tiền đổi lẻ, AC tự tính, bảng lịch sử mức lương theo ngày hiệu lực và quy tắc khóa sửa dữ liệu ca/chi phí sau Chủ nhật.
- Chỉ chạy file này sau migration chính và sau khi xác nhận schema/policy đang chạy trên Supabase khớp với dự án. Không chạy nếu migration chính chưa được kiểm tra trên bản sao lưu.
- Bốn khoản doanh thu dùng tên trung tính `revenue_part_1` đến `revenue_part_4`; cần thống nhất nhãn nghiệp vụ trước khi đổi nhãn trên giao diện.
zzzz
## Bản mới nhất
Xem `BAN-GIAO.md` (thứ tự SQL, triển khai, phần còn thiếu). Thông tin "chế độ demo" và "bản khởi đầu" phía trên đã cũ.

- Bản hoàn thiện: chạy thêm `20261226_koi_ops.sql`; xem `BAN-GIAO.md`.
