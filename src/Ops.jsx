import React, { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { all, time } from "./reports";

const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monday = s => addDays(s, -((new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7));
const now = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const SLOTS = [["Sáng", "06:00", "12:00", 2, 3], ["Chiều–tối", "12:00", "22:30", 2, 2]];
const covers = (from, to, s) => from.slice(0, 5) <= s[1] && to.slice(0, 5) >= s[2];
const F = ({ label, type = "text", value, set, options, ...p }) => <label>{label}{options ?
  <select value={value ?? ""} onChange={e => set(e.target.value)} {...p}><option value="">Chọn...</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> :
  <input type={type} value={value ?? ""} onChange={e => set(e.target.value)} {...p} />}</label>;
const Table = ({ head, rows }) => <div className="table-wrap"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.length ? rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>) : <tr><td className="empty" colSpan={head.length}>Chưa có dữ liệu.</td></tr>}</tbody></table></div>;

export function Schedule({ branches, setBranchId, branchId, people, user, canManage, notify }) {
  const [week, setWeek] = useState(monday(now())), [shifts, setShifts] = useState([]), [avail, setAvail] = useState([]), [f, setF] = useState({}), [a, setA] = useState({});
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const staff = people.filter(p => p.branch_id === branchId && p.active !== false);
  async function load() {
    if (branchId === "all" || !branchId) return;
    const q = t => supabase.from(t).select("*").eq("branch_id", branchId).gte("work_date", week).lte("work_date", addDays(week, 6)).order("work_date");
    const [s, v] = await Promise.all([q("work_schedules"), q("availability")]);
    if (s.error || v.error) notify((s.error || v.error).message);
    setShifts(s.data || []); setAvail(v.data || []);
  }
  useEffect(() => { load(); }, [week, branchId]);
  const run = async req => { const { error } = await req; notify(error ? error.message : "Đã lưu."); load(); };
  if (branchId === "all") return <div className="panel"><h3>Chọn chi nhánh để xem lịch</h3>{branches.map(b => <p key={b.id}><button className="primary full" onClick={() => setBranchId(b.id)}>{b.name}</button></p>)}</div>;
  const nm = id => people.find(p => p.id === id)?.full_name || id.slice(0, 6);
  const warns = [];
  days.forEach(d => SLOTS.forEach(s => {
    const n = shifts.filter(x => x.work_date === d && covers(x.start_time, x.end_time, s)).length;
    if (n < s[3]) warns.push(`${d} ${s[0]}: thiếu (${n}/${s[4]})`);
    else if (n > s[4]) warns.push(`${d} ${s[0]}: thừa (${n}/${s[4]})`);
    else if (n < s[4]) warns.push(`${d} ${s[0]}: đủ tối thiểu, ưu tiên ${s[4]} người`);
  }));
  shifts.forEach((x, i) => {
    const own = avail.filter(v => v.employee_id === x.employee_id && v.work_date === x.work_date);
    if (!own.length) warns.push(`${x.work_date} ${x.emp_name}: chưa đăng ký rảnh`);
    else if (!own.some(v => v.from_time <= x.start_time && v.to_time >= x.end_time)) warns.push(`${x.work_date} ${x.emp_name}: vượt giờ đã đăng ký`);
    if (shifts.slice(i + 1).some(y => y.employee_id === x.employee_id && y.work_date === x.work_date && y.start_time < x.end_time && y.end_time > x.start_time)) warns.push(`${x.work_date} ${x.emp_name}: trùng lịch`);
  });
  function suggest() {
    const load_ = {}, add = [];
    shifts.forEach(x => load_[x.employee_id] = (load_[x.employee_id] || 0) + 1);
    days.forEach(d => SLOTS.forEach(s => {
      const busy = [...shifts, ...add].filter(x => x.work_date === d && x.start_time.slice(0, 5) < s[2] && x.end_time.slice(0, 5) > s[1]);
      const need = s[4] - [...shifts, ...add].filter(x => x.work_date === d && covers(x.start_time, x.end_time, s)).length;
      avail.filter(v => v.work_date === d && covers(v.from_time, v.to_time, s) && !busy.some(b => b.employee_id === v.employee_id))
        .sort((p, q) => (load_[p.employee_id] || 0) - (load_[q.employee_id] || 0)).slice(0, Math.max(need, 0))
        .forEach(v => { load_[v.employee_id] = (load_[v.employee_id] || 0) + 1; add.push({ branch_id: branchId, employee_id: v.employee_id, work_date: d, start_time: s[1], end_time: s[2], status: "draft", created_by: user.id }); });
    }));
    if (!add.length) return notify("Không có người phù hợp để gợi ý thêm.");
    run(supabase.from("work_schedules").insert(add));
  }
  const save = e => { e.preventDefault(); const row = { branch_id: branchId, employee_id: f.employee_id, work_date: f.work_date, start_time: f.start_time, end_time: f.end_time, created_by: user.id }; run(f.id ? supabase.from("work_schedules").update({ ...row, status: "draft" }).eq("id", f.id) : supabase.from("work_schedules").insert(row)); setF({}); };
  const set = (o, s) => k => ({ value: o[k], set: v => s({ ...o, [k]: v }), required: true });
  const A = set(a, setA), S = set(f, setF);
  return <>
    {canManage && <div className="panel"><F label="Chi nhánh" options={branches.map(b => [b.id, b.name])} value={branchId} set={v => v && setBranchId(v)} disabled={branches.length < 2} /></div>}
    <div className="panel"><F label="Tuần (chọn một ngày)" type="date" value={week} set={v => v && setWeek(monday(v))} /></div>
    <form className="panel" onSubmit={e => { e.preventDefault(); run(supabase.from("availability").insert({ ...a, branch_id: branchId, employee_id: user.id })); }}>
      <h3>Đăng ký giờ rảnh của tôi</h3><div className="form-grid"><F label="Ngày" type="date" {...A("work_date")} /><F label="Từ" type="time" {...A("from_time")} /><F label="Đến" type="time" {...A("to_time")} /></div><button className="primary">Đăng ký</button></form>
    <div className="panel"><h3>Đã đăng ký</h3><Table head={["Ngày", "Nhân viên", "Khung giờ", ""]} rows={avail.map(v => [v.work_date, nm(v.employee_id), `${v.from_time.slice(0, 5)}–${v.to_time.slice(0, 5)}`, <button className="small-secondary" onClick={() => run(supabase.from("availability").delete().eq("id", v.id))}>Bỏ</button>])} /></div>
    {canManage && <form className="panel" onSubmit={save}><h3>{f.id ? "Sửa ca" : "Thêm ca"}</h3><div className="form-grid"><F label="Nhân viên" options={staff.map(p => [p.id, p.full_name])} {...S("employee_id")} /><F label="Ngày" type="date" {...S("work_date")} /><F label="Bắt đầu" type="time" {...S("start_time")} /><F label="Kết thúc" type="time" {...S("end_time")} /></div>
      <button className="primary">Lưu ca</button> <button type="button" className="small-secondary" onClick={suggest}>Gợi ý lịch</button> <button type="button" className="small-secondary" onClick={() => run(supabase.from("work_schedules").update({ status: "pending" }).eq("branch_id", branchId).eq("status", "draft").gte("work_date", week).lte("work_date", addDays(week, 6)))}>Gửi duyệt</button> <button type="button" className="small-primary" onClick={() => run(supabase.rpc("koi_publish", { p_branch: branchId, p_monday: week }))}>Duyệt & công bố</button></form>}
    {canManage && warns.length > 0 && <div className="panel"><h3>Cảnh báo</h3>{warns.map((w, i) => <p key={i}>⚠️ {w}</p>)}</div>}
    <div className="panel"><h3>Lịch tuần</h3><Table head={["Ngày", "Nhân viên", "Giờ", "Trạng thái", ""]} rows={shifts.map(x => [x.work_date, x.emp_name, `${x.start_time.slice(0, 5)}–${x.end_time.slice(0, 5)}`, { draft: "Nháp", pending: "Chờ duyệt", published: "Đã công bố" }[x.status], canManage && <><button className="small-secondary" onClick={() => setF(x)}>Sửa</button> <button className="small-secondary" onClick={() => window.confirm("Xoá ca này?") && run(supabase.from("work_schedules").delete().eq("id", x.id))}>Xoá</button></>])} /></div>
  </>;
}

