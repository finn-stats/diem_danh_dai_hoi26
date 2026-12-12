/* Congress Check-in - frontend prototype.
 * DEMO_MODE=true: uses local sample data stored in this browser.
 * Production: set DEMO_MODE=false and deploy the Netlify Function + Apps Script bridge.
 */
const APP_CONFIG = {
  DEMO_MODE: false,
  EVENT_NAME: 'Đại hội Liên Chi hội Sinh viên khoa Toán - Thống kê 2026',
  EVENT_SUBTITLE: 'Đoàn - Hội khoa Toán - Thống kê',
  API_PATH: '/.netlify/functions/api'
};

const DEMO_KEY = 'congress_checkin_demo_v1';
const demoSeed = [
  {delegate_id:'DB001',full_name:'Nguyễn Minh Anh',unit:'Ban Chấp hành Liên chi Đoàn',position:'Bí thư',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-001',check_in_status:'CHECKED_IN',check_in_time:'08:02:14',checked_in_by:'Quầy 01',gender:'Nam',ethnicity:'Kinh',religion:'Không',date_of_birth:'14/03/2003'},
  {delegate_id:'DB002',full_name:'Trần Quốc Bảo',unit:'Chi Đoàn Khoa Toán - Thống kê',position:'Đại biểu',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-002',check_in_status:'CHECKED_IN',check_in_time:'08:04:32',checked_in_by:'Quầy 01',gender:'Nam',ethnicity:'Kinh',religion:'Phật giáo',date_of_birth:'02/11/2004'},
  {delegate_id:'DB003',full_name:'Lê Hoàng Phúc',unit:'Chi Hội Sinh viên',position:'Liên chi Hội trưởng',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-003',check_in_status:'CHECKED_IN',check_in_time:'08:06:08',checked_in_by:'Quầy 02',gender:'Nữ',ethnicity:'Tày',religion:'Không',date_of_birth:'22/07/2003'},
  {delegate_id:'DB004',full_name:'Phạm Ngọc Hà',unit:'Lớp Toán tài chính K49',position:'Lớp trưởng',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-004',check_in_status:'PENDING',check_in_time:'',checked_in_by:'',gender:'Nữ',ethnicity:'Kinh',religion:'Công giáo',date_of_birth:'09/01/2005'},
  {delegate_id:'DB005',full_name:'Võ Nhật Nam',unit:'Lớp Toán kinh tế K49',position:'Đại biểu',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-005',check_in_status:'PENDING',check_in_time:'',checked_in_by:'',gender:'Nam',ethnicity:'Kinh',religion:'Không',date_of_birth:'30/05/2004'},
  {delegate_id:'DB006',full_name:'Đặng Thảo Vy',unit:'Ban Tổ chức',position:'Thành viên BTC',delegate_type:'Khách mời',qr_token:'DEMO-QR-006',check_in_status:'PENDING',check_in_time:'',checked_in_by:'',gender:'Nữ',ethnicity:'Kinh',religion:'Không',date_of_birth:'18/09/2002'},
  {delegate_id:'DB007',full_name:'Bùi Gia Huy',unit:'Lớp Thống kê K49',position:'Đại biểu',delegate_type:'Đại biểu chính thức',qr_token:'DEMO-QR-007',check_in_status:'PENDING',check_in_time:'',checked_in_by:'',gender:'Nam',ethnicity:'Khmer',religion:'Phật giáo',date_of_birth:'05/02/2005'},
  {delegate_id:'DB008',full_name:'Ngô Khánh Linh',unit:'Ban Chấp hành Liên chi Đoàn',position:'Phó Bí thư',delegate_type:'Khách mời',qr_token:'DEMO-QR-008',check_in_status:'PENDING',check_in_time:'',checked_in_by:'',gender:'Nữ',ethnicity:'Kinh',religion:'Không',date_of_birth:''}
];

let delegates = [];
let activeFilter = 'all';
let verifyScope = 'registered'; // 'registered' = all Delegates rows, 'checked' = only CHECKED_IN rows
let scanner = null;
let scannerRunning = false;
let toastTimer = null;
let latestScanned = null;

const $ = (id) => document.getElementById(id);

function clone(value){ return JSON.parse(JSON.stringify(value)); }
function readDemoData(){
  try { const saved = localStorage.getItem(DEMO_KEY); return saved ? JSON.parse(saved) : clone(demoSeed); }
  catch { return clone(demoSeed); }
}
function saveDemoData(){ localStorage.setItem(DEMO_KEY, JSON.stringify(delegates)); }
function nowTime(){ return new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}); }
function initials(name){ return (name||'?').trim().split(/\s+/).slice(-2).map(s=>s[0]||'').join('').toUpperCase(); }
function escapeHtml(value){ return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function showToast(message){
  const el=$('toast'); el.textContent=message; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),3200);
}
function tokenFromQr(raw){
  const text=String(raw||'').trim();
  try {
    if(/^https?:\/\//i.test(text)){
      const url=new URL(text);
      return url.searchParams.get('qr_token') || url.searchParams.get('token') || url.searchParams.get('id') || text;
    }
  } catch {}
  return text;
}

async function apiRequest(action, payload={}){
  const response=await fetch(APP_CONFIG.API_PATH,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...payload})
  });
  const data=await response.json().catch(()=>({ok:false,message:'Phản hồi từ máy chủ không hợp lệ.'}));
  if(!response.ok || data.ok===false) throw new Error(data.message||`Lỗi kết nối (${response.status})`);
  return data;
}

