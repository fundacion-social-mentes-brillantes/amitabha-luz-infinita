/* ============================================================
   Amitabha Luz Infinita — Gestión de velas artesanales
   SPA vanilla JS · Guarda siempre en localStorage y, con sesión, en Firebase.
   Dic 2026: auditoría con Codex. Entrada segura, recetas con mezclas, curado por cera,
   unidades de compra, inventario exacto, pruebas de quemado y asistente «Luz» (Claude Haiku).
   ============================================================ */
import { iniciarAsistente } from './asistente.js';

const $ = (q) => document.querySelector(q);
const esc = (v) => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const pad = (n) => String(n).padStart(2,'0');
// Fechas en hora LOCAL (Colombia): toISOString usa UTC y corre la fecha después de las 7 p. m.
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today = () => localDate(new Date());
const parseDate = (s) => { const [y,m,d] = String(s || today()).split('-').map(Number); return new Date(y || 1970, (m || 1) - 1, d || 1); };
const addDays = (date, days) => { const d = parseDate(date); d.setDate(d.getDate() + num(days)); return localDate(d); };
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : today();
// Acepta coma decimal (estilo colombiano) y nunca devuelve NaN
const num = (v) => { if (typeof v === 'string') v = v.trim().replace(',', '.'); if (v === '' || v == null) return 0; const n = Number(v); return Number.isFinite(n) ? n : 0; };
const money = (v) => { try { return new Intl.NumberFormat('es-CO', { style:'currency', currency: state.config.currency || 'COP', maximumFractionDigits: 0 }).format(num(v)); } catch { return new Intl.NumberFormat('es-CO', { style:'currency', currency:'COP', maximumFractionDigits: 0 }).format(num(v)); } };
const pct = (v) => num(v)/100;
const qty1 = (v) => { const n = num(v); return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','); };
const dec = (v, d = 1) => num(v).toFixed(d).replace('.', ',');
const perc = (v) => `${dec(num(v)*100)} %`;
// Para comparar nombres que dicta la usuaria con los guardados: sin tildes, sin mayúsculas, sin espacios dobles
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();

class Aviso extends Error {}

const NAV = [['Inicio','✨'],['Asistente','🌟'],['Insumos','📦'],['Proveedores','🤝'],['Compras','🛍️'],['Productos','🕯️'],['Recetas','📖'],['Producción','🔥'],['Pruebas','🧪'],['Ventas','🏷️'],['Clientes','💕'],['Gastos','💸'],['Reportes','📊'],['Configuración','⚙️']];
const iconOf = (name) => (NAV.find(x => x[0] === name) || ['',''])[1];
const TIPS = {
  Inicio:'Tu negocio de un vistazo: ventas del mes, alertas y accesos rápidos.',
  Asistente:'Luz sabe de velas y organiza tu negocio: pregúntale o cuéntale qué hiciste.',
  Insumos:'Tus materias primas: ceras, fragancias, mechas, envases y más.',
  Proveedores:'Tu directorio de proveedores de confianza.',
  Compras:'Cada compra suma stock y actualiza el costo promedio del insumo.',
  Productos:'Las velas que vendes, con su precio y stock terminado.',
  Recetas:'Fórmulas con mezcla de ceras, colorante y mechas, con costo real y precio sugerido.',
  Producción:'Lotes de fabricación: descuentan insumos y suman las velas buenas al stock.',
  Pruebas:'Anota tus pruebas de quemado para elegir mecha y carga antes de vender.',
  Ventas:'Registra cada venta y mira tu ganancia real al instante.',
  Clientes:'Tus clientas y clientes frecuentes.',
  Gastos:'Gastos generales del negocio (arriendo, servicios, publicidad…).',
  Reportes:'Rentabilidad por producto, canal, tipo de cera y evolución mensual.',
  Configuración:'Ajustes del negocio, curado por tipo de cera, respaldos y datos de ejemplo.',
};

const TIPOS_CERA = ['Soya','Parafina','Coco','Abeja','Palma','Gel','Mezcla','Otra'];
// Valores de referencia de la investigación (fichas de proveedor, dic 2026). Se pueden cambiar en Configuración.
const CURADO_BASE = { Soya:14, Parafina:5, Coco:7, Abeja:14, Palma:7, Gel:1, Mezcla:7, Otra:7 };
const CARGA_MAX_BASE = { Soya:10, Parafina:10, Coco:10, Abeja:6, Palma:6, Gel:0, Mezcla:10, Otra:10 };
// Conversión de la unidad en que se compra a la unidad en que se lleva el stock
const FACTORES = { g:{ g:1, kg:1000, ml:1, L:1000 }, ml:{ ml:1, L:1000, g:1, kg:1000 }, und:{ und:1 }, m:{ m:1, cm:.01 } };

const LS = 'amitabha-luz-infinita-v1';
const SESSION = 'amitabha-session';
let active = 'Inicio';
let editing = null;            // {type, id} cuando se está editando un registro
let user = null;
let cloud = null;
let toastTimer = null;
let unsubscribe = null;        // escucha de cambios hechos en otro aparato
let pendingRender = false;
let cloudPending = false;

function emptyState(){ return { config:{ businessName:'Amitabha Luz Infinita', instagram:'amitabha.luzinfinita', currency:'COP', targetMargin:.55, paymentFeePct:.04, paymentFeeFixed:0, cureByWax:{ ...CURADO_BASE }, costingMethod:'Promedio ponderado móvil' }, suppliers:[], supplies:[], products:[], recipes:[], purchases:[], productions:[], sales:[], customers:[], expenses:[], tests:[], movements:[], rev:0 }; }
function demoState(){ const s = emptyState(); return { ...s, suppliers:[{id:'sup1',name:'Proveedor principal',phone:'',city:'Bogotá',notes:'Ejemplo'}],supplies:[{id:'soy',name:'Cera de soya',category:'Cera',waxType:'Soya',unitBase:'g',supplierId:'sup1',averageCost:35,currentStock:5000,minimumStock:1000,maxLoadPct:10,technicalNotes:'Ejemplo. Pide la ficha técnica a tu proveedor.'},{id:'paraffin',name:'Parafina',category:'Cera',waxType:'Parafina',unitBase:'g',supplierId:'sup1',averageCost:15.9,currentStock:3000,minimumStock:800,maxLoadPct:10,technicalNotes:'Ejemplo.'},{id:'frag',name:'Fragancia vainilla premium',category:'Fragancia',unitBase:'g',supplierId:'sup1',averageCost:284,currentStock:800,minimumStock:150,maxLoadPct:0,technicalNotes:'Pide el certificado IFRA (categoría 12).'},{id:'wick',name:'Mecha ECO 10',category:'Mecha',unitBase:'und',supplierId:'sup1',averageCost:1200,currentStock:80,minimumStock:20,technicalNotes:'Probar por diámetro.'},{id:'jar',name:'Envase vidrio 200 g',category:'Envase',unitBase:'und',supplierId:'sup1',averageCost:2100,currentStock:60,minimumStock:12,technicalNotes:''},{id:'label',name:'Etiqueta marca + seguridad',category:'Etiqueta',unitBase:'und',supplierId:'sup1',averageCost:110,currentStock:120,minimumStock:30,technicalNotes:'Incluir advertencia.'},{id:'box',name:'Caja empaque',category:'Empaque',unitBase:'und',supplierId:'sup1',averageCost:1200,currentStock:45,minimumStock:10,technicalNotes:'Regalo.'}],products:[{id:'prod1',sku:'ALI-SOY-200',name:'Vela de soya 200 g',category:'Recipiente',waxType:'Soya',targetWeightG:200,salePrice:69900,finishedStock:12,avgCost:0,status:'Activo'}],recipes:[{id:'rec1',productId:'prod1',name:'Receta soya 200 g',version:1,waxType:'Soya',targetWeightG:200,fragrancePct:8,waxSupplyId:'soy',wax2SupplyId:'',wax2Pct:0,fragranceSupplyId:'frag',colorantSupplyId:'',colorantPct:0,wickSupplyId:'wick',wickCount:1,vesselSupplyId:'jar',labelSupplyId:'label',packageSupplyId:'box',laborCostUnit:1875,overheadCostUnit:500,wastePct:2,cureDays:14,status:'Aprobada',notes:'Ejemplo: verter a 57 °C si es soya 464.'}] }; }

const COLLECTIONS = { supplier:'suppliers', supply:'supplies', product:'products', recipe:'recipes', purchase:'purchases', production:'productions', sale:'sales', customer:'customers', expense:'expenses', test:'tests' };

// Sanea cualquier estado cargado (localStorage, nube o respaldo pegado)
function normalizeState(raw){
  const base = emptyState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const s = { ...base, ...raw, config: { ...base.config, ...(raw.config || {}) } };
  Object.values(COLLECTIONS).concat(['movements']).forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  if (!/^[A-Za-z]{3}$/.test(String(s.config.currency || ''))) s.config.currency = 'COP';
  s.config.currency = s.config.currency.toUpperCase();
  // Antes solo había curado de soya y parafina: se pasan a la tabla por tipo de cera
  const cure = { ...CURADO_BASE, ...(s.config.cureByWax || {}) };
  if (raw.config?.soyCureDays != null && !raw.config?.cureByWax) cure.Soya = num(raw.config.soyCureDays) || cure.Soya;
  if (raw.config?.paraffinCureDays != null && !raw.config?.cureByWax) cure.Parafina = num(raw.config.paraffinCureDays) || cure.Parafina;
  s.config.cureByWax = cure;
  s.recipes.forEach(r => { if (r.wickCount == null) r.wickCount = 1; });
  s.rev = num(s.rev);
  return s;
}
let state = (() => { try { return normalizeState(JSON.parse(localStorage.getItem(LS) || 'null')); } catch { return emptyState(); } })();

/* ============ Nube (Firebase) ============ */
async function initFirebase(){
  const cfg = window.AMITABHA_FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) return;
  const [appMod, authMod, fsMod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.12.4/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.12.4/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/10.12.4/firebase-firestore.js'),
  ]);
  const app = appMod.initializeApp(cfg); const auth = authMod.getAuth(app); const db = fsMod.getFirestore(app);
  cloud = { authMod, fsMod, auth, db };
  setSync('Nube lista');
  // Sesión persistente: si ya había iniciado sesión, entra directo sin pedir clave otra vez
  authMod.onAuthStateChanged(auth, async (u) => {
    if (u && (!user || user.uid !== u.uid || $('#app').classList.contains('hidden'))) { user = u; await afterLogin(); }
    else if (u) user = u;
  });
}
// Los datos de ejemplo sin tocar (sin compras, lotes ni ventas) no son datos reales de nadie
const looksLikeDemo = (s) => s.supplies.some(x => x.id === 'soy') && s.products.some(x => x.id === 'prod1') && !s.sales.length && !s.purchases.length && !s.productions.length;
const stateRef = () =>cloud.fsMod.doc(cloud.db, 'businesses', user.uid, 'app', 'state');