export function Employees({ people, branches, isOwner, notify, reload, onExport }) {
  const [f, setF] = useState({ active: true, role: "staff" });
  const P = k => ({ value: f[k], set: v => setF({ ...f, [k]: v }) });
  async function save(e) {
    e.preventDefault();
    const { error } = await supabase.rpc("koi_save_employee", { p_email: f.email || "", p: f });
    notify(error ? error.message : "Đã lưu hồ sơ."); if (!error) { setF({ active: true, role: "staff" }); reload(); }
  }
  return <>
    <form className="panel" onSubmit={save}><h3>{f.id ? "Sửa hồ sơ" : "Liên kết tài khoản mới"}</h3><div className="form-grid">
      {!f.id && <F label="Email tài khoản (đã tạo trong Supabase)" type="email" required {...P("email")} />}
      <F label="Mã NV" {...P("code")} /><F label="Họ tên" required {...P("full_name")} /><F label="Điện thoại" type="tel" {...P("phone")} /><F label="Chức vụ" {...P("position")} />
      <F label="Ngày vào làm" type="date" {...P("start_date")} /><F label="Ngày nghỉ hẳn" type="date" {...P("end_date")} />
      <F label="Chi nhánh" options={branches.map(b => [b.id, b.name])} disabled={!isOwner} {...P("branch_id")} />
      <F label="Quyền" options={[["staff", "Staff"], ["manager", "Manager"], ["owner", "Admin"]]} disabled={!isOwner} {...P("role")} />
      <F label="Trạng thái" options={[["true", "Đang làm"], ["false", "Ngừng làm / khoá"]]} value={String(f.active)} set={v => setF({ ...f, active: v !== "false" })} />
    </div><button className="primary">Lưu</button> {f.id && <button type="button" className="small-secondary" onClick={() => setF({ active: true, role: "staff" })}>Huỷ</button>} <button type="button" className="small-secondary" onClick={onExport}>Xuất Excel</button></form>
    <div className="panel"><Table head={["Mã", "Họ tên", "Chức vụ", "Quyền", "Trạng thái", ""]} rows={people.map(p => [p.code, p.full_name, p.position, p.role, p.active ? "Đang làm" : "Đã khoá", <button className="small-secondary" onClick={() => { setF(p); window.scrollTo(0, 0); }}>Sửa</button>])} /></div>
  </>;
}