async function loadData(){
  if(APP_CONFIG.DEMO_MODE){
    delegates=readDemoData();
  } else {
    const staffPin=sessionStorage.getItem('congress_staff_pin')||'';
    if(!staffPin){
      const pin=window.prompt('Nhập mã nhân viên check-in:');
      if(!pin){ showToast('Cần mã nhân viên để kết nối dữ liệu.'); return; }
      sessionStorage.setItem('congress_staff_pin',pin);
    }
    try{
      const data=await apiRequest('init',{staff_pin:sessionStorage.getItem('congress_staff_pin')});
      delegates=data.delegates||[];
    }catch(error){
      sessionStorage.removeItem('congress_staff_pin');
      showToast(error.message+' Kiểm tra mã nhân viên hoặc cấu hình backend.');
      return;
    }
  }
  render();
}

function counts(){
  const total=delegates.length;
  const checked=delegates.filter(d=>String(d.check_in_status).toUpperCase()==='CHECKED_IN').length;
  const pending=total-checked;
  return {total,checked,pending,rate:total?Math.round(checked/total*100):0};
}
function renderStats(){
  const c=counts();
  $('totalCount').textContent=String(c.total).padStart(2,'0');
  $('checkedCount').textContent=String(c.checked).padStart(2,'0');
  $('pendingCount').textContent=String(c.pending).padStart(2,'0');
  $('attendanceRate').textContent=c.rate;
  $('rateFill').style.width=c.rate+'%';
}
function renderTable(){
  const query=$('searchInput').value.trim().toLocaleLowerCase('vi-VN');
  let rows=delegates.filter(d=>{
    const checked=String(d.check_in_status).toUpperCase()==='CHECKED_IN';
    const filterOk=activeFilter==='all'||(activeFilter==='checked'&&checked)||(activeFilter==='pending'&&!checked);
    const searchText=[d.delegate_id,d.full_name,d.unit,d.position,d.delegate_type].join(' ').toLocaleLowerCase('vi-VN');
    return filterOk&&(!query||searchText.includes(query));
  });
  $('delegateTableBody').innerHTML=rows.map(d=>{
    const checked=String(d.check_in_status).toUpperCase()==='CHECKED_IN';
    return `<tr>
      <td><span class="delegate-code">${escapeHtml(d.delegate_id)}</span></td>
      <td><div class="delegate-cell"><span class="mini-avatar">${escapeHtml(initials(d.full_name))}</span><span><strong>${escapeHtml(d.full_name)}</strong><small>${escapeHtml(d.position||'')}</small></span></div></td>
      <td>${escapeHtml(d.unit||'—')}</td>
      <td><span class="type-label">${escapeHtml(d.delegate_type||'—')}</span></td>
      <td><span class="status-pill ${checked?'checked':'pending'}"><i></i>${checked?'Đã hiện diện':'Chưa đến'}</span></td>
      <td><span class="time-cell">${checked?escapeHtml(d.check_in_time||'Đã xác nhận'):'—'}</span></td>
    </tr>`;
  }).join('');
  $('tableEmpty').classList.toggle('hidden',rows.length!==0);
  $('tableSummary').textContent=`Hiển thị ${rows.length} / ${delegates.length} đại biểu`;
}
// -----------------------------------------------------------------------------
// Thẩm tra tư cách đại biểu — gender / ethnicity / religion / age statistics.
// Reads gender, ethnicity, religion, date_of_birth off each delegate record.
// Those fields come through as '' when the Delegates sheet doesn't have the
// matching column yet — every function below treats '' as "no data".
// -----------------------------------------------------------------------------
function parseFlexibleDate(value){
  if(!value) return null;
  const s=String(value).trim();
  let m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return new Date(+m[1],+m[2]-1,+m[3]);
  m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(m) return new Date(+m[3],+m[2]-1,+m[1]);
  const d=new Date(s);
  return isNaN(d.getTime())?null:d;
}
function ageAsOf(dobValue, atDate){
  const dob=parseFlexibleDate(dobValue);
  if(!dob) return null;
  let age=atDate.getFullYear()-dob.getFullYear();
  const beforeBirthday=(atDate.getMonth()<dob.getMonth())||(atDate.getMonth()===dob.getMonth()&&atDate.getDate()<dob.getDate());
  if(beforeBirthday) age--;
  return age;
}
function normalizeGender(value){
  const v=String(value||'').trim().toLocaleLowerCase('vi-VN');
  if(!v) return 'unspecified';
  if(v.includes('nữ')||v==='female'||v==='f') return 'female';
  if(v.includes('nam')||v==='male'||v==='m') return 'male';
  return 'other';
}
function isEthnicMinority(value){
  const v=String(value||'').trim().toLocaleLowerCase('vi-VN');
  return v!==''&&v!=='kinh';
}
function hasReligion(value){
  const v=String(value||'').trim().toLocaleLowerCase('vi-VN');
  return v!==''&&v!=='không'&&v!=='khong'&&v!=='none'&&v!=='không có';
}
function currentVerifyList(){
  return verifyScope==='checked'
    ? delegates.filter(d=>String(d.check_in_status).toUpperCase()==='CHECKED_IN')
    : delegates;
}
function computeVerification(list){
  const today=new Date();
  const total=list.length;
  let female=0,male=0,unspecifiedGender=0,ethnic=0,religion=0;
  let oldest=null,youngest=null;
  list.forEach(d=>{
    const g=normalizeGender(d.gender);
    if(g==='female')female++; else if(g==='male')male++; else unspecifiedGender++;
    if(isEthnicMinority(d.ethnicity))ethnic++;
    if(hasReligion(d.religion))religion++;
    const age=ageAsOf(d.date_of_birth,today);
    if(age!=null){
      if(!oldest||age>oldest.age) oldest={delegate:d,age};
      if(!youngest||age<youngest.age) youngest={delegate:d,age};
    }
  });
  const pct=(n)=>total?Math.round(n/total*100):0;
  return {total,female,male,unspecifiedGender,ethnic,religion,oldest,youngest,
    femalePct:pct(female),malePct:pct(male),ethnicPct:pct(ethnic),religionPct:pct(religion)};
}
function renderVerification(){
  const list=currentVerifyList();
  const v=computeVerification(list);
  $('vTotal').textContent=String(v.total);
  $('vTotalFoot').textContent=verifyScope==='checked'
    ? `Trên tổng số ${delegates.length} đại biểu đã đăng ký`
    : 'Tổng số đại biểu đã đăng ký';
  $('vFemale').textContent=`${v.female} (${v.femalePct}%)`;
  $('vFemaleFoot').innerHTML=v.total&&v.femalePct<30
    ? '<span class="warning-text">! Chưa đạt mức tối thiểu 30%</span>'
    : 'Đã đạt mức tối thiểu 30%';
  $('vMale').textContent=`${v.male} (${v.malePct}%)`;
  $('vMaleFoot').textContent=`Chưa khai báo giới tính: ${v.unspecifiedGender}`;
  $('vEthnic').textContent=`Dân tộc thiểu số: ${v.ethnic} (${v.ethnicPct}%)`;
  $('vReligionFoot').textContent=`Tôn giáo: ${v.religion} (${v.religionPct}%)`;
  $('vOldest').textContent=v.oldest
    ? `${v.oldest.delegate.full_name} · ${v.oldest.age} tuổi`
    : 'Chưa có dữ liệu ngày sinh của đại biểu trong nhóm đang chọn.';
  $('vYoungest').textContent=v.youngest
    ? `${v.youngest.delegate.full_name} · ${v.youngest.age} tuổi`
    : 'Chưa có dữ liệu ngày sinh của đại biểu trong nhóm đang chọn.';
}
function buildVerificationReport(){
  const list=currentVerifyList();
  const v=computeVerification(list);
  const scopeLabel=verifyScope==='checked'?'đại biểu đã check-in':'đại biểu đã đăng ký';
  return [
    'BIÊN BẢN THẨM TRA TƯ CÁCH ĐẠI BIỂU',
    APP_CONFIG.EVENT_NAME,
    `Tính đến ngày ${new Date().toLocaleDateString('vi-VN')}`,
    '',
    `Phạm vi thống kê: theo ${scopeLabel}`,
    `Tổng số đại biểu: ${v.total}`,
    `Đại biểu nữ: ${v.female} (${v.femalePct}%)${v.total&&v.femalePct<30?' — CHƯA đạt mức tối thiểu 30%':''}`,
    `Đại biểu nam: ${v.male} (${v.malePct}%)`,
    `Chưa khai báo giới tính: ${v.unspecifiedGender}`,
    `Dân tộc thiểu số: ${v.ethnic} (${v.ethnicPct}%)`,
    `Có tôn giáo: ${v.religion} (${v.religionPct}%)`,
    `Đại biểu tuổi đời cao nhất: ${v.oldest?`${v.oldest.delegate.full_name} (${v.oldest.age} tuổi)`:'Chưa có dữ liệu ngày sinh'}`,
    `Đại biểu tuổi đời thấp nhất: ${v.youngest?`${v.youngest.delegate.full_name} (${v.youngest.age} tuổi)`:'Chưa có dữ liệu ngày sinh'}`
  ].join('\n');
}

