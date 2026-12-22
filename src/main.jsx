import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import * as XLSX from "xlsx";
import {
  LayoutDashboard, ClipboardList, ArrowDownUp, Package, FileSpreadsheet,
  LogOut, Plus, Search, AlertTriangle, Menu, X, CalendarDays, Clock3,
  Wallet, CalendarOff, Users, ShieldAlert, CheckCircle2, RefreshCw
} from "lucide-react";
import { supabase, hasSupabase } from "./supabase";
import "./style.css";

const BRANCH_NAMES = ["CN Bảo Bình", "CN Bảo Hoà", "CN Long Giao"];
const money = n => new Intl.NumberFormat("vi-VN").format(Number(n || 0));
const today = () => new Date().toISOString().slice(0, 10);

const MODULES = {
  sales: {
    title: "Báo cáo bán hàng theo ca", table: "shift_reports", icon: FileSpreadsheet,
    fields: [
      ["report_date", "Ngày", "date"], ["shift_name", "Ca", "select", ["Ca A", "Ca B", "Ca C"]],
      ["revenue", "Doanh thu (đ)", "number"], ["order_count", "Số đơn", "number"], ["note", "Ghi chú", "text"]
    ], columns: ["report_date", "shift_name", "revenue", "order_count", "note"]
  },
  schedules: {
    title: "Lịch làm việc", table: "work_schedules", icon: CalendarDays,
    fields: [
      ["employee_id", "Mã nhân viên", "text"], ["work_date", "Ngày làm", "date"],
      ["start_time", "Giờ bắt đầu", "time"], ["end_time", "Giờ kết thúc", "time"], ["note", "Ghi chú", "text"]
    ], columns: ["employee_id", "work_date", "start_time", "end_time", "note"]
  },
  attendance: {
    title: "Chấm công", table: "attendance", icon: Clock3,
    fields: [
      ["employee_id", "Mã nhân viên", "text"], ["work_date", "Ngày", "date"],
      ["check_in", "Giờ vào (ISO hoặc để trống)", "text"], ["check_out", "Giờ ra (ISO hoặc để trống)", "text"], ["note", "Ghi chú", "text"]
    ], columns: ["employee_id", "work_date", "check_in", "check_out", "note"]
  },
  expenses: {
    title: "Chi phí trong ca", table: "shift_expenses", icon: Wallet,
    fields: [
      ["expense_date", "Ngày", "date"], ["shift_name", "Ca", "select", ["Ca A", "Ca B", "Ca C"]],
      ["description", "Nội dung chi", "text"], ["amount", "Số tiền (đ)", "number"], ["receipt_note", "Ghi chú / chứng từ", "text"]
    ], columns: ["expense_date", "shift_name", "description", "amount", "receipt_note"]
  },
  advances: {
    title: "Yêu cầu ứng lương", table: "advance_requests", icon: Wallet,
    fields: [["employee_id", "Mã nhân viên", "text"], ["amount", "Số tiền (đ)", "number"], ["reason", "Lý do", "text"]],
    columns: ["employee_id", "amount", "reason", "status", "created_at"], request: true
  },
  leaves: {
    title: "Yêu cầu xin nghỉ", table: "leave_requests", icon: CalendarOff,
    fields: [["employee_id", "Mã nhân viên", "text"], ["start_date", "Từ ngày", "date"], ["end_date", "Đến ngày", "date"], ["reason", "Lý do", "text"]],
    columns: ["employee_id", "start_date", "end_date", "reason", "status"], request: true
  },
  shiftRequests: {
    title: "Yêu cầu lịch làm việc", table: "schedule_requests", icon: CalendarDays,
    fields: [
      ["employee_id", "Mã nhân viên", "text"],
      ["request_type", "Loại yêu cầu", "select", ["change_shift", "request_shift", "day_off"]],
      ["requested_date", "Ngày", "date"], ["requested_start", "Giờ bắt đầu", "time"],
      ["requested_end", "Giờ kết thúc", "time"], ["reason", "Lý do", "text"]
    ], columns: ["employee_id", "request_type", "requested_date", "requested_start", "requested_end", "reason", "status"], request: true
  },
  violations: {
    title: "Lỗi / sai phạm cá nhân", table: "violations", icon: ShieldAlert,
    fields: [
      ["employee_id", "Mã nhân viên", "text"], ["violation_date", "Ngày", "date"],
      ["category", "Nhóm lỗi", "text"], ["description", "Mô tả", "text"],
      ["severity", "Mức độ", "select", ["minor", "medium", "serious"]]
    ], columns: ["employee_id", "violation_date", "category", "description", "severity"]
  }
};