async function loadCloud(){
  if (!cloud || !user?.uid) return;
  const snap = await cloud.fsMod.getDoc(stateRef());
  if (snap.exists()) { state = normalizeState(snap.data().payload); }
  else if ((state.owner && state.owner !== user.uid) || looksLikeDemo(state)) {
    // Lo guardado en este aparato es de OTRA cuenta, o son solo los datos de ejemplo: no se suben. Se empieza vacío.
    state = emptyState();
  }
  // Si no hay nada en la nube y lo local no tiene dueño (datos de antes de este cambio), se conserva y se sube.
  const nuevo = !snap.exists();
  state.owner = user.uid;
  localStorage.setItem(LS, JSON.stringify(state));
  if (nuevo && (state.supplies.length || state.sales.length || state.recipes.length)) await save();
}

// Escucha los cambios hechos desde otro aparato (celular y computador al tiempo)
function listenCloud(){
  if (!cloud || !user?.uid) return;
  if (unsubscribe) unsubscribe();
  unsubscribe = cloud.fsMod.onSnapshot(stateRef(), (snap) => {
    if (!snap.exists() || snap.metadata.hasPendingWrites) return;
    const remote = snap.data().payload;
    if (num(remote?.rev) > num(state.rev)) {
      state = normalizeState(remote); state.owner = user.uid;
      localStorage.setItem(LS, JSON.stringify(state));
      const typing = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
      if (typing) pendingRender = true; else render();
      setSync('Actualizado desde otro aparato ✓');
    }
  }, () => {});
}

async function pushCloud(){
  if (!cloud || !user?.uid || user.uid === 'local') return 'local';
  const { runTransaction, serverTimestamp } = cloud.fsMod;
  const ref = stateRef();
  const result = await Promise.race([
    runTransaction(cloud.db, async (tx) => {
      const snap = await tx.get(ref);
      const remoteRev = snap.exists() ? num(snap.data().payload?.rev) : 0;
      // Otro aparato guardó después de la versión que tenemos: no se pisa su trabajo.
      if (remoteRev >= num(state.rev)) return { conflict: snap.data().payload };
      tx.set(ref, { payload: state, updatedAt: serverTimestamp() });
      return { ok: true };
    }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000)),
  ]);
  if (result.conflict) {
    state = normalizeState(result.conflict); state.owner = user.uid;
    localStorage.setItem(LS, JSON.stringify(state));
    render();
    toast('Había cambios hechos desde otro aparato y se cargaron. Revisa y repite tu último cambio.', 'warn');
    return 'conflict';
  }
  return 'ok';
}

async function save(){
  state.rev = num(state.rev) + 1;
  if (user?.uid) state.owner = user.uid;
  localStorage.setItem(LS, JSON.stringify(state));
  render(); // la pantalla responde de inmediato; la nube sincroniza después
  if (cloud && user?.uid && user.uid !== 'local') {
    setSync('Guardando en la nube…');
    try { const r = await pushCloud(); cloudPending = false; if (r === 'ok') setSync('Sincronizado ✓'); }
    catch { cloudPending = true; setSync('Guardado en este aparato · nube pendiente'); }
  } else setSync('Guardado local ✓');
}
// Si quedó algo sin subir (sin señal), se reintenta al volver la conexión o al volver a la app
async function retryCloud(){ if (cloudPending && user?.uid && user.uid !== 'local') { try { state.rev = num(state.rev); const r = await pushCloud(); if (r === 'ok') { cloudPending = false; setSync('Sincronizado ✓'); } } catch {} } }
window.addEventListener('online', retryCloud);
document.addEventListener('visibilitychange', () => { if (!document.hidden) retryCloud(); });
document.addEventListener('focusout', () => { if (pendingRender) setTimeout(() => { if (pendingRender && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { pendingRender = false; render(); } }, 300); });
function setSync(t){ const el = $('#syncStatus'); if (el) el.textContent = t; }

/* ============ Sesión ============ */
let entrando = null;   // evita entrar dos veces a la vez (la ventana de Google y Firebase avisan casi juntas)
async function afterLogin(){
  if (entrando) return entrando;
  entrando = (async () => {
    try { await loadCloud(); setSync('Sincronizado ✓'); } catch { setSync('Sin conexión con la nube'); }
    listenCloud();
    enterApp();
  })();
  try { await entrando; } finally { entrando = null; }
}
function enterApp(){ $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); render(); }
function showLogin(){ $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
function loginError(err){
  const code = err?.code || '';
  if (code.includes('invalid-email')) return 'El correo no es válido.';
  if (code.includes('weak-password')) return 'La contraseña debe tener al menos 6 caracteres.';
  if (code.includes('email-already-in-use')) return 'Ese correo ya tiene cuenta. Usa «Entrar».';
  if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('user-not-found')) return 'Correo o contraseña incorrectos. Si es tu primera vez, usa «Crear cuenta nueva».';
  if (code.includes('too-many-requests')) return 'Demasiados intentos. Espera unos minutos.';
  if (code.includes('popup-closed') || code.includes('cancelled-popup')) return 'Se cerró la ventana de Google antes de terminar.';
  if (code.includes('network-request-failed')) return 'Sin conexión. Intenta de nuevo.';
  return 'No se pudo iniciar sesión. Intenta de nuevo.';
}
// En Safari de iPhone la ventana de Google puede «cerrarse con error» aunque la sesión ya quedó abierta.
// Antes eso borraba la usuaria y Luz decía «Inicia sesión». Ahora manda lo que diga Firebase.
async function rescatarSesion(err){
  const actual = cloud?.auth?.currentUser || null;
  if (actual) { user = actual; if ($('#app').classList.contains('hidden')) await afterLogin(); return; }
  user = null; $('#loginStatus').textContent = loginError(err);
}
function credentials(){
  const email = $('#email').value.trim(), pass = $('#password').value;
  if (!email || !pass) { $('#loginStatus').textContent = 'Escribe tu correo y tu contraseña, o entra con Google.'; return null; }
  return { email, pass };
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = credentials(); if (!c) return;
  try {
    if (!cloud) { $('#loginStatus').textContent = 'No hay conexión con la nube. Revisa tu internet y recarga.'; return; }
    user = (await cloud.authMod.signInWithEmailAndPassword(cloud.auth, c.email, c.pass)).user;
    await afterLogin();
  } catch (err) { await rescatarSesion(err); }
});
$('#createAccount')?.addEventListener('click', async () => {
  const c = credentials(); if (!c) return;
  if (!cloud) { $('#loginStatus').textContent = 'No hay conexión con la nube. Revisa tu internet y recarga.'; return; }
  if (!confirm(`¿Crear una cuenta nueva con ${c.email}?`)) return;
  try { user = (await cloud.authMod.createUserWithEmailAndPassword(cloud.auth, c.email, c.pass)).user; await afterLogin(); }
  catch (err) { await rescatarSesion(err); }
});
$('#googleLogin')?.addEventListener('click', async () => {
  try {
    if (!cloud) { $('#loginStatus').textContent = 'No hay conexión con la nube. Revisa tu internet y recarga.'; return; }
    const { GoogleAuthProvider, signInWithPopup } = cloud.authMod;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    user = (await signInWithPopup(cloud.auth, provider)).user;
    await afterLogin();
  } catch (err) { await rescatarSesion(err); }
});
$('#logout').addEventListener('click', async () => {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  if (cloud) { try { await cloud.authMod.signOut(cloud.auth); } catch {} }
  user = null; editing = null; active = 'Inicio';
  localStorage.removeItem(SESSION);
  $('#loginStatus').textContent = 'Sesión cerrada.';
  showLogin();
});

/* ============ Cálculos ============ */
function supply(id){ return state.supplies.find(s => s.id === id) || {}; }
function product(id){ return state.products.find(p => p.id === id) || {}; }
const recipeOf = (productId) => state.recipes.find(x => x.productId === productId);
function calcRecipe(r){
  const fr = pct(r.fragrancePct), cr = r.colorantSupplyId ? pct(r.colorantPct) : 0, target = num(r.targetWeightG);
  const waxG = target / (1 + fr + cr), fragG = waxG * fr, colorG = waxG * cr;
  const w2 = r.wax2SupplyId ? Math.min(1, Math.max(0, pct(r.wax2Pct))) : 0;
  const wax1G = waxG * (1 - w2), wax2G = waxG * w2;
  const wicks = Math.max(1, num(r.wickCount) || 1);
  const waxCost = wax1G * num(supply(r.waxSupplyId).averageCost) + wax2G * num(supply(r.wax2SupplyId).averageCost);
  const fragCost = fragG * num(supply(r.fragranceSupplyId).averageCost), colorCost = colorG * num(supply(r.colorantSupplyId).averageCost);
  const fixed = num(supply(r.wickSupplyId).averageCost) * wicks + ['vesselSupplyId','labelSupplyId','packageSupplyId'].reduce((a,k) => a + num(supply(r[k]).averageCost), 0);
  const materials = waxCost + fragCost + colorCost + fixed, waste = materials * pct(r.wastePct);
  const productionCost = materials + waste + num(r.laborCostUnit) + num(r.overheadCostUnit);
  const fee = num(state.config.paymentFeePct), fixedFee = num(state.config.paymentFeeFixed), margin = num(state.config.targetMargin);
  const room = 1 - fee - margin;
  return { waxG, wax1G, wax2G, fragG, colorG, wicks, waxCost, fragCost, colorCost, materials, waste, productionCost,
    finishedFragPct: target ? fragG / target : 0,
    priceFloor: (productionCost + fixedFee) / Math.max(.01, 1 - fee),
    suggestedPrice: room > .05 ? (productionCost + fixedFee) / room : null };
}
// Lo que gasta UNA vela de la receta, insumo por insumo
function usesPerUnit(r){
  const c = calcRecipe(r);
  return [
    { id: r.waxSupplyId, q: c.wax1G }, { id: r.wax2SupplyId, q: c.wax2G }, { id: r.fragranceSupplyId, q: c.fragG }, { id: r.colorantSupplyId, q: c.colorG },
    { id: r.wickSupplyId, q: c.wicks }, { id: r.vesselSupplyId, q: 1 }, { id: r.labelSupplyId, q: 1 }, { id: r.packageSupplyId, q: 1 },
  ].filter(u => u.id && u.q > 0);
}
function maxLoadFor(r){
  const w = supply(r.waxSupplyId);
  return num(w.maxLoadPct) || CARGA_MAX_BASE[r.waxType] || 10;
}
const prodStatus = (p) => (p.readyToSellDate && p.readyToSellDate > today()) ? 'En curado' : 'Lista para venta';
const curingUnits = (productId) => state.productions.filter(x => prodStatus(x) === 'En curado' && state.recipes.find(r => r.id === x.recipeId)?.productId === productId).reduce((a,x) => a + num(x.goodUnits ?? x.plannedUnits), 0);
function stats(){
  const month = today().slice(0,7);
  const s = state.sales.filter(x => String(x.date).startsWith(month));
  const sales = s.reduce((a,b) => a + num(b.netTotal), 0), profit = s.reduce((a,b) => a + num(b.profit), 0);
  return { sales, profit, units: s.reduce((a,b) => a + num(b.quantity), 0), low: state.supplies.filter(x => num(x.minimumStock) > 0 && num(x.currentStock) <= num(x.minimumStock)).length, curing: state.productions.filter(x => prodStatus(x) === 'En curado').length, margin: sales ? profit/sales : 0 };
}
function recipeWarnings(r){
  const out = [], c = calcRecipe(r), max = maxLoadFor(r);
  if (r.waxType !== 'Gel' && num(r.fragrancePct) > max) out.push(['Alta','Carga de fragancia alta',`${r.name} lleva ${qty1(r.fragrancePct)} % y el máximo de esa cera es ${max} %. Puede sudar, hacer humo o ahogar la mecha.`]);
  const f = supply(r.fragranceSupplyId);
  if (num(f.maxLoadPct) > 0 && c.finishedFragPct * 100 > num(f.maxLoadPct)) out.push(['Alta','Límite IFRA',`${r.name}: la fragancia queda en ${dec(c.finishedFragPct*100)} % de la vela y su certificado IFRA permite ${qty1(f.maxLoadPct)} %.`]);
  if (c.suggestedPrice == null) out.push(['Alta','Margen imposible',`Margen objetivo + comisión llegan casi al 100 %: no existe precio que lo cumpla. Bájalos en Configuración.`]);
  return out;
}
function alerts(){
  const out = [];
  state.supplies.forEach(s => { if (num(s.minimumStock) > 0 && num(s.currentStock) <= num(s.minimumStock)) out.push(['Alta','Inventario crítico',`${s.name} está por debajo del stock mínimo (${qty1(s.currentStock)} ${s.unitBase || ''} / mín. ${qty1(s.minimumStock)}).`]); });
  state.recipes.forEach(r => {
    out.push(...recipeWarnings(r));
    const c = calcRecipe(r), p = product(r.productId), m = p.salePrice ? (p.salePrice - c.productionCost)/p.salePrice : 0;
    if (p.salePrice && m < num(state.config.targetMargin) - .05) out.push(['Media','Margen bajo',`${p.name} tiene margen ${perc(m)} frente al objetivo ${perc(state.config.targetMargin)}.`]);
    if (c.fragCost/Math.max(1, c.materials) > .35) out.push(['Media','Fragancia costosa',`La fragancia supera el 35% del costo de materiales en ${r.name}.`]);
  });
  state.productions.filter(p => prodStatus(p) === 'En curado').forEach(p => out.push(['Baja','Curado en proceso',`El lote ${p.batchCode} estará listo el ${p.readyToSellDate}.`]));
  return out;
}