function render(){renderStats();renderTable();renderVerification();}

function displayResult(delegate, kind, message){
  latestScanned=delegate;
  $('resultEmpty').classList.add('hidden');
  $('resultContent').classList.remove('hidden');
  const status=$('resultStatus');
  status.className='result-status'+(kind==='duplicate'?' is-warning':kind==='error'?' is-error':'');
  const labels={success:'✓  CHECK-IN THÀNH CÔNG',duplicate:'!  ĐẠI BIỂU ĐÃ CHECK-IN',error:'×  KHÔNG THỂ XÁC NHẬN'};
  status.innerHTML=`<span class="result-status-icon">${kind==='success'?'✓':kind==='duplicate'?'!':'×'}</span><span>${labels[kind]||labels.error}</span>`;
  $('delegateAvatar').textContent=initials(delegate?.full_name||'');
  $('delegateName').textContent=delegate?.full_name||'Không tìm thấy đại biểu';
  $('delegateId').textContent='MÃ ĐẠI BIỂU · '+(delegate?.delegate_id||'—');
  $('delegateUnit').textContent=delegate?.unit||'—';
  $('delegatePosition').textContent=delegate?.position||'—';
  $('delegateType').textContent=delegate?.delegate_type||'—';
  $('delegateTime').textContent=delegate?.check_in_time||'—';
  $('resultMessage').textContent=message||'';
  $('lastScanLabel').textContent='LƯỢT QUÉT MỚI NHẤT';
}
function clearResult(){
  latestScanned=null;$('resultContent').classList.add('hidden');$('resultEmpty').classList.remove('hidden');$('lastScanLabel').textContent='CHƯA CÓ LƯỢT QUÉT';
}

