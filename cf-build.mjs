// cf-build.mjs (v3) — يسحب الكاش فلو الحي من أودو ويكتب JSON للوحة. كرون كل 8 ساعات. Node 16 (https بدل fetch).
// الجديد: الشهر الحالي (حسب تاريخ عمّان) يتقسم عمودين — «فعلي» (المنصرف/المقيّد هذا الشهر) و«باقي» (المستحق غير المصروف). الأعمدة 25.
import fs from 'node:fs';
import https from 'node:https';
import { URL } from 'node:url';
import { computeMonthly, SKIP_MOVES } from './cf-flows.mjs';
process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '2';

const CFG_PATH = process.env.CFG || '/home/titani24/.titanium-team-chat/config.json';
const CFG = JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'));
const BASE = (CFG.ODOO_URL || '').replace(/\/+$/, '');
const DB = CFG.ODOO_DB, USER = CFG.ODOO_USERNAME, KEY = CFG.ODOO_API_KEY;
const OUT = '/home/titani24/public_html/cf-live-7h3k9x2.json';

const OPENING = { '110101': 698.60, '110102': 2000.25, '110103': 0, '110104': 2294.00 };
const NAMES = { '110101': 'الصندوق', '110102': 'البنك العربي', '110103': 'بنك صفوة', '110104': 'فيزا تحت التحصيل' };
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const AR_MONTH = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

// تاريخ عمّان
const AMMAN = new Date(Date.now() + 3*3600000);
const LY = AMMAN.getUTCFullYear(), LM = AMMAN.getUTCMonth()+1; // 1-based
let LIVE_BASE = (LY-2026)*12 + (LM-1); if(LIVE_BASE<0)LIVE_BASE=0; if(LIVE_BASE>23)LIVE_BASE=23;
const p2 = n => String(n).padStart(2,'0');
const LIVE_START = `${LY}-${p2(LM)}-01`;
const TODAY = `${LY}-${p2(LM)}-${p2(AMMAN.getUTCDate())}`;
const prevEnd = new Date(Date.UTC(LY, LM-1, 1) - 86400000); // آخر يوم بالشهر السابق
const PREV_END = `${prevEnd.getUTCFullYear()}-${p2(prevEnd.getUTCMonth()+1)}-${p2(prevEnd.getUTCDate())}`;
const LIVE_END = (() => { const e = new Date(Date.UTC(LY, LM, 1) - 86400000); return `${e.getUTCFullYear()}-${p2(e.getUTCMonth()+1)}-${p2(e.getUTCDate())}`; })();
const NC = 25;

function nowISO(){ const z=AMMAN; return `${z.getUTCFullYear()}-${p2(z.getUTCMonth()+1)}-${p2(z.getUTCDate())}T${p2(z.getUTCHours())}:${p2(z.getUTCMinutes())}:${p2(z.getUTCSeconds())}+03:00`; }
const r3 = v => Math.round(v*1000)/1000;

function rpc(service, method, args){
  const body = JSON.stringify({ jsonrpc:'2.0', method:'call', params:{ service, method, args } });
  const u = new URL(BASE + '/jsonrpc');
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname:u.hostname, port:u.port||443, path:(u.pathname||'/jsonrpc'), method:'POST',
      headers:{ 'Content-Type':'application/json', 'Content-Length':Buffer.byteLength(body) } }, res => {
      let data=''; res.setEncoding('utf8'); res.on('data', c=>data+=c);
      res.on('end', () => { try { const j=JSON.parse(data);
        if (j.error) reject(new Error((j.error.data&&j.error.data.message)||j.error.message||JSON.stringify(j.error)));
        else resolve(j.result);
      } catch(e){ reject(new Error('رد غير صالح من أودو: '+String(e.message||e))); } });
    });
    req.on('error', reject);
    req.setTimeout(60000, ()=>req.destroy(new Error('انتهت مهلة الاتصال بأودو')));
    req.write(body); req.end();
  });
}
const writeOut = obj => fs.writeFileSync(OUT, JSON.stringify(obj, null, 1), 'utf8');

// شهر label -> base24 (0..23) ثم -1 لغير ذلك
function monthBase(label){ const p=String(label||'').split(' '); const mi=MONTHS.indexOf(p[0]); const y=+p[p.length-1];
  if(mi<0||!y) return -1; const b=(y-2026)*12+mi; return (b>=0&&b<24)?b:-1; }
// base24 -> عمود في مخطط 25
function col25(base24, kind){ if(kind==='actual') return LIVE_BASE; if(kind==='remain') return LIVE_BASE+1;
  if(base24 < LIVE_BASE) return base24; return base24+1; }
const pname = pid => Array.isArray(pid)?String(pid[1]):'';
// due_date 'YYYY-MM-DD' -> base24 month index
function dueBase(d){ const m=String(d||'').match(/^(\d{4})-(\d{2})/); if(!m) return -99; return (+m[1]-2026)*12+(+m[2]-1); }

function classify(n){
  if(/الضمان الاجتماعي|الضمان الإجتماعي|للضمان/.test(n)) return ['أخرى (شيكات)','الضمان (شيكات)'];
  if(/مؤسسة صيدلية تيتانيوم|مؤسسة تيتانيوم/.test(n)) return ['أخرى (شيكات)','تقسيط ضريبة المبيعات'];
  if(/موسى عبد المهدي مطيرة|أبو طارق|ابو طارق/.test(n)) return ['إيجارات (شيكات)','إيجار ناعور (موسى)'];
  if(/سميح عوده|سميح عودة/.test(n)) return ['إيجارات (شيكات)','إيجار صافوط (سميح)'];
  if(/ليمار|الشوابكه|الشوابكة/.test(n)) return ['إيجارات (شيكات)','إيجار دابوق (ليمار)'];
  if(/عيادات تيتانيوم/.test(n)) return ['أخرى (شيكات)','عيادات تيتانيوم (شيكات)'];
  if(/القدس للتأمين|القدس للتامين/.test(n)) return ['أخرى (شيكات)','القدس للتأمين (صحي وحريق)']; // 22/11/2026 باسم: مش مورد أدوية
  if(/جامعة البتراء/.test(n)) return ['مسحوبات باسم (شيكات)','لمى — جامعة البتراء'];
  if(/جامعة العلوم التطبيقية/.test(n)) return ['مسحوبات باسم (شيكات)','جامعة العلوم التطبيقية'];
  if(/الفيصل/.test(n) && /محاما|قانون/.test(n)) return ['أخرى (شيكات)','أتعاب محاماة (الفيصل)'];
  if(/شادي/.test(n)) return ['أخرى (شيكات)','شيكات شادي الربضي'];
  if(/رند|عازر عواد|عواد/.test(n)) return ['أخرى (شيكات)','شراء صيدلية دابوق (رند)'];
  return ['موردون أدوية (شيكات)', n];
}
// قيود تصحيح على حساب الفيزا انسجلت بشهر متأخر — بتتوزع على شهور الغلط الأصلي (رقم الشهر 0-11)
// MISC/2026/11/0035 (#521247): رجّع على الفيزا سندي دفع بوابة منجا اللي انسجلوا غلط من الفيزا: PBNK1/2026/00410 (16/04) و00594 (01/06)، 148.203 كل واحد
const BACKDATE={ 521247:{ from:10, total:296.406, to:{9:296.406} } }; // باسم 27/11: التعديل بينحسب بشهر 10
const CHQ_SECTIONS=['موردون أدوية (شيكات)','موردون آخرون (شيكات)','إيجارات (شيكات)','مسحوبات باسم (شيكات)','أخرى (شيكات)'];