/* ============ Componentes UI ============ */
function toast(msg, type = 'ok'){
  const t = $('#toast'); if (!t) return;
  t.textContent = msg;
  t.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}
function kpis(){
  const s = stats();
  const items = [['💰','Ventas del mes',money(s.sales)],['💗','Ganancia del mes',money(s.profit)],['🕯️','Unidades del mes',s.units],['📈','Margen del mes',perc(s.margin)],['⚠️','Stock bajo',s.low],['⏳','Lotes en curado',s.curing]];
  return `<div class="kpis">${items.map(x => `<div class="kpi"><span class="kpi-ic">${x[0]}</span><span>${x[1]}</span><strong>${x[2]}</strong></div>`).join('')}</div>`;
}
function table(rows, cols, opts = {}){
  const extra = opts.type ? 1 : 0;
  const head = cols.map(c => `<th>${c[0]}</th>`).join('') + (extra ? '<th></th>' : '');
  const body = rows.length ? rows.map(r =>
    `<tr>${cols.map(c => `<td>${typeof c[1] === 'function' ? c[1](r) : esc(r[c[1]] ?? '')}</td>`).join('')}${extra ? `<td><span class="row-actions">${opts.editable ? `<button type="button" class="icon-btn" data-edit-row="${opts.type}:${r.id}" title="Editar" aria-label="Editar">✏️</button>` : ''}<button type="button" class="icon-btn del" data-del="${opts.type}:${r.id}" title="Eliminar" aria-label="Eliminar">🗑️</button></span></td>` : ''}</tr>`
  ).join('') : `<tr><td class="empty" colspan="${cols.length + extra}"><span>🕯️</span><br>${esc(opts.empty || 'Aún no hay registros. ¡Crea el primero aquí arriba!')}</td></tr>`;
  const wide = rows.length > 0 && (cols.length + extra) > 3;
  return `${wide ? '<p class="scroll-hint">Desliza la tabla para ver más →</p>' : ''}<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function form(fields, action, rec = null){
  const val = (f) => { const v = rec ? (rec[f.name] ?? '') : (f.value ?? ''); return v; };
  const controls = fields.map(f => {
    const v = val(f);
    let input;
    if (f.type === 'select') {
      input = `<select name="${f.name}">${f.options.map(o => { const ov = o.v ?? o, ot = o.t ?? o; return `<option value="${esc(ov)}"${String(ov) === String(v) ? ' selected' : ''}>${esc(ot === '' ? '—' : ot)}</option>`; }).join('')}</select>`;
    } else {
      const extra = f.type === 'number' ? ' step="any" inputmode="decimal"' : '';
      input = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.placeholder ?? '')}"${extra} />`;
    }
    return `<label>${esc(f.label)}${f.help ? `<small class="field-help">${esc(f.help)}</small>` : ''}${input}</label>`;
  }).join('');
  return `<form class="form-grid" data-action="${action}"${rec ? ` data-edit="${esc(rec.id)}"` : ''}>${controls}<div class="form-actions"><button>${rec ? 'Actualizar ✓' : 'Guardar'}</button>${rec ? '<button type="button" class="ghost" data-cancel-edit>Cancelar</button>' : ''}</div></form>`;
}
function formBox(title, fields, action, forceOpen = false){
  const rec = editing && editing.type === action ? (state[COLLECTIONS[action]] || []).find(x => x.id === editing.id) : null;
  const open = (rec || forceOpen) ? ' open' : '';
  return `<details class="new-box"${open}><summary>${rec ? '✏️ Editando — corrige y actualiza' : `➕ ${esc(title)}`}</summary>${form(fields, action, rec)}</details>`;
}
function alertHtml(a){
  return a.length
    ? `<div class="alerts">${a.map(x => `<div class="alert ${x[0].toLowerCase()}"><strong>${esc(x[1])}</strong><p>${esc(x[2])}</p><small>${esc(x[0])}</small></div>`).join('')}</div>`
    : `<p class="empty-note">🌸 Todo en orden. Sin alertas por ahora.</p>`;
}
function recipeCard(r){
  const c = calcRecipe(r), p = product(r.productId), warn = recipeWarnings(r);
  const waxLine = r.wax2SupplyId
    ? `${esc(supply(r.waxSupplyId).name || 'Cera')} <b>${dec(c.wax1G, 1)} g</b> + ${esc(supply(r.wax2SupplyId).name || 'Cera 2')} <b>${dec(c.wax2G, 1)} g</b>`
    : `Cera: <b>${dec(c.waxG, 1)} g</b>`;
  return `<article class="recipe">
    <div class="recipe-head"><div><h3>${esc(r.name)}</h3><p>${esc(p.name || 'Sin producto')} · ${esc(r.waxType || '')} · v${esc(r.version ?? 1)}</p></div>
    <span class="row-actions"><button type="button" class="icon-btn" data-edit-row="recipe:${r.id}" title="Editar" aria-label="Editar">✏️</button><button type="button" class="icon-btn del" data-del="recipe:${r.id}" title="Eliminar" aria-label="Eliminar">🗑️</button></span></div>
    <div class="mini-grid">
      <span>${waxLine}</span><span>Fragancia: <b>${dec(c.fragG, 1)} g</b> (${qty1(r.fragrancePct)} % sobre cera)</span>
      ${c.colorG ? `<span>Colorante: <b>${dec(c.colorG, 2)} g</b></span>` : ''}
      <span>Mechas por vela: <b>${c.wicks}</b></span>
      <span>Costo unidad: <b>${money(c.productionCost)}</b></span><span>Precio mínimo: <b>${money(c.priceFloor)}</b></span>
      <span>Precio sugerido: <b>${c.suggestedPrice == null ? 'no alcanza' : money(c.suggestedPrice)}</b></span><span>Curado: <b>${num(r.cureDays)} días</b></span>
    </div>
    ${warn.map(w => `<p class="recipe-warn">⚠️ ${esc(w[2])}</p>`).join('')}
    ${r.notes ? `<p class="recipe-notes">${esc(r.notes)}</p>` : ''}
  </article>`;
}
function badge(text, cls){ return `<span class="badge ${cls}">${esc(text)}</span>`; }

/* ============ Guardar / actualizar / eliminar ============ */
const parsers = {
  supplier: d => ({ ...d }),
  customer: d => ({ ...d }),
  expense: d => ({ ...d, date: validDate(d.date), amount: num(d.amount) }),
  supply: d => ({ ...d, averageCost: num(d.averageCost), currentStock: num(d.currentStock), minimumStock: num(d.minimumStock), maxLoadPct: num(d.maxLoadPct) }),
  product: d => ({ ...d, targetWeightG: num(d.targetWeightG), salePrice: num(d.salePrice), finishedStock: num(d.finishedStock) }),
  recipe: d => ({ ...d, version: num(d.version || 1), targetWeightG: num(d.targetWeightG), fragrancePct: num(d.fragrancePct), wax2Pct: num(d.wax2Pct), colorantPct: num(d.colorantPct), wickCount: Math.max(1, num(d.wickCount) || 1), laborCostUnit: num(d.laborCostUnit), overheadCostUnit: num(d.overheadCostUnit), wastePct: num(d.wastePct), cureDays: d.cureDays === '' || d.cureDays == null ? num(state.config.cureByWax?.[d.waxType] ?? 7) : num(d.cureDays) }),
  test: d => ({ ...d, date: validDate(d.date), diameterCm: num(d.diameterCm), hours: num(d.hours), poolMm: num(d.poolMm) }),
};
function checkRecipe(d){
  if (!d.name?.trim()) throw new Aviso('Escribe el nombre de la receta');
  if (num(d.targetWeightG) <= 0) throw new Aviso('El peso final debe ser mayor a cero');
  if (num(d.fragrancePct) < 0 || num(d.fragrancePct) > 30) throw new Aviso('La carga de fragancia debe estar entre 0 y 30 %');
  if (d.wax2SupplyId && (num(d.wax2Pct) <= 0 || num(d.wax2Pct) >= 100)) throw new Aviso('Si usas segunda cera, su porcentaje debe estar entre 1 y 99');
}