async function processCode(rawCode, manual=false){
  const token=tokenFromQr(rawCode);
  if(!token){showToast('Vui lòng nhập mã đại biểu hoặc QR token.');return;}
  if(APP_CONFIG.DEMO_MODE){
    let delegate=delegates.find(d=>String(d.qr_token).toLowerCase()===token.toLowerCase()||String(d.delegate_id).toLowerCase()===token.toLowerCase());
    if(!delegate){
      displayResult({delegate_id:'—',full_name:'Không tìm thấy đại biểu',unit:'—',position:'—',delegate_type:'—',check_in_time:'—'},'error','Mã không tồn tại trong danh sách demo.');
      showToast('Không tìm thấy mã đại biểu.');return;
    }
    if(String(delegate.check_in_status).toUpperCase()==='CHECKED_IN'){
      displayResult(delegate,'duplicate',`Đã check-in lúc ${delegate.check_in_time||'trước đó'}${delegate.checked_in_by?' · '+delegate.checked_in_by:''}. Không ghi nhận lần thứ hai.`);
      showToast('Mã này đã được sử dụng trước đó.');
    }else{
      delegate.check_in_status='CHECKED_IN';delegate.check_in_time=nowTime();delegate.checked_in_by='Quầy demo';
      saveDemoData();render();displayResult(delegate,'success','Đại biểu đã được ghi nhận hiện diện.');showToast(`Đã check-in ${delegate.full_name}.`);
    }
  }else{
    try{
      const data=await apiRequest('checkin',{staff_pin:sessionStorage.getItem('congress_staff_pin')||'',qr_token:token,operator_name:'Ban Tổ chức'});
      const delegate=data.delegate;
      await loadData();
      const updated=delegates.find(d=>d.delegate_id===delegate.delegate_id)||delegate;
      const duplicate=data.status==='ALREADY_CHECKED_IN';
      displayResult(updated,duplicate?'duplicate':'success',duplicate?'Mã này đã được check-in trước đó. Không ghi nhận lần thứ hai.':'Đại biểu đã được ghi nhận hiện diện.');
      showToast(duplicate?'Đại biểu đã check-in trước đó.':`Đã check-in ${updated.full_name}.`);
    }catch(error){showToast(error.message);}
  }
  if(manual)$('manualCode').value='';
}

