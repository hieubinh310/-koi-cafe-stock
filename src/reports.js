import * as XLSX from "xlsx";
import { supabase } from "./supabase";
import { buildBook } from "./excel";
export async function all(table, select = "*", filter = q => q) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await filter(supabase.from(table).select(select)).order("id").range(i, i + 999);
    if (error) throw error;
    out.push(...data); if (data.length < 1000) return out;
  }
}
export const time = v => v ? new Date(v).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "";
export async function exportExcel(kind, { branchId, branches, people, from, to, user, notify }) {
  const who = id => people.find(p => p.id === id)?.full_name || "";
  const bn = id => branches.find(b => b.id === id)?.name || "";
  const cn = ["Chi nhánh", r => bn(r.branch_id)], item = ["Mặt hàng", r => r.inventory_items?.name], emp = ["Nhân viên", r => who(r.employee_id)];
  const day = k => ["Ngày", r => r[k]?.split("-").reverse().join("/")];
  const parts = ["Tiền mặt", "Chuyển khoản", "Chi phí huỷ", "Chi phí mua"].map((n, i) => [n, r => r[`revenue_part_${i + 1}`], "vnd"]);
  const R = {
    ca: ["Báo cáo ca làm", "shift_reports", "report_date", [day("report_date"), cn, ["Ca", r => r.shift_name], ["Rev", r => r.revenue, "vnd"], ...parts, ["TC", r => r.order_count, "num"], ["AC", r => r.order_count ? `${Math.round(r.revenue / r.order_count).toLocaleString("vi-VN")} đ` : "0 đ"], ["Tiền két", r => r.cash_in_till, "vnd"], ["Tiền đổi lẻ", r => r.change_float, "vnd"], ["Người lập", r => who(r.created_by)]]],
    doanhthu: ["Báo cáo doanh thu", "shift_reports", "report_date", [day("report_date"), cn, ["Ca", r => r.shift_name], ["Rev", r => r.revenue, "vnd"], ...parts, ["Chênh lệch", r => r.revenue - [1, 2, 3, 4].reduce((s, i) => s + Number(r[`revenue_part_${i}`]), 0), "vnd"]]],
    chiphi: ["Báo cáo chi phí trong ca", "shift_expenses", "expense_date", [day("expense_date"), cn, ["Ca", r => r.shift_name], ["Nội dung", r => r.description], ["Số tiền", r => r.amount, "vnd"], ["Người ghi", r => who(r.created_by)]]],
    kiemkho: ["Kiểm kho", "stock_counts", "created_at", [["Thời gian", r => time(r.created_at)], cn, item, ["Hệ thống", r => r.system_qty, "num"], ["Thực tế", r => r.actual_qty, "num"], ["Chênh lệch", r => r.difference, "num"]], "*,inventory_items(name)"],
    nhapxuat: ["Nhập – xuất kho", "stock_movements", "created_at", [["Thời gian", r => time(r.created_at)], cn, item, ["Nhập", r => r.type === "in" ? r.quantity : 0, "num"], ["Xuất", r => r.type === "out" ? r.quantity : 0, "num"], ["Ghi chú", r => r.note]], "*,inventory_items(name)"],
    chuyenkho: ["Chuyển kho", "transfers", "created_at", [["Mã phiếu", r => `CK${r.code}`], ["Từ", r => bn(r.from_branch)], ["Đến", r => bn(r.to_branch)], item, ["Số lượng", r => r.qty, "num"], ["Trạng thái", r => r.status], ["Tạo lúc", r => time(r.created_at)], ["Gửi lúc", r => time(r.sent_at)], ["Kết thúc", r => time(r.closed_at)]], "*,inventory_items(name)"],
    lich: ["Lịch làm việc", "work_schedules", "work_date", [day("work_date"), cn, emp, ["Bắt đầu", r => r.start_time], ["Kết thúc", r => r.end_time], ["Trạng thái", r => r.status]]],
    chamcong: ["Chấm công", "attendance", "work_date", [day("work_date"), cn, emp, ["Giờ vào", r => time(r.check_in)], ["Giờ ra", r => time(r.check_out)], ["Số giờ", r => r.check_in && r.check_out ? (new Date(r.check_out) - new Date(r.check_in)) / 36e5 : 0, "num"], ["Lý do sửa", r => r.edit_reason]]],
    nhanvien: ["Danh sách nhân viên", "profiles", null, [["Mã", r => r.code], ["Họ tên", r => r.full_name], cn, ["Điện thoại", r => r.phone], ["Chức vụ", r => r.position], ["Quyền", r => r.role], ["Ngày vào", r => r.start_date], ["Trạng thái", r => r.active ? "Đang làm" : "Ngừng"]]]
  };
  const [title, table, date, cols, select] = R[kind];
  try {
    const rows = await all(table, select, q => {
      if (branchId !== "all") q = table === "transfers" ? q.or(`from_branch.eq.${branchId},to_branch.eq.${branchId}`) : q.eq("branch_id", branchId);
      const ts = date === "created_at";
      if (date && from) q = q.gte(date, ts ? `${from}T00:00:00+07:00` : from);
      if (date && to) q = q.lte(date, ts ? `${to}T23:59:59.999+07:00` : to);
      return q;
    });
    const meta = [`Chi nhánh: ${branchId === "all" ? "Tất cả" : bn(branchId)}`, `Thời gian: ${from || "đầu"} đến ${to || "nay"}`, `Ngày xuất: ${time(new Date())} · Người xuất: ${who(user?.id) || user?.email}`];
    XLSX.writeFile(buildBook(title, meta, cols, rows), `koi-kafe-${kind}.xlsx`);
  } catch (e) { notify(e.message); }
}