export function Transfers({ branchId, branches, items, notify, reload }) {
  const [list, setList] = useState([]), [f, setF] = useState({});
  const load = () => supabase.from("transfers").select("*,inventory_items(name,unit)").order("code", { ascending: false }).limit(200).then(({ data, error }) => { if (error) notify(error.message); setList(data || []); });
  useEffect(() => { load(); }, []);
  const run = async (action, id, p) => { const { error } = await supabase.rpc("koi_transfer", { p_action: action, p_id: id, p }); notify(error ? error.message : "Đã cập nhật phiếu."); load(); reload(); };
  const P = k => ({ value: f[k], set: v => setF({ ...f, [k]: v }), required: true });
  const bn = id => branches.find(b => b.id === id)?.name;
  const opts = branches.map(b => [b.id, b.name]);
  const btn = (t, label) => <button key={label} className="small-secondary" onClick={() => window.confirm(`${label} phiếu CK${t.code}?`) && run({ Gửi: "ship", Huỷ: "cancel", "Đã nhận": "receive", "Từ chối": "reject" }[label], t.id, {})}>{label}</button>;
  const rows = list.filter(t => branchId === "all" || t.from_branch === branchId || t.to_branch === branchId);
  return <>
    <form className="panel" onSubmit={e => { e.preventDefault(); run("create", null, f); }}><div className="form-grid"><F label="Chi nhánh gửi" options={opts} {...P("from_branch")} /><F label="Chi nhánh nhận" options={opts} {...P("to_branch")} /><F label="Hàng hoá" options={items.map(i => [i.id, `${i.name} (${i.unit})`])} {...P("item_id")} /><F label="Số lượng" type="number" min="0.001" step="any" {...P("qty")} /><F label="Lý do" {...P("reason")} /></div><button className="primary">Tạo phiếu</button></form>
    <div className="panel"><Table head={["Phiếu", "Từ → Đến", "Hàng", "SL", "Trạng thái", "Thao tác"]} rows={rows.map(t => [`CK${t.code}`, `${bn(t.from_branch)} → ${bn(t.to_branch)}`, t.inventory_items?.name, t.qty, { pending: "Chờ gửi", shipping: "Đang chuyển", received: "Đã nhận", rejected: "Từ chối", cancelled: "Đã huỷ" }[t.status], t.status === "pending" ? [btn(t, "Gửi"), btn(t, "Huỷ")] : t.status === "shipping" ? [btn(t, "Đã nhận"), btn(t, "Từ chối")] : time(t.closed_at)])} /></div>
  </>;
}