async function startScanner(){
  if(!window.Html5Qrcode){showToast('Không tải được thư viện quét QR. Kiểm tra kết nối Internet.');return;}
  try{
    if(!scanner) scanner=new Html5Qrcode('reader',{verbose:false});
    const cameras=await Html5Qrcode.getCameras();
    if(!cameras.length) throw new Error('Không tìm thấy camera trên thiết bị.');
    const preferred=cameras.find(c=>/back|rear|environment/i.test(c.label))||cameras[cameras.length-1];
    await scanner.start(preferred.id,{fps:10,qrbox:{width:220,height:220},aspectRatio:1.0},decodedText=>{
      stopScanner();processCode(decodedText,false);
    },()=>{});
    scannerRunning=true;
    $('scannerPlaceholder').classList.add('hidden');
    $('startScanButton').disabled=true;$('stopScanButton').disabled=false;
    $('scanStatus').textContent='Camera đang hoạt động · Đưa QR vào khung';
  }catch(error){showToast(error.message||'Không thể khởi động camera. Hãy cấp quyền truy cập camera.');}
}
async function stopScanner(){
  if(scanner&&scannerRunning){try{await scanner.stop();}catch{}scannerRunning=false;}
  $('scannerPlaceholder').classList.remove('hidden');
  $('startScanButton').disabled=false;$('stopScanButton').disabled=true;
  $('scanStatus').textContent='Camera chưa được khởi động';
}