const actions = {
  supplier: async d => { if (!d.name?.trim()) throw new Aviso('Escribe el nombre del proveedor'); state.suppliers.push({ id: uid(), ...parsers.supplier(d) }); await save(); return 'Proveedor guardado ✓'; },
  customer: async d => { if (!d.name?.trim()) throw new Aviso('Escribe el nombre del cliente'); state.customers.push({ id: uid(), ...parsers.customer(d) }); await save(); return 'Cliente guardado ✓'; },
  expense: async d => { if (num(d.amount) <= 0) throw new Aviso('El monto debe ser mayor a cero'); state.expenses.push({ id: uid(), ...parsers.expense(d) }); await save(); return 'Gasto registrado ✓'; },
  supply: async d => { if (!d.name?.trim()) throw new Aviso('Escribe el nombre del insumo'); state.supplies.push({ id: uid(), ...parsers.supply(d) }); await save(); return 'Insumo guardado ✓'; },
  product: async d => { if (!d.name?.trim()) throw new Aviso('Escribe el nombre del producto'); state.products.push({ id: uid(), ...parsers.product(d), avgCost: 0, status: 'Activo' }); await save(); return 'Producto guardado ✓'; },
  recipe: async d => { checkRecipe(d); state.recipes.push({ id: uid(), ...parsers.recipe(d), status: 'Aprobada' }); await save(); const w = recipeWarnings(state.recipes.at(-1)); return w.length ? `Receta guardada. Ojo: ${w[0][2]}` : 'Receta guardada ✓'; },
  test: async d => { if (!d.wick?.trim()) throw new Aviso('Escribe la mecha que probaste'); state.tests.push({ id: uid(), ...parsers.test(d) }); await save(); return 'Prueba anotada ✓'; },
  purchase: async d => {
    const s = state.supplies.find(x => x.id === d.supplyId);
    if (!s) throw new Aviso('Primero crea el insumo en la pantalla Insumos');
    const qtyIn = num(d.quantity);
    if (qtyIn <= 0) throw new Aviso('La cantidad debe ser mayor a cero');
    const base = s.unitBase || 'g', unit = d.unit || base;
    const f = FACTORES[base]?.[unit];
    if (!f) throw new Aviso(`${s.name} se lleva en ${base}: registra la compra en ${Object.keys(FACTORES[base] || { [base]:1 }).join(' o ')}`);
    const qty = qtyIn * f;
    const total = d.totalCost != null && d.totalCost !== '' ? num(d.totalCost) + num(d.shipping) + num(d.taxes) - num(d.discount) : qtyIn * num(d.unitCost) + num(d.shipping) + num(d.taxes) - num(d.discount);
    if (total < 0) throw new Aviso('El total no puede ser negativo');
    const landed = total / qty;
    const old = Math.max(0, num(s.currentStock)), avg = num(s.averageCost), newStock = old + qty;
    s.averageCost = newStock > 0 ? ((old * avg) + (qty * landed)) / newStock : landed;
    s.currentStock = newStock;
    if (d.lot) s.lot = d.lot;
    state.purchases.push({ id: uid(), date: validDate(d.date), supplyId: s.id, quantity: qty, unit: base, boughtQty: qtyIn, boughtUnit: unit, unitCost: num(d.unitCost) || total / qtyIn, shipping: num(d.shipping), taxes: num(d.taxes), discount: num(d.discount), lot: d.lot || '', supplier: d.supplier || '', total, landedUnitCost: landed });
    await save();
    const note = (base === 'g' && /ml|L/.test(unit)) || (base === 'ml' && /^k?g$/.test(unit)) ? ' (se tomó 1 ml ≈ 1 g)' : '';
    return `Compra registrada ✓ ${qty1(qty)} ${base} de ${s.name}. Costo promedio: ${money(s.averageCost)} por ${base}${note}`;
  },
  production: async (d, opts = {}) => {
    const r = state.recipes.find(x => x.id === d.recipeId);
    if (!r) throw new Aviso('Primero crea una receta en la pantalla Recetas');
    const units = num(d.plannedUnits);
    if (units <= 0) throw new Aviso('Las unidades deben ser mayores a cero');
    const good = d.goodUnits === '' || d.goodUnits == null ? units : Math.min(units, Math.max(0, num(d.goodUnits)));
    const uses = usesPerUnit(r).map(u => ({ ...u, q: u.q * units }));
    const short = uses.map(u => ({ u, s: state.supplies.find(x => x.id === u.id) })).filter(x => x.s && num(x.s.currentStock) < x.u.q);
    if (short.length && !opts.forzar) { const e = new Aviso(`Falta inventario: ${short.map(x => `${x.s.name} (hay ${qty1(x.s.currentStock)}, se necesitan ${qty1(x.u.q)} ${x.s.unitBase || ''})`).join('; ')}.`); e.faltantes = short; throw e; }
    const consumed = uses.map(u => { const s = state.supplies.find(x => x.id === u.id); if (!s) return null; const taken = Math.min(u.q, Math.max(0, num(s.currentStock))); s.currentStock = Math.max(0, num(s.currentStock) - u.q); return { id: s.id, q: u.q, taken, cost: u.q * num(s.averageCost) }; }).filter(Boolean);
    const c = calcRecipe(r);
    const materials = consumed.reduce((a,x) => a + x.cost, 0);
    const realCost = materials * (1 + pct(r.wastePct)) + (num(r.laborCostUnit) + num(r.overheadCostUnit)) * units;
    const p = state.products.find(x => x.id === r.productId);
    if (p && good > 0) { const oldS = Math.max(0, num(p.finishedStock)), unitCost = realCost / good; p.avgCost = oldS + good > 0 ? ((oldS * (num(p.avgCost) || c.productionCost)) + good * unitCost) / (oldS + good) : unitCost; p.finishedStock = oldS + good; }
    const seq = state.productions.reduce((m, x) => { const n = Number(String(x.batchCode || '').split('-').pop()); return Number.isFinite(n) ? Math.max(m, n) : m; }, 0) + 1;
    const start = validDate(d.startDate);
    const code = `ALI-${start.slice(0,4)}-${String(seq).padStart(3,'0')}`;
    const ready = addDays(start, r.cureDays);
    state.productions.push({ id: uid(), startDate: start, recipeId: r.id, batchCode: code, plannedUnits: units, goodUnits: good, wastedUnits: units - good, status: 'En curado', readyToSellDate: ready, realCost, unitCost: good ? realCost / good : 0, consumed, notes: d.notes || '' });
    await save();
    return short.length ? `Lote ${code} creado, pero faltaba inventario de: ${short.map(x => x.s.name).join(', ')} (quedó en 0). Registra esas compras.` : `Lote ${code} creado ✓ ${good} velas, listas para vender el ${ready}`;
  },
  sale: async (d) => {
    const p = state.products.find(x => x.id === d.productId);
    if (!p) throw new Aviso('Primero crea un producto en la pantalla Productos');
    const qty = num(d.quantity);
    if (qty <= 0) throw new Aviso('La cantidad debe ser mayor a cero');
    const r = recipeOf(d.productId);
    const unitCost = num(p.avgCost) || (r ? calcRecipe(r).productionCost : 0);
    const net = qty * num(d.unitPrice) - num(d.discount) - num(d.fees);
    const cost = unitCost * qty, profit = net - cost;
    const before = num(p.finishedStock), curing = curingUnits(p.id);
    p.finishedStock = Math.max(0, before - qty);
    state.sales.push({ id: uid(), date: validDate(d.date), customerId: d.customerId || '', customerName: d.customerName || '', channel: d.channel || 'Directo', productId: p.id, quantity: qty, unitPrice: num(d.unitPrice), discount: num(d.discount), fees: num(d.fees), paymentMethod: d.paymentMethod || '', netTotal: net, costOfSale: cost, unitCost, profit, margin: net ? profit/net : 0, status: 'Pagada' });
    await save();
    const avisos = [];
    if (qty > before) avisos.push(`solo había ${qty1(before)} en stock`);
    if (curing > 0 && qty > before - curing) avisos.push(`hay ${qty1(curing)} velas de este producto todavía en curado`);
    if (!unitCost) avisos.push('no tiene costo (crea su receta o registra un lote) y la ganancia sale inflada');
    return avisos.length ? `Venta registrada, pero ojo: ${avisos.join('; ')}.` : `Venta registrada ✓ Ganancia: ${money(profit)}`;
  },
  config: async d => {
    const currency = /^[A-Za-z]{3}$/.test(String(d.currency || '').trim()) ? d.currency.trim().toUpperCase() : 'COP';
    const margin = pct(d.targetMargin), fee = pct(d.paymentFeePct);
    if (margin < 0 || fee < 0 || margin + fee >= .95) throw new Aviso('Margen + comisión deben sumar menos de 95 %');
    const cureByWax = { ...state.config.cureByWax }; TIPOS_CERA.forEach(t => { if (d[`cure_${t}`] !== undefined) cureByWax[t] = num(d[`cure_${t}`]); });
    state.config = { ...state.config, businessName: d.businessName, instagram: d.instagram, currency, targetMargin: margin, paymentFeePct: fee, paymentFeeFixed: num(d.paymentFeeFixed), cureByWax };
    await save(); return 'Configuración guardada ✓';
  },
};

async function updateRecord(type, id, d){
  const list = state[COLLECTIONS[type]] || [];
  const rec = list.find(x => x.id === id);
  if (!rec || !parsers[type]) { editing = null; render(); return 'No se encontró el registro'; }
  if (type === 'recipe') checkRecipe(d);
  Object.assign(rec, parsers[type](d));
  editing = null;
  await save(); return 'Registro actualizado ✓';
}

const DELETE_NOTES = {
  sale: 'Se devolverá la cantidad al stock del producto.',
  purchase: 'Se restará del stock la cantidad de esta compra y se recalculará el costo promedio.',
  production: 'Se devolverán exactamente los insumos que gastó ese lote y se restarán sus velas del stock.',
  supply: 'Las recetas que lo usen quedarán con ese costo en 0.',
  product: 'Sus recetas y ventas quedarán sin producto asociado.',
  recipe: 'Los lotes ya producidos no cambian.',
};
async function removeRecord(type, id){
  const list = state[COLLECTIONS[type]] || [];
  const i = list.findIndex(x => x.id === id);
  if (i < 0) return;
  const rec = list[i];
  if (type === 'sale') { const p = state.products.find(x => x.id === rec.productId); if (p) p.finishedStock = num(p.finishedStock) + num(rec.quantity); }
  if (type === 'purchase') {
    const s = state.supplies.find(x => x.id === rec.supplyId);
    if (s) { const st = num(s.currentStock), q = num(rec.quantity), rest = st - q; if (rest > 0) s.averageCost = Math.max(0, (st * num(s.averageCost) - q * num(rec.landedUnitCost)) / rest); s.currentStock = Math.max(0, rest); }
  }
  if (type === 'production') {
    const r = state.recipes.find(x => x.id === rec.recipeId);
    const units = num(rec.goodUnits ?? rec.plannedUnits);
    const p = r && state.products.find(x => x.id === r.productId);
    if (p) p.finishedStock = Math.max(0, num(p.finishedStock) - units);
    // Lotes nuevos guardan lo que gastaron; los viejos se devuelven con la receta actual
    const back = Array.isArray(rec.consumed) ? rec.consumed.map(x => ({ id: x.id, q: x.taken ?? x.q })) : (r ? usesPerUnit(r).map(u => ({ id: u.id, q: u.q * num(rec.plannedUnits) })) : []);
    back.forEach(u => { const s = state.supplies.find(x => x.id === u.id); if (s) s.currentStock = num(s.currentStock) + u.q; });
  }
  if (editing && editing.id === id) editing = null;
  list.splice(i, 1);
  await save(); toast('Registro eliminado');
}

