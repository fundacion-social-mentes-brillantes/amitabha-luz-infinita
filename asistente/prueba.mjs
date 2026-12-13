// Prueba directa contra la API (sin el Worker): node prueba.mjs "pregunta"
// La llave se pasa por la variable ANTHROPIC_API_KEY (sacada de la bóveda, nunca escrita aquí).
import Anthropic from '@anthropic-ai/sdk';
import { CONOCIMIENTO } from './src/conocimiento.js';
import { HERRAMIENTAS } from './src/herramientas.js';
const negocio = `Insumos: Cera de soya (Cera, Soya) 5000 g, costo $35/g; Fragancia vainilla premium (Fragancia) 800 g; Mecha de madera 80 und; Envase vidrio 200 g 60 und.
Productos: Vela de soya 200 g, precio $69.900, stock 12.
Recetas: Receta soya premium 200 g (producto Vela de soya 200 g, soya, 8 %).`;
const client = new Anthropic();
for (const pregunta of process.argv.slice(2)) {
  const t0 = Date.now();
  const stream = client.messages.stream({
    model: 'claude-haiku-5-5', max_tokens: 2000, output_config: { effort: 'low' },
    system: [{ type: 'text', text: CONOCIMIENTO, cache_control: { type: 'ephemeral' } }, { type: 'text', text: '# Datos actuales del negocio (hoy es 2026-12-12)\n' + negocio }],
    tools: HERRAMIENTAS, messages: [{ role: 'user', content: pregunta }],
  });
  let texto = '';
  for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') texto += ev.delta.text;
  const m = await stream.finalMessage();
  console.log('\n### ' + pregunta + `  (${Date.now() - t0} ms, stop=${m.stop_reason})`);
  console.log(texto);
  for (const b of m.content) if (b.type === 'tool_use') console.log('HERRAMIENTA', b.name, JSON.stringify(b.input));
  console.log('uso', JSON.stringify(m.usage));
}