function App() {
  const demo = !hasSupabase;
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("all");
  const [items, setItems] = useState([]);
  const [stockRows, setStockRows] = useState([]);
  const [moves, setMoves] = useState([]);
  const [counts, setCounts] = useState([]);
  const [moduleRows, setModuleRows] = useState({});
  const [tab, setTab] = useState("overview");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [itemForm, setItemForm] = useState({ name: "", unit: "cái", min_stock: "0", category: "Nguyên liệu" });
  const [moveForm, setMoveForm] = useState({ item_id: "", type: "in", quantity: "", note: "" });
  const [countForm, setCountForm] = useState({});
  const [moduleForm, setModuleForm] = useState({});

  const isOwner = profile?.role === "owner";
  const isManager = profile?.role === "manager";
  const canManage = isOwner || isManager;
  const selectedBranch = branches.find(b => b.id === branchId);
  const branchLabel = branchId === "all" ? "Tất cả chi nhánh" : selectedBranch?.name || "Chưa chọn chi nhánh";
  const canOperate = !demo && !!user && !!profile && branchId !== "all";

  const notify = useCallback(message => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 4000);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      setProfile(null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user || !supabase) return;
    let active = true;
    (async () => {
      const [{ data: p, error: pe }, { data: bs, error: be }] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).single(),
        supabase.from("branches").select("*").order("name")
      ]);
      if (!active) return;
      if (pe || !p) { notify("Không tìm thấy hồ sơ nhân viên. Hãy nhờ chủ quán cấp hồ sơ."); return; }
      if (be) { notify(be.message); return; }
      setProfile(p);
      setBranches(bs || []);
      if (p.role === "owner") setBranchId("all");
      else setBranchId(p.branch_id || "");
    })();
    return () => { active = false; };
  }, [user, notify]);

  const loadData = useCallback(async () => {
    if (!supabase || !user || !profile) return;
    setLoading(true);
    const branchFilter = query => branchId === "all" && isOwner ? query : query.eq("branch_id", branchId);
    try {
      const [its, stock, ms, cs] = await Promise.all([
        supabase.from("inventory_items").select("*").order("name"),
        branchFilter(supabase.from("branch_item_stock").select("branch_id,item_id,stock,branches(name),inventory_items(name,unit,min_stock,category)")),
        branchFilter(supabase.from("stock_movements").select("*,inventory_items(name,unit),branches(name)").order("created_at", { ascending: false }).limit(150)),
        branchFilter(supabase.from("stock_counts").select("*,inventory_items(name,unit),branches(name)").order("created_at", { ascending: false }).limit(150))
      ]);
      if (its.error) throw its.error;
      if (stock.error) throw stock.error;
      if (ms.error) throw ms.error;
      if (cs.error) throw cs.error;
      setItems(its.data || []);
      setStockRows(stock.data || []);
      setMoves(ms.data || []);
      setCounts(cs.data || []);

      const entries = await Promise.all(Object.entries(MODULES).map(async ([key, cfg]) => {
        let q = supabase.from(cfg.table).select("*").order("created_at", { ascending: false }).limit(150);
        q = branchFilter(q);
        const result = await q;
        if (result.error) throw result.error;
        return [key, result.data || []];
      }));
      setModuleRows(Object.fromEntries(entries));
    } catch (error) {
      notify(error.message || "Không tải được dữ liệu.");
    } finally {
      setLoading(false);
    }
  }, [user, profile, branchId, isOwner, notify]);

  useEffect(() => { if (user && profile && branchId) loadData(); }, [user, profile, branchId, loadData]);

  const stockForBranch = useMemo(() => {
    const map = new Map();
    stockRows.forEach(row => {
      const key = `${row.branch_id}:${row.item_id}`;
      map.set(key, row);
    });
    return map;
  }, [stockRows]);

  const visibleItems = useMemo(() => {
    const rows = items.map(item => {
      if (branchId === "all") {
        const matches = stockRows.filter(s => s.item_id === item.id);
        return { ...item, stock: matches.reduce((sum, r) => sum + Number(r.stock || 0), 0) };
      }
      const row = stockForBranch.get(`${branchId}:${item.id}`);
      return { ...item, stock: Number(row?.stock || 0) };
    });
    return rows.filter(i => i.name?.toLowerCase().includes(search.toLowerCase()) || i.category?.toLowerCase().includes(search.toLowerCase()));
  }, [items, stockRows, stockForBranch, branchId, search]);

  const lowStock = visibleItems.filter(i => Number(i.stock) <= Number(i.min_stock || 0));
  const currentModule = MODULES[tab];

  async function signIn(e) {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: loginPass });
    if (error) notify(error.message);
  }
  async function signOut() {
    await supabase.auth.signOut();
    setUser(null); setProfile(null); setBranchId("all");
  }
  async function addItem(e) {
    e.preventDefault();
    if (!canManage || branchId === "all") return notify("Chọn một chi nhánh cụ thể và dùng tài khoản quản lý/chủ quán.");
    const { error } = await supabase.from("inventory_items").insert({
      name: itemForm.name.trim(), unit: itemForm.unit.trim(),
      min_stock: Number(itemForm.min_stock || 0), category: itemForm.category, stock: 0
    });
    if (error) return notify(error.message);
    setItemForm({ name: "", unit: "cái", min_stock: "0", category: "Nguyên liệu" });
    setShowForm(false); notify("Đã thêm mặt hàng."); loadData();
  }
  async function saveMovement(e) {
    e.preventDefault();
    if (!canOperate) return notify("Chọn một chi nhánh cụ thể trước khi thao tác.");
    const qty = Number(moveForm.quantity);
    if (!moveForm.item_id || !Number.isFinite(qty) || qty <= 0) return notify("Kiểm tra mặt hàng và số lượng.");
    const { error } = await supabase.from("stock_movements").insert({
      branch_id: branchId, item_id: moveForm.item_id, type: moveForm.type,
      quantity: qty, note: moveForm.note, created_by: user.id
    });
    if (error) return notify(error.message);
    setMoveForm({ item_id: "", type: "in", quantity: "", note: "" });
    notify("Đã ghi nhận giao dịch kho."); loadData();
  }
  async function saveCount(item) {
    if (!canOperate) return notify("Chọn một chi nhánh cụ thể trước khi kiểm kho.");
    const actual = Number(countForm[item.id]);
    if (countForm[item.id] === undefined || countForm[item.id] === "" || !Number.isFinite(actual) || actual < 0)
      return notify("Nhập số lượng thực tế hợp lệ.");
    const stock = stockRows.find(r => r.branch_id === branchId && r.item_id === item.id);
    const systemQty = Number(stock?.stock || 0);
    const { error } = await supabase.from("stock_counts").insert({
      branch_id: branchId, item_id: item.id, system_qty: systemQty,
      actual_qty: actual, created_by: user.id
    });
    if (error) return notify(error.message);
    setCountForm(old => ({ ...old, [item.id]: "" }));
    notify("Đã lưu kiểm kho. Tồn chi nhánh được cập nhật qua trigger."); loadData();
  }
  async function submitModule(e) {
    e.preventDefault();
    if (!canOperate) return notify("Chọn một chi nhánh cụ thể trước khi gửi dữ liệu.");
    const cfg = currentModule;
    if (!cfg) return;
    const values = moduleForm;
    const row = { branch_id: branchId };
    cfg.fields.forEach(([key]) => {
      const value = values[key];
      if (value !== undefined && value !== "") row[key] = value;
    });
    if (cfg.request) row.employee_id = user.id;
    else row.created_by = user.id;
    if (tab === "attendance" && row.employee_id === user.id) {
      if (row.check_in) row.check_in = new Date(row.check_in).toISOString();
      if (row.check_out) row.check_out = new Date(row.check_out).toISOString();
    }
    if (["sales", "expenses", "violations"].includes(tab) && !row.created_by) row.created_by = user.id;
    const { error } = await supabase.from(cfg.table).insert(row);
    if (error) return notify(error.message);
    setModuleForm({}); setShowForm(false); notify("Đã lưu dữ liệu."); loadData();
  }
  async function reviewRequest(key, row, status) {
    if (!canManage) return notify("Chỉ chủ quán hoặc quản lý mới được duyệt.");
    const cfg = MODULES[key];
    const { error } = await supabase.from(cfg.table).update({
      status, manager_note: "", reviewed_by: user.id, reviewed_at: new Date().toISOString()
    }).eq("id", row.id);
    if (error) return notify(error.message);
    notify("Đã cập nhật trạng thái yêu cầu."); loadData();
  }
  function exportExcel() {
    const wb = XLSX.utils.book_new();
    const stockData = visibleItems.map(i => ({
      "Mặt hàng": i.name, "Danh mục": i.category, "Đơn vị": i.unit,
      "Tồn": i.stock, "Tồn tối thiểu": i.min_stock, "Chi nhánh": branchLabel
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockData), "Ton kho");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(counts.map(c => ({
      "Mặt hàng": c.inventory_items?.name, "Chi nhánh": c.branches?.name,
      "Tồn hệ thống": c.system_qty, "Thực tế": c.actual_qty, "Chênh lệch": c.difference,
      "Thời gian": c.created_at
    }))), "Kiem kho");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moves.map(m => ({
      "Mặt hàng": m.inventory_items?.name, "Chi nhánh": m.branches?.name,
      "Loại": m.type, "Số lượng": m.quantity, "Ghi chú": m.note, "Thời gian": m.created_at
    }))), "Nhap xuat");
    Object.entries(MODULES).forEach(([key, cfg]) => {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(moduleRows[key] || []), cfg.title.slice(0, 28));
    });
    XLSX.writeFile(wb, `cafe-stock-${today()}.xlsx`);
  }

  const nav = [
    ["overview", "Tổng quan", LayoutDashboard], ["inventory", "Danh mục kho", Package],
    ["count", "Kiểm kho", ClipboardList], ["movement", "Nhập – xuất", ArrowDownUp],
    ["sales", MODULES.sales.title, FileSpreadsheet], ["schedules", MODULES.schedules.title, CalendarDays],
    ["attendance", MODULES.attendance.title, Clock3], ["expenses", MODULES.expenses.title, Wallet],
    ["advances", MODULES.advances.title, Wallet], ["leaves", MODULES.leaves.title, CalendarOff],
    ["shiftRequests", MODULES.shiftRequests.title, CalendarDays], ["violations", MODULES.violations.title, ShieldAlert],
    ["reports", "Báo cáo & Excel", FileSpreadsheet]
  ];

  if (!demo && !user) return (
    <main className="login"><form className="login-card" onSubmit={signIn}>
      <img className="logo-image login-logo" src="/koi-kafe-logo.png" alt="KOI KAFÉ" /><h1>KOI KAFÉ</h1><p>Đăng nhập hệ thống quản lý KOI KAFÉ</p>
      <label>Email<input type="email" required value={loginEmail} onChange={e => setLoginEmail(e.target.value)} /></label>
      <label>Mật khẩu<input type="password" required value={loginPass} onChange={e => setLoginPass(e.target.value)} /></label>
      <button className="primary full">Đăng nhập</button><small>Liên hệ quản trị viên để được cấp tài khoản.</small>
      {notice && <p>{notice}</p>}
    </form></main>
  );

  return <div className="app">
    <aside className={`sidebar ${mobile ? "open" : ""}`}>
      <div className="brand"><img className="logo-image brand-logo" src="/koi-kafe-logo.png" alt="KOI KAFÉ" /><div><b>KOI KAFÉ</b><small>QUẢN LÝ VẬN HÀNH</small></div>
        <button className="mobile-close" onClick={() => setMobile(false)}><X /></button></div>
      <div className="nav-label">QUẢN LÝ</div>
      {nav.map(([id, label, Icon]) => <button key={id} className={`nav-item ${tab === id ? "active" : ""}`}
        onClick={() => { setTab(id); setShowForm(false); setMobile(false); }}><Icon size={18} />{label}</button>)}
      <div className="sidebar-bottom"><div className="user-mini"><div className="avatar">NV</div>
        <div><b>{user?.email || "Chế độ xem thử"}</b><small>{profile?.role || "Demo"}</small></div></div>
        {!demo && <button className="nav-item" onClick={signOut}><LogOut size={18} />Đăng xuất</button>}</div>
    </aside>

    <main className="main">
      <header><button className="menu-btn" onClick={() => setMobile(true)}><Menu /></button>
        <div><h2>{nav.find(n => n[0] === tab)?.[1] || "KOI KAFÉ"}</h2><p>Quản lý kho và vận hành cửa hàng</p></div>
        <div className="header-right">
          <select value={branchId} disabled={!isOwner} onChange={e => setBranchId(e.target.value)}>
            {isOwner && <option value="all">Tất cả chi nhánh</option>}
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select><span className="status-dot" /><span className="online">Đang hoạt động</span>
        </div>
      </header>

      {demo && <div className="demo-banner"><AlertTriangle size={17} /> Chế độ mẫu. Đăng nhập Supabase để sử dụng dữ liệu thật.</div>}
      {notice && <div className="toast">{notice}</div>}
      {loading && <div className="tip"><RefreshCw size={15} /> Đang đồng bộ dữ liệu...</div>}
      {isOwner && branchId === "all" && <div className="tip">Chế độ tổng hợp: chỉ xem dữ liệu. Chọn một chi nhánh để nhập liệu, kiểm kho hoặc duyệt yêu cầu.</div>}

      {tab === "overview" && <>
        <div className="welcome"><div><span className="eyebrow">BẢNG ĐIỀU KHIỂN</span><h1>Tổng quan vận hành</h1>
          <p>{branchLabel} · Giờ hoạt động 06:00–22:30</p></div>
          <button className="primary" onClick={() => setTab("count")}><ClipboardList size={17} /> Kiểm kho</button></div>
        <div className="stats">
          <Stat icon={Package} label="Mặt hàng" value={visibleItems.length} hint="Trong danh mục" />
          <Stat icon={AlertTriangle} label="Sắp hết hàng" value={lowStock.length} hint="Bằng hoặc dưới mức tối thiểu" warn />
          <Stat icon={ClipboardList} label="Lượt kiểm kho" value={counts.length} hint="Lịch sử đã ghi nhận" />
          <Stat icon={ArrowDownUp} label="Giao dịch kho" value={moves.length} hint="Nhập và xuất gần đây" />
        </div>
        <div className="panel"><div className="panel-head"><div><h3>Cảnh báo tồn kho</h3><p>Các mặt hàng cần chú ý</p></div>
          <button className="text-btn" onClick={() => setTab("inventory")}>Xem danh mục →</button></div><StockTable rows={lowStock} /></div>
        <div className="panel"><div className="panel-head"><div><h3>Hoạt động gần đây</h3><p>Các lần kiểm kho gần nhất</p></div></div><History rows={counts.slice(0, 8)} /></div>
      </>}

      {tab === "inventory" && <>
        <PageTitle title="Danh mục kho" desc="Danh mục mặt hàng dùng chung; tồn kho được theo dõi riêng từng chi nhánh."
          action={canManage && branchId !== "all" ? <button className="primary" onClick={() => setShowForm(v => !v)}><Plus size={17} /> Thêm mặt hàng</button> : null} />
        {showForm && <form className="panel add-form" onSubmit={addItem}>
          <label>Tên mặt hàng<input required value={itemForm.name} onChange={e => setItemForm({ ...itemForm, name: e.target.value })} /></label>
          <label>Đơn vị<input required value={itemForm.unit} onChange={e => setItemForm({ ...itemForm, unit: e.target.value })} /></label>
          <label>Danh mục<select value={itemForm.category} onChange={e => setItemForm({ ...itemForm, category: e.target.value })}><option>Nguyên liệu</option><option>Bao bì</option><option>Vật tư</option></select></label>
          <label>Tồn tối thiểu<input type="number" min="0" value={itemForm.min_stock} onChange={e => setItemForm({ ...itemForm, min_stock: e.target.value })} /></label>
          <button className="primary">Lưu mặt hàng</button></form>}
        <div className="toolbar"><div className="search"><Search size={17} /><input placeholder="Tìm tên hoặc danh mục..." value={search} onChange={e => setSearch(e.target.value)} /></div><span>{visibleItems.length} mặt hàng</span></div>
        <div className="panel"><StockTable rows={visibleItems} /></div>
      </>}

      {tab === "count" && <>
        <PageTitle title="Kiểm kho" desc="Nhập số lượng đếm thực tế. Chênh lệch được hệ thống tính tự động." />
        <div className="tip">Chu kỳ kiểm kho: hàng tuần. Tồn hệ thống lấy theo chi nhánh đang chọn.</div>
        <div className="panel"><div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Tồn hệ thống</th><th>Thực tế</th><th>Chênh lệch</th><th></th></tr></thead><tbody>
          {visibleItems.map(i => { const v = countForm[i.id]; const diff = v === undefined || v === "" ? null : Number(v) - Number(i.stock || 0);
            return <tr key={i.id}><td><b>{i.name}</b><small>{i.category}</small></td><td>{money(i.stock)} {i.unit}</td>
              <td><input className="qty-input" type="number" min="0" step="any" value={v ?? ""} onChange={e => setCountForm(old => ({ ...old, [i.id]: e.target.value }))} /></td>
              <td className={diff === null ? "muted" : diff < 0 ? "negative" : diff > 0 ? "positive" : "muted"}>{diff === null ? "—" : `${diff > 0 ? "+" : ""}${money(diff)} ${i.unit}`}</td>
              <td><button className="small-primary" disabled={!canOperate} onClick={() => saveCount(i)}>Lưu</button></td></tr>;
          })}
          {!visibleItems.length && <tr><td colSpan="5" className="empty">Không có mặt hàng.</td></tr>}
        </tbody></table></div></div>
      </>}

      {tab === "movement" && <>
        <PageTitle title="Nhập – xuất kho" desc="Mỗi giao dịch được ghi nhận theo chi nhánh." />
        <form className="panel movement-form" onSubmit={saveMovement}><h3>Tạo giao dịch</h3><div className="form-grid">
          <label>Loại giao dịch<select value={moveForm.type} onChange={e => setMoveForm({ ...moveForm, type: e.target.value })}><option value="in">Nhập kho</option><option value="out">Xuất kho</option></select></label>
          <label>Mặt hàng<select required value={moveForm.item_id} onChange={e => setMoveForm({ ...moveForm, item_id: e.target.value })}><option value="">Chọn mặt hàng</option>{items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select></label>
          <label>Số lượng<input required type="number" min="0.001" step="any" value={moveForm.quantity} onChange={e => setMoveForm({ ...moveForm, quantity: e.target.value })} /></label>
          <label>Ghi chú<input value={moveForm.note} onChange={e => setMoveForm({ ...moveForm, note: e.target.value })} /></label>
        </div><button className="primary" disabled={!canOperate}>Lưu giao dịch</button></form>
        <div className="panel"><div className="panel-head"><h3>Lịch sử giao dịch</h3></div><MovementTable rows={moves} /></div>
      </>}

      {currentModule && <>
        <PageTitle title={currentModule.title} desc={`Dữ liệu của ${branchLabel}.`} action={
          <button className="primary" onClick={() => setShowForm(v => !v)} disabled={!canOperate}><Plus size={17} /> Tạo mới</button>
        } />
        {showForm && <form className="panel movement-form" onSubmit={submitModule}>
          <div className="form-grid">{currentModule.fields.map(([key, label, type, options]) => <label key={key}>{label}
            {type === "select" ? <select required value={moduleForm[key] || ""} onChange={e => setModuleForm(old => ({ ...old, [key]: e.target.value }))}>
              <option value="">Chọn...</option>{options.map(o => <option key={o} value={o}>{o}</option>)}</select> :
              <input required={key !== "note" && key !== "receipt_note" && key !== "reason" && key !== "check_in" && key !== "check_out"}
                type={type} min={type === "number" ? "0" : undefined} value={moduleForm[key] || ""}
                onChange={e => setModuleForm(old => ({ ...old, [key]: e.target.value }))} />}
          </label>)}</div>
          <button className="primary">Lưu thông tin</button>
        </form>}
        <div className="panel"><DataTable rows={moduleRows[tab] || []} columns={currentModule.columns} request={currentModule.request}
          canManage={canManage} onReview={(row, status) => reviewRequest(tab, row, status)} /></div>
      </>}

      {tab === "reports" && <>
        <PageTitle title="Báo cáo & xuất Excel" desc="Xuất dữ liệu hiện có thành một tệp Excel." action={<button className="primary" onClick={exportExcel}><FileSpreadsheet size={17} /> Xuất Excel</button>} />
        <div className="stats"><Stat icon={Package} label="Mặt hàng" value={visibleItems.length} /><Stat icon={ClipboardList} label="Lượt kiểm" value={counts.length} /><Stat icon={ArrowDownUp} label="Giao dịch" value={moves.length} /><Stat icon={AlertTriangle} label="Cần bổ sung" value={lowStock.length} warn /></div>
        <div className="panel"><div className="panel-head"><div><h3>Báo cáo Excel</h3><p>Gồm tồn kho, lịch sử kiểm, nhập xuất và các module vận hành.</p></div></div></div>
      </>}
      <footer>KOI KAFÉ · QUẢN LÝ VẬN HÀNH · 06:00–22:30 · {new Date().getFullYear()}</footer>
    </main>
  </div>;
}