function openQrModal(){
  $('modalBackdrop').classList.remove('hidden');
  $('demoQr').innerHTML='';
  const sample=(delegates.find(d=>String(d.check_in_status).toUpperCase()!=='CHECKED_IN')||delegates[0])?.qr_token||'DEMO-QR-001';
  $('demoToken').textContent=sample;
  if(window.QRCode){new QRCode($('demoQr'),{text:sample,width:168,height:168,colorDark:'#101c32',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});}
}
function closeQrModal(){$('modalBackdrop').classList.add('hidden');}
function showHelp(){$('helpBackdrop').classList.remove('hidden');}
function closeHelp(){$('helpBackdrop').classList.add('hidden');}

function attachEvents(){
  $('startScanButton').addEventListener('click',startScanner);
  $('stopScanButton').addEventListener('click',stopScanner);
  $('manualForm').addEventListener('submit',e=>{e.preventDefault();processCode($('manualCode').value,true);});
  $('searchInput').addEventListener('input',renderTable);
  document.querySelectorAll('.filter-tab').forEach(btn=>btn.addEventListener('click',()=>{
    activeFilter=btn.dataset.filter;document.querySelectorAll('.filter-tab').forEach(b=>b.classList.toggle('active',b===btn));renderTable();
  }));
  $('clearResultButton').addEventListener('click',clearResult);
  $('helpButton').addEventListener('click',showHelp);
  $('helpClose').addEventListener('click',closeHelp);
  $('modalClose').addEventListener('click',closeQrModal);
  $('modalBackdrop').addEventListener('click',e=>{if(e.target===$('modalBackdrop'))closeQrModal();});
  $('helpBackdrop').addEventListener('click',e=>{if(e.target===$('helpBackdrop'))closeHelp();});
  $('helpShowQr').addEventListener('click',()=>{closeHelp();openQrModal();});
  document.querySelectorAll('.verify-tab').forEach(btn=>btn.addEventListener('click',()=>{
    verifyScope=btn.dataset.scope;document.querySelectorAll('.verify-tab').forEach(b=>b.classList.toggle('active',b===btn));renderVerification();
  }));
  $('copyReportButton').addEventListener('click',async()=>{
    const text=buildVerificationReport();
    try{await navigator.clipboard.writeText(text);showToast('Đã sao chép biên bản thẩm tra.');}
    catch{showToast('Trình duyệt chặn sao chép tự động — vui lòng copy thủ công.');}
  });
  $('copyDemoToken').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('demoToken').textContent);showToast('Đã sao chép mã QR thử nghiệm.');}catch{showToast('Mã thử: '+$('demoToken').textContent);}});
}

function init(){
  $('eventName').textContent=APP_CONFIG.EVENT_NAME;
  $('eventDate').textContent=APP_CONFIG.EVENT_SUBTITLE;
  if(APP_CONFIG.DEMO_MODE){
    $('modeChip').innerHTML='<span class="pulse"></span><span>DEMO MODE</span>';
    $('footerMode').textContent='DEMO / LOCAL DATA';
  }else{
    $('modeChip').innerHTML='<span class="pulse" style="background:#4ac190"></span><span>LIVE SYSTEM</span>';
    $('footerMode').textContent='CONNECTED / GOOGLE SHEETS';
  }
  attachEvents();loadData();
  // On phones, keep the manual field easy to use when the scanner is unavailable.
}
document.addEventListener('DOMContentLoaded',init);