/* ============ Puente con el asistente ============ */
// Busca por nombre lo que dicta la usuaria: primero exacto, luego que contenga el texto
function findByName(list, name){
  const n = norm(name); if (!n) return null;
  return list.find(x => norm(x.name) === n) || list.find(x => norm(x.name).includes(n) || n.includes(norm(x.name))) || null;
}
function resumenNegocio(){
  const L = [];
  const c = state.config;
  L.push(`Negocio: ${c.businessName}. Moneda ${c.currency}. Margen objetivo ${perc(c.targetMargin)}, comisión ${perc(c.paymentFeePct)}${num(c.paymentFeeFixed) ? ` + ${money(c.paymentFeeFixed)} por venta` : ''}.`);
  L.push(`Curado configurado (días): ${TIPOS_CERA.map(t => `${t} ${num(c.cureByWax?.[t])}`).join(', ')}.`);
  L.push(`Insumos (${state.supplies.length}): ` + (state.supplies.map(s => `${s.name} [${s.category}${s.waxType ? '/' + s.waxType : ''}] stock ${qty1(s.currentStock)} ${s.unitBase || ''}, costo ${money(s.averageCost)}/${s.unitBase || 'u'}${num(s.maxLoadPct) ? `, carga máx ${qty1(s.maxLoadPct)}%` : ''}${num(s.minimumStock) && num(s.currentStock) <= num(s.minimumStock) ? ' (BAJO)' : ''}`).join('; ') || 'ninguno'));
  L.push(`Productos (${state.products.length}): ` + (state.products.map(p => `${p.name} [${p.waxType || ''}, ${qty1(p.targetWeightG)} g] precio ${money(p.salePrice)}, stock ${qty1(p.finishedStock)}${curingUnits(p.id) ? ` (${qty1(curingUnits(p.id))} en curado)` : ''}, costo ${money(num(p.avgCost) || (recipeOf(p.id) ? calcRecipe(recipeOf(p.id)).productionCost : 0))}`).join('; ') || 'ninguno'));
  L.push(`Recetas (${state.recipes.length}): ` + (state.recipes.map(r => { const k = calcRecipe(r); return `${r.name} (producto ${product(r.productId).name || '—'}, ${r.waxType}, ${qty1(r.targetWeightG)} g, fragancia ${qty1(r.fragrancePct)}% de ${supply(r.fragranceSupplyId).name || '—'}, cera ${supply(r.waxSupplyId).name || '—'}${r.wax2SupplyId ? ` + ${qty1(r.wax2Pct)}% ${supply(r.wax2SupplyId).name}` : ''}, mecha ${supply(r.wickSupplyId).name || '—'} x${k.wicks}, curado ${num(r.cureDays)} d, costo ${money(k.productionCost)}, sugerido ${k.suggestedPrice == null ? 'imposible' : money(k.suggestedPrice)})`; }).join('; ') || 'ninguna'));
  const month = today().slice(0,7), ms = state.sales.filter(s => String(s.date).startsWith(month));
  L.push(`Ventas del mes: ${ms.length} ventas, ${qty1(ms.reduce((a,b) => a + num(b.quantity), 0))} velas, neto ${money(ms.reduce((a,b) => a + num(b.netTotal), 0))}, ganancia ${money(ms.reduce((a,b) => a + num(b.profit), 0))}. Ventas totales registradas: ${state.sales.length}.`);
  L.push(`Últimas ventas: ` + ([...state.sales].slice(-5).reverse().map(s => `${s.date} ${qty1(s.quantity)} x ${product(s.productId).name || '—'} a ${money(s.unitPrice)} (${s.channel || ''})`).join('; ') || 'ninguna'));
  L.push(`Lotes: ` + ([...state.productions].slice(-6).reverse().map(p => `${p.batchCode} ${p.startDate} ${state.recipes.find(r => r.id === p.recipeId)?.name || '—'} ${qty1(p.goodUnits ?? p.plannedUnits)} buenas de ${qty1(p.plannedUnits)}, ${prodStatus(p)} (lista ${p.readyToSellDate})`).join('; ') || 'ninguno'));
  L.push(`Gastos del mes: ${money(state.expenses.filter(e => String(e.date).startsWith(month)).reduce((a,b) => a + num(b.amount), 0))}.`);
  L.push(`Pruebas de quemado recientes: ` + ([...state.tests].slice(-5).reverse().map(t => `${t.date} ${state.recipes.find(r => r.id === t.recipeId)?.name || ''} mecha ${t.wick} ${qty1(t.diameterCm)} cm, ${qty1(t.hours)} h, piscina ${qty1(t.poolMm)} mm, ${t.result}${t.notes ? ' — ' + t.notes : ''}`).join('; ') || 'ninguna'));
  L.push(`Proveedores: ${state.suppliers.map(s => s.name).join(', ') || 'ninguno'}. Clientes: ${state.customers.length}.`);
  const a = alerts().filter(x => x[0] !== 'Baja').slice(0, 6);
  if (a.length) L.push(`Alertas: ${a.map(x => x[2]).join(' ')}`);
  return L.join('\n');
}

// Revisa una propuesta del asistente ANTES de mostrarla: avisos para la tarjeta (no guarda nada)
function revisarPropuesta(nombre, i){
  const avisos = [];
  const need = (list, n, what) => { const x = findByName(list, n); if (n && !x) avisos.push(`No encontré ${what} «${n}» en la app.`); return x; };
  if (nombre === 'registrar_compra') {
    const s = need(state.supplies, i.insumo, 'el insumo');
    if (s) { const base = s.unitBase || 'g'; if (!FACTORES[base]?.[i.unidad]) avisos.push(`${s.name} se lleva en ${base}; la compra está en ${i.unidad}.`); }
  }
  if (nombre === 'registrar_produccion') {
    const r = need(state.recipes, i.receta, 'la receta');
    if (r) usesPerUnit(r).forEach(u => { const s = supply(u.id), q = u.q * num(i.unidades); if (s.id && num(s.currentStock) < q) avisos.push(`Falta ${s.name}: hay ${qty1(s.currentStock)}, se necesitan ${qty1(q)} ${s.unitBase || ''}. Si guardas, queda en 0.`); });
  }
  if (nombre === 'registrar_venta') {
    const p = need(state.products, i.producto, 'el producto');
    if (p) { if (num(i.cantidad) > num(p.finishedStock)) avisos.push(`Solo hay ${qty1(p.finishedStock)} en stock.`); const cu = curingUnits(p.id); if (cu && num(i.cantidad) > num(p.finishedStock) - cu) avisos.push(`${qty1(cu)} velas de este producto todavía están en curado.`); }
  }
  if (nombre === 'crear_receta') {
    need(state.products, i.producto, 'el producto');
    ['cera','cera2','fragancia','colorante','mecha','envase','etiqueta','empaque'].forEach(k => { if (i[k]) need(state.supplies, i[k], 'el insumo'); });
    const max = num(findByName(state.supplies, i.cera)?.maxLoadPct) || CARGA_MAX_BASE[i.tipo_cera] || 10;
    if (num(i.carga_fragancia_pct) > max) avisos.push(`La carga (${i.carga_fragancia_pct} %) pasa el máximo de esa cera (${max} %).`);
  }
  if (nombre === 'registrar_prueba_quemado' && i.receta) need(state.recipes, i.receta, 'la receta');
  if ((nombre === 'crear_insumo' && findByName(state.supplies, i.nombre) && norm(findByName(state.supplies, i.nombre).name) === norm(i.nombre)) ||
      (nombre === 'crear_producto' && findByName(state.products, i.nombre) && norm(findByName(state.products, i.nombre).name) === norm(i.nombre))) avisos.push('Ya existe uno con ese nombre.');
  return avisos;
}