function PageTitle({ title, desc, action }) {
  return <div className="page-title"><div><h1>{title}</h1><p>{desc}</p></div>{action}</div>;
}
function Stat({ icon: Icon, label, value, hint, warn }) {
  return <div className="stat"><div className={`stat-icon ${warn ? "warning" : ""}`}><Icon size={20} /></div><div><span>{label}</span><strong>{value}</strong><small>{hint || " "}</small></div></div>;
}
function StockTable({ rows }) {
  return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Danh mục</th><th>Tồn hiện tại</th><th>Tồn tối thiểu</th><th>Trạng thái</th></tr></thead><tbody>
    {rows.length ? rows.map(i => <tr key={i.id}><td><b>{i.name}</b></td><td>{i.category}</td><td>{money(i.stock)} {i.unit}</td><td>{money(i.min_stock)} {i.unit}</td>
      <td>{Number(i.stock) <= Number(i.min_stock) ? <span className="tag danger">Sắp hết</span> : <span className="tag good">Bình thường</span>}</td></tr>) :
      <tr><td colSpan="5" className="empty">Không có dữ liệu cần hiển thị.</td></tr>}
  </tbody></table></div>;
}
function History({ rows }) {
  return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Chi nhánh</th><th>Tồn hệ thống</th><th>Thực tế</th><th>Chênh lệch</th><th>Thời gian</th></tr></thead><tbody>
    {rows.length ? rows.map(c => <tr key={c.id}><td>{c.inventory_items?.name}</td><td>{c.branches?.name || "—"}</td><td>{c.system_qty}</td><td>{c.actual_qty}</td>
      <td className={c.difference < 0 ? "negative" : c.difference > 0 ? "positive" : ""}>{c.difference > 0 ? "+" : ""}{c.difference}</td><td>{new Date(c.created_at).toLocaleString("vi-VN")}</td></tr>) :
      <tr><td colSpan="6" className="empty">Chưa có lượt kiểm kho nào.</td></tr>}
  </tbody></table></div>;
}
function MovementTable({ rows }) {
  return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Chi nhánh</th><th>Loại</th><th>Số lượng</th><th>Ghi chú</th><th>Thời gian</th></tr></thead><tbody>
    {rows.length ? rows.map(m => <tr key={m.id}><td>{m.inventory_items?.name}</td><td>{m.branches?.name || "—"}</td>
      <td><span className={`tag ${m.type === "in" ? "good" : "warning-tag"}`}>{m.type === "in" ? "Nhập kho" : "Xuất kho"}</span></td>
      <td>{money(m.quantity)}</td><td>{m.note || "—"}</td><td>{new Date(m.created_at).toLocaleString("vi-VN")}</td></tr>) :
      <tr><td colSpan="6" className="empty">Chưa có giao dịch.</td></tr>}
  </tbody></table></div>;
}
function DataTable({ rows, columns, request, canManage, onReview }) {
  const labels = {
    report_date: "Ngày", shift_name: "Ca", revenue: "Doanh thu", order_count: "Số đơn",
    employee_id: "Nhân viên (ID)", work_date: "Ngày làm", start_time: "Bắt đầu", end_time: "Kết thúc",
    check_in: "Giờ vào", check_out: "Giờ ra", note: "Ghi chú", expense_date: "Ngày chi",
    description: "Nội dung", amount: "Số tiền", receipt_note: "Chứng từ", reason: "Lý do",
    start_date: "Từ ngày", end_date: "Đến ngày", request_type: "Loại yêu cầu",
    requested_date: "Ngày yêu cầu", requested_start: "Bắt đầu", requested_end: "Kết thúc",
    category: "Nhóm lỗi", violation_date: "Ngày", severity: "Mức độ",
    status: "Trạng thái", created_at: "Thời gian"
  };
  return <div className="table-wrap"><table><thead><tr>{columns.map(c => <th key={c}>{labels[c] || c}</th>)}{request && canManage && <th>Duyệt</th>}</tr></thead><tbody>
    {rows.length ? rows.map(row => <tr key={row.id}>{columns.map(c => <td key={c}>{c === "revenue" || c === "amount" ? money(row[c]) : c === "created_at" ? new Date(row[c]).toLocaleString("vi-VN") : String(row[c] ?? "—")}</td>)}
      {request && canManage && <td>{row.status === "pending" ? <div className="review-actions"><button className="small-primary" onClick={() => onReview(row, "approved")}>Duyệt</button><button className="small-secondary" onClick={() => onReview(row, "rejected")}>Từ chối</button></div> : row.status}</td>}</tr>) :
      <tr><td colSpan={columns.length + (request && canManage ? 1 : 0)} className="empty">Chưa có dữ liệu.</td></tr>}
  </tbody></table></div>;
}
createRoot(document.getElementById("root")).render(<App />);