export function AttendanceReport({ branchId, branches, people, notify }) {
  const [from, setFrom] = useState(`${now().slice(0, 7)}-01`), [to, setTo] = useState(now()), [by, setBy] = useState("person"), [rows, setRows] = useState([]), [pay, setPay] = useState([]), [logs, setLogs] = useState([]);
  useEffect(() => {
    const br = q => branchId === "all" ? q : q.eq("branch_id", branchId);
    Promise.all([
      all("attendance", "*", q => br(q).gte("work_date", from).lte("work_date", to)),
      supabase.from("employee_pay").select("*"),
      all("audit_logs", "*", q => br(q).eq("table_name", "attendance").eq("action", "UPDATE"))
    ]).then(([a, p, l]) => { setRows(a); setPay(p.data || []); setLogs(l); }).catch(e => notify(e.message));
  }, [from, to, branchId]);
  const nm = id => people.find(p => p.id === id)?.full_name || "—";
  const groups = {};
  rows.forEach(r => {
    const k = by === "day" ? r.work_date : by === "week" ? `Tuần ${monday(r.work_date)}` : by === "month" ? r.work_date.slice(0, 7) : by === "branch" ? branches.find(b => b.id === r.branch_id)?.name : nm(r.employee_id);
    const g = groups[k] ||= { n: 0, t: 0, o: 0, u: 0, days: new Set(), miss: 0 };
    g.n++; g.days.add(`${r.employee_id}${r.work_date}`);
    if (!r.check_in || !r.check_out) return g.miss++;
    const h = (new Date(r.check_out) - new Date(r.check_in)) / 36e5, c = pay.find(p => p.employee_id === r.employee_id);
    if (!c) g.u += h; else if (r.work_date < (c.official_date || addDays(c.probation_start, c.probation_days))) g.t += h; else g.o += h;
  });
  const edits = logs.filter(l => rows.some(r => r.id === l.row_id) && l.old_data?.edit_reason !== l.new_data?.edit_reason);
  return <>
    <div className="panel form-grid"><F label="Từ ngày" type="date" value={from} set={setFrom} /><F label="Đến ngày" type="date" value={to} set={setTo} /><F label="Nhóm theo" value={by} set={v => v && setBy(v)} options={[["person", "Nhân viên"], ["day", "Ngày"], ["week", "Tuần"], ["month", "Tháng / kỳ lương"], ["branch", "Chi nhánh"]]} /></div>
    <div className="panel"><Table head={["Nhóm", "Số ca", "Ngày công", "Tổng giờ", "Thử việc", "Chính thức", "Chưa cấu hình lương", "Thiếu vào/ra"]} rows={Object.entries(groups).map(([k, g]) => [k, g.n, g.days.size, (g.t + g.o + g.u).toFixed(2), g.t.toFixed(2), g.o.toFixed(2), g.u.toFixed(2), g.miss])} /></div>
    <div className="panel"><h3>Lịch sử điều chỉnh</h3><Table head={["Lúc", "Nhân viên", "Người điều chỉnh", "Lý do"]} rows={edits.map(l => [time(l.created_at), nm(l.new_data.employee_id), nm(l.actor), l.new_data.edit_reason])} /></div>
  </>;
}
