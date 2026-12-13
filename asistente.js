/* ============================================================
   Asistente «Luz» — chat con voz dentro de la app (Claude Haiku 5.5 en un Worker de Cloudflare).
   Lo que Luz propone guardar aparece como tarjeta; nada se guarda sin que la usuaria toque «Guardar».
   ============================================================ */

const API = 'https://amitabha-asistente.demos-paginas-web.workers.dev/conversar';
const MAX_ENVIAR = 30;   // mensajes de historia que se mandan en cada pedido

const esc = (v) => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
// Markdown mínimo: negrita, listas y saltos de línea (el texto ya viene escapado)
function md(t){
  const lines = esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n');
  let html = '', list = false;
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!list) { html += '<ul>'; list = true; } html += `<li>${m[1]}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    if (/^\s*\|/.test(l)) { html += `<p class="md-table">${l.replace(/\|/g, ' ').trim()}</p>`; continue; }
    const h = l.match(/^#{1,4}\s+(.*)$/);
    html += h ? `<p><b>${h[1]}</b></p>` : (l.trim() ? `<p>${l}</p>` : '');
  }
  return html + (list ? '</ul>' : '');
}
const textoPlano = (t) => String(t || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').replace(/\|/g, ', ').replace(/[•*]/g, '').replace(/°C/g, ' grados').replace(/(\d),(\d)/g, '$1 coma $2');

const ETIQUETAS = {
  registrar_compra: ['🛍️', 'Registrar compra'], registrar_produccion: ['🔥', 'Registrar lote'], registrar_venta: ['🏷️', 'Registrar venta'],
  registrar_gasto: ['💸', 'Registrar gasto'], crear_insumo: ['📦', 'Crear insumo'], crear_producto: ['🕯️', 'Crear producto'],
  crear_receta: ['📖', 'Crear receta'], registrar_prueba_quemado: ['🧪', 'Anotar prueba de quemado'],
};
const CAMPOS = {
  insumo:'Insumo', cantidad:'Cantidad', unidad:'Unidad', costo_total:'Total pagado', envio:'Envío', proveedor:'Proveedor', lote:'Lote', fecha:'Fecha',
  receta:'Receta', unidades:'Velas vertidas', unidades_buenas:'Velas buenas', notas:'Notas', producto:'Producto', precio_unitario:'Precio por vela',
  canal:'Canal', medio_pago:'Medio de pago', cliente:'Cliente', descuento:'Descuento', comisiones:'Comisiones', descripcion:'Descripción', monto:'Monto',
  categoria:'Categoría', nombre:'Nombre', tipo_cera:'Tipo de cera', carga_maxima_pct:'Carga máx. %', stock_minimo:'Stock mínimo', peso_g:'Peso (g)',
  precio_venta:'Precio de venta', peso_final_g:'Peso de la mezcla (g)', carga_fragancia_pct:'Fragancia % sobre cera', cera:'Cera', cera2:'Segunda cera',
  cera2_pct:'% segunda cera', fragancia:'Fragancia', colorante:'Colorante', colorante_pct:'Colorante %', mecha:'Mecha', mechas_por_vela:'Mechas por vela',
  envase:'Envase', etiqueta:'Etiqueta', empaque:'Empaque', dias_curado:'Días de curado', diametro_cm:'Diámetro (cm)', horas:'Horas',
  piscina_mm:'Piscina (mm)', llego_al_borde:'¿Llegó al borde?', humo:'¿Humo?', hongo:'¿Hongo?', resultado:'Resultado',
};
const DINERO = new Set(['costo_total','envio','precio_unitario','descuento','comisiones','monto','precio_venta']);
const SUGERENCIAS = [
  '¿A qué temperatura vierto la soya?',
  '¿Qué mecha uso para un vaso de 8 cm?',
  'Compré 5 kilos de soya por 130 mil',
  'Hoy hice 12 velas',
  '¿Por qué mi vela hace túnel?',
  '¿Cuánto debo cobrar por mis velas?',
];

export function iniciarAsistente(app){
  let raiz = null, mensajes = [], resultados = {}, enviando = false, parcial = '', error = '', uso = null;
  let manosLibres = localStorage.getItem('amitabha-manos-libres') === '1';
  let reconocedor = null, escuchando = false;
  const clave = () => `amitabha-chat-${app.getUser()?.uid || 'local'}`;
  const cargar = () => { try { const d = JSON.parse(localStorage.getItem(clave()) || 'null'); mensajes = Array.isArray(d?.mensajes) ? d.mensajes : []; resultados = d?.resultados || {}; } catch { mensajes = []; resultados = {}; } };
  const guardar = () => { try { localStorage.setItem(clave(), JSON.stringify({ mensajes: mensajes.slice(-80), resultados })); } catch {} };
  let cargadoPara = null;

  // Las herramientas propuestas en el último mensaje de Luz que aún esperan respuesta
  function pendientes(){
    const last = mensajes[mensajes.length - 1];
    if (!last || last.role !== 'assistant' || !Array.isArray(last.content)) return [];
    return last.content.filter(b => b.type === 'tool_use' && !resultados[b.id]);
  }
  function bloquesResultado(ids){ return ids.map(id => ({ type: 'tool_result', tool_use_id: id, content: resultados[id].api || resultados[id].texto, ...(resultados[id].error ? { is_error: true } : {}) })); }

  /* ---------- Voz ---------- */
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  function vozEs(){
    const vs = speechSynthesis.getVoices();
    return vs.find(v => /es[-_]CO/i.test(v.lang)) || vs.find(v => /es[-_](US|MX|419)/i.test(v.lang)) || vs.find(v => /^es/i.test(v.lang)) || null;
  }
  // Safari de iPhone solo deja hablar si la primera vez viene de un toque: se «desbloquea» con un silencio
  let vozLista = false;
  function desbloquearVoz(){ if (vozLista || !('speechSynthesis' in window)) return; try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); vozLista = true; } catch {} }
  function hablar(texto){
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(textoPlano(texto).slice(0, 1800));
    const v = vozEs(); if (v) u.voice = v; u.lang = v?.lang || 'es-CO'; u.rate = 1.02;
    speechSynthesis.speak(u);
  }
  function dictar(){
    desbloquearVoz();
    if (!Rec) { app.toast('Este navegador no deja dictar aquí. Usa el micrófono del teclado del celular.', 'warn'); return; }
    if (escuchando) { reconocedor?.stop(); return; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const caja = raiz.querySelector('#chatTexto');
    const base = caja.value ? caja.value.trim() + ' ' : '';
    reconocedor = new Rec(); reconocedor.lang = 'es-CO'; reconocedor.interimResults = true; reconocedor.continuous = false;
    let final = '';
    reconocedor.onresult = (e) => { let tmp = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t; else tmp += t; } caja.value = base + final + tmp; };
    reconocedor.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') app.toast('Permite el micrófono para dictar.', 'warn'); else if (e.error !== 'no-speech' && e.error !== 'aborted') app.toast('No te entendí. Intenta de nuevo.', 'warn'); };
    reconocedor.onend = () => { escuchando = false; pintarMic(); if (manosLibres && final.trim()) enviar(); };
    escuchando = true; pintarMic(); reconocedor.start();
  }
  function pintarMic(){ const b = raiz?.querySelector('#chatMic'); if (b) { b.classList.toggle('on', escuchando); b.setAttribute('aria-label', escuchando ? 'Dejar de escuchar' : 'Hablar'); b.title = escuchando ? 'Escuchando… toca para terminar' : 'Hablar'; } }

  /* ---------- Conversación con el Worker ---------- */
  function historiaParaEnviar(){
    let i = Math.max(0, mensajes.length - MAX_ENVIAR);
    // Debe empezar en un mensaje de ella que no sea respuesta a una herramienta
    while (i < mensajes.length && !(mensajes[i].role === 'user' && (typeof mensajes[i].content === 'string' || !mensajes[i].content.some(b => b.type === 'tool_result')))) i++;
    return mensajes.slice(i);
  }
  async function pedir(){
    enviando = true; parcial = ''; error = ''; pintar();
    try {
      const u = app.getUser();
      if (!u?.getIdToken) throw new Error('No encuentro tu sesión. Toca «Salir», vuelve a entrar con Google y escríbeme otra vez.');
      const token = await u.getIdToken();
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ mensajes: historiaParaEnviar(), negocio: app.resumenNegocio() }) });
      if (!r.ok || !r.body) { let m = 'No me pude conectar. Intenta de nuevo.'; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
      const lector = r.body.getReader(), dec = new TextDecoder(); let buf = '', fin = null;
      for (;;) {
        const { value, done } = await lector.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let k; while ((k = buf.indexOf('\n\n')) >= 0) {
          const linea = buf.slice(0, k).trim(); buf = buf.slice(k + 2);
          if (!linea.startsWith('data:')) continue;
          const ev = JSON.parse(linea.slice(5));
          if (ev.t === 'texto') { parcial += ev.v; pintarParcial(); }
          else if (ev.t === 'fin') fin = ev;
          else if (ev.t === 'error') throw new Error(ev.v);
        }
      }
      if (!fin) throw new Error('La respuesta llegó incompleta. Intenta de nuevo.');
      const contenido = fin.contenido.filter(b => (b.type === 'text' && b.text) || b.type === 'tool_use');
      if (!contenido.length) contenido.push({ type: 'text', text: '…' });
      mensajes.push({ role: 'assistant', content: contenido });
      uso = fin.usados ? { usados: fin.usados, tope: fin.tope } : uso;
      guardar();
      const texto = contenido.filter(b => b.type === 'text').map(b => b.text).join('\n');
      if (manosLibres && texto && !pendientes().length) hablar(texto);
      if (manosLibres && pendientes().length) hablar((texto ? texto + '. ' : '') + 'Revisa la tarjeta y toca guardar si está bien.');
    } catch (e) { error = e.message || 'No me pude conectar.'; }
    finally { enviando = false; parcial = ''; pintar(); }
  }
  async function enviar(){
    if (enviando) return;
    const caja = raiz.querySelector('#chatTexto');
    const texto = caja.value.trim();
    if (!texto) return;
    if (texto.length > 3500) { app.toast('El mensaje es muy largo. Divídelo en partes.', 'warn'); return; }
    caja.value = ''; caja.style.height = '';
    const pend = pendientes();
    if (pend.length) {
      // Escribió otra cosa sin responder las tarjetas: se toman como no guardadas
      pend.forEach(b => { resultados[b.id] = { texto: 'La usuaria no lo confirmó; no se guardó.', estado: 'cancelada' }; });
      mensajes.push({ role: 'user', content: [...bloquesResultado(pend.map(b => b.id)), { type: 'text', text: texto }] });
    } else mensajes.push({ role: 'user', content: texto });
    guardar();
    await pedir();
  }
  async function resolver(id, guardarla){
    desbloquearVoz();
    const last = mensajes[mensajes.length - 1];
    const b = last?.content?.find?.(x => x.id === id); if (!b || resultados[id]) return;
    if (guardarla) {
      try { const msg = await app.aplicarPropuesta(b.name, b.input || {}); resultados[id] = { texto: msg || 'Guardado.', estado: 'guardada' }; resultados[id].api = `GUARDADO en la app. ${msg || ''}`; app.toast(msg || 'Guardado ✓', /ojo|pero|faltaba/i.test(msg) ? 'warn' : 'ok'); }
      catch (e) { resultados[id] = { texto: `No se pudo guardar: ${e.message}`, error: true, estado: 'error' }; }
    } else resultados[id] = { texto: 'La usuaria canceló; no se guardó.', estado: 'cancelada' };
    guardar();
    const pend = pendientes();
    if (!pend.length) {
      const ids = last.content.filter(x => x.type === 'tool_use').map(x => x.id);
      mensajes.push({ role: 'user', content: bloquesResultado(ids) });
      guardar();
      await pedir();
    } else pintar();
  }

  /* ---------- Dibujo ---------- */
  function tarjeta(b, activa){
    const [ic, titulo] = ETIQUETAS[b.name] || ['📝', b.name];
    const r = resultados[b.id];
    const filas = Object.entries(b.input || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => {
      const val = typeof v === 'boolean' ? (v ? 'Sí' : 'No') : DINERO.has(k) ? app.money(v) : v;
      return `<div class="prop-row"><span>${esc(CAMPOS[k] || k)}</span><b>${esc(val)}</b></div>`;
    }).join('');
    const avisos = !r && activa ? app.revisarPropuesta(b.name, b.input || {}) : [];
    const estado = r ? `<p class="prop-estado ${r.estado}">${r.estado === 'guardada' ? '' : r.estado === 'cancelada' ? '✕ ' : '⚠️ '}${esc(r.estado === 'cancelada' ? 'No se guardó.' : r.texto)}</p>` : '';
    const botones = !r && activa ? `<div class="prop-btns"><button type="button" data-prop-ok="${esc(b.id)}">Guardar</button><button type="button" class="ghost" data-prop-no="${esc(b.id)}">Cancelar</button></div>` : '';
    return `<div class="prop${r ? ' hecha' : ''}"><p class="prop-tit">${ic} ${esc(titulo)}</p>${filas}${avisos.map(a => `<p class="prop-aviso">⚠️ ${esc(a)}</p>`).join('')}${estado}${botones}</div>`;
  }
  function burbujas(){
    const out = [];
    mensajes.forEach((m, idx) => {
      const ultimo = idx === mensajes.length - 1;
      if (m.role === 'user') {
        const t = typeof m.content === 'string' ? m.content : m.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
        if (t) out.push(`<div class="msg yo">${md(t)}</div>`);
        return;
      }
      const texto = m.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
      if (texto) out.push(`<div class="msg luz">${md(texto)}<button type="button" class="msg-oir" data-oir="${idx}" aria-label="Escuchar">🔊</button></div>`);
      m.content.filter(b => b.type === 'tool_use').forEach(b => out.push(tarjeta(b, ultimo && !enviando)));
    });
    return out.join('');
  }
  function pintar(){
    if (!raiz) return;
    const lista = raiz.querySelector('#chatLista');
    const vacio = !mensajes.length;
    lista.innerHTML = vacio
      ? `<div class="chat-vacio"><p class="chat-hola">Hola, soy <b>Luz</b> 🕯️</p><p>Pregúntame lo que quieras de velas, o cuéntame qué compraste, hiciste o vendiste y yo lo organizo. Toca 🎙️ para hablarme.</p><div class="chat-sug">${SUGERENCIAS.map(s => `<button type="button" class="ghost" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`
      : burbujas() + (enviando ? `<div class="msg luz escribiendo" id="chatParcial">${parcial ? md(parcial) : '<span class="puntos"><i></i><i></i><i></i></span>'}</div>` : '')
        + (error ? `<div class="msg error">${esc(error)} <button type="button" class="ghost" data-reintentar>Reintentar</button></div>` : '');
    raiz.querySelector('#chatEnviar').disabled = enviando;
    raiz.querySelector('#chatUso').textContent = uso ? `${uso.usados} de ${uso.tope} mensajes hoy` : '';
    raiz.querySelector('#chatManos').classList.toggle('on', manosLibres);
    raiz.querySelector('#chatManos').setAttribute('aria-pressed', String(manosLibres));
    lista.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => { raiz.querySelector('#chatTexto').value = b.dataset.sug; enviar(); });
    lista.querySelectorAll('[data-prop-ok]').forEach(b => b.onclick = () => { b.disabled = true; resolver(b.dataset.propOk, true); });
    lista.querySelectorAll('[data-prop-no]').forEach(b => b.onclick = () => resolver(b.dataset.propNo, false));
    lista.querySelectorAll('[data-oir]').forEach(b => b.onclick = () => { vozLista = true; const m = mensajes[Number(b.dataset.oir)]; hablar(m.content.filter(x => x.type === 'text').map(x => x.text).join('\n')); });
    lista.querySelector('[data-reintentar]')?.addEventListener('click', () => { if (mensajes.at(-1)?.role === 'user') pedir(); else error = ''; });
    alFinal();
  }
  // En el computador la lista tiene su propio desplazamiento; en el celular crece con la página: se baja la página
  // para que la respuesta nueva y la caja de texto queden a la vista, como en WhatsApp.
  function alFinal(){
    const l = raiz?.querySelector('#chatLista'); if (!l) return;
    l.scrollTop = l.scrollHeight;
    if (l.scrollHeight <= l.clientHeight + 2 && mensajes.length) {
      const f = raiz.querySelector('#chatForm').getBoundingClientRect();
      if (f.bottom > innerHeight - 8 || f.top < 0) scrollTo({ top: scrollY + f.bottom - innerHeight + 16 });
    }
  }
  function pintarParcial(){ const el = raiz?.querySelector('#chatParcial'); if (el) { el.innerHTML = md(parcial); alFinal(); } }

  return {
    montar(el){
      raiz = el;
      if (cargadoPara !== clave()) { cargar(); cargadoPara = clave(); }
      el.innerHTML = `<div class="chat-top"><div><h2>Luz · tu asistente de velas</h2><p class="muted" id="chatUso"></p></div>
        <div class="chat-top-btns"><button type="button" class="ghost" id="chatManos" title="Dictas, Luz responde en voz alta y envía sola lo que dictas">🎧 Manos libres</button><button type="button" class="ghost" id="chatNueva">Nueva conversación</button></div></div>
        <div class="chat-lista" id="chatLista" aria-live="polite"></div>
        <form class="chat-entrada" id="chatForm">
          <button type="button" class="chat-mic" id="chatMic" aria-label="Hablar" title="Hablar"${Rec ? '' : ' hidden'}>🎙️</button>
          <textarea id="chatTexto" rows="1" placeholder="Escribe o dicta…" aria-label="Mensaje para Luz"></textarea>
          <button type="submit" id="chatEnviar" aria-label="Enviar">Enviar</button>
        </form>
        <p class="chat-nota">Luz puede equivocarse: confirma en la ficha de tu proveedor lo crítico (temperaturas, carga máxima). Nada se guarda sin que toques «Guardar».</p>`;
      const caja = el.querySelector('#chatTexto');
      caja.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); desbloquearVoz(); enviar(); } });
      caja.addEventListener('input', () => { caja.style.height = 'auto'; caja.style.height = Math.min(140, caja.scrollHeight) + 'px'; });
      el.querySelector('#chatForm').onsubmit = (e) => { e.preventDefault(); desbloquearVoz(); enviar(); };
      el.querySelector('#chatMic').onclick = dictar;
      el.querySelector('#chatManos').onclick = () => { manosLibres = !manosLibres; if (manosLibres) desbloquearVoz(); localStorage.setItem('amitabha-manos-libres', manosLibres ? '1' : '0'); if (!manosLibres && 'speechSynthesis' in window) speechSynthesis.cancel(); app.toast(manosLibres ? 'Manos libres: dicta y Luz te responde en voz alta.' : 'Manos libres apagado.'); pintar(); };
      el.querySelector('#chatNueva').onclick = () => { if (enviando) return; if (pendientes().length && !confirm('Hay tarjetas sin guardar. ¿Empezar de nuevo igual?')) return; mensajes = []; resultados = {}; error = ''; guardar(); if ('speechSynthesis' in window) speechSynthesis.cancel(); pintar(); };
      pintar();
    },
    refrescar(){ pintar(); },
  };
}