// Guarda una propuesta confirmada. Devuelve el texto que vuelve al asistente como resultado.
async function aplicarPropuesta(nombre, i){
  const sid = (n, what) => { if (!n) return ''; const x = findByName(state.supplies, n); if (!x) throw new Aviso(`No existe el insumo «${n}» (${what}). Créalo primero.`); return x.id; };
  switch (nombre) {
    case 'registrar_compra': {
      const s = findByName(state.supplies, i.insumo); if (!s) throw new Aviso(`No existe el insumo «${i.insumo}». Créalo primero.`);
      return actions.purchase({ date: i.fecha, supplyId: s.id, quantity: i.cantidad, unit: i.unidad, totalCost: i.costo_total, shipping: i.envio, lot: i.lote, supplier: i.proveedor });
    }
    case 'registrar_produccion': {
      const r = findByName(state.recipes, i.receta); if (!r) throw new Aviso(`No existe la receta «${i.receta}».`);
      return actions.production({ startDate: i.fecha, recipeId: r.id, plannedUnits: i.unidades, goodUnits: i.unidades_buenas, notes: i.notas }, { forzar: true });
    }
    case 'registrar_venta': {
      const p = findByName(state.products, i.producto); if (!p) throw new Aviso(`No existe el producto «${i.producto}».`);
      const cl = i.cliente ? findByName(state.customers, i.cliente) : null;
      return actions.sale({ date: i.fecha, productId: p.id, quantity: i.cantidad, unitPrice: i.precio_unitario, channel: i.canal, paymentMethod: i.medio_pago, customerId: cl?.id || '', customerName: cl ? '' : (i.cliente || ''), discount: i.descuento, fees: i.comisiones });
    }
    case 'registrar_gasto': return actions.expense({ date: i.fecha, description: i.descripcion, amount: i.monto, category: i.categoria });
    case 'crear_insumo': {
      const dup = findByName(state.supplies, i.nombre); if (dup && norm(dup.name) === norm(i.nombre)) throw new Aviso(`Ya existe el insumo «${dup.name}».`);
      return actions.supply({ name: i.nombre, category: i.categoria, waxType: i.categoria === 'Cera' ? (i.tipo_cera || '') : '', unitBase: i.unidad, averageCost: 0, currentStock: 0, minimumStock: i.stock_minimo, maxLoadPct: i.carga_maxima_pct, technicalNotes: i.notas || '' });
    }
    case 'crear_producto': {
      const dup = findByName(state.products, i.nombre); if (dup && norm(dup.name) === norm(i.nombre)) throw new Aviso(`Ya existe el producto «${dup.name}».`);
      return actions.product({ name: i.nombre, waxType: i.tipo_cera, targetWeightG: i.peso_g, salePrice: i.precio_venta, finishedStock: 0, category: 'Recipiente', sku: '' });
    }
    case 'crear_receta': {
      const p = findByName(state.products, i.producto); if (!p) throw new Aviso(`No existe el producto «${i.producto}». Créalo primero.`);
      return actions.recipe({ productId: p.id, name: i.nombre, version: 1, waxType: TIPOS_CERA.includes(i.tipo_cera) ? i.tipo_cera : 'Otra', targetWeightG: i.peso_final_g, fragrancePct: i.carga_fragancia_pct,
        waxSupplyId: sid(i.cera, 'cera'), wax2SupplyId: sid(i.cera2, 'segunda cera'), wax2Pct: i.cera2_pct, fragranceSupplyId: sid(i.fragancia, 'fragancia'), colorantSupplyId: sid(i.colorante, 'colorante'), colorantPct: i.colorante_pct,
        wickSupplyId: sid(i.mecha, 'mecha'), wickCount: i.mechas_por_vela || 1, vesselSupplyId: sid(i.envase, 'envase'), labelSupplyId: sid(i.etiqueta, 'etiqueta'), packageSupplyId: sid(i.empaque, 'empaque'),
        laborCostUnit: 0, overheadCostUnit: 0, wastePct: 2, cureDays: i.dias_curado ?? '', notes: i.notas || '' });
    }
    case 'registrar_prueba_quemado': {
      const r = i.receta ? findByName(state.recipes, i.receta) : null;
      return actions.test({ date: i.fecha, recipeId: r?.id || '', wick: i.mecha, diameterCm: i.diametro_cm, hours: i.horas, poolMm: i.piscina_mm, reachedEdge: i.llego_al_borde ? 'Sí' : (i.llego_al_borde === false ? 'No' : ''), smoke: i.humo ? 'Sí' : (i.humo === false ? 'No' : ''), mushroom: i.hongo ? 'Sí' : (i.hongo === false ? 'No' : ''), result: i.resultado, notes: i.notas || '' });
    }
    default: throw new Aviso('Esa acción no existe en la app.');
  }
}

/* ============ Pantallas ============ */
// 📷 REEMPLAZAR: cambia heroPhoto por la URL de tu foto real cuando la tengas
const heroPhoto = 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=900&q=75&auto=format&fit=crop';
const heroArt = `<span class="hero-art" aria-hidden="true"><svg viewBox="0 0 120 130" fill="none"><ellipse cx="60" cy="122" rx="44" ry="5" fill="#b76e79" opacity=".18"/><rect x="38" y="52" width="44" height="70" rx="10" fill="#fbe3ec"/><rect x="38" y="52" width="44" height="12" rx="6" fill="#f4b8cd"/><circle class="flame-glow" cx="60" cy="30" r="17" fill="#f7cfdd" opacity=".45"/><path class="flame" d="M60 38c-8.5-9.5-6-18 0-25 6 7 8.5 15.5 0 25z" fill="#f0b46a"/><path class="flame flame-inner" d="M60 37c-4.2-5.4-3-10 0-14 3 4 4.2 8.6 0 14z" fill="#fdedd2"/><line x1="60" y1="44" x2="60" y2="52" stroke="#b76e79" stroke-width="3" stroke-linecap="round"/><path d="M60 86c-3-3.2-7.4-2.8-7.4 1 0 2.8 4 5.7 7.4 7.9 3.4-2.2 7.4-5.1 7.4-7.9 0-3.8-4.4-4.2-7.4-1z" fill="#e8a8bf"/><path d="M22 30l2 4.8 4.8 2-4.8 2-2 4.8-2-4.8-4.8-2 4.8-2z" fill="#cdb8e6"/><path d="M98 24l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6z" fill="#f7cfdd"/></svg></span>`;

const supplyOpts = (cat) => [{ v:'', t:'' }, ...state.supplies.filter(s => !cat || s.category === cat).map(s => ({ v:s.id, t:s.name }))];
const supplyFields = () => [
  { name:'name', label:'Nombre', placeholder:'Ej. Cera de soya Golden Brands 464' },
  { name:'category', label:'Categoría', type:'select', options:['Cera','Fragancia','Mecha','Envase','Tapa','Etiqueta','Empaque','Colorante','Aditivo','Herramienta','Otro'] },
  { name:'waxType', label:'Tipo cera', type:'select', options:['', ...TIPOS_CERA] },
  { name:'unitBase', label:'Unidad de stock', type:'select', options:['g','ml','und','m'] },
  { name:'supplierId', label:'Proveedor', type:'select', options: [{ v:'', t:'' }, ...state.suppliers.map(s => ({ v:s.id, t:s.name }))] },
  { name:'averageCost', label:'Costo por unidad de stock', type:'number', help:'Por gramo, ml o unidad. Se actualiza solo con cada compra.' },
  { name:'currentStock', label:'Stock actual', type:'number' },
  { name:'minimumStock', label:'Stock mínimo', type:'number' },
  { name:'maxLoadPct', label:'Carga máx. %', type:'number', help:'Cera: máximo de fragancia de su ficha. Fragancia: límite IFRA cat. 12.' },
  { name:'technicalNotes', label:'Notas' },
];
const recipeFields = () => [
  { name:'productId', label:'Producto', type:'select', options: state.products.map(p => ({ v:p.id, t:p.name })) },
  { name:'name', label:'Nombre receta' },
  { name:'version', label:'Versión', type:'number', value:1 },
  { name:'waxType', label:'Tipo de cera', type:'select', options: TIPOS_CERA },
  { name:'targetWeightG', label:'Peso de la mezcla por vela (g)', type:'number', value:200, help:'Cera + fragancia + colorante. Mide tu vaso con un vertido de prueba.' },
  { name:'fragrancePct', label:'Fragancia % sobre cera', type:'number', value:6, help:'Empieza en 6 % y no pases el máximo de la cera ni el IFRA.' },
  { name:'waxSupplyId', label:'Cera principal', type:'select', options: supplyOpts('Cera') },
  { name:'wax2SupplyId', label:'Segunda cera (mezcla)', type:'select', options: supplyOpts('Cera') },
  { name:'wax2Pct', label:'% de la segunda cera', type:'number', value:0 },
  { name:'fragranceSupplyId', label:'Fragancia', type:'select', options: supplyOpts('Fragancia') },
  { name:'colorantSupplyId', label:'Colorante', type:'select', options: supplyOpts('Colorante') },
  { name:'colorantPct', label:'Colorante % sobre cera', type:'number', value:0 },
  { name:'wickSupplyId', label:'Mecha', type:'select', options: supplyOpts('Mecha') },
  { name:'wickCount', label:'Mechas por vela', type:'number', value:1 },
  { name:'vesselSupplyId', label:'Envase', type:'select', options: supplyOpts('Envase') },
  { name:'labelSupplyId', label:'Etiqueta', type:'select', options: supplyOpts('Etiqueta') },
  { name:'packageSupplyId', label:'Empaque', type:'select', options: supplyOpts('Empaque') },
  { name:'laborCostUnit', label:'Mano de obra por vela', type:'number', value:1800 },
  { name:'overheadCostUnit', label:'Servicios y otros por vela', type:'number', value:500 },
  { name:'wastePct', label:'Merma %', type:'number', value:2 },
  { name:'cureDays', label:'Curado días', type:'number', placeholder:'Vacío = el de su tipo de cera' },
  { name:'notes', label:'Notas (temperaturas, mecha probada…)' },
];

