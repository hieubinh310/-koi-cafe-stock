import * as XLSX from "xlsx";
// cols: [tiêu đề, hàm lấy giá trị, "vnd" | "num" | undefined]
export function buildBook(title, meta, cols, rows) {
  const data = rows.map(r => cols.map(([, get, t]) => t ? Number(get(r) || 0) : get(r) ?? ""));
  const total = cols.map(([, , t], i) => t ? data.reduce((s, d) => s + d[i], 0) : i === 0 ? "Tổng cộng" : "");
  const ws = XLSX.utils.aoa_to_sheet([[`KOI KAFÉ – ${title}`], ...meta.map(m => [m]), [], cols.map(c => c[0]), ...data, total]);
  const first = meta.length + 3;
  [...data, total].forEach((d, r) => cols.forEach(([, , t], c) => { const cell = ws[XLSX.utils.encode_cell({ r: first + r, c })]; if (t && cell) cell.z = t === "vnd" ? '#,##0 "đ"' : "#,##0.##"; }));
  ws["!cols"] = cols.map(() => ({ wch: 18 }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Bao cao"); return wb;
}
