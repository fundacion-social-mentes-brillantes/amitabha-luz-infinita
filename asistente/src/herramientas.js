// Herramientas que el asistente puede PROPONER. No se ejecutan aquí: el navegador muestra una tarjeta
// «¿Lo guardo?» y solo si la dueña confirma se guarda en la app. Luego vuelve el resultado como tool_result.
// strict: true hace que la entrada respete siempre el esquema; la app igual la vuelve a validar.

const fecha = { type: 'string', description: 'Fecha AAAA-MM-DD. Omitir si es hoy.' };
const TIPOS_CERA = ['Soya', 'Parafina', 'Coco', 'Abeja', 'Palma', 'Gel', 'Mezcla', 'Otra'];

export const HERRAMIENTAS = [
  {
    name: 'registrar_compra',
    description: 'Propone registrar una compra de un insumo que YA existe en el inventario (suma stock y actualiza el costo promedio). Usa el nombre exacto del insumo. Si el insumo no existe, primero propone crear_insumo.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        insumo: { type: 'string', description: 'Nombre exacto del insumo en el inventario.' },
        cantidad: { type: 'number', description: 'Cantidad comprada, en la unidad que dijo.' },
        unidad: { type: 'string', enum: ['g', 'kg', 'ml', 'L', 'und', 'm', 'cm'] },
        costo_total: { type: 'number', description: 'Lo que pagó por toda esa cantidad, en pesos, sin envío.' },
        envio: { type: 'number', description: 'Costo de envío en pesos, si lo mencionó.' },
        proveedor: { type: 'string' },
        lote: { type: 'string' },
        fecha,
      },
      required: ['insumo', 'cantidad', 'unidad', 'costo_total'],
    },
  },
  {
    name: 'registrar_produccion',
    description: 'Propone registrar un lote de velas hechas con una receta existente: descuenta los insumos de la receta y suma las velas buenas al stock del producto, que queda en curado.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        receta: { type: 'string', description: 'Nombre exacto de la receta.' },
        unidades: { type: 'number', description: 'Velas que se hicieron (vertidas).' },
        unidades_buenas: { type: 'number', description: 'Velas que salieron bien para vender, si dijo que alguna salió mal.' },
        notas: { type: 'string', description: 'Observaciones: temperatura de vertido, problemas, etc.' },
        fecha,
      },
      required: ['receta', 'unidades'],
    },
  },
  {
    name: 'registrar_venta',
    description: 'Propone registrar una venta de un producto existente.',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        producto: { type: 'string', description: 'Nombre exacto del producto.' },
        cantidad: { type: 'number' },
        precio_unitario: { type: 'number', description: 'Precio por vela en pesos.' },
        canal: { type: 'string', enum: ['Directo', 'WhatsApp', 'Instagram', 'Feria', 'Tienda', 'Marketplace', 'Otro'] },
        medio_pago: { type: 'string', enum: ['Efectivo', 'Nequi', 'Daviplata', 'Transferencia', 'Tarjeta', 'Otro'] },
        cliente: { type: 'string', description: 'Nombre del cliente, si lo dijo.' },
        descuento: { type: 'number', description: 'Descuento total en pesos.' },
        comisiones: { type: 'number', description: 'Comisión de la pasarela o plataforma en pesos.' },
        fecha,
      },
      required: ['producto', 'cantidad', 'precio_unitario', 'canal'],
    },
  },
  {
    name: 'registrar_gasto',
    description: 'Propone registrar un gasto general del negocio (arriendo, servicios, publicidad, transporte, herramientas).',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        descripcion: { type: 'string' },
        monto: { type: 'number', description: 'En pesos.' },
        categoria: { type: 'string', enum: ['Arriendo', 'Servicios', 'Publicidad', 'Transporte', 'Herramientas', 'Empaque', 'Otro'] },
        fecha,
      },
      required: ['descripcion', 'monto', 'categoria'],
    },
  },
  {
    name: 'crear_insumo',
    description: 'Propone crear un insumo nuevo en el inventario (cera, fragancia, mecha, envase, etc.).',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        nombre: { type: 'string', description: 'Nombre claro, con marca o referencia si la sabe (ej. «Cera de soya Golden Brands 464»).' },
        categoria: { type: 'string', enum: ['Cera', 'Fragancia', 'Mecha', 'Envase', 'Tapa', 'Etiqueta', 'Empaque', 'Colorante', 'Aditivo', 'Otro'] },
        tipo_cera: { type: 'string', enum: TIPOS_CERA, description: 'Solo si es cera.' },
        unidad: { type: 'string', enum: ['g', 'ml', 'und', 'm'], description: 'Unidad en que se lleva el stock: g para ceras, fragancias, colorantes; und para mechas, envases, etiquetas, cajas.' },
        carga_maxima_pct: { type: 'number', description: 'Cera: carga máxima de fragancia según su ficha. Fragancia: límite IFRA categoría 12 de su certificado.' },
        stock_minimo: { type: 'number' },
        notas: { type: 'string' },
      },
      required: ['nombre', 'categoria', 'unidad'],
    },
  },
  {
    name: 'crear_producto',
    description: 'Propone crear un producto (una vela que se vende).',
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        nombre: { type: 'string' },
        tipo_cera: { type: 'string', enum: TIPOS_CERA },
        peso_g: { type: 'number', description: 'Peso de cera más fragancia por vela, en gramos.' },
        precio_venta: { type: 'number', description: 'Precio de venta en pesos, si ya lo tiene.' },
      },
      required: ['nombre', 'tipo_cera', 'peso_g'],
    },
  },
  {
    name: 'crear_receta',  // sin strict: la API admite hasta 24 campos opcionales en total con strict
    description: 'Propone crear la receta (fórmula) de un producto: cera o mezcla de dos ceras, fragancia y su carga, colorante, mechas por vela, envase, etiqueta, empaque y días de curado. Los insumos deben existir en el inventario.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        nombre: { type: 'string' },
        producto: { type: 'string', description: 'Nombre exacto del producto.' },
        tipo_cera: { type: 'string', enum: TIPOS_CERA },
        peso_final_g: { type: 'number', description: 'Peso de la mezcla por vela (cera + fragancia + colorante).' },
        carga_fragancia_pct: { type: 'number', description: 'Porcentaje de fragancia sobre el peso de la cera.' },
        cera: { type: 'string', description: 'Insumo de cera principal.' },
        cera2: { type: 'string', description: 'Segunda cera, si es mezcla.' },
        cera2_pct: { type: 'number', description: 'Porcentaje de la segunda cera dentro de la cera total.' },
        fragancia: { type: 'string', description: 'Insumo de fragancia.' },
        colorante: { type: 'string', description: 'Insumo de colorante, si usa.' },
        colorante_pct: { type: 'number', description: 'Porcentaje de colorante sobre la cera.' },
        mecha: { type: 'string' },
        mechas_por_vela: { type: 'number' },
        envase: { type: 'string' },
        etiqueta: { type: 'string' },
        empaque: { type: 'string' },
        dias_curado: { type: 'number' },
        notas: { type: 'string', description: 'Temperaturas, mecha probada, etc.' },
      },
      required: ['nombre', 'producto', 'tipo_cera', 'peso_final_g', 'carga_fragancia_pct', 'cera'],
    },
  },
  {
    name: 'registrar_prueba_quemado',  // sin strict: la API admite hasta 24 campos opcionales en total con strict
    description: 'Propone anotar una prueba de quemado de una vela (para elegir mecha y carga antes de vender).',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        receta: { type: 'string', description: 'Receta probada, si existe.' },
        mecha: { type: 'string', description: 'Mecha usada (familia y tamaño, ej. «ECO 10»).' },
        diametro_cm: { type: 'number', description: 'Diámetro interior del vaso.' },
        horas: { type: 'number', description: 'Horas encendida en ese ciclo.' },
        piscina_mm: { type: 'number', description: 'Profundidad de la cera derretida.' },
        llego_al_borde: { type: 'boolean' },
        humo: { type: 'boolean' },
        hongo: { type: 'boolean' },
        resultado: { type: 'string', enum: ['Aprobada', 'Ajustar', 'Rechazada'] },
        notas: { type: 'string' },
        fecha,
      },
      required: ['mecha', 'horas', 'resultado'],
    },
  },
];