const screens = {
  Inicio(){
    const a = alerts();
    const recent = [...state.sales].reverse().slice(0, 5);
    const empty = !state.supplies.length && !state.products.length;
    return `<div class="grid">
      <div class="hero card">
        <img class="hero-photo" src="${heroPhoto}" alt="" loading="lazy" onerror="this.style.display='none'"/>
        <div><span class="hero-eyebrow">Tu taller de velas</span><h2>Controla costo, receta, lote, curado y utilidad de cada vela.</h2><p>Soya, parafina, coco, abeja, palma, gel o mezclas. Funciona en computador y celular.</p>
        <div class="hero-cta"><button data-go="Asistente">🌟 Hablar con Luz</button><button class="ghost" data-go="Ventas">🏷️ Registrar venta</button></div></div>
        ${heroArt}
      </div>
      ${empty ? `<div class="card welcome"><h2>Empecemos</h2><p>Tu cuenta está vacía. Puedes contarle a Luz qué insumos tienes («tengo 3 kilos de soya, 500 g de fragancia de vainilla y 50 vasos») y ella los organiza, o cargar datos de ejemplo en Configuración para explorar.</p></div>` : ''}
      ${kpis()}
      <div class="two">
        <div class="card"><h2>Alertas inteligentes</h2>${alertHtml(a)}</div>
        <div class="card"><h2>Accesos rápidos</h2><div class="quick">${['Asistente','Ventas','Producción','Recetas','Insumos','Compras'].map(x => `<button data-go="${x}">${iconOf(x)} ${x}</button>`).join('')}</div></div>
      </div>
      <div class="card"><h2>Últimas ventas</h2>${table(recent, [['Fecha','date'],['Producto', r => esc(product(r.productId).name || '—')],['Cant.', r => qty1(r.quantity)],['Neto', r => money(r.netTotal)],['Ganancia', r => money(r.profit)],['Canal','channel']], { empty:'Cuando registres ventas, las verás aquí. 🌸' })}</div>
    </div>`;
  },
  Asistente(){ return `<div class="card chat-card"><div id="chat"></div></div>`; },
  Insumos(){
    return `<div class="card"><h2>Inventario de insumos</h2>
      ${formBox('Nuevo insumo', supplyFields(), 'supply', !state.supplies.length)}
      ${table(state.supplies, [
        ['Insumo','name'],['Categoría','category'],['Cera','waxType'],
        ['Stock', r => { const low = num(r.minimumStock) > 0 && num(r.currentStock) <= num(r.minimumStock); return `<b${low ? ' class="txt-bad"' : ''}>${qty1(r.currentStock)} ${esc(r.unitBase || '')}</b>${low ? ' ' + badge('bajo','bad') : ''}`; }],
        ['Costo unit.', r => money(r.averageCost)],['Mínimo', r => qty1(r.minimumStock)],['Carga máx.', r => num(r.maxLoadPct) ? `${qty1(r.maxLoadPct)} %` : '—'],['Notas','technicalNotes'],
      ], { type:'supply', editable:true })}</div>`;
  },
  Proveedores(){
    return `<div class="card"><h2>Proveedores</h2>
      ${formBox('Nuevo proveedor', [{ name:'name', label:'Nombre' },{ name:'phone', label:'Teléfono' },{ name:'city', label:'Ciudad' },{ name:'notes', label:'Notas' }], 'supplier', !state.suppliers.length)}
      ${table(state.suppliers, [['Nombre','name'],['Teléfono','phone'],['Ciudad','city'],['Notas','notes']], { type:'supplier', editable:true })}</div>`;
  },
  Compras(){
    return `<div class="card"><h2>Compras y costo promedio</h2>
      ${formBox('Registrar compra', [
        { name:'date', label:'Fecha', type:'date', value: today() },
        { name:'supplyId', label:'Insumo', type:'select', options: state.supplies.map(s => ({ v:s.id, t:`${s.name} (${s.unitBase || 'g'})` })) },
        { name:'quantity', label:'Cantidad', type:'number' },
        { name:'unit', label:'Unidad en que compraste', type:'select', options:['g','kg','ml','L','und','m','cm'] },
        { name:'totalCost', label:'Total pagado por esa cantidad', type:'number' },
        { name:'shipping', label:'Envío', type:'number', value:0 },
        { name:'taxes', label:'Impuestos', type:'number', value:0 },
        { name:'discount', label:'Descuento', type:'number', value:0 },
        { name:'lot', label:'Lote' },
      ], 'purchase', !state.purchases.length)}
      ${table([...state.purchases].reverse(), [['Fecha','date'],['Insumo', r => esc(supply(r.supplyId).name || '—')],['Cantidad', r => `${qty1(r.boughtQty ?? r.quantity)} ${esc(r.boughtUnit || r.unit || '')}`],['Costo aterrizado', r => `${money(r.landedUnitCost)}/${esc(r.unit || supply(r.supplyId).unitBase || 'u')}`],['Total', r => money(r.total)]], { type:'purchase' })}</div>`;
  },
  Productos(){
    return `<div class="card"><h2>Productos</h2>
      ${formBox('Nuevo producto', [
        { name:'sku', label:'SKU' },{ name:'name', label:'Nombre' },{ name:'category', label:'Tipo', placeholder:'Recipiente, pilar, votiva…' },
        { name:'waxType', label:'Cera', type:'select', options: TIPOS_CERA },
        { name:'targetWeightG', label:'Peso g', type:'number' },{ name:'salePrice', label:'Precio', type:'number' },{ name:'finishedStock', label:'Stock terminado', type:'number' },
      ], 'product', !state.products.length)}
      ${table(state.products, [['SKU','sku'],['Producto','name'],['Cera','waxType'],['Peso g', r => qty1(r.targetWeightG)],['Precio', r => money(r.salePrice)],['Costo', r => { const c = num(r.avgCost) || (recipeOf(r.id) ? calcRecipe(recipeOf(r.id)).productionCost : 0); return c ? money(c) : '—'; }],['Stock', r => { const s = num(r.finishedStock), cu = curingUnits(r.id); return (s > 0 ? `<b>${qty1(s)}</b>` : badge('agotado','bad')) + (cu ? ` ${badge(`⏳ ${qty1(cu)} en curado`,'curing')}` : ''); }]], { type:'product', editable:true })}</div>`;
  },
  Recetas(){
    return `<div class="card"><h2>Recetas y costos</h2>
      ${formBox('Nueva receta', recipeFields(), 'recipe', !state.recipes.length)}
      <div class="cards">${state.recipes.map(r => recipeCard(r)).join('') || `<p class="empty-note">🕯️ Crea tu primera receta para ver el costo real y el precio sugerido.</p>`}</div></div>`;
  },
  Producción(){
    return `<div class="card"><h2>Producción por lote</h2>
      ${formBox('Nuevo lote', [
        { name:'startDate', label:'Fecha', type:'date', value: today() },
        { name:'recipeId', label:'Receta', type:'select', options: state.recipes.map(r => ({ v:r.id, t:r.name })) },
        { name:'plannedUnits', label:'Velas vertidas', type:'number', value:12 },
        { name:'goodUnits', label:'Velas buenas', type:'number', placeholder:'Vacío = todas', help:'Las que salieron bien para vender.' },
        { name:'notes', label:'Observaciones (temperatura, problemas…)' },
      ], 'production', !state.productions.length)}
      ${table([...state.productions].reverse(), [
        ['Lote','batchCode'],['Fecha','startDate'],['Receta', r => esc(state.recipes.find(x => x.id === r.recipeId)?.name || '—')],
        ['Buenas', r => `${qty1(r.goodUnits ?? r.plannedUnits)} de ${qty1(r.plannedUnits)}`],
        ['Estado', r => prodStatus(r) === 'En curado' ? badge('⏳ En curado','curing') : badge('✓ Lista para venta','ok')],
        ['Lista el','readyToSellDate'],['Costo lote', r => money(r.realCost)],['Costo vela', r => money(r.unitCost || (num(r.realCost) / Math.max(1, num(r.goodUnits ?? r.plannedUnits))))],
      ], { type:'production' })}</div>`;
  },
  Pruebas(){
    return `<div class="card"><h2>Pruebas de quemado</h2>
      <p class="muted">Antes de vender una fórmula nueva: recorta la mecha a 6 mm, enciende hasta 4 horas, revisa cada hora y anota. Cambia una sola cosa por prueba.</p>
      ${formBox('Anotar prueba', [
        { name:'date', label:'Fecha', type:'date', value: today() },
        { name:'recipeId', label:'Receta', type:'select', options:[{ v:'', t:'' }, ...state.recipes.map(r => ({ v:r.id, t:r.name }))] },
        { name:'wick', label:'Mecha (familia y tamaño)', placeholder:'Ej. ECO 10' },
        { name:'diameterCm', label:'Diámetro interior del vaso (cm)', type:'number' },
        { name:'hours', label:'Horas encendida', type:'number', value:4 },
        { name:'poolMm', label:'Profundidad de la piscina (mm)', type:'number' },
        { name:'reachedEdge', label:'¿Llegó cerca del borde?', type:'select', options:['','Sí','No'] },
        { name:'smoke', label:'¿Humo?', type:'select', options:['','No','Sí'] },
        { name:'mushroom', label:'¿Hongo en la mecha?', type:'select', options:['','No','Sí'] },
        { name:'result', label:'Resultado', type:'select', options:['Ajustar','Aprobada','Rechazada'] },
        { name:'notes', label:'Notas' },
      ], 'test', !state.tests.length)}
      ${table([...state.tests].reverse(), [['Fecha','date'],['Receta', r => esc(state.recipes.find(x => x.id === r.recipeId)?.name || '—')],['Mecha','wick'],['Vaso', r => r.diameterCm ? `${qty1(r.diameterCm)} cm` : '—'],['Horas', r => qty1(r.hours)],['Piscina', r => r.poolMm ? `${qty1(r.poolMm)} mm` : '—'],['Humo','smoke'],['Resultado', r => badge(r.result || '—', r.result === 'Aprobada' ? 'ok' : r.result === 'Rechazada' ? 'bad' : 'curing')],['Notas','notes']], { type:'test', editable:true })}</div>`;
  },
  Ventas(){
    const m = today().slice(0,7);
    const hoy = state.sales.filter(s => s.date === today());
    const mes = state.sales.filter(s => String(s.date).startsWith(m));
    const sum = (arr) => arr.reduce((a,b) => a + num(b.netTotal), 0);
    const firstPrice = num(state.products[0]?.salePrice) || '';
    return `<div class="card"><h2>Ventas</h2>
      <div class="stat-chips"><span class="chip">Hoy: <b>${money(sum(hoy))}</b> · ${hoy.length} venta${hoy.length === 1 ? '' : 's'}</span><span class="chip">Este mes: <b>${money(sum(mes))}</b> · ${mes.length} venta${mes.length === 1 ? '' : 's'}</span></div>
      ${formBox('Registrar venta', [
        { name:'date', label:'Fecha', type:'date', value: today() },
        { name:'customerId', label:'Cliente', type:'select', options:[{ v:'', t:'Sin cliente' }, ...state.customers.map(c => ({ v:c.id, t:c.name }))] },
        { name:'channel', label:'Canal', type:'select', options:['Directo','WhatsApp','Instagram','Feria','Tienda','Marketplace','Otro'] },
        { name:'productId', label:'Producto', type:'select', options: state.products.map(p => ({ v:p.id, t:p.name })) },
        { name:'quantity', label:'Cantidad', type:'number', value:1 },
        { name:'unitPrice', label:'Precio unitario', type:'number', value: firstPrice },
        { name:'discount', label:'Descuento', type:'number', value:0 },
        { name:'fees', label:'Comisiones', type:'number', value:0 },
        { name:'paymentMethod', label:'Medio pago', type:'select', options:['Efectivo','Nequi','Daviplata','Transferencia','Tarjeta','Otro'] },
      ], 'sale', !state.sales.length)}
      ${table([...state.sales].reverse(), [['Fecha','date'],['Producto', r => esc(product(r.productId).name || '—')],['Cant.', r => qty1(r.quantity)],['Neto', r => money(r.netTotal)],['Ganancia', r => money(r.profit)],['Margen', r => perc(r.margin)],['Canal','channel']], { type:'sale' })}</div>`;
  },
  Clientes(){
    return `<div class="card"><h2>Clientes</h2>
      ${formBox('Nuevo cliente', [
        { name:'name', label:'Nombre' },{ name:'customerType', label:'Tipo' },{ name:'phone', label:'Teléfono' },{ name:'email', label:'Email' },{ name:'city', label:'Ciudad' },{ name:'instagram', label:'Instagram' },{ name:'notes', label:'Notas' },
      ], 'customer', !state.customers.length)}
      ${table(state.customers, [['Nombre','name'],['Tipo','customerType'],['Teléfono','phone'],['Ciudad','city'],['Instagram','instagram']], { type:'customer', editable:true })}</div>`;
  },
  Gastos(){
    return `<div class="card"><h2>Gastos</h2>
      ${formBox('Nuevo gasto', [
        { name:'date', label:'Fecha', type:'date', value: today() },{ name:'category', label:'Categoría', type:'select', options:['Arriendo','Servicios','Publicidad','Transporte','Herramientas','Empaque','Otro'] },{ name:'description', label:'Descripción' },{ name:'amount', label:'Monto', type:'number' },
      ], 'expense', !state.expenses.length)}
      ${table([...state.expenses].reverse(), [['Fecha','date'],['Categoría','category'],['Descripción','description'],['Monto', r => money(r.amount)]], { type:'expense', editable:true })}</div>`;
  },
  Reportes(){
    const months = [];
    { const d = new Date(); d.setDate(1); for (let i = 0; i < 6; i++) { months.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth()-1); } }
    const monthLabel = (m) => { const [y, mm] = m.split('-').map(Number); return new Date(y, mm-1, 1).toLocaleDateString('es-CO', { month:'long', year:'numeric' }); };
    const channels = [...new Set(state.sales.map(s => s.channel || 'Directo'))];
    const waxes = TIPOS_CERA.filter(t => state.products.some(p => p.waxType === t));
    return `<div class="grid">${kpis()}
      <div class="two">
        <div class="card"><h2>Rentabilidad por producto</h2>${table(state.products.map(p => { const ss = state.sales.filter(s => s.productId === p.id); return { id:p.id, name:p.name, units: ss.reduce((a,b) => a + num(b.quantity), 0), revenue: ss.reduce((a,b) => a + num(b.netTotal), 0), profit: ss.reduce((a,b) => a + num(b.profit), 0) }; }), [['Producto','name'],['Unidades','units'],['Ventas', r => money(r.revenue)],['Ganancia', r => money(r.profit)]], { empty:'Sin productos aún.' })}</div>
        <div class="card"><h2>Alertas</h2>${alertHtml(alerts())}</div>
      </div>
      <div class="two">
        <div class="card"><h2>Resumen mensual</h2>${table(months.map(m => { const ss = state.sales.filter(s => String(s.date).startsWith(m)); const ex = state.expenses.filter(e => String(e.date).startsWith(m)).reduce((a,b) => a + num(b.amount), 0); return { id:m, month: monthLabel(m), count: ss.length, revenue: ss.reduce((a,b) => a + num(b.netTotal), 0), profit: ss.reduce((a,b) => a + num(b.profit), 0) - ex, ex }; }), [['Mes','month'],['Ventas','count'],['Neto', r => money(r.revenue)],['Gastos', r => money(r.ex)],['Ganancia', r => money(r.profit)]])}</div>
        <div class="card"><h2>Ventas por canal</h2>${table(channels.map(ch => { const ss = state.sales.filter(s => (s.channel || 'Directo') === ch); return { id:ch, channel:ch, count: ss.length, revenue: ss.reduce((a,b) => a + num(b.netTotal), 0) }; }), [['Canal','channel'],['Ventas','count'],['Neto', r => money(r.revenue)]], { empty:'Cuando registres ventas verás los canales aquí.' })}</div>
      </div>
      <div class="card"><h2>Ventas por tipo de cera</h2>${table(waxes.map(t => ({ id:t, type:t, products: state.products.filter(p => p.waxType === t).length, sales: state.sales.filter(s => product(s.productId).waxType === t).reduce((x,y) => x + num(y.netTotal), 0), profit: state.sales.filter(s => product(s.productId).waxType === t).reduce((x,y) => x + num(y.profit), 0) })), [['Cera','type'],['Productos','products'],['Ventas', r => money(r.sales)],['Ganancia', r => money(r.profit)]], { empty:'Crea productos para comparar tipos de cera.' })}</div>
    </div>`;
  },
  Configuración(){
    const cure = state.config.cureByWax || CURADO_BASE;
    return `<div class="card"><h2>Configuración</h2>
      ${form([
        { name:'businessName', label:'Negocio', value: state.config.businessName },
        { name:'instagram', label:'Instagram', value: state.config.instagram },
        { name:'currency', label:'Moneda', type:'select', options:['COP','USD','EUR','MXN','PEN','CLP','ARS'].map(c => ({ v:c, t:c })), value: state.config.currency },
        { name:'targetMargin', label:'Margen objetivo % (sobre el precio)', type:'number', value: num(state.config.targetMargin)*100 },
        { name:'paymentFeePct', label:'Comisión de pago %', type:'number', value: num(state.config.paymentFeePct)*100, help:'Wompi 2,65 % + IVA; QR Nequi 1 %; Mercado Pago 3,29 % + IVA.' },
        { name:'paymentFeeFixed', label:'Comisión fija por venta', type:'number', value: num(state.config.paymentFeeFixed), help:'Wompi cobra $700 + IVA por transacción.' },
        ...TIPOS_CERA.map(t => ({ name:`cure_${t}`, label:`Curado ${t} (días)`, type:'number', value: num(cure[t]) })),
      ], 'config')}
      <h2>Respaldo de datos</h2>
      <p class="muted">Descarga un respaldo cada cierto tiempo para no perder tu información. Para restaurar, pega el contenido y presiona Importar.</p>
      <div class="actions"><button id="downloadJson">⬇️ Descargar respaldo</button><button id="exportJson" class="ghost">Ver JSON</button><button id="importJson" class="ghost">Importar JSON</button><button id="restoreDemo" class="ghost">Cargar datos de ejemplo</button></div>
      <textarea id="backup" rows="10" placeholder="Aquí aparecerá o pega tu respaldo JSON"></textarea></div>`;
  },
};