try {
  const uid = await rpc('common','authenticate',[DB, USER, KEY, {}]);
  if (!uid) throw new Error('فشل تسجيل الدخول لأودو — تأكد من المفتاح المخزّن.');

  // ===== 1) الأرصدة والحركة الشهرية للحسابات النقدية =====
  const domain = [['account_id.code','in',['110101','110102','110103','110104']],['parent_state','=','posted'],['date','>=','2026-01-01'],['date','<=','2026-12-31']];
  const rows = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',[domain, ['balance'], ['account_id','date:month']], { lazy:false }]);
  const perAcc = { '110101':0,'110102':0,'110103':0,'110104':0 };
  const realmov = Array(12).fill(0);
  for (const row of rows) {
    const code = (String(pname(row.account_id)).match(/^\d+/) || [])[0];
    if (!(code in OPENING)) continue;
    const bal = row.balance || 0; perAcc[code] += bal;
    const mi = MONTHS.indexOf(String(row['date:month'] || '').split(' ')[0]);
    if (mi >= 0) realmov[mi] += bal;
  }
  // 27/11 باسم: مرتجعات الموردين المسجّلة كقبض على البنك/الصندوق ما إلها علاقة بالكاش فلو — بتنشال من الحركة والرصيد (نفس قاعدة cf-flows)
  // 27/11 باسم: تصحيحات قديمة انسجلت هالشهر بس أصلها شهور سابقة — بتنحسب بشهر الغلط الأصلي مش الشهر الحالي (ما بتنفخ الشهر)
  for(const mid in BACKDATE){ const b=BACKDATE[mid]; for(const mi in b.to){ realmov[+mi]+=b.to[mi]; } realmov[b.from]-=b.total; }
  if(0) try{ const rf = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',[[['account_id.code','in',['110101','110102']],['parent_state','=','posted'],['debit','>',0],['move_id.line_ids.account_id.code','=','210101'],['move_id.line_ids.account_id.code','not in',['110104','110202','110204','110201','110205']],['move_id.name','=like','PBNK%'],['move_id.line_ids.credit','>',0],['date','>=','2026-01-01'],['date','<=','2026-12-31']], ['debit'], ['account_id','date:month']], { lazy:false }]);
    for(const row of rf){ const code=(String(pname(row.account_id)).match(/^\d+/)||[])[0]; if(!(code in perAcc)) continue; const v=row.debit||0; perAcc[code]-=v; const mi=MONTHS.indexOf(String(row['date:month']||'').split(' ')[0]); if(mi>=0) realmov[mi]-=v; } }catch(e){ console.error('refund-skip — '+String((e&&e.message)||e)); }
  if(0) try{ const pays = await rpc('object','execute_kw',[DB, uid, KEY, 'account.payment','search_read',[[['state','=','posted'],['payment_type','=','inbound'],['partner_type','=','supplier'],['date','>=','2026-01-01'],['date','<=','2026-12-31']], ['move_id']], { limit:2000 }]);
    const pm=pays.map(p=>p.move_id&&p.move_id[0]).filter(Boolean);
    if(pm.length){ const pl = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',[[['move_id','in',pm],['account_id.code','in',['110101','110102']],['parent_state','=','posted']], ['account_id','debit','credit','date']], { limit:5000 }]);
      let rsum=0; for(const l of pl){ const code=(String(pname(l.account_id)).match(/^\d+/)||[])[0]; if(!(code in perAcc)) continue; const v=(l.debit||0)-(l.credit||0); perAcc[code]-=v; rsum+=v; const m=String(l.date||'').match(/^\d{4}-(\d{2})/); if(m) realmov[+m[1]-1]-=v; }
      console.log('refund-skip sum='+r3(rsum)+' n='+pl.length); } }catch(e){ console.error('refund-skip — '+String((e&&e.message)||e)); }
  const current = {}; let total = 0;
  for (const code of Object.keys(OPENING)) { const v = OPENING[code] + perAcc[code]; current[NAMES[code]] = r3(v); total += v; }
  current['الإجمالي'] = r3(total);
  const openSum = OPENING['110101']+OPENING['110102']+OPENING['110103']+OPENING['110104'];
  const real_open_live = r3(openSum + realmov.slice(0, LIVE_BASE).reduce((a,b)=>a+b,0));

  // ===== 2) تفصيل الشيكات: ماضٍ (صرف) + فعلي الشهر (صرف هذا الشهر) + باقي (مستحق) + مستقبل =====
  // الماضي: المصروف فعلاً (مدين على 210102) حسب تاريخ القيد حتى آخر الشهر السابق
  const clr = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','210102'],['parent_state','=','posted'],['debit','>',0],['partner_id','!=',false],['date','>=','2026-01-01'],['date','<=',PREV_END]],
     ['debit'], ['partner_id','date:month']], { lazy:false }]);
  // فعلي الشهر الحي: المصروف فعلاً خلال الشهر الحالي (يشمل شيكات مكتوبة لشهر سابق وانصرفت الآن)
  const liveClr = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','210102'],['parent_state','=','posted'],['debit','>',0],['partner_id','!=',false],['date','>=',LIVE_START],['date','<=',TODAY]],
     ['debit'], ['partner_id']], { lazy:false }]);
  // المستقبل والباقي: الشيكات المكتوبة وغير المصروفة بعد — من سجل الشيكات (PDC) حسب الحالة (مودعة/مسجّلة)، موثوق مش full_reconcile
  const pend = await rpc('object','execute_kw',[DB, uid, KEY, 'pdc.wizard','search_read',
    [[['payment_type','=','send_money'],['state','in',['registered','deposited']]], ['partner_id','payment_amount','due_date']], { limit: 5000 }]);
  // شيكات قديمة (استحقاق قبل الشهر الحي) مكتوبة وغير مصروفة بعد → مشاكل السحب
  const over = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','210102'],['parent_state','=','posted'],['credit','>',0],['full_reconcile_id','=',false],['partner_id','!=',false],['date_maturity','>=','2026-01-01'],['date_maturity','<=',PREV_END]],
     ['credit'], ['partner_id','date_maturity:month']], { lazy:false }]);

  // دخل الشهر الفعلي (كاش + فيزا)
  const liRows = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','in',['110101','110104']],['parent_state','=','posted'],['debit','>',0],['date','>=',LIVE_START],['date','<=',TODAY]],
     ['debit'], ['account_id']], { lazy:false }]);
  let cashSales=0, cardSales=0;
  for(const r of liRows){ const code=(String(pname(r.account_id)).match(/^\d+/)||[])[0]; if(code==='110101')cashSales+=r.debit||0; else if(code==='110104')cardSales+=r.debit||0; }
  let visaAdj = 0;
  // 27/11 باسم: مبيعات البطاقة = يومية البطاقات + تصحيحات «كاش ⇄ فيزا» بس — قيود التسوية اليدوية (يومية عامة) على حساب الفيزا مش مبيعات
  try{ const adjV = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110104'],['parent_state','=','posted'],['debit','>',0],['journal_id.type','=','general'],['move_id','not in',Object.keys(BACKDATE).map(Number)],['date','>=',LIVE_START],['date','<=',TODAY]], ['debit'], []], { lazy:false }]);
    visaAdj = (adjV[0]&&adjV[0].debit)||0; cardSales -= visaAdj; }catch(e){ console.error('card-adj — '+String((e&&e.message)||e)); }
  for(const mid in BACKDATE){ if(BACKDATE[mid].from===LIVE_BASE) cardSales -= BACKDATE[mid].total; } // التصحيحات القديمة مش مبيعات بطاقة هالشهر
  // تحصيل تأمين + متحصلات أخرى (مدين على البنك حسب الطرف) + مصاريف نقدية غير مسمّاة
  const bankIn = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110102'],['parent_state','=','posted'],['debit','>',0],['partner_id','!=',false],['date','>=',LIVE_START],['date','<=',TODAY]],
     ['debit'], ['partner_id']], { lazy:false }]);
  const INS=/NAT HEALTH|Mednet|ميديكسا|المجموعة العربية|نيوتن|نقابة|الشرق العربي|الأولى للتأمين|غلوب|الإسلامية|Medservice|اومني|أومني|تأمين/i;
  let insurIn=0, othIn=0;
  for(const r of bankIn){ const n=pname(r.partner_id); if(!n) continue; if(INS.test(n)) insurIn+=r.debit||0; else othIn+=r.debit||0; }
  // موردون أدوية (كاش) + أخرى كاش (فروقات صندوق) — يومية نقدية فقط (الإيداعات البنكية تحويل داخلي تُستثنى)
  const cashOut = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110101'],['parent_state','=','posted'],['credit','>',0],['journal_id.type','=','cash'],['move_id','not in',[...SKIP_MOVES]],['date','>=',LIVE_START],['date','<=',TODAY]],
     ['credit'], ['partner_id']], { lazy:false }]);
  let supCashDrug=0, cashOther=0;
  for(const r of cashOut){ if(r.partner_id) supCashDrug+=r.credit||0; else cashOther+=r.credit||0; }
  // رواتب/ذمم موظفين مدفوعة من البنك (110205 مدين ضمن قيد يدائن البنك) + باقي مصاريف بنكية (عمولات)
  const bankCrLines = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
    [[['account_id.code','=','110102'],['parent_state','=','posted'],['credit','>',0],['date','>=',LIVE_START],['date','<=',TODAY]], ['move_id','credit']]]);
  let bankCredTot=0; const bankMoveIds=[];
  for(const r of bankCrLines){ bankCredTot+=r.credit||0; if(r.move_id) bankMoveIds.push(r.move_id[0]); }
  let salByTransfer=0, shadiBank=0, staffTotal=0;
  if(bankMoveIds.length){ const staffPaid = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110205'],['parent_state','=','posted'],['debit','>',0],['move_id','in',bankMoveIds]], ['debit'], ['partner_id']], { lazy:false }]);
    for(const g of staffPaid){ const amt=g.debit||0; staffTotal+=amt; salByTransfer+=amt; } }
  let chqLiveSum=0; for(const row of liveClr) chqLiveSum += row.debit||0;
  const bankOther = Math.max(0, bankCredTot - chqLiveSum - staffTotal);
  const bucket = {}; // key -> {section,name,arr[25]}
  const ensure = (sec,disp)=>{ const k=sec+'||'+disp; if(!bucket[k]) bucket[k]={section:sec,name:disp,arr:Array(NC).fill(0)}; return bucket[k]; };
  for(const row of clr){ const b24=monthBase(row['date:month']); if(b24<0||b24>=LIVE_BASE) continue; const [sec,disp]=classify(pname(row.partner_id)); ensure(sec,disp).arr[col25(b24,'past')]+=row.debit||0; }
  for(const row of liveClr){ const [sec,disp]=classify(pname(row.partner_id)); ensure(sec,disp).arr[col25(0,'actual')]+=row.debit||0; }
  // 24/11/2026 باسم: علامات دفتر الشيكات على شيك مدخل بأودو (tag: p:<id>) — «ملغى بالدفتر» بيطلع من التدفق، و«ملاحظة» (راتب موظف / أخرى) بتنزّله تحت «أخرى (شيكات)» ببيانها؛ الراتب بيلغي استحقاق الموظف بنفس الشهر باللوحة
  const TAGS=(()=>{ try{ const t=JSON.parse(fs.readFileSync('/home/titani24/qa_data/idara_chqbooks.json','utf8')).tag; return (t&&typeof t==='object')?t:{}; }catch(_){ return {}; } })();
  const tagNotes=[];
  for(const row of pend){ const n=pname(row.partner_id); if(!n) continue; const amt=row.payment_amount||0; if(amt<0.001) continue;
    const tg=TAGS['p:'+row.id]; if(tg&&tg.r==='cancel') continue;
    const b24=dueBase(row.due_date); let col;
    if(b24<=LIVE_BASE) col=col25(0,'remain'); else if(b24<=23) col=col25(b24,'future'); else continue;
    const [sec,disp]=(tg&&tg.r==='note'&&tg.kind==='sal')?['أخرى (شيكات)',String(tg.txt||n)]:classify(n); ensure(sec,disp).arr[col]+=amt;
    if(tg&&tg.r==='note'&&tg.kind==='sal') tagNotes.push({n:0,pid:row.id,bank:'',book:'',txt:String(tg.txt||''),kind:tg.kind==='sal'?'sal':'oth',emp:String(tg.emp||''),amt:r3(amt),due:String(row.due_date||'')}); }
  // 24/11/2026 باسم: ملاحظات دفتر الشيكات (شيك مكتوب ومش مدخل بأودو — راتب مثلاً) تنزل مصروف بشهر استحقاقها تحت «أخرى (شيكات)»، من 11/2026 وطالع.
  // ملاحظة «راتب»: اللوحة بتلغي استحقاق نفس الموظف بنفس الشهر (من chq_notes) عشان ما ينحسب مرتين. وإذا رقم الشيك انرفع بأودو لاحقاً الملاحظة بتتجاهل لحالها.
  // معزول: أي خطأ هون ما بيوقف البناء.
  const chq_notes=[];
  try{
    const CB=JSON.parse(fs.readFileSync('/home/titani24/qa_data/idara_chqbooks.json','utf8'));
    const books={}; for(const b of (CB.books||[])) books[String(b.id)]=b;
    const offs=CB.off||{}; const nkeys=Object.keys(offs).filter(k=>offs[k]&&offs[k].r==='note');
    if(nkeys.length){
      const allc = await rpc('object','execute_kw',[DB, uid, KEY, 'pdc.wizard','search_read',
        [[['payment_type','=','send_money'],['state','!=','cancel']], ['reference','memo','journal_id']], { limit: 9000 }]);
      const bankOf=j=>{const s=pname(j);return /arab|العربي/i.test(s)?'arab':(/safwa|صفوة|صفوه/i.test(s)?'safwa':'');};
      const dg=s=>String(s||'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
      const serial=(ref,memo)=>{let m=dg(ref).match(/[0-9]+/);if(m)return +m[0];const t=dg(memo).replace(/بدل[ ]*شيك[ ]*(رقم)?[ ]*[0-9]+/g,' ');m=t.match(/شيك[ ]*(رقم)?[ ]*([0-9]+)/);return m?+m[2]:0;};
      const have=new Set(); for(const c of allc){const bk=bankOf(c.journal_id);const s=serial(c.reference,c.memo);if(bk&&s)have.add(bk+':'+s);}
      // 05/12/2026 باسم: شيك انصرف بالبنك وانرحّل يدوي من الكشف (رقمه بالبيان «شيك NNNN») — الملاحظة بتتشال عشان ما ينحسب مرتين
      try{ const bl = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
        [[['account_id.code','in',['110102','110103']],['parent_state','=','posted'],['credit','>',0],['date','>=','2026-11-01'],['name','ilike','شيك']], ['name','account_id']], { limit: 5000 }]);
        for(const x of bl){ const bk=/110103|صفو/.test(pname(x.account_id))?'safwa':'arab'; const re=/شيك\s*0*(\d{3,7})(?!\d)/g; let mm; while((mm=re.exec(dg(x.name)))) have.add(bk+':'+(+mm[1])); }
      }catch(_){}
      for(const k of nkeys){const o=offs[k];const p=k.split(':');const b=books[p[0]];if(!b)continue;const n=+p[1];
        if(have.has(b.bank+':'+n))continue;
        const amt=+o.amt||0;const due=String(o.due||'');if(amt<0.001||due<'2026-11-01')continue;
        const b24=dueBase(due);let col;if(b24<=LIVE_BASE)col=col25(0,'remain');else if(b24<=23)col=col25(b24,'future');else continue;
        /* 05/12/2026 باسم: شيك الراتب ما بينزل تحت «أخرى (شيكات)» — مبلغه ظاهر بسطر الموظف نفسه (راتب/عمولة) من ذمته */
        if(o.kind!=='sal') ensure('أخرى (شيكات)',String(o.txt||'شيك')+' — شيك '+n).arr[col]+=amt;
        chq_notes.push({n,bank:b.bank,book:String(b.no),txt:String(o.txt||''),kind:o.kind==='sal'?'sal':'oth',emp:String(o.emp||''),amt:r3(amt),due});
      }
    }
  }catch(e){ console.error('chq-notes skipped — '+String((e&&e.message)||e)); }
  for(const t of tagNotes) chq_notes.push(t);
  // شادي: راتب مدفوع بنكياً — المحرّك يصنّفه ضمن الرواتب، فلا يُكرَّر كشيك (كان يسبّب ازدواج 1140)

  const details={}; for(const s of CHQ_SECTIONS) details[s]=[];
  for(const k of Object.keys(bucket)){ const b=bucket[k]; const arr=b.arr.map(r3);
    if(arr.reduce((a,c)=>a+Math.abs(c),0)<0.001) continue; details[b.section].push([b.name,arr]); }
  for(const s of CHQ_SECTIONS) details[s].sort((a,b)=>b[1].reduce((x,y)=>x+y,0)-a[1].reduce((x,y)=>x+y,0));
  // تفصيل موردون أدوية (كاش) — الشهر الحالي فقط (حسب المورّد، من حركات الصندوق النقدية)
  const cashDrugDet=[];
  for(const r of cashOut){ if(!r.partner_id) continue; const amt=r.credit||0; if(amt<0.001) continue;
    const a=Array(NC).fill(0); a[col25(0,'actual')]=r3(amt); cashDrugDet.push([pname(r.partner_id),a]); }
  cashDrugDet.sort((x,y)=>y[1].reduce((p,q)=>p+q,0)-x[1].reduce((p,q)=>p+q,0));
  details['موردون أدوية (كاش)']=cashDrugDet;
  // تفصيل تحصيل التأمين حسب الشركة — الشهر الحالي (من إيداعات البنك حسب الطرف)
  // 19/11/2026 باسم: تفصيل التأمين من نفس معيار المجموع (الحساب المقابل 110202/110204 بقيود البنك) مش من اسم الطرف — حتى ما يظهر نفس المبلغ بتفصيلين
  const insDet=[];
  { const insRows = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','in',['110202','110204']],['parent_state','=','posted'],['credit','>',0],['date','>=',LIVE_START],['date','<=',TODAY],['move_id.line_ids.account_id.code','=','110102']], ['credit'], ['partner_id']], { lazy:false }]);
    for(const g of insRows){ const amt=g.credit||0; if(amt<0.001) continue; const a=Array(NC).fill(0); a[col25(0,'actual')]=r3(amt); insDet.push([pname(g.partner_id)||'غير محدد',a]); } }
  const cbIn = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
    [[['account_id.code','in',['110101','110102']],['parent_state','=','posted'],['debit','>',0],['date','>=',LIVE_START],['date','<=',TODAY]], ['move_id']]]);
  const cbIds=[...new Set(cbIn.map(r=>r.move_id&&r.move_id[0]).filter(Boolean))].filter(id=>!SKIP_MOVES.has(id));
  const arDet=[];
  if(cbIds.length){ const arRows = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110201'],['parent_state','=','posted'],['credit','>',0],['move_id','in',cbIds]], ['credit'], ['partner_id']], { lazy:false }]);
    for(const g of arRows){ const amt=g.credit||0; if(amt<0.001) continue; const a=Array(NC).fill(0); a[col25(0,'actual')]=r3(amt); arDet.push([pname(g.partner_id)||'\u063a\u064a\u0631 \u0645\u062d\u062f\u062f',a]); } }
  arDet.sort((x,y)=>y[1][col25(0,'actual')]-x[1][col25(0,'actual')]);
  const cbOut = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
    [[['account_id.code','in',['110101','110102']],['parent_state','=','posted'],['credit','>',0],['date','>=',LIVE_START],['date','<=',TODAY]], ['move_id']]]);
  const cbOutIds=[...new Set(cbOut.map(r=>r.move_id&&r.move_id[0]).filter(Boolean))];
  const comDet=[];
  if(cbOutIds.length){ const comRows = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','in',['110205','610004']],['parent_state','=','posted'],['debit','>',0],['move_id','in',cbOutIds],'|',['account_id.code','=','610004'],['name','ilike','\u0639\u0645\u0648\u0644']], ['debit'], ['partner_id']], { lazy:false }]);
    for(const g of comRows){ const amt=g.debit||0; if(amt<0.001) continue; if(/خالد لطفي/.test(pname(g.partner_id)||'')) continue; /* 05/12/2026 باسم: عمولته إضافي مش عمولة بيع */ const a=Array(NC).fill(0); a[col25(0,'actual')]=r3(amt); comDet.push([pname(g.partner_id)||'\u063a\u064a\u0631 \u0645\u062d\u062f\u062f',a]); } }
  const comAcc = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=','110205'],['parent_state','=','posted'],['credit','>',0],['date','>=',PREV_END.slice(0,8)+'01'],['date','<=',PREV_END],['move_id.line_ids.account_id.code','=','610004']], ['credit'], ['partner_id']], { lazy:false }]);
  for(const g of comAcc){ const nm=pname(g.partner_id)||'\u063a\u064a\u0631 \u0645\u062d\u062f\u062f'; const acc=g.credit||0; if(acc<0.001) continue;
    let row=comDet.find(x=>x[0]===nm); if(!row){ row=[nm,Array(NC).fill(0)]; comDet.push(row); }
    row[1][col25(0,'remain')]=r3(Math.max(0, acc-(row[1][col25(0,'actual')]||0))); }
  comDet.sort((x,y)=>x[0].localeCompare(y[0],'ar'));
  details['\u0639\u0645\u0648\u0644\u0627\u062a \u0628\u064a\u0639 \u0644\u0644\u0639\u0627\u0645\u0644\u064a\u0646']=comDet;
  details['\u062a\u062d\u0635\u064a\u0644 \u0630\u0645\u0645 \u0639\u0645\u0644\u0627\u0621']=arDet;
  details['تحصيل تأمين']=insDet;

  // 19/11/2026 باسم: ذمم الموظفين الفعلية (110205) لكل موظف، مقسومة عمولة/راتب — الباقي للموظف على الشركة
  // 19/11/2026 باسم: البطاقة الفعلية غير المودعة = مبيعات بطاقات الورديات اللي سكّرت بعد آخر قيد تحصيل بنكي على حساب الفيزا (110104)
  let card_real=null; try{
    const lb = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
      [[['account_id.code','=','110104'],['parent_state','=','posted'],['credit','>',0],['move_id.name','=like','BNK01/%'],'|',['name','ilike','Visa Payment'],['name','ilike','NI Payment']] /* 05/12/2026 باسم: آخر تحصيل فيزا حقيقي — حوالات الكليك (NTWK) مش تسوية بطاقات وكانت تصفّر البطاقة */, ['id','date']], { order:'date desc, id desc', limit:1 }]);
    const lastId = lb.length ? lb[0].id : 0;
    const cs = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110104'],['parent_state','=','posted'],['debit','>',0],['date','>=',(lb.length?lb[0].date:'2026-01-01')] /* 30/11/2026 باسم: بالتاريخ مش بالرقم — ترحيل كشف البنك متأخر كان يصفّر البطاقة */,'|',['move_id.name','=like','PBNK1/%'],['journal_id.type','=','cash']] /* 27/11 باسم: تصحيحات «كاش ⇄ فيزا» (قيود الصندوق على 110104) مبيعات بطاقة حقيقية */, ['debit'], []], { lazy:false }]);
    card_real = { amount: r3((cs[0]&&cs[0].debit)||0), n: (cs[0]&&cs[0].__count)||0, last_bank_date: lb.length?lb[0].date:null };
  }catch(_){ card_real=null; }
  // 05/12/2026 باسم: رصيد أول الشهر بيتحسب على وضع آخر يوم بالشهر الماضي (مش وضع اليوم) — البطاقة غير المودعة كما كانت بنهاية الشهر
  let card_open=null; try{
    const lo = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','search_read',
      [[['account_id.code','=','110104'],['parent_state','=','posted'],['credit','>',0],['move_id.name','=like','BNK01/%'],['date','<=',PREV_END],'|',['name','ilike','Visa Payment'],['name','ilike','NI Payment']], ['date']], { order:'date desc, id desc', limit:1 }]);
    const d0 = lo.length ? lo[0].date : '2026-01-01';
    const co = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110104'],['parent_state','=','posted'],['debit','>',0],['date','>=',d0],['date','<=',PREV_END],'|',['move_id.name','=like','PBNK1/%'],['journal_id.type','=','cash']], ['debit'], []], { lazy:false }]);
    const vb = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110104'],['parent_state','=','posted'],['date','<=',PREV_END]], ['balance'], []], { lazy:false }]);
    card_open = { amount: r3((co[0]&&co[0].debit)||0), visa: r3((vb[0]&&vb[0].balance)||0), last_bank_date: d0, at: PREV_END };
  }catch(_){ card_open=null; }
  let staff_due=[]; try{
    const sdAll = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110205'],['parent_state','=','posted'],['partner_id','!=',false]], ['balance'], ['partner_id']], { lazy:false }]);
    const sdCom = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110205'],['parent_state','=','posted'],['partner_id','!=',false],['date','>=','2026-01-01'],'|',['name','ilike','عمول'],['move_id.line_ids.account_id.code','=','610004']], ['debit','credit'], ['partner_id']], { lazy:false }]);
    const comOpen={}; for(const g of sdCom){ if(g.partner_id) comOpen[g.partner_id[0]] = (g.credit||0)-(g.debit||0); }
    // 27/11 باسم: مستحقات مزاولة المهنة (عماد، لينا…) بتنزل ببند «رسوم مزاولة المهنة» مش الرواتب
    const sdLic = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110205'],['parent_state','=','posted'],['partner_id','!=',false],['date','>=','2026-01-01'],['name','ilike','مزاول']], ['debit','credit'], ['partner_id']], { lazy:false }]);
    const licOpen={}; for(const g of sdLic){ if(g.partner_id) licOpen[g.partner_id[0]] = (g.credit||0)-(g.debit||0); }
    /* 05/12/2026 باسم: الإضافي والعلاوات المقيّدة للموظف بالشهر الماضي (مثل إضافي محمد عيد 104.6) بتنزل تحت «إضافي وعلاوات ومكافآت» مش الرواتب */
    const BON={}; try{ const _bs=PREV_END.slice(0,8)+'01';
      const sb = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
        [[['account_id.code','=','110205'],['parent_state','=','posted'],['partner_id','!=',false],['credit','>',0],['date','>=',_bs],['date','<=',PREV_END],['journal_id.type','not in',['bank','cash']],
          '|','|','|',['name','ilike','إضاف'],['name','ilike','اضاف'],['name','ilike','علاو'],['name','ilike','مكاف']], ['credit'], ['partner_id']], { lazy:false }]);
      for(const g of (sb||[])){ if(g.partner_id) BON[g.partner_id[0]]=(g.credit||0); } }catch(_){}
    // 05/12/2026 باسم: عمولة الموظف بالتدفق = مفضلة + فيفو الشهر الماضي من صفحة المسير (أرشيف الإقفال) — شادي ما إله عمولة
    const _mz=s=>String(s||'').toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/^د\.\s*/,'').trim();
    const _mt=s=>_mz(s).split(/\s+/).map(w=>w.replace(/^ال(?=..)/,'')).filter(Boolean);
    const _MC=[]; try{ const pm=PREV_END.slice(0,7); const A=JSON.parse(fs.readFileSync('/home/titani24/qa_data/idara_targets_archive/'+pm+'.json','utf8')); let F={}; try{ F=JSON.parse(fs.readFileSync('/home/titani24/qa_data/idara_targets_archive/fefo-'+pm+'.json','utf8')).rows||{}; }catch(_){}
      const seen={}; for(const en in (A.rows||{})){ const x=A.rows[en]; const nm=String(x.name||x.ar||en); const fe=(x.fefo&&x.fefo.bonus!=null)?+x.fefo.bonus:(F[en]?+F[en].bonus||0:0); _MC.push({t:_mt(nm),e:_mt(en),v:(+x.commission||0)+fe}); seen[en]=1; }
      for(const en in F){ if(seen[en]) continue; _MC.push({t:_mt(F[en].ar||en),v:+F[en].bonus||0}); } }catch(_){}
    const masirComm=nm=>{ if(/شادي/.test(nm)) return 0; if(!_MC.length) return null; const T=_mt(nm); let best=null; for(const m of _MC){ if((m.t.length&&m.t.every(w=>T.includes(w)))||(m.e&&m.e.length&&m.e.every(w=>T.includes(w)))||(T.length>=2&&m.e&&T.every(w=>m.e.includes(w)))){ best=(best||0)+m.v; break; } } return best==null?0:best; };
    // 05/12/2026 باسم: شيك راتب الشهر الماضي اللي انصرف هالشهر بينقسم حسب المسير — عمولته (مفضلة+فيفو) بتنزل تحت العمولات مش الرواتب
    const PAIDC={}; try{ const _pm=+PREV_END.slice(5,7); const _d=new Date(PREV_END+'T00:00:00Z'); _d.setUTCDate(_d.getUTCDate()+1); const _ls=_d.toISOString().slice(0,10);
      const sp = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
        [[['account_id.code','=','110205'],['parent_state','=','posted'],['debit','>',0],['date','>=',_ls],['journal_id.type','in',['bank','cash']],['name','ilike','راتب شهر '+_pm]], ['debit'], ['partner_id']], { lazy:false }]);
      /* العمولة اللي انقيدت أصلاً بسطر «عمولة» (القيد الصحيح) بتنحسب لحالها — ما بتنخصم مرتين */
      const cp = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
        [[['account_id.code','=','110205'],['parent_state','=','posted'],['debit','>',0],['date','>=',_ls],['journal_id.type','in',['bank','cash']],['name','ilike','عمول']], ['debit'], ['partner_id']], { lazy:false }]);
      const CPD={}; for(const g of (cp||[])){ if(g.partner_id) CPD[g.partner_id[0]]=(g.debit||0); }
      for(const g of (sp||[])){ if(!g.partner_id) continue; const nm=pname(g.partner_id); const mc=masirComm(nm)||0; const c=Math.min(g.debit||0, Math.max(0, mc-(CPD[g.partner_id[0]]||0))); const b=Math.min(Math.max(0,(g.debit||0)-c), BON[g.partner_id[0]]||0); if(c>0.0005||b>0.0005) PAIDC[g.partner_id[0]]={nm, c:r3(c), b:r3(b)}; }
      for(const pid in CPD){ if(!PAIDC[pid]) PAIDC[pid]={nm:'', c:0, labelled:CPD[pid]}; else PAIDC[pid].labelled=CPD[pid]; }
      /* 05/12/2026 باسم: فحص القيد — كل شيك راتب انصرف لازم يكون فيه سطر «عمولة» = مفضلة+فيفو حسب المسير */
      const EC=[]; for(const g of (sp||[])){ if(!g.partner_id) continue; const pid=g.partner_id[0]; const nm=pname(g.partner_id); const lab=r3(CPD[pid]||0); const exp=r3(Math.min(masirComm(nm)||0, (g.debit||0)+lab));
        EC.push({partner:nm, month:_pm, paid:r3((g.debit||0)+lab), expected:exp, booked:lab, ok:Math.abs(exp-lab)<0.01}); }
      globalThis.__ENTRYCHK=EC;
    }catch(_){}
    globalThis.__PAIDC=PAIDC;
    for(const g of sdAll){ if(!g.partner_id) continue; const due=-(g.balance||0); if(due<0.001) continue;
      const _mcv=masirComm(pname(g.partner_id));
      const comm=Math.min(due, Math.max(0, (_mcv!=null?_mcv:(comOpen[g.partner_id[0]]||0)) - (PAIDC[g.partner_id[0]]?(PAIDC[g.partner_id[0]].c+(PAIDC[g.partner_id[0]].labelled||0)):0)));
      const lic=Math.min(due-comm, Math.max(0, licOpen[g.partner_id[0]]||0));
      const bon=Math.min(due-comm-lic, Math.max(0, (BON[g.partner_id[0]]||0)-((PAIDC[g.partner_id[0]]&&PAIDC[g.partner_id[0]].b)||0)));
      staff_due.push({ partner:pname(g.partner_id), due:r3(due), comm:r3(comm), lic:r3(lic), bon:r3(bon), sal:r3(due-comm-lic-bon) }); }
    staff_due.sort((a,b)=>b.due-a.due);
  }catch(_){ staff_due=null; }
  let accrued=[]; try{ const ac = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
    [[['account_id.code','=like','6%'],['parent_state','=','posted'],['date','>=','2026-01-01'],['date','<=','2026-12-31']], ['balance'], ['account_id','date:month']], { lazy:false }]);
    const am={}; for(const g of ac){ const nm=pname(g.account_id); const mi=MONTHS.indexOf(String(g['date:month']||'').split(' ')[0]); if(!nm||mi<0) continue; if(!am[nm]) am[nm]=Array(12).fill(0); am[nm][mi]+=g.balance||0; }
    accrued=Object.keys(am).sort().map(k=>[k,am[k].map(r3)]); }catch(_){ accrued=[]; }
  const cheque_issues=[];
  for(const row of over){ const amt=r3(row.credit||0); if(amt<0.001) continue;
    cheque_issues.push({ partner:pname(row.partner_id), due:String(row['date_maturity:month']||''), amount:amt }); }
  cheque_issues.sort((a,b)=>b.amount-a.amount);
  let monthly=null; try{ let prevMonthly=null; if(process.env.CF_LIGHT==="1"){ try{ prevMonthly=JSON.parse(fs.readFileSync(OUT,"utf8")).monthly; }catch(_){} } const mopts=(process.env.CF_LIGHT==="1"&&prevMonthly&&!prevMonthly.error)?{light:true,prev:prevMonthly,liveIdx:LIVE_BASE,liveStart:LIVE_START}:{liveIdx:LIVE_BASE}; monthly=await computeMonthly(rpc,uid,DB,KEY,mopts); }catch(e){ monthly={error:String(e&&e.message||e)}; }

  // 27/11 باسم: «أخرى نقدية» قائمة منسدلة بالبنود اللي ما إلها مكان (حسب الحساب بأودو) — الشهر الحالي بعمود «فعلي»
  if(monthly&&monthly.oth&&Object.keys(monthly.oth).length){ const od=[]; for(const nm in monthly.oth){ const a=Array(NC).fill(0); (monthly.oth[nm]||[]).forEach((v,mi)=>{ if(!v) return; const b=mi; if(b<10||b>LIVE_BASE) return; /* باسم 27/11: بس من شهر 11 وطالع */ a[b===LIVE_BASE?col25(b,'actual'):col25(b)]=r3(v); }); if(a.some(v=>Math.abs(v)>0.0005)) od.push([nm,a]); } od.sort((x,y)=>y[1].reduce((s,v)=>s+v,0)-x[1].reduce((s,v)=>s+v,0)); details['أخرى نقدية']=od; }
  // 27/11 باسم: توزيع كل بند مصروف على الفروع من أودو (شهر 11 وطالع) — الصفحة بتحطه مكان أرقام الملف القديمة لهالشهور
  // 27/11 باسم: قائمة منسدلة للمزاولة — براءة، لينا، عماد بترتيب ثابت (شهر 11 وطالع)؛ مستحقهم اللي ما انصرف بيضيفه staff_due.lic بالصفحة
  if(monthly&&!monthly.error){ const LIC=monthly.lic||{}; const names=Object.keys(LIC); const used=new Set(); const rows=[];
    const fill=n=>{ const a=Array(NC).fill(0); (LIC[n]||[]).forEach((v,mi)=>{ if(!v||mi<10||mi>LIVE_BASE) return; a[mi===LIVE_BASE?col25(mi,'actual'):col25(mi)]=r3(v); }); return a; };
    for(const [lbl,re] of [['براءة يوسف ادم جبران',/براء|baraa/i],['لينا عزام محمد يوسف الداودي',/لينا|الداودي/],['عماد توفيق عبد الفتاح عطيه',/عماد/]]){ const n=names.find(x=>re.test(x)); if(n) used.add(n); rows.push([lbl, n?fill(n):Array(NC).fill(0)]); }
    for(const n of names){ if(used.has(n)) continue; const a=fill(n); if(a.some(v=>Math.abs(v)>0.0005)) rows.push([n,a]); }
    details['رسوم مزاولة المهنة']=rows; }
  /* 05/12/2026 باسم: لمين انصرفت العمولات — الشهور الفعلية من 11 وطالع تنزل باسم كل موظف تحت بند العمولات */
  try{ const _K='عمولات بيع للعاملين'; if(monthly&&monthly.br&&monthly.br[_K]&&Array.isArray(details[_K])){ for(const lb in monthly.br[_K]){ (monthly.br[_K][lb]||[]).forEach((v,mi)=>{ if(!v||mi<10||mi>=LIVE_BASE) return; let row=details[_K].find(x=>x[0]===lb); if(!row){ row=[lb,Array(NC).fill(0)]; details[_K].push(row); } row[1][col25(mi)]=r3((row[1][col25(mi)]||0)+v); }); } } }catch(_){}
  /* 05/12/2026 باسم: قائمة منسدلة لبند «إضافي وعلاوات ومكافآت» — لمين انصرف (من 11/2026 وطالع)، ومنها عمولة خالد لطفي */
  try{ const _B='إضافي وعلاوات ومكافآت';
    const br = await rpc('object','execute_kw',[DB, uid, KEY, 'account.move.line','read_group',
      [[['account_id.code','=','110205'],['parent_state','=','posted'],['debit','>',0],['date','>=','2026-11-01'],['journal_id.type','in',['bank','cash']],
        '|','|','|','|',['name','ilike','علاو'],['name','ilike','مكاف'],['name','ilike','اضاف'],['name','ilike','إضاف'],'&',['partner_id.name','ilike','خالد لطفي'],['name','ilike','عمول']],
       ['debit'], ['partner_id','date:month']], { lazy:false }]);
    const rows=[]; for(const g of (br||[])){ const b24=monthBase(g['date:month']); if(b24<10||b24>LIVE_BASE) continue; const nm=pname(g.partner_id)||'غير محدد';
      let row=rows.find(x=>x[0]===nm); if(!row){ row=[nm,Array(NC).fill(0)]; rows.push(row); }
      const c=(b24===LIVE_BASE)?col25(0,'actual'):col25(b24); row[1][c]=r3((row[1][c]||0)+(g.debit||0)); }
    if(rows.length) details[_B]=rows;
  }catch(e){ console.error('bonus det skipped — '+String((e&&e.message)||e)); }
  if(monthly&&monthly.br){ const mk=details['رسوم مزاولة المهنة']?['رسوم مزاولة المهنة']:[]; for(const cat in monthly.br){ if(cat==='الرواتب والأجور'||cat==='أخرى نقدية'||details[cat]) continue; const rows=[]; for(const lb in monthly.br[cat]){ const a=Array(NC).fill(0); (monthly.br[cat][lb]||[]).forEach((v,mi)=>{ if(!v||mi<10||mi>LIVE_BASE) return; a[mi===LIVE_BASE?col25(mi,'actual'):col25(mi)]=r3(v); }); if(a.some(v=>Math.abs(v)>0.0005)) rows.push([lb,a]); } if(rows.length){ details[cat]=rows; mk.push(cat); } } details.__merge={cats:mk,from:10}; }
  if(monthly&&monthly.det&&Object.keys(monthly.det).length){ const sd=[]; for(const nm in monthly.det){ const a=Array(NC).fill(0); a[col25(0,'actual')]=r3(monthly.det[nm]); sd.push([nm,a]); } sd.sort((x,y)=>y[1].reduce((s,v)=>s+v,0)-x[1].reduce((s,v)=>s+v,0)); if(sd.length) details['الرواتب والأجور']=sd; }
  /* 05/12/2026 باسم: شيك راتب الشهر الماضي اللي انصرف هالشهر — عمولته (حسب المسير) بتنتقل من الرواتب للعمولات باسم الموظف */
  try{ const P=globalThis.__PAIDC||{}; const SK='الرواتب والأجور', CK='عمولات بيع للعاملين'; let C=0; const ac=col25(0,'actual');
    if(!Array.isArray(details[CK])) details[CK]=[];
    for(const pid in P){ const {nm,c}=P[pid]; if(!(c>0)) continue; C+=c;
      const sr=(details[SK]||[]).find(x=>x[0]===nm); if(sr){ sr[1][ac]=r3(Math.max(0,(sr[1][ac]||0)-c)); }
      let cr=details[CK].find(x=>x[0]===nm); if(!cr){ cr=[nm,Array(NC).fill(0)]; details[CK].push(cr); } cr[1][ac]=r3((cr[1][ac]||0)+c); }
    if(C>0){ salByTransfer=Math.max(0,salByTransfer-C);
      for(const side of ['bank','box']){ const O=monthly&&monthly[side]&&monthly[side].OUT; if(!O||!Array.isArray(O[SK])||!(O[SK][LIVE_BASE]>0)) continue; const take=Math.min(C,O[SK][LIVE_BASE]); O[SK][LIVE_BASE]=r3(O[SK][LIVE_BASE]-take); if(!Array.isArray(O[CK])) O[CK]=Array(O[SK].length).fill(0); O[CK][LIVE_BASE]=r3((O[CK][LIVE_BASE]||0)+take); C-=take; if(C<=0.0005) break; } }
  }catch(e){ console.error('salary/comm split skipped — '+String((e&&e.message)||e)); }
  /* 05/12/2026 باسم: شيك راتب انصرف وفيه إضافي الشهر الماضي — الإضافي بينتقل من الرواتب لـ«إضافي وعلاوات ومكافآت» باسم الموظف */
  try{ const P=globalThis.__PAIDC||{}; const SK='الرواتب والأجور', BK='إضافي وعلاوات ومكافآت'; let C=0; const ac=col25(0,'actual');
    if(!Array.isArray(details[BK])) details[BK]=[];
    for(const pid in P){ const {nm,b}=P[pid]; if(!(b>0)) continue; C+=b;
      const sr=(details[SK]||[]).find(x=>x[0]===nm); if(sr){ sr[1][ac]=r3(Math.max(0,(sr[1][ac]||0)-b)); }
      let br=details[BK].find(x=>x[0]===nm); if(!br){ br=[nm,Array(NC).fill(0)]; details[BK].push(br); } br[1][ac]=r3((br[1][ac]||0)+b); }
    if(C>0){ salByTransfer=Math.max(0,salByTransfer-C);
      for(const side of ['bank','box']){ const O=monthly&&monthly[side]&&monthly[side].OUT; if(!O||!Array.isArray(O[SK])||!(O[SK][LIVE_BASE]>0)) continue; const take=Math.min(C,O[SK][LIVE_BASE]); O[SK][LIVE_BASE]=r3(O[SK][LIVE_BASE]-take); if(!Array.isArray(O[BK])) O[BK]=Array(O[SK].length).fill(0); O[BK][LIVE_BASE]=r3((O[BK][LIVE_BASE]||0)+take); C-=take; if(C<=0.0005) break; } }
  }catch(e){ console.error('salary/bonus split skipped — '+String((e&&e.message)||e)); }
  /* 05/12/2026 باسم: البطاقة اللي ما انحوّلت آخر الشهر الماضي = البطاقة الفعلية هلا ناقص حركة حساب البطاقة بأودو من وقتها (مبيعات − تحويلات البنك).
     مبيعات آخر يوم بس كانت بتفوّت مبيعات أقدم البنك حوّلها بأول الشهر (6,167 تحويلات مقابل 4,707 مبيعات) — فطلع «فرق تسوية» 1,035 */
  try{ if(card_open&&card_real&&typeof current['فيزا تحت التحصيل']==='number'){ card_open.amount_lastday=card_open.amount;
    card_open.amount=r3(Math.max(0,(card_real.amount||0)-(current['فيزا تحت التحصيل']-(card_open.visa||0)))); } }catch(_){}
  writeOut({ generated_at: nowISO(), source: 'أودو مباشرة',
    live_idx: LIVE_BASE, live_label: `${AR_MONTH[LM-1]} ${LY}`,
    opening: { 'الصندوق':698.6,'البنك العربي':2000.25,'بنك صفوة':0,'فيزا تحت التحصيل':2294.0,'الإجمالي':4992.85 },
    current, realmov: realmov.map(r3),
    real_open_live,
    closing_oct: real_open_live,
    live_income: { 'مبيعات كاش': r3(cashSales), 'تحصيل فيزا': r3(cardSales), 'تحصيل تأمين': r3(insurIn), 'متحصلات أخرى وتسويات': r3(othIn), 'موردون أدوية (كاش)': r3(supCashDrug), 'أخرى (كاش)': r3(cashOther), 'الرواتب والأجور': r3(salByTransfer), 'مصاريف بنكية': r3(bankOther), 'تسويات حساب الفيزا': r3(visaAdj) },
    monthly,
    details, cheque_issues, accrued, staff_due, card_real, card_open, chq_notes, entry_checks: globalThis.__ENTRYCHK||[], sal_plan: (()=>{ /* 05/12/2026 باسم: الرواتب المتوقعة من المسير الجديد = الأساسي ناقص ضمان الموظف 7.5% — أيمن 600 افتراضي */
      try{ const M=JSON.parse(fs.readFileSync('/home/titani24/qa_data/idara_private/hr/masir.json','utf8'));
        return (M.employees||[]).filter(e=>e.active!==false).map(e=>{ const b=+e.basic||0; if(/[أا]يمن/.test(String(e.name))&&b<=0) return {name:String(e.name), net:600}; /* نفس صافي صفحة المسير: الأساسي − ضمان الموظف (7.5%، أو 21.75% إذا الضمان كامل عليه) − التأمين الصحي */ const sb=+e.soc_base||0; const ded=e.soc_self_full?r3(sb*0.2175):r3(sb*0.075); return {name:String(e.name), net:r3(Math.max(0,b-ded-(+e.health||0)))}; }).filter(x=>x.net>0);
      }catch(_){ return null; } })(),
    errors: [], note: 'يُحدَّث آليًا كل 8 ساعات — الشهر الحالي مقسوم فعلي/باقي' });
  const fdone = Object.values(details).reduce((a,c)=>a+(Array.isArray(c)?c.length:0),0);
  console.log(`cf-build v3 ok — balance=${current['الإجمالي']} | open_live=${real_open_live} | rows=${fdone} | issues=${cheque_issues.length} | live_idx=${LIVE_BASE}`);
} catch (e) {
  const err = { time: nowISO().replace('T',' ').slice(0,16), msg: String((e && e.message) || e) };
  let prev = {}; try { prev = JSON.parse(fs.readFileSync(OUT,'utf8')); } catch {}
  prev.errors = [err, ...(prev.errors || [])].slice(0, 20);
  prev.last_error_at = err.time;
  writeOut(prev);
  console.error('cf-build error — ' + err.msg);
  process.exit(1);
}
