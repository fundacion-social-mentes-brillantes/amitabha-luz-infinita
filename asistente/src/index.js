// Asistente «Luz» de Amitabha Luz Infinita — Cloudflare Worker.
// Recibe la conversación desde la app (con el token de Firebase de quien inició sesión), le pregunta a
// Claude Haiku 5.5 y devuelve la respuesta en vivo (SSE). La llave de Anthropic vive como secreto del Worker.

import Anthropic from '@anthropic-ai/sdk';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { CONOCIMIENTO } from './conocimiento.js';
import { HERRAMIENTAS } from './herramientas.js';

const MODELO = 'claude-haiku-5-5';
const PROYECTO = 'amitabha-luz-infinita';
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const ORIGENES = [/^https:\/\/amitabha-luz-infinita\.vercel\.app$/, /^https:\/\/amitabha-luz-infinita-[a-z0-9-]+\.vercel\.app$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const MAX_CUERPO = 120_000;     // bytes del pedido
const MAX_MENSAJES = 40;
const MAX_NEGOCIO = 9_000;      // caracteres del resumen del negocio

function cors(origen) {
  const ok = origen && ORIGENES.some(r => r.test(origen));
  return {
    'Access-Control-Allow-Origin': ok ? origen : 'https://amitabha-luz-infinita.vercel.app',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (obj, status, h) => new Response(JSON.stringify(obj), { status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8' } });
const hoyColombia = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

async function verificarUsuario(req, env) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer (.+)$/);
  if (!m) throw new Error('sin-token');
  const { payload } = await jwtVerify(m[1], JWKS, { issuer: `https://securetoken.google.com/${PROYECTO}`, audience: PROYECTO });
  const correo = String(payload.email || '').toLowerCase();
  const permitidos = String(env.CORREOS_PERMITIDOS || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  if (!payload.email_verified || !permitidos.includes(correo)) throw new Error('no-permitido');
  return { uid: payload.sub, correo };
}

// Tope diario por persona y total (protege el crédito mensual de la API ante un error o un bucle).
async function contarUso(env, uid) {
  if (!env.USO) return { ok: true };
  const dia = hoyColombia();
  const kU = `u:${uid}:${dia}`, kT = `t:${dia}`;
  const [u, t] = await Promise.all([env.USO.get(kU), env.USO.get(kT)]);
  const nu = Number(u || 0), nt = Number(t || 0);
  const topeU = Number(env.TOPE_DIARIO_PERSONA || 150), topeT = Number(env.TOPE_DIARIO_TOTAL || 400);
  if (nu >= topeU || nt >= topeT) return { ok: false };
  await Promise.all([env.USO.put(kU, String(nu + 1), { expirationTtl: 172800 }), env.USO.put(kT, String(nt + 1), { expirationTtl: 172800 })]);
  return { ok: true, usados: nu + 1, tope: topeU };
}

// Solo deja pasar los tipos de bloque que la app puede mandar; los de pensamiento van tal cual (con su firma).
const BLOQUES = new Set(['text', 'tool_use', 'tool_result', 'thinking', 'redacted_thinking']);
function validarMensajes(m) {
  if (!Array.isArray(m) || !m.length || m.length > MAX_MENSAJES) return false;
  if (m[0].role !== 'user' || m[m.length - 1].role !== 'user') return false;
  return m.every(x => (x.role === 'user' || x.role === 'assistant') &&
    (typeof x.content === 'string' ? x.content.length <= 4000 : Array.isArray(x.content) && x.content.every(b => b && BLOQUES.has(b.type))));
}

// El razonamiento interno de turnos anteriores queda atado al prompt exacto con que se creó, y el resumen del
// negocio cambia en cada turno (stock, ventas): la API los rechaza. Se quitan; la conversación no los necesita.
function sinPensamiento(mensajes) {
  return mensajes.map(m => {
    if (m.role !== 'assistant' || !Array.isArray(m.content)) return m;
    const content = m.content.filter(b => b.type !== 'thinking' && b.type !== 'redacted_thinking');
    return { ...m, content: content.length ? content : [{ type: 'text', text: '…' }] };
  });
}

export default {
  async fetch(req, env, ctx) {
    const h = cors(req.headers.get('Origin'));
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/') return json({ ok: true, asistente: 'Luz', modelo: MODELO }, 200, h);
    if (req.method !== 'POST' || url.pathname !== '/conversar') return json({ error: 'No encontrado' }, 404, h);

    let usuario;
    try { usuario = await verificarUsuario(req, env); }
    catch (e) {
      const permiso = e.message === 'no-permitido';
      return json({ error: permiso ? 'Tu cuenta todavía no tiene acceso al asistente. Pídele a Sebastián que la agregue.' : 'Vuelve a iniciar sesión en la app.' }, permiso ? 403 : 401, h);
    }

    const texto = await req.text();
    if (texto.length > MAX_CUERPO) return json({ error: 'La conversación quedó muy larga. Empieza una nueva.' }, 413, h);
    let cuerpo; try { cuerpo = JSON.parse(texto); } catch { return json({ error: 'Pedido inválido.' }, 400, h); }
    const { mensajes, negocio } = cuerpo || {};
    if (!validarMensajes(mensajes)) return json({ error: 'La conversación no tiene un formato válido. Empieza una nueva.' }, 400, h);

    const uso = await contarUso(env, usuario.uid);
    if (!uso.ok) return json({ error: 'Por hoy ya se usó el máximo de mensajes del asistente. Mañana vuelve a estar disponible.' }, 429, h);

    return responder({ mensajes, negocio, env, ctx, headers: h, uso });
  },
};

// Pregunta a Claude y devuelve la respuesta en vivo (SSE). Separado de fetch para poder probarlo en el PC.
export function responder({ mensajes, negocio, env, ctx, headers: h, uso = {} }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2 });
  const sistema = [
    { type: 'text', text: CONOCIMIENTO, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `# Datos actuales del negocio (hoy es ${hoyColombia()}, hora de Colombia)\n${String(negocio || 'Sin datos.').slice(0, MAX_NEGOCIO)}` },
  ];

  const { readable, writable } = new TransformStream();
  const w = writable.getWriter(), enc = new TextEncoder();
  const enviar = (o) => w.write(enc.encode(`data: ${JSON.stringify(o)}\n\n`));

  ctx.waitUntil((async () => {
    try {
      const stream = client.messages.stream({
        model: MODELO,
        max_tokens: 2000,
        output_config: { effort: 'low' },
        system: sistema,
        tools: HERRAMIENTAS,
        messages: sinPensamiento(mensajes),
      });
      for await (const ev of stream) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') await enviar({ t: 'texto', v: ev.delta.text });
      }
      const msg = await stream.finalMessage();
      let contenido = msg.content;
      // Si se cortó por largo en medio de una herramienta, esa propuesta puede venir incompleta: se descarta.
      if (msg.stop_reason === 'max_tokens') contenido = contenido.filter(b => b.type !== 'tool_use');
      if (msg.stop_reason === 'refusal') contenido = [{ type: 'text', text: 'Con eso no te puedo ayudar. Pregúntame otra cosa de tus velas.' }];
      await enviar({ t: 'fin', contenido, stop: msg.stop_reason, uso: msg.usage, usados: uso.usados, tope: uso.tope });
    } catch (e) {
      const status = e?.status;
      const v = status === 429 || status === 529 ? 'El asistente está muy ocupado. Intenta en un minuto.'
        : status === 400 ? 'No pude leer la conversación. Empieza una nueva.'
        : 'No me pude conectar. Intenta de nuevo.';
      console.error('asistente', status, e?.message);
      await enviar({ t: 'error', v });
    } finally { await w.close(); }
  })());

  return new Response(readable, { headers: { ...h, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } });
}