/* ============ Render ============ */
let asistente = null;
function render(){
  pendingRender = false;
  document.body.classList.toggle('en-asistente', active === 'Asistente');
  $('#screenTitle').textContent = active;
  const tipEl = $('#screenTip'); if (tipEl) tipEl.textContent = TIPS[active] || '';
  const chip = $('#todayChip'); if (chip) chip.textContent = `🗓️ ${new Date().toLocaleDateString('es-CO', { weekday:'long', day:'numeric', month:'long' })}`;
  const pill = $('#pill'); if (pill) pill.textContent = `${state.config.currency} · ${state.config.costingMethod}`;
  $('#nav').innerHTML = NAV.map(([name, icon]) => `<button class="${active === name ? 'active' : ''}" data-nav="${name}"><span class="ic">${icon}</span>${name}</button>`).join('');
  // El chat conserva lo que se está escribiendo o dictando: no se vuelve a dibujar si ya está en pantalla
  if (active === 'Asistente' && document.getElementById('chat') && asistente) { bindNav(); asistente.refrescar(); return; }
  $('#content').innerHTML = screens[active] ? screens[active]() : '';
  bindDynamic();
  if (active === 'Asistente') {
    asistente = asistente || iniciarAsistente({ getUser: () => cloud?.auth?.currentUser || user, resumenNegocio, revisarPropuesta, aplicarPropuesta, money, toast, ir: (s) => { active = s; render(); } });
    asistente.montar(document.getElementById('chat'));
  }
}

function bindNav(){
  document.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { active = b.dataset.nav; editing = null; render(); window.scrollTo({ top: 0 }); });
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { active = b.dataset.go; editing = null; render(); window.scrollTo({ top: 0 }); });
}
function bindDynamic(){
  bindNav();
  document.querySelectorAll('form[data-action]').forEach(f => f.onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(f).entries());
    try {
      let msg;
      if (f.dataset.edit) msg = await updateRecord(f.dataset.action, f.dataset.edit, data);
      else if (actions[f.dataset.action]) {
        try { msg = await actions[f.dataset.action](data); }
        catch (err) {
          if (err.faltantes && confirm(`${err.message}\n\n¿Crear el lote de todas formas? (esos insumos quedarán en 0)`)) msg = await actions[f.dataset.action](data, { forzar: true });
          else throw err;
        }
      }
      if (msg) toast(msg, /ojo|pero|faltaba/i.test(msg) ? 'warn' : 'ok');
    } catch (err) { if (err instanceof Aviso) toast(err.message, 'warn'); else { console.error(err); toast('No se pudo guardar. Intenta de nuevo.', 'warn'); } }
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const [t, id] = b.dataset.del.split(':');
    const note = DELETE_NOTES[t] || '';
    if (confirm(`¿Eliminar este registro?${note ? ' ' + note : ''}`)) removeRecord(t, id);
  });
  document.querySelectorAll('[data-edit-row]').forEach(b => b.onclick = () => {
    const [t, id] = b.dataset.editRow.split(':');
    editing = { type: t, id };
    render();
    document.querySelector('.new-box[open]')?.scrollIntoView({ behavior:'smooth', block:'start' });
  });
  document.querySelectorAll('[data-cancel-edit]').forEach(b => b.onclick = () => { editing = null; render(); });
  // En Ventas: al elegir el producto se autocompleta su precio
  const saleForm = document.querySelector('form[data-action="sale"]');
  if (saleForm) {
    const sel = saleForm.querySelector('[name="productId"]'), price = saleForm.querySelector('[name="unitPrice"]');
    if (sel && price) sel.onchange = () => { const p = state.products.find(x => x.id === sel.value); if (p) price.value = num(p.salePrice); };
  }
  // En Recetas: al cambiar el tipo de cera se propone su curado
  const recForm = document.querySelector('form[data-action="recipe"]');
  if (recForm && !recForm.dataset.edit) {
    const wt = recForm.querySelector('[name="waxType"]'), cd = recForm.querySelector('[name="cureDays"]');
    const fill = () => { if (cd && !cd.dataset.touched) cd.value = num(state.config.cureByWax?.[wt.value] ?? 7); };
    if (wt && cd) { cd.oninput = () => { cd.dataset.touched = '1'; }; wt.onchange = fill; fill(); }
  }
  // En Compras: la unidad arranca en la del insumo elegido
  const buyForm = document.querySelector('form[data-action="purchase"]');
  if (buyForm) {
    const sel = buyForm.querySelector('[name="supplyId"]'), un = buyForm.querySelector('[name="unit"]');
    const fill = () => { const s = state.supplies.find(x => x.id === sel.value); if (s && un) un.value = s.unitBase === 'g' ? 'kg' : (s.unitBase || 'und'); };
    if (sel && un) { sel.onchange = fill; fill(); }
  }
  bindConfigButtons();
}

function bindConfigButtons(){
  const ex = $('#exportJson'); if (ex) ex.onclick = () => { $('#backup').value = JSON.stringify(state, null, 2); toast('Respaldo generado en el cuadro de abajo'); };
  const dl = $('#downloadJson'); if (dl) dl.onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type:'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `amitabha-respaldo-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Respaldo descargado ✓');
  };
  const im = $('#importJson'); if (im) im.onclick = async () => {
    let parsed;
    try { parsed = JSON.parse($('#backup').value); } catch { toast('El JSON pegado no es válido', 'warn'); return; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { toast('El JSON pegado no es un respaldo válido', 'warn'); return; }
    if (!confirm('Esto reemplazará TODOS los datos actuales con el respaldo pegado. ¿Continuar?')) return;
    const rev = state.rev; state = normalizeState(parsed); state.rev = Math.max(num(state.rev), num(rev));
    await save(); toast('Respaldo importado ✓');
  };
  const re = $('#restoreDemo'); if (re) re.onclick = async () => {
    if (!confirm('Esto BORRARÁ tus datos y pondrá datos de ejemplo. Descarga un respaldo antes si tienes datos reales. ¿Continuar?')) return;
    const rev = state.rev; state = demoState(); state.rev = num(rev);
    await save(); toast('Datos de ejemplo cargados');
  };
}

/* ============ Arranque ============ */
(async () => {
  try { await initFirebase(); } catch { $('#loginStatus').textContent = 'No se pudo conectar con la nube. Revisa tu internet y recarga.'; }
})();
