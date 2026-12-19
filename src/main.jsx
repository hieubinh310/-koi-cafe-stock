import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import * as XLSX from "xlsx";
import { supabase, hasSupabase } from "./supabase";
import { LayoutDashboard, ClipboardList, ArrowDownUp, Package, FileSpreadsheet, Users, LogOut, Plus, Search, AlertTriangle, Menu, X } from "lucide-react";
import "./style.css";

const starter = [
  ["Cà phê hạt", "g", 3000, 1800, "Nguyên liệu"],
  ["Sữa đặc", "lon", 15, 12, "Nguyên liệu"],
  ["Sữa tươi", "hộp", 12, 8, "Nguyên liệu"],
  ["Trà lài", "g", 2000, 1400, "Nguyên liệu"],
  ["Đường", "kg", 8, 5, "Nguyên liệu"],
  ["Ly PP95", "cái", 500, 350, "Bao bì"],
  ["Nắp PP95", "cái", 500, 340, "Bao bì"],
  ["Ống hút", "cái", 500, 420, "Bao bì"]
].map((x,i)=>({id:`demo-${i}`,name:x[0],unit:x[1],min_stock:x[2],stock:x[3],category:x[4]}));
const branches = ["Chi nhánh 1","Chi nhánh 2","Chi nhánh 3"];
const money = n => new Intl.NumberFormat("vi-VN").format(Number(n||0));
function App(){
  const [user,setUser]=useState(null), [profile,setProfile]=useState(null), [branch,setBranch]=useState(branches[0]);
  const [items,setItems]=useState(starter), [tab,setTab]=useState("overview"), [counts,setCounts]=useState([]);
  const [moves,setMoves]=useState([]), [search,setSearch]=useState(""), [notice,setNotice]=useState("");
  const [showAdd,setShowAdd]=useState(false), [mobile,setMobile]=useState(false), [loading,setLoading]=useState(false);
  const [loginEmail,setLoginEmail]=useState(""), [loginPass,setLoginPass]=useState("");
  const [form,setForm]=useState({name:"",unit:"cái",min_stock:0,category:"Nguyên liệu"});
  const [moveForm,setMoveForm]=useState({item_id:"",type:"in",qty:"",note:""});
  const [countForm,setCountForm]=useState({});
  const demo=!hasSupabase;

  useEffect(()=>{
    if(!supabase) return;
    supabase.auth.getSession().then(({data})=>setUser(data.session?.user||null));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,session)=>setUser(session?.user||null));
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    if(!user || !supabase) return;
    (async()=>{
      const {data:p}=await supabase.from("profiles").select("*").eq("id",user.id).single();
      setProfile(p);
      if(p?.branch_id){const {data:b}=await supabase.from("branches").select("*").eq("id",p.branch_id).single();if(b)setBranch(b.name);}
      await loadData();
    })();
  },[user]);
  async function loadData(){
    if(!supabase)return;
    setLoading(true);
    const [{data:bs},{data:its},{data:ms},{data:cs}]=await Promise.all([
      supabase.from("branches").select("*").order("name"),
      supabase.from("inventory_items").select("*").order("name"),
      supabase.from("stock_movements").select("*,inventory_items(name,unit),branches(name)").order("created_at",{ascending:false}).limit(100),
      supabase.from("stock_counts").select("*,inventory_items(name,unit),branches(name)").order("created_at",{ascending:false}).limit(100)
    ]);
    if(bs?.length && !profile?.branch_id)setBranch(bs[0].name);
    if(its)setItems(its);
    if(ms)setMoves(ms);
    if(cs)setCounts(cs);
    setLoading(false);
  }
  const selectedBranch=branches.includes(branch)?branch:branch;
  const low=items.filter(i=>Number(i.stock||0)<=Number(i.min_stock||0));
  const filtered=items.filter(i=>i.name.toLowerCase().includes(search.toLowerCase())||i.category?.toLowerCase().includes(search.toLowerCase()));
  const canChooseBranch=demo || profile?.role==="owner" || profile?.role==="manager";
  function msg(s){setNotice(s);setTimeout(()=>setNotice(""),3500);}
  async function signIn(e){e.preventDefault();const {error}=await supabase.auth.signInWithPassword({email:loginEmail,password:loginPass});if(error)msg(error.message);}
  async function signOut(){await supabase.auth.signOut();setUser(null);setProfile(null);}
  async function addItem(e){
    e.preventDefault();
    const row={...form,min_stock:Number(form.min_stock),stock:0,branch_id:null};
    if(demo)setItems(old=>[...old,{...row,id:crypto.randomUUID()}]);
    else {const {error}=await supabase.from("inventory_items").insert(row);if(error)return msg(error.message);await loadData();}
    setForm({name:"",unit:"cái",min_stock:0,category:"Nguyên liệu"});setShowAdd(false);msg("Đã thêm mặt hàng.");
  }
  async function saveMovement(e){
    e.preventDefault();const item=items.find(i=>i.id===moveForm.item_id);const qty=Number(moveForm.qty);
    if(!item||qty<=0)return msg("Vui lòng chọn mặt hàng và nhập số lượng hợp lệ.");
    const delta=moveForm.type==="in"?qty:-qty;
    if(demo){setItems(old=>old.map(i=>i.id===item.id?{...i,stock:Math.max(0,Number(i.stock||0)+delta)}:i));setMoves(old=>[{id:crypto.randomUUID(),type:moveForm.type,quantity:qty,note:moveForm.note,item_name:item.name,created_at:new Date().toISOString()},...old]);}
    else {const {error}=await supabase.from("stock_movements").insert({item_id:item.id,branch_id:profile.branch_id,type:moveForm.type,quantity:qty,note:moveForm.note,created_by:user.id});if(error)return msg(error.message);await loadData();}
    setMoveForm({item_id:"",type:"in",qty:"",note:""});msg("Đã ghi nhận giao dịch kho.");
  }
  async function saveCount(item){
    const actual=Number(countForm[item.id]);
    if(!Number.isFinite(actual)||actual<0)return msg("Số lượng thực tế không hợp lệ.");
    if(demo){
      const diff=actual-Number(item.stock||0);
      setCounts(old=>[{id:crypto.randomUUID(),item_name:item.name,system_qty:item.stock,actual_qty:actual,difference:diff,created_at:new Date().toISOString(),branch_name:branch},...old]);
      setItems(old=>old.map(i=>i.id===item.id?{...i,stock:actual}:i));
    } else {
      const {error}=await supabase.from("stock_counts").insert({item_id:item.id,branch_id:profile.branch_id,system_qty:item.stock,actual_qty:actual,created_by:user.id});
      if(error)return msg(error.message);
      const {error:e2}=await supabase.from("inventory_items").update({stock:actual}).eq("id",item.id);
      if(e2)return msg(e2.message);await loadData();
    }
    setCountForm(old=>({...old,[item.id]:""}));msg("Đã lưu kết quả kiểm kho.");
  }
  function exportExcel(){
    const stockRows=items.map(i=>({"Mặt hàng":i.name,"Danh mục":i.category,"Đơn vị":i.unit,"Tồn hệ thống":i.stock,"Mức tồn tối thiểu":i.min_stock,"Cảnh báo":Number(i.stock)<=Number(i.min_stock)?"Sắp hết":"Bình thường","Chi nhánh":branch}));
    const countRows=counts.map(c=>({"Mặt hàng":c.item_name||c.inventory_items?.name,"Chi nhánh":c.branch_name||c.branches?.name||branch,"Tồn hệ thống":c.system_qty,"Thực tế":c.actual_qty,"Chênh lệch":c.difference,"Thời gian":new Date(c.created_at).toLocaleString("vi-VN")}));
    const moveRows=moves.map(m=>({"Mặt hàng":m.item_name||m.inventory_items?.name,"Loại":m.type==="in"?"Nhập":"Xuất","Số lượng":m.quantity,"Ghi chú":m.note,"Thời gian":new Date(m.created_at).toLocaleString("vi-VN")}));
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(stockRows),"Tồn kho");
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(countRows),"Lịch sử kiểm");
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(moveRows),"Nhập xuất");
    XLSX.writeFile(wb,`bao-cao-kho-${new Date().toISOString().slice(0,10)}.xlsx`);
  }
  const nav=[["overview","Tổng quan",LayoutDashboard],["inventory","Danh mục kho",Package],["count","Kiểm kho tuần",ClipboardList],["movement","Nhập – xuất",ArrowDownUp],["reports","Báo cáo & Excel",FileSpreadsheet]];
  if(!demo&&!user)return <main className="login"><form className="login-card" onSubmit={signIn}><div className="logo">CS</div><h1>Café Stock</h1><p>Đăng nhập hệ thống quản lý kho</p><label>Email<input type="email" required value={loginEmail} onChange={e=>setLoginEmail(e.target.value)}/></label><label>Mật khẩu<input type="password" required value={loginPass} onChange={e=>setLoginPass(e.target.value)}/></label><button className="primary full">Đăng nhập</button><small>Liên hệ quản trị viên để được cấp tài khoản.</small></form></main>;
  return <div className="app">
    <aside className={`sidebar ${mobile?"open":""}`}><div className="brand"><div className="logo">CS</div><div><b>Café Stock</b><small>INVENTORY SYSTEM</small></div><button className="mobile-close" onClick={()=>setMobile(false)}><X/></button></div>
      <div className="nav-label">MENU</div>{nav.map(([id,label,Icon])=><button key={id} className={`nav-item ${tab===id?"active":""}`} onClick={()=>{setTab(id);setMobile(false)}}><Icon size={18}/>{label}</button>)}
      <div className="sidebar-bottom"><div className="user-mini"><div className="avatar">NV</div><div><b>{user?.email||"Chế độ xem thử"}</b><small>{profile?.role||"Demo"}</small></div></div>{!demo&&<button className="nav-item" onClick={signOut}><LogOut size={18}/>Đăng xuất</button>}</div>
    </aside>
    <main className="main"><header><button className="menu-btn" onClick={()=>setMobile(true)}><Menu/></button><div><h2>{nav.find(n=>n[0]===tab)?.[1]}</h2><p>Quản lý tồn kho và vận hành cửa hàng</p></div><div className="header-right"><select value={branch} disabled={!canChooseBranch} onChange={e=>setBranch(e.target.value)}>{branches.map(b=><option key={b}>{b}</option>)}</select><span className="status-dot"/> <span className="online">Đang hoạt động</span></div></header>
      {demo&&<div className="demo-banner"><AlertTriangle size={17}/> Bạn đang xem dữ liệu mẫu. Kết nối Supabase để lưu dữ liệu thật và đồng bộ giữa các chi nhánh.</div>}
      {notice&&<div className="toast">{notice}</div>}
      {tab==="overview"&&<><div className="welcome"><div><span className="eyebrow">BẢNG ĐIỀU KHIỂN</span><h1>Tổng quan kho hàng</h1><p>Theo dõi tình hình nguyên liệu và vật tư của {branch.toLowerCase()}.</p></div><button className="primary" onClick={()=>setTab("count")}><ClipboardList size={17}/> Bắt đầu kiểm kho</button></div>
        <div className="stats"><Stat icon={Package} label="Tổng mặt hàng" value={items.length} hint="Trong danh mục hiện tại"/><Stat icon={AlertTriangle} label="Sắp hết hàng" value={low.length} hint="Bằng hoặc dưới tồn tối thiểu" warn/><Stat icon={ClipboardList} label="Lượt kiểm kho" value={counts.length} hint="Lịch sử đã ghi nhận"/><Stat icon={ArrowDownUp} label="Giao dịch kho" value={moves.length} hint="Nhập và xuất gần đây"/></div>
        <div className="panel"><div className="panel-head"><div><h3>Cảnh báo tồn kho</h3><p>Các mặt hàng cần chú ý</p></div><button className="text-btn" onClick={()=>setTab("inventory")}>Xem danh mục →</button></div><StockTable rows={low}/></div>
        <div className="panel"><div className="panel-head"><div><h3>Hoạt động gần đây</h3><p>Các lần kiểm kho gần nhất</p></div></div><History rows={counts.slice(0,5)}/></div>
      </>}
      {tab==="inventory"&&<><div className="page-title"><div><h1>Danh mục kho</h1><p>Quản lý nguyên liệu, bao bì và mức tồn tối thiểu.</p></div><button className="primary" onClick={()=>setShowAdd(!showAdd)}><Plus size={17}/> Thêm mặt hàng</button></div>
        {showAdd&&<form className="panel add-form" onSubmit={addItem}><label>Tên mặt hàng<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Đơn vị<input required value={form.unit} onChange={e=>setForm({...form,unit:e.target.value})}/></label><label>Danh mục<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option>Nguyên liệu</option><option>Bao bì</option><option>Vật tư</option></select></label><label>Tồn tối thiểu<input type="number" min="0" value={form.min_stock} onChange={e=>setForm({...form,min_stock:e.target.value})}/></label><button className="primary">Lưu mặt hàng</button></form>}
        <div className="toolbar"><div className="search"><Search size={17}/><input placeholder="Tìm tên hoặc danh mục..." value={search} onChange={e=>setSearch(e.target.value)}/></div><span>{filtered.length} mặt hàng</span></div><div className="panel"><StockTable rows={filtered}/></div>
      </>}
      {tab==="count"&&<><div className="page-title"><div><h1>Kiểm kho tuần</h1><p>Nhập số lượng đếm thực tế. Hệ thống tự tính chênh lệch.</p></div><span className="pill">Chu kỳ: Hàng tuần</span></div><div className="tip">Gợi ý: thực hiện kiểm kho vào cùng một ngày mỗi tuần để dễ đối chiếu.</div><div className="panel"><div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Tồn hệ thống</th><th>Thực tế đếm</th><th>Chênh lệch dự kiến</th><th></th></tr></thead><tbody>{items.map(i=>{const v=countForm[i.id];const d=v===""||v===undefined?null:Number(v)-Number(i.stock||0);return <tr key={i.id}><td><b>{i.name}</b><small>{i.category}</small></td><td>{money(i.stock)} {i.unit}</td><td><input className="qty-input" type="number" min="0" step="any" placeholder="Nhập số lượng" value={v??""} onChange={e=>setCountForm(old=>({...old,[i.id]:e.target.value}))}/></td><td className={d===null?"muted":d<0?"negative":d>0?"positive":"muted"}>{d===null?"—":(d>0?"+":"")+money(d)+" "+i.unit}</td><td><button className="small-primary" onClick={()=>saveCount(i)}>Lưu</button></td></tr>})}</tbody></table></div></div></>}
      {tab==="movement"&&<><div className="page-title"><div><h1>Nhập – xuất kho</h1><p>Ghi nhận hàng nhập mới hoặc xuất dùng trong vận hành.</p></div></div><form className="panel movement-form" onSubmit={saveMovement}><h3>Tạo giao dịch</h3><div className="form-grid"><label>Loại giao dịch<select value={moveForm.type} onChange={e=>setMoveForm({...moveForm,type:e.target.value})}><option value="in">Nhập kho</option><option value="out">Xuất kho</option></select></label><label>Mặt hàng<select required value={moveForm.item_id} onChange={e=>setMoveForm({...moveForm,item_id:e.target.value})}><option value="">Chọn mặt hàng</option>{items.map(i=><option value={i.id} key={i.id}>{i.name} ({i.unit})</option>)}</select></label><label>Số lượng<input required type="number" min="0.001" step="any" value={moveForm.qty} onChange={e=>setMoveForm({...moveForm,qty:e.target.value})}/></label><label>Ghi chú<input value={moveForm.note} onChange={e=>setMoveForm({...moveForm,note:e.target.value})} placeholder="Ví dụ: nhập hàng từ nhà cung cấp"/></label></div><button className="primary">Lưu giao dịch</button></form><div className="panel"><div className="panel-head"><h3>Lịch sử giao dịch</h3></div><MovementTable rows={moves}/></div></>}
      {tab==="reports"&&<><div className="page-title"><div><h1>Báo cáo & xuất Excel</h1><p>Tải dữ liệu tồn kho, lịch sử kiểm và giao dịch thành một tệp Excel.</p></div><button className="primary" onClick={exportExcel}><FileSpreadsheet size={17}/> Xuất Excel</button></div><div className="stats"><Stat icon={Package} label="Mặt hàng" value={items.length}/><Stat icon={ClipboardList} label="Lượt kiểm" value={counts.length}/><Stat icon={ArrowDownUp} label="Giao dịch" value={moves.length}/><Stat icon={AlertTriangle} label="Cần bổ sung" value={low.length} warn/></div><div className="panel"><div className="panel-head"><div><h3>Nội dung tệp Excel</h3><p>Mỗi nhóm dữ liệu nằm trong một sheet riêng.</p></div></div><div className="export-list"><div><FileSpreadsheet/><span><b>Tồn kho</b><small>Danh sách mặt hàng, số lượng, mức tồn tối thiểu</small></span></div><div><ClipboardList/><span><b>Lịch sử kiểm</b><small>Tồn hệ thống, số đếm thực tế và chênh lệch</small></span></div><div><ArrowDownUp/><span><b>Nhập xuất</b><small>Loại giao dịch, số lượng, ghi chú và thời gian</small></span></div></div></div></>}
      <footer>Café Stock · Hệ thống quản lý kho nội bộ · {new Date().getFullYear()}</footer>
    </main>
  </div>
}
function Stat({icon:Icon,label,value,hint,warn}){return <div className="stat"><div className={`stat-icon ${warn?"warning":""}`}><Icon size={20}/></div><div><span>{label}</span><strong>{value}</strong><small>{hint||" "}</small></div></div>}
function StockTable({rows}){return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Danh mục</th><th>Tồn hiện tại</th><th>Tồn tối thiểu</th><th>Trạng thái</th></tr></thead><tbody>{rows.length?rows.map(i=><tr key={i.id}><td><b>{i.name}</b></td><td>{i.category}</td><td>{money(i.stock)} {i.unit}</td><td>{money(i.min_stock)} {i.unit}</td><td>{Number(i.stock)<=Number(i.min_stock)?<span className="tag danger">Sắp hết</span>:<span className="tag good">Bình thường</span>}</td></tr>):<tr><td colSpan="5" className="empty">Không có dữ liệu cần hiển thị.</td></tr>}</tbody></table></div>}
function History({rows}){return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Chi nhánh</th><th>Tồn hệ thống</th><th>Thực tế</th><th>Chênh lệch</th><th>Thời gian</th></tr></thead><tbody>{rows.length?rows.map((c,i)=><tr key={c.id||i}><td>{c.item_name||c.inventory_items?.name}</td><td>{c.branch_name||c.branches?.name||"—"}</td><td>{c.system_qty}</td><td>{c.actual_qty}</td><td className={c.difference<0?"negative":c.difference>0?"positive":""}>{c.difference>0?"+":""}{c.difference}</td><td>{new Date(c.created_at).toLocaleString("vi-VN")}</td></tr>):<tr><td colSpan="6" className="empty">Chưa có lượt kiểm kho nào.</td></tr>}</tbody></table></div>}
function MovementTable({rows}){return <div className="table-wrap"><table><thead><tr><th>Mặt hàng</th><th>Loại</th><th>Số lượng</th><th>Ghi chú</th><th>Thời gian</th></tr></thead><tbody>{rows.length?rows.map((m,i)=><tr key={m.id||i}><td>{m.item_name||m.inventory_items?.name}</td><td><span className={`tag ${m.type==="in"?"good":"warning-tag"}`}>{m.type==="in"?"Nhập kho":"Xuất kho"}</span></td><td>{money(m.quantity)}</td><td>{m.note||"—"}</td><td>{new Date(m.created_at).toLocaleString("vi-VN")}</td></tr>):<tr><td colSpan="5" className="empty">Chưa có giao dịch.</td></tr>}</tbody></table></div>}
createRoot(document.getElementById("root")).render(<App/>);
