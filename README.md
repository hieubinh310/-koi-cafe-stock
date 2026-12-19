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
