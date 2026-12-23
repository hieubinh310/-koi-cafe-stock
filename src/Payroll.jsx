import React, { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "./supabase";

const vnd = n => `${Number(n || 0).toLocaleString("vi-VN")} đ`;
const lastMonth = () => { const d = new Date(); d.setDate(0); return d.toLocaleDateString("en-CA").slice(0, 7); };
const ST = { draft: "Nháp", pending: "Chờ duyệt", closed: "Đã chốt" };
const EXTRA = [["bonus","Thưởng"],["allowance","Phụ cấp"],["adj_up","Điều chỉnh tăng"],["adj_down","Điều chỉnh giảm"]];
const CFG = [["probation_rate","Lương thử việc/giờ","number"],["official_rate","Lương chính thức/giờ","number"],["probation_start","Bắt đầu thử việc","date"],["probation_days","Số ngày thử việc","number"],["official_date","Ngày chính thức (có thể trống)","date"]];

export default function Payroll({ people, branchId, branchName, canManage, isOwner, notify }) {
  const [month, setMonth] = useState(lastMonth), [slips, setSlips] = useState([]), [emp, setEmp] = useState(""), [cfg, setCfg] = useState({});
  const name = id => people.find(p => p.id === id)?.full_name || "Tôi";
  async function load() {
    if (!supabase) return;
    let q = supabase.from("payslips").select("*").eq("month", `${month}-01`);
    if (branchId !== "all") q = q.eq("branch_id", branchId);
    const { data, error } = await q; if (error) notify(error.message); setSlips(data || []);
  }
  useEffect(() => { load(); }, [month, branchId]);
  useEffect(() => { setCfg({ probation_days: 15 }); if (emp) supabase.from("employee_pay").select("*").eq("employee_id", emp).maybeSingle().then(({ data }) => data && setCfg(data)); }, [emp]);
  const done = error => { notify(error ? error.message : "Đã lưu."); load(); };
  const run = async (id, action = "calc") => {
    const reason = action === "reopen" ? window.prompt("Lý do mở khoá") : null;
    if (action === "reopen" && !reason) return;
    done((await supabase.rpc("koi_payroll", { p_emp: id, p_month: `${month}-01`, p_action: action, p_reason: reason })).error);
  };
  const saveCfg = async e => { e.preventDefault(); done((await supabase.from("employee_pay").upsert({ ...cfg, official_date: cfg.official_date || null, employee_id: emp, branch_id: branchId })).error); };
  function excel() {
    const head = [["KOI KAFÉ – BẢNG LƯƠNG"], [`Chi nhánh: ${branchName} · Kỳ: ${month}`], [], ["Nhân viên","Giờ thử việc","Giờ chính thức","Lương giờ",...EXTRA.map(x => x[1]),"Ứng lương","Thực nhận","Trạng thái"]];
    const rows = slips.map(s => [name(s.employee_id), +s.hours_trial, +s.hours_official, +s.base, ...EXTRA.map(([k]) => +s[k]), +s.advance, +s.net, ST[s.status]]);
    const total = ["Tổng cộng", ...Array.from({ length: 9 }, (_, i) => rows.reduce((t, r) => t + r[i + 1], 0))];
    const ws = XLSX.utils.aoa_to_sheet([...head, ...rows, total]);
    Object.values(ws).forEach(c => { if (c?.t === "n") c.z = "#,##0.##"; });
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Luong"); XLSX.writeFile(wb, `koi-kafe-luong-${month}.xlsx`);
  }
  return <>
    <div className="panel form-grid"><label>Kỳ lương<input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
      {canManage && <button className="primary" onClick={excel} disabled={!slips.length}>Xuất Excel</button>}</div>
    {canManage && branchId !== "all" && <form className="panel" onSubmit={saveCfg}><div className="form-grid">
      <label>Nhân viên<select required value={emp} onChange={e => setEmp(e.target.value)}><option value="">Chọn...</option>{people.filter(p => p.branch_id === branchId).map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
      {CFG.map(([k, l, t]) => <label key={k}>{l}<input type={t} min="0" required={k !== "official_date"} value={cfg[k] ?? ""} onChange={e => setCfg({ ...cfg, [k]: e.target.value })} /></label>)}
    </div><button className="primary">Lưu mức lương</button> <button type="button" className="small-primary" disabled={!emp} onClick={() => run(emp)}>Tính lương</button></form>}
    {slips.map(s => <div className="panel" key={s.id + s.status + s.net}><h3>{name(s.employee_id)} · {ST[s.status]} · {vnd(s.net)}</h3>
      <p>Thử việc {s.hours_trial} giờ, chính thức {s.hours_official} giờ · Lương giờ {vnd(s.base)} · Ứng {vnd(s.advance)}{s.open_records > 0 && ` · ⚠️ ${s.open_records} lượt chấm công thiếu`}</p>
      <div className="form-grid">{EXTRA.map(([k, l]) => <label key={k}>{l}<input type="number" min="0" defaultValue={s[k]} disabled={!canManage || s.status === "closed"} onBlur={async e => +e.target.value !== +s[k] && done((await supabase.from("payslips").update({ [k]: +e.target.value }).eq("id", s.id)).error)} /></label>)}</div>
      {canManage && (s.status !== "closed" ? <><button className="small-secondary" onClick={() => run(s.employee_id)}>Tính lại</button> <button className="small-secondary" onClick={() => run(s.employee_id, "pending")}>Gửi duyệt</button> <button className="small-primary" onClick={() => run(s.employee_id, "closed")}>Chốt</button></> : isOwner && <button className="small-secondary" onClick={() => run(s.employee_id, "reopen")}>Mở khoá</button>)}
    </div>)}
    {!slips.length && <div className="panel empty">Chưa có phiếu lương trong kỳ.</div>}
  </>;
}
