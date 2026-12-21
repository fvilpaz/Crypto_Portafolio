/* Fervis, el asistente de la cartera — PASO 4: lee la cartera de ESTE navegador y contesta en local, SIN IA todavía.
   Se abre con el botón redondo fijo de arriba a la derecha y usa la misma ventana que el «+» (.modal-overlay / .modal), con el chat dentro.
   Lee solo lo que ya está guardado en este navegador (miCartera.v1 y el último caché de precios) y calcula con eso: no manda nada a ningún
   sitio. Los pasos siguientes (la llamada a Groq con la clave de ⚙ Ajustes) irán en este mismo archivo. Todo el texto se pinta con
   textContent: nada de lo que se escribe se interpreta como HTML. */
(function () {
  const btn = document.getElementById('fervis-btn');
  if (!btn) return;

  // La clave de Groq de ESTE navegador. Va fuera del prefijo «miCartera.»: la exportación y la sincronización usan buildState()
  // (un estado explícito, no recorren todo el almacenamiento), así que la clave no sale en archivos ni en el gist. Nunca se escribe
  // en la página entera: solo enmascarada (últimas 4 letras) y nunca va al código ni a GitHub.
  const CLAVE_KEY = 'fervis.groqKey';
  const leerClave = () => { try { return localStorage.getItem(CLAVE_KEY) || ''; } catch (e) { return ''; } };
  // La de Google Gemini (empieza por «AIza» o, las nuevas, por «AQ.»), como en FvilTrade: contesta primero y Groq queda de respaldo. Mismas reglas que la de Groq.
  const CLAVE_GEMINI = 'fervis.geminiKey';
  const leerClaveGemini = () => { try { return localStorage.getItem(CLAVE_GEMINI) || ''; } catch (e) { return ''; } };
  const esGemini = (k) => /^(AIza|AQ\.)/.test(k);   // AIza: formato clásico; AQ.: el nuevo de Google
  // Una clave de Gemini guardada antes en el hueco de Groq (versión anterior) se pasa sola a su sitio.
  try { const v = localStorage.getItem(CLAVE_KEY) || ''; if (esGemini(v)) { localStorage.setItem(CLAVE_GEMINI, v); localStorage.removeItem(CLAVE_KEY); } } catch (e) { /* sin almacenamiento */ }
  const guardarClave = (k) => { try { if (k) localStorage.setItem(esGemini(k) ? CLAVE_GEMINI : CLAVE_KEY, k); else { localStorage.removeItem(CLAVE_KEY); localStorage.removeItem(CLAVE_GEMINI); } return true; } catch (e) { return false; } };
  // Lo que se pega suele venir de un .env: «GROQ_API_KEY=gsk_…», con comillas, con «export» delante o con saltos de línea. Se limpia solo.
  const limpiarClave = (texto) => String(texto || '').trim()
    .replace(/^export\s+/i, '').replace(/^bearer\s+/i, '')
    .replace(/^[A-Za-z][A-Za-z0-9_]*\s*=\s*/, '')   // «NOMBRE=» delante
    .replace(/^["'`]+|["'`]+$/g, '').trim();
  // Solo se comprueba que parezca una clave (sin espacios, longitud razonable); no que valga: eso se sabe al usarla.
  const claveValida = (k) => /^[\w.\-]{20,300}$/.test(k);
  const enmascarar = (k) => (k.startsWith('gsk_') ? 'gsk_' : '') + '…' + k.slice(-4);

  // ── Lectura de la cartera (solo local, solo lectura) ──
  // Mismo cálculo que el encabezado de la app: valor = cantidad × precio, con el precio de mercado guardado; si no hay, el que pusiste a mano;
  // si no, el de compra. Todo en dólares (la app los convierte a € solo al pintar).
  // Moneda que la persona tiene elegida en la app en este momento (USD o EUR). El factor es € por $, el mismo tipo que usa la app (miCartera.rate.v1).
  const monedaApp = () => {
    try {
      if (localStorage.getItem('miCartera.moneda') === 'EUR') return { codigo: 'EUR', factor: parseFloat(localStorage.getItem('miCartera.rate.v1')) || 0.85 };
    } catch (e) { /* sin almacenamiento: dólares */ }
    return { codigo: 'USD', factor: 1 };
  };
  // Monedas que Fervis sabe dar cuando se las piden: añadir otra es una fila nueva (cuánto vale 1 $ en ella). El cambio a € es el que baja la app (miCartera.rate.v1); no hay
  // ningún valor fijo salvo el de arranque que usa la propia app si nunca pudo pedirlo. El cálculo lo hace el código, no el modelo.
  const MONEDAS = { USD: () => 1, EUR: () => { try { return parseFloat(localStorage.getItem('miCartera.rate.v1')) || 0.85; } catch (e) { return 0.85; } } };
  const monedaDe = (pedida) => {   // la que pide el modelo; sin pedir ninguna, la elegida en la app; null si no la sé dar
    const c = String(pedida || '').trim().toUpperCase();
    if (!c) return monedaApp();
    return MONEDAS[c] ? { codigo: c, factor: MONEDAS[c]() } : null;
  };
  // Un importe de la app (en $) en la moneda m, con el MISMO formato que pinta la app: «1,234.50 €» y «$1,234.50» (el signo menos delante). Así no depende de cómo lo escriba el modelo.
  const importe = (x, m) => {
    const v = Number(x) * m.factor;
    if (!Number.isFinite(v)) return null;
    const n = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 && n !== '0.00' ? '-' : '') + (m.codigo === 'EUR' ? n + ' €' : '$' + n);
  };
  const usd = (n) => importe(n, monedaApp());
  const pct = (n) => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  function leerCartera() {
    try {
      const s = JSON.parse(localStorage.getItem('miCartera.v1') || '{}');
      const lista = Array.isArray(s.portfolio) ? s.portfolio.filter((a) => a && a.token && Number(a.qty) > 0) : [];
      if (!lista.length) return { vacia: true };
      let pr = {}, ts = 0;
      try { const c = JSON.parse(localStorage.getItem('miCartera.prices.v1') || '{}'); pr = c.prices || {}; ts = Number(c.ts) || 0; } catch (e) { /* sin caché */ }
      const manual = (s.settings && s.settings.manualPrices) || {};
      const filas = lista.map((a) => {
        const vivo = pr[a.token] && pr[a.token].price > 0 ? pr[a.token] : null;
        const precio = vivo ? vivo.price : (manual[a.token] && manual[a.token].usd) || Number(a.avgPrice) || 0;
        return { token: String(a.token), bolsa: a.kind === 'stock', valor: Number(a.qty) * precio, coste: Number(a.costUsd) || 0, cambio: vivo ? Number(vivo.change24h) || 0 : null };
      });
      return { vacia: false, filas, ts, valor: filas.reduce((x, f) => x + f.valor, 0), coste: filas.reduce((x, f) => x + f.coste, 0) };
    } catch (e) { return { vacia: true }; }
  }
  const hace = (ts) => { if (!ts) return 'sin precios guardados (se usan los de compra)'; const m = Math.max(0, Math.round((Date.now() - ts) / 60000)); return m < 1 ? 'precios de hace menos de 1 min' : m < 90 ? 'precios de hace ' + m + ' min' : 'precios de hace ' + Math.round(m / 60) + ' h (puede que no estén al día)'; };
  function respuestaValor() {
    const c = leerCartera();
    if (c.vacia) return 'Tu cartera está vacía en este navegador: añade alguna moneda con el «+» y te cuento.';
    const pnl = c.valor - c.coste;
    const top = c.filas.slice().sort((a, b) => b.valor - a.valor).slice(0, 3).map((f) => f.token + ' ' + usd(f.valor)).join(', ');
    return 'Tu cartera vale ' + usd(c.valor) + ' con ' + c.filas.length + ' posiciones. Invertido: ' + usd(c.coste) + ' → ' + (pnl >= 0 ? 'ganancia ' : 'pérdida ') + usd(Math.abs(pnl)) +
      (c.coste > 0 ? ' (' + pct(pnl / c.coste * 100) + ')' : '') + '. Mayores: ' + top + '. Datos: ' + hace(c.ts) + '.';
  }
  function respuestaHoy() {
    const c = leerCartera();
    if (c.vacia) return 'Tu cartera está vacía en este navegador: añade alguna moneda con el «+» y te cuento.';
    const con = c.filas.filter((f) => f.cambio !== null).sort((a, b) => b.cambio - a.cambio);
    if (!con.length) return 'Aún no tengo cambios de 24 h guardados de tus monedas (abre la app unos segundos para que cargue los precios y vuelve a preguntarme).';
    const f = (x) => x.token + ' ' + pct(x.cambio);
    const suben = con.filter((x) => x.cambio > 0).slice(0, 3), bajan = con.filter((x) => x.cambio < 0).reverse().slice(0, 3);
    return 'En tu cartera, en 24 h: ' + (suben.length ? 'suben ' + suben.map(f).join(', ') : 'no sube ninguna moneda') + '; ' +
      (bajan.length ? 'bajan ' + bajan.map(f).join(', ') : 'no baja ninguna') + '. Datos: ' + hace(c.ts) + '.';
  }
  // Operaciones guardadas en este navegador (compras, ventas, recompensas): las N últimas, de un tipo si se pide.
  const NUMEROS = { uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  const cant = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 6 });
  function respuestaOperaciones(q) {
    const x = q.toLowerCase();
    const m = x.match(/\b(\d{1,2}|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/);
    const n = Math.min(20, m ? (NUMEROS[m[1]] || Number(m[1])) : 5) || 5;
    const tipo = /venta/.test(x) ? 'Venta' : /compra/.test(x) ? 'Compra' : null;
    let lista = [];
    try { const s = JSON.parse(localStorage.getItem('miCartera.v1') || '{}'); lista = Array.isArray(s.transactions) ? s.transactions : []; } catch (e) { /* sin datos */ }
    lista = lista.filter((o) => o && o.token && (!tipo || o.type === tipo))
      .map((o, i) => ({ o, i })).sort((a, b) => String(b.o.date).localeCompare(String(a.o.date)) || b.i - a.i).slice(0, n).map((e) => e.o);
    if (!lista.length) return tipo ? 'No tengo ' + (tipo === 'Venta' ? 'ventas' : 'compras') + ' guardadas en este navegador.' : 'No tengo operaciones guardadas en este navegador.';
    const uno = lista.length === 1;
    return (uno ? 'Tu última ' : 'Tus ' + lista.length + ' últimas ') + (tipo === 'Venta' ? (uno ? 'venta' : 'ventas') : tipo === 'Compra' ? (uno ? 'compra' : 'compras') : (uno ? 'operación' : 'operaciones')) + ':\n' +
      lista.map((o) => '• ' + o.date + ' · ' + o.type + ' · ' + cant(o.qty) + ' ' + o.token + ' a ' + usd(o.price) + ' (total ' + usd(o.totalUsd) + ')').join('\n');
  }

  // Diagnóstico técnico con los datos que ya publica la app (data/tecnico.json y data/precios.json). El S&P 500 se mide con SPY, el ETF que lo replica.
  let datosMercado = null;
  async function cargarMercado() {
    if (datosMercado) return datosMercado;
    const [t, p] = await Promise.all(['data/tecnico.json', 'data/precios.json'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })));
    datosMercado = { tec: t.simbolos || {}, precios: p.precios || {}, fecha: t.updated || '' };
    return datosMercado;
  }
  async function respuestaDiagnostico(simbolo, etiqueta) {
    let d;
    try { d = await cargarMercado(); } catch (e) { return 'No he podido cargar los datos de mercado de la app ahora mismo. Inténtalo en un momento.'; }
    const t = d.tec[simbolo], p = d.precios[simbolo];
    if (!t || !p || !(p.price > 0)) return 'No tengo datos de ' + etiqueta + ' en la app.';
    const precio = p.price, serie = Array.isArray(t.serie) ? t.serie.filter((v) => v > 0) : [];
    const lineas = ['Diagnóstico técnico de ' + etiqueta + (simbolo !== etiqueta ? ' (' + simbolo + ')' : '') + ', con los datos de la app' + (d.fecha ? ' del ' + d.fecha.slice(0, 10) : '') + ':',
      '• Precio: ' + usd(precio) + (typeof p.change === 'number' ? ' (' + pct(p.change) + ' hoy)' : ''),
      '• Fondo: ' + (precio > t.sma200 ? 'por encima' : 'por debajo') + ' de su media de 200 días (' + usd(t.sma200) + '): tendencia de fondo ' + (precio > t.sma200 ? 'alcista' : 'bajista'),
      '• Corto plazo: ' + (precio > t.sma50 ? 'por encima' : 'por debajo') + ' de su media de 50 días (' + usd(t.sma50) + ')',
      '• RSI 14: ' + t.rsi14.toFixed(0) + (t.rsi14 >= 70 ? ' (sobrecompra)' : t.rsi14 <= 30 ? ' (sobreventa)' : ' (zona neutral)')];
    if (serie.length > 1) lineas.push('• Últimas ' + serie.length + ' sesiones: ' + pct((serie[serie.length - 1] / serie[0] - 1) * 100));
    lineas.push('Ojo: no tengo la rentabilidad del último año completo, solo estas medias y las últimas sesiones. Es una lectura técnica, no un consejo de inversión.');
    return lineas.join('\n');
  }

  // Pregunta → respuesta local (texto, promesa o null), solo para lo que se puede contestar con los datos de la app; lo demás sigue sin IA.
  function respuestaLocal(q) {
    const x = q.toLowerCase();
    if (/(últim|ultim|recient).*(compra|venta|operaci|movimiento)|(compra|venta|operaci|movimiento).*(últim|ultim|recient)/.test(x)) return respuestaOperaciones(q);
    if (/s&p|sp ?500|\bspy\b/.test(x)) return respuestaDiagnostico('SPY', 'S&P 500');
    if (/diagn|an[aá]lisis|tendencia|c[oó]mo va/.test(x)) {
      const s = (q.match(/\b[A-Z]{2,6}\b/g) || []).find((w) => datosMercado ? datosMercado.tec[w] : true);
      if (s) return respuestaDiagnostico(s, s);
    }
    if (/precio de/.test(x)) return null;
    if (/subid|bajad|sube|baja|hoy|24 ?h/.test(x)) return respuestaHoy();
    if (/cu[aá]nto|vale|valor|total|cartera|tengo|gan|p[eé]rdid/.test(x)) return respuestaValor();
    return null;
  }

  // ── IA (Groq) con herramientas ──
  // El modelo NO ve la cartera entera: solo la pregunta y lo que devuelven las herramientas que él decide llamar (con los parámetros que
  // entienda de la pregunta: cuántas, compras o ventas, bolsa o cripto…). Las herramientas leen los datos de ESTE navegador y de los JSON de la app.
  // A Groq la clave solo va en la cabecera de la petición. Los datos solo salen si el modelo llama a una herramienta (resumen_cartera manda todas las posiciones).
  const GROQ = 'https://api.groq.com/openai/v1';
  const MODELO_GEMINI = 'gemini-flash-latest';   // el mismo que usa FvilTrade
  const MODELOS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];   // el primero que tenga la cuenta. Los llama (3.3-70b, 3.1-8b) los retiró Groq el 16-ago-2026: los colores de abajo se conservan por si vuelve alguno
  const COLOR_MODELO = { 'gemini-flash-latest': 'azul','llama-3.3-70b-versatile': 'azul', 'openai/gpt-oss-120b': 'amarillo', 'openai/gpt-oss-20b': 'verde', 'llama-3.1-8b-instant': 'turquesa' };   // color de su etiqueta (css/styles.css)
  const SISTEMA = 'Eres Fervis, el asistente de la cartera de inversión de esta persona. Responde siempre en castellano, breve y claro. Puedes usar markdown sencillo: **negrita** para títulos y datos clave, *cursiva*, `código` y listas con «- ». No uses tablas ni títulos con #. ' +
    'Para cualquier dato (valor de la cartera, operaciones, precios, indicadores) usa SIEMPRE las herramientas; nunca inventes cifras ni recuerdes datos de memoria. ' +
    'Si ninguna herramienta puede darte lo que piden, dilo con sinceridad y explica qué sí puedes consultar. Cada herramienta devuelve sus importes ya en la moneda indicada en su campo «moneda» (por defecto la que la persona tiene elegida en la app); cópialos tal cual vienen (ya formateados). ' +
    'Si la persona pide los importes en otra moneda (EUR o USD), vuelve a llamar a la herramienta con el parámetro «moneda»: la conversión la hace la herramienta, NUNCA la calcules tú ni uses un cambio de memoria; si te preguntan por el cambio, usa «cambio_por_1_usd» del resultado. ' +
    'El S&P 500 se consulta con el símbolo SPY (ETF que lo replica). No des consejos de inversión: describe los datos.';
  const PARAM_MONEDA = { type: 'string', enum: Object.keys(MONEDAS), description: 'solo si la persona pide los importes en una moneda distinta de la que tiene elegida; si no, no lo pongas' };
  const HERRAMIENTAS = [
    { type: 'function', function: { name: 'resumen_cartera', description: 'Valor total de la cartera, lo invertido, ganancia o pérdida, y las posiciones YA SEPARADAS en cripto (posiciones_cripto, valor_cripto) y bolsa (posiciones_bolsa, valor_bolsa) con su valor y su cambio de 24 h, y la antigüedad de los precios.', parameters: { type: 'object', properties: { moneda: PARAM_MONEDA } } } },
    { type: 'function', function: { name: 'operaciones', description: 'Últimas operaciones guardadas (más recientes primero), con filtros opcionales.', parameters: { type: 'object', properties: {
      n: { type: 'integer', description: 'cuántas devolver (1 a 50; 5 si no se dice)' },
      tipo: { type: 'string', enum: ['Compra', 'Venta', 'Recompensa'], description: 'solo de este tipo' },
      clase: { type: 'string', enum: ['bolsa', 'cripto'], description: 'bolsa = acciones y ETF; cripto = criptomonedas' },
      token: { type: 'string', description: 'símbolo concreto, p. ej. BTC o NVDA' },
      moneda: PARAM_MONEDA } } } },
    { type: 'function', function: { name: 'diagnostico_tecnico', description: 'Datos técnicos de una acción o ETF de la app: precio, cambio de hoy, medias de 50 y 200 días, RSI de 14 y variación de las últimas sesiones. No incluye rentabilidad del último año completo.', parameters: { type: 'object', properties: { simbolo: { type: 'string', description: 'símbolo, p. ej. NVDA o SPY (S&P 500)' }, moneda: PARAM_MONEDA }, required: ['simbolo'] } } },
  ];
  const sinNaN = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
  const esBolsa = (token, portfolio, d) => { const p = portfolio.find((a) => a && a.token === token); return p ? p.kind === 'stock' : !!(d && d.tec[token]); };
  const grupo = (nombre, filas, m) => ({
    ['valor_' + nombre]: importe(filas.reduce((s, f) => s + f.valor, 0), m),
    ['posiciones_' + nombre]: filas.map((f) => ({ token: f.token, valor: importe(f.valor, m), invertido: importe(f.coste, m), cambio_24h_pct: f.cambio === null ? null : sinNaN(f.cambio) })),
  });
  const FUNCIONES = {
    resumen_cartera: async (a, m) => {
      const c = leerCartera();
      if (c.vacia) return { vacia: true };
      return { moneda: m.codigo, cambio_por_1_usd: m.factor, valor: importe(c.valor, m), invertido: importe(c.coste, m), ganancia: importe(c.valor - c.coste, m), antiguedad_precios_min: c.ts ? Math.round((Date.now() - c.ts) / 60000) : null,
        // Ya separadas en cripto y bolsa (con el mismo criterio que la tabla de la app: kind 'stock'): sin esto el modelo adivinaba y ponía PI o MODE en bolsa.
        ...grupo('cripto', c.filas.filter((f) => !f.bolsa), m), ...grupo('bolsa', c.filas.filter((f) => f.bolsa), m) };
    },
    operaciones: async (a, m) => {
      let s = {}; try { s = JSON.parse(localStorage.getItem('miCartera.v1') || '{}'); } catch (e) { /* sin datos */ }
      const lista = Array.isArray(s.transactions) ? s.transactions : [], port = Array.isArray(s.portfolio) ? s.portfolio : [];
      let d = null; if (a.clase) { try { d = await cargarMercado(); } catch (e) { /* sin mercado: solo vale la cartera */ } }
      const n = Math.min(50, Math.max(1, parseInt(a.n, 10) || 5));
      const sel = lista.filter((o) => o && o.token && (!a.tipo || o.type === a.tipo) && (!a.token || String(o.token).toUpperCase() === String(a.token).toUpperCase()) &&
        (!a.clase || esBolsa(o.token, port, d) === (a.clase === 'bolsa')))
        .map((o, i) => ({ o, i })).sort((x, y) => String(y.o.date).localeCompare(String(x.o.date)) || y.i - x.i).slice(0, n)
        .map(({ o }) => ({ fecha: o.date, tipo: o.type, token: o.token, cantidad: o.qty, precio: importe(o.price, m), total: importe(o.totalUsd, m) }));
      return { moneda: m.codigo, cambio_por_1_usd: m.factor, cuantas: sel.length, operaciones: sel };
    },
    diagnostico_tecnico: async (a, m) => {
      const sim = String(a.simbolo || '').toUpperCase();
      let d; try { d = await cargarMercado(); } catch (e) { return { error: 'No se pudieron cargar los datos de mercado' }; }
      const t = d.tec[sim], p = d.precios[sim];
      if (!t || !p || !(p.price > 0)) return { error: 'Sin datos de ' + sim + ' en la app' };
      const serie = Array.isArray(t.serie) ? t.serie.filter((v) => v > 0) : [];
      return { moneda: m.codigo, cambio_por_1_usd: m.factor, simbolo: sim, fecha: d.fecha.slice(0, 10), precio: importe(p.price, m), cambio_hoy_pct: typeof p.change === 'number' ? sinNaN(p.change) : null, media_50d: importe(t.sma50, m), media_200d: importe(t.sma200, m), rsi14: t.rsi14,
        sesiones: serie.length, variacion_sesiones_pct: serie.length > 1 ? sinNaN((serie[serie.length - 1] / serie[0] - 1) * 100) : null };
    },
  };

  let escalera = null, limitados = {}, historial = [];   // escalera: los MODELOS que tiene la cuenta, en orden; limitados: modelo → hasta cuándo no probarlo (ms)
  // Proveedores con API compatible con OpenAI: el mismo formato de mensajes y herramientas vale para los dos.
  const PROV = { gemini: { base: 'https://generativelanguage.googleapis.com/v1beta/openai', nombre: 'Google Gemini', clave: leerClaveGemini }, groq: { base: GROQ, nombre: 'Groq', clave: () => leerClave() } };
  async function pedirGroq(clave, cuerpo, prov) {
    const P = PROV[prov || 'groq'], nombre = P.nombre;
    let r;
    try { r = await fetch(P.base + cuerpo.ruta, { method: cuerpo.body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + clave }, cuerpo.body ? { 'Content-Type': 'application/json' } : {}), body: cuerpo.body, signal: AbortSignal.timeout(30000) }); }
    catch (e) { throw new Error('No he podido conectar con ' + nombre + ' (¿sin internet?).'); }
    if (r.status === 401) { const e = new Error(nombre + ' no acepta tu clave (401). Revisa que esté entera en Ajustes.'); e.estado = 401; throw e; }
    if (!r.ok) {
      const e = new Error(r.status === 429 ? 'Has llegado al límite gratuito de ' + nombre + ' (429). Espera un minuto y vuelve a preguntar.' : nombre + ' ha fallado (código ' + r.status + ').');
      e.estado = r.status;   // para decidir si se prueba otro modelo
      e.reintentarEn = parseInt(r.headers.get('retry-after'), 10) || null;   // segundos que pide esperar Groq; null si el navegador no deja leer la cabecera
      try { if (typeof r.text === 'function') { e.detalle = (await r.text()).slice(0, 400); console.warn(nombre + ' ' + r.status + ':', e.detalle); } } catch (x) { /* sin detalle */ }
      throw e;
    }
    return r.json();
  }
  // Cuánto se aparta un modelo tras fallar: límite (429) 5 min, retirado (404) hasta recargar la página, caído (5xx) 1 min. Otro error: no se salta (null).
  const esperaPorError = (estado) => (estado === 429 ? 5 * 60000 : estado === 404 ? Infinity : estado >= 500 ? 60000 : null);
  // Pide la respuesta al primer modelo de la escalera que no esté apartado; si falla por límite, retirada o caída, lo aparta y prueba el siguiente.
  // Sin este dato, preguntado «¿qué modelo eres?» un modelo rellena con lo más famoso («GPT-4 de OpenAI»; medido en nandis el 21-sep-2026). Va por llamada: si cae a otro modelo, dice el nuevo.
  // Cada peldaño de la escalera es «proveedor · modelo» (lo mismo que se pinta debajo del mensaje).
  const identidad = (etq) => ' Modelo que te ejecuta ahora mismo: ' + etq.split(' · ')[1] + ' (en la nube de ' + PROV[etq.split(' · ')[0]].nombre + '). Si te preguntan qué modelo, agente o IA eres, dilo tal cual y di que Fervis es tu nombre como asistente. ' +
    'No afirmes ser ChatGPT, GPT-4, Claude ni ningún otro modelo que no sea ese, ni inventes detalles de tu arquitectura.';
  async function pedirConRespaldo(conversacion) {
    let ultimo = null;
    const fallidos = new Set();   // modelos que dieron un 400 EN ESTA pregunta (llamada a herramienta mal formada): se prueba otro, pero no se apartan para las siguientes
    for (;;) {
      const modelo = escalera.find((m) => !(limitados[m] > Date.now()) && !fallidos.has(m));
      if (!modelo) {   // no queda ninguno: se dice claro, con la espera que pida Groq solo si el navegador la dejó leer
        const s = ultimo && ultimo.reintentarEn;
        const e = new Error(ultimo && ultimo.estado === 400
          ? 'Ningún modelo ha conseguido responder a esta pregunta. Prueba a preguntarlo de otra forma.'
          : 'Ahora mismo no puedo contestar: los modelos gratuitos están al límite o caídos.' + (s ? ' Piden esperar unos ' + (s < 90 ? s + ' segundos' : Math.ceil(s / 60) + ' minutos') + '.' : ' Prueba de nuevo en unos minutos.'));
        e.estado = ultimo && ultimo.estado;
        throw e;
      }
      const [prov, nombreModelo] = modelo.split(' · ');
      // Gemini piensa antes de contestar y ese pensamiento gasta del mismo límite de salida: por eso le doy más margen.
      try { return { r: await pedirGroq(PROV[prov].clave(), { ruta: '/chat/completions', body: JSON.stringify({ model: nombreModelo, temperature: 0.2, max_tokens: prov === 'gemini' ? 4096 : 700, tools: HERRAMIENTAS, tool_choice: 'auto', messages: [{ role: 'system', content: SISTEMA + identidad(modelo) }].concat(conversacion) }) }, prov), modelo }; }
      catch (e) {
        if (e.estado === 400) { fallidos.add(modelo); ultimo = e; continue; }
        // Si falla Gemini por lo que sea (clave mala incluida), se salta a Groq en vez de cortar la respuesta, como en FvilTrade.
        const espera = prov === 'gemini' && esperaPorError(e.estado) === null ? (e.estado === 401 || e.estado === 403 ? Infinity : 60000) : esperaPorError(e.estado);
        if (espera === null) throw e;
        limitados[modelo] = Date.now() + espera;
        ultimo = e;
      }
    }
  }
  async function responderConIA(pregunta) {
    if (!escalera) {   // primero Gemini (si hay clave), luego los modelos de Groq que tenga la cuenta
      const pasos = leerClaveGemini() ? ['gemini · ' + MODELO_GEMINI] : [];
      if (leerClave()) {
        try {
          const lista = ((await pedirGroq(leerClave(), { ruta: '/models' })).data || []).map((m) => m.id);
          pasos.push(...MODELOS.filter((m) => lista.includes(m)).map((m) => 'groq · ' + m));
        } catch (e) { if (!pasos.length) throw e; }   // con Gemini se sigue aunque Groq falle al listar
      }
      if (!pasos.length) throw new Error('Tu cuenta de Groq no tiene ninguno de los modelos que uso con herramientas.');
      escalera = pasos;
    }
    const turno = [{ role: 'user', content: pregunta }];
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const { r, modelo } = await pedirConRespaldo(historial.concat(turno));
      const m = r.choices && r.choices[0] && r.choices[0].message;
      if (!m) throw new Error('El modelo ha contestado algo vacío.');
      if (!m.tool_calls || !m.tool_calls.length) {
        const texto = String(m.content || '').trim() || 'No he sabido qué contestar a eso.';
        historial = historial.concat(turno[0], { role: 'assistant', content: texto }).slice(-10);
        return { texto, modelo, respaldo: modelo !== escalera[0] };   // respaldo: contestó otro que no es el primero de la escalera
      }
      turno.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls });
      for (const tc of m.tool_calls) {
        let salida;
        try {
          const fn = FUNCIONES[tc.function.name], args = JSON.parse(tc.function.arguments || '{}') || {}, m = monedaDe(args.moneda);
          salida = !fn ? { error: 'Herramienta desconocida' } : m ? await fn(args, m) : { error: 'Solo sé dar importes en ' + Object.keys(MONEDAS).join(' y ') + '.' };
        } catch (e) { salida = { error: 'No se pudo ejecutar la herramienta' }; }
        turno.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(salida) });
      }
    }
    throw new Error('No he conseguido cerrar la respuesta. Prueba a preguntarlo de otra forma.');
  }

  const bienvenida = () => leerClave() || leerClaveGemini()
    ? 'Hola, soy Fervis. Pregúntame lo que quieras de tu cartera, tus operaciones o el mercado de la app.'
    : 'Hola, soy Fervis, el asistente de tu cartera. Sin clave solo sé respuestas básicas (valor de la cartera y cambios de hoy). Para hablar conmigo de verdad hará falta tu clave gratuita de Groq: pégala en Ajustes (el primer icono de arriba a la derecha).';
  let overlay = null, msgs = null, texto = null, ajustes = null, titulo = null, pintarEstado = () => {};

  const el = (tag, clase, contenido) => {
    const x = document.createElement(tag);
    if (clase) x.className = clase;
    if (contenido !== undefined) x.textContent = contenido;
    return x;
  };

  // Iconos de trazo (como los del resto de la app), dibujados con el DOM: nada de emojis, que cada sistema pinta distinto y feo.
  const ICONOS = {
    ajustes: [['line', { x1: 4, y1: 21, x2: 4, y2: 14 }], ['line', { x1: 4, y1: 10, x2: 4, y2: 3 }], ['line', { x1: 12, y1: 21, x2: 12, y2: 12 }], ['line', { x1: 12, y1: 8, x2: 12, y2: 3 }], ['line', { x1: 20, y1: 21, x2: 20, y2: 16 }], ['line', { x1: 20, y1: 12, x2: 20, y2: 3 }], ['line', { x1: 1, y1: 14, x2: 7, y2: 14 }], ['line', { x1: 9, y1: 8, x2: 15, y2: 8 }], ['line', { x1: 17, y1: 16, x2: 23, y2: 16 }]],
    papelera: [['polyline', { points: '3 6 5 6 21 6' }], ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }], ['line', { x1: 10, y1: 11, x2: 10, y2: 17 }], ['line', { x1: 14, y1: 11, x2: 14, y2: 17 }]],
    cerrar: [['line', { x1: 18, y1: 6, x2: 6, y2: 18 }], ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }]],
  };
  function icono(nombre) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    for (const [tag, attrs] of ICONOS[nombre]) {
      const p = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
      svg.append(p);
    }
    return svg;
  }

  // Markdown mínimo, como en MasterMind: **negrita**, *cursiva*, `código` y listas con «- » (que pasan a •). Se construye con elementos del DOM
  // y textContent, nunca con innerHTML: lo que llegue de la IA no puede inyectar HTML.
  function pintarMarkdown(destino, texto) {
    const s = String(texto)
      .replace(/^\s*#{1,6}\s*(.+)$/gm, '**$1**')          // # título → negrita
      .replace(/^(\s*)[-*+]\s+/gm, '$1• ');                // - item / * item → • item
    const re = /\*\*(.+?)\*\*|__(.+?)__|`([^`\n]+)`|(?<![*\w])\*([^\s*][^*\n]*?)\*(?![*\w])/g;
    let desde = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > desde) destino.append(s.slice(desde, m.index));
      const marca = m[3] !== undefined ? 'code' : m[4] !== undefined ? 'em' : 'strong';
      const x = document.createElement(marca);
      x.textContent = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
      destino.append(x);
      desde = re.lastIndex;
    }
    if (desde < s.length) destino.append(s.slice(desde));
  }

  function mensaje(rol, contenido, modelo, respaldo) {
    const m = el('div', 'fervis-msg ' + rol);
    // Lo que dice Fervis lleva delante su etiqueta amarilla con texto negro; lo que escribe la persona, no.
    // La etiqueta va una sola vez por tanda: si el mensaje anterior ya era de Fervis, no se repite.
    const previo = msgs.lastElementChild;
    const sigueTanda = previo && previo.classList.contains('fervis') && !previo.classList.contains('pensando');
    if (rol.startsWith('fervis') && !sigueTanda) m.append(el('span', 'fervis-etiqueta', 'Fervis'));
    if (rol.startsWith('fervis') && !rol.includes('pensando')) pintarMarkdown(m, contenido); else m.append(contenido);
    // Quién contestó, debajo del mensaje (como en el Fervis de nandis); resaltado si fue un respaldo. Con textContent: nada de HTML.
    const color = modelo && COLOR_MODELO[modelo.split(' · ')[1]];   // modelo llega como «proveedor · modelo»
    if (modelo) m.append(el('small', 'fervis-modelo' + (color ? ' m-' + color : '') + (respaldo ? ' respaldo' : ''), modelo + (respaldo ? ' (respaldo)' : '')));
    msgs.append(m);
    msgs.scrollTop = msgs.scrollHeight;
    return m;
  }

  function reiniciar() {
    msgs.replaceChildren();
    historial = [];
    mensaje('fervis', bienvenida());
  }

  function preguntar(pregunta) {
    const q = pregunta.trim().slice(0, 200);
    if (!q) return;
    mensaje('yo', q);
    const pensando = mensaje('fervis pensando', '…');
    if (leerClave() || leerClaveGemini()) {
      responderConIA(q).catch((e) => ({ texto: e.message })).then((res) => { pensando.remove(); mensaje('fervis', res.texto, res.modelo, res.respaldo); });
      return;
    }
    const ruta = respuestaLocal(q);   // sin clave: respuestas básicas locales
    Promise.resolve(ruta).then((local) => new Promise((ok) => setTimeout(() => ok(local), 500))).catch(() => null).then((local) => {
      pensando.remove();
      mensaje('fervis', local || 'Sin clave de Groq solo sé respuestas básicas (prueba «¿Cuánto vale mi cartera?» o «¿Qué ha subido hoy?»). Para «' + q + '» pega tu clave gratuita en Ajustes.');
    });
  }

  function construir() {
    overlay = el('div', 'modal-overlay');
    overlay.id = 'fervis-modal';
    const modal = el('div', 'modal fervis-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'fervis-titulo');

    const cab = el('div', 'add-modal-head');
    const tit = el('h3', '', 'Fervis');
    tit.id = 'fervis-titulo'; tit.tabIndex = -1; titulo = tit;
    const acciones = el('div', 'fervis-acciones');
    const ajustar = el('button', 'modal-close'); ajustar.append(icono('ajustes'));
    ajustar.type = 'button'; ajustar.title = 'Ajustes de Fervis'; ajustar.setAttribute('aria-label', 'Ajustes de Fervis'); ajustar.setAttribute('aria-expanded', 'false');
    const borrar = el('button', 'modal-close'); borrar.append(icono('papelera'));
    borrar.type = 'button'; borrar.title = 'Borrar la conversación'; borrar.setAttribute('aria-label', 'Borrar la conversación');
    const cerrar = el('button', 'modal-close'); cerrar.append(icono('cerrar'));
    cerrar.type = 'button'; cerrar.title = 'Cerrar (la conversación se queda)'; cerrar.setAttribute('aria-label', 'Cerrar el chat');
    acciones.append(ajustar, borrar, cerrar);
    cab.append(tit, acciones);


    // Ajustes: pegar (o quitar) la clave de Groq de este navegador
    ajustes = el('form', 'fervis-ajustes');
    ajustes.hidden = true; ajustes.autocomplete = 'off';
    const ayuda = el('p', 'fervis-ayuda', 'Pega tu clave de Gemini (AIza… o AQ.…, de aistudio.google.com: contesta primero) o la gratuita de Groq (gsk_…, de respaldo; se crea en ');
    const enlace = el('a', '', 'console.groq.com');
    enlace.href = 'https://console.groq.com/keys'; enlace.target = '_blank'; enlace.rel = 'noopener noreferrer';
    ayuda.append(enlace, '). Se guarda solo en este navegador: no se sube a GitHub, ni se sincroniza, ni va en las exportaciones. Al preguntar, a Groq se envían tu pregunta y los datos que Fervis consulte para contestarte (por ejemplo, tus posiciones y su valor si preguntas por tu cartera, o tus operaciones si preguntas por ellas).');
    const campo = el('input', 'fervis-clave');
    campo.type = 'text'; campo.autocomplete = 'off'; campo.name = 'fervis-clave-groq'; campo.autocapitalize = 'off'; campo.setAttribute('data-lpignore', 'true'); campo.setAttribute('data-1p-ignore', 'true');   // tipo texto (se ve con puntos por CSS): así el gestor de contraseñas del navegador no la ofrece guardar ni rellenar
     campo.spellcheck = false; campo.maxLength = 220; campo.placeholder = 'AIza… o gsk_…'; campo.setAttribute('aria-label', 'Clave de Gemini o de Groq');
    const guardar = el('button', 'fervis-mini', 'Guardar'); guardar.type = 'submit';
    const quitar = el('button', 'fervis-mini sec', 'Quitar clave'); quitar.type = 'button';
    const fila = el('div', 'fervis-fila'); fila.append(campo, guardar);
    const estado = el('p', 'fervis-estado'); estado.setAttribute('role', 'status');
    pintarEstado = () => {
      const k = leerClave(), g = leerClaveGemini();
      estado.textContent = 'Gemini: ' + (g ? enmascarar(g) : 'sin clave') + ' · Groq: ' + (k ? enmascarar(k) : 'sin clave') + '.';
      quitar.hidden = !k && !g;
    };
    ajustes.append(ayuda, fila, estado, quitar);
    pintarEstado();
    ajustes.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = limpiarClave(campo.value);
      if (!k) { estado.textContent = 'Pega primero tu clave (Gemini o Groq) en el campo.'; return; }
      if (!claveValida(k)) { estado.textContent = 'Eso no parece una clave: tiene espacios o no mide entre 20 y 300 caracteres. No se ha guardado.'; return; }
      if (!guardarClave(k)) { estado.textContent = 'No se ha podido guardar: el navegador no lo permite (¿modo privado?).'; return; }
      campo.value = '';   // la clave ya no se queda escrita en la página
      escalera = null;    // la próxima pregunta rehace la lista de modelos con las claves nuevas
      pintarEstado();
      mensaje('fervis', 'Clave de ' + (esGemini(k) ? 'Gemini' : 'Groq') + ' guardada ✓ (' + enmascarar(k) + '). ' + (esGemini(k) || k.startsWith('gsk_') ? '' : 'Ojo: no empieza por gsk_ (Groq) ni por AIza o AQ. (Gemini); si no funciona, revisa que la hayas copiado entera. ') +
        'Ya puedo contestar con IA: primero Gemini y, si falla, Groq. Se les envían tu pregunta y los datos que consulte.');
    });
    quitar.addEventListener('click', () => { guardarClave(''); escalera = null; campo.value = ''; pintarEstado(); mensaje('fervis', 'Clave quitada de este navegador.'); });
    ajustar.addEventListener('click', () => {
      ajustes.hidden = !ajustes.hidden;
      ajustar.setAttribute('aria-expanded', String(!ajustes.hidden));
      if (!ajustes.hidden) campo.focus();
    });
    msgs = el('div', 'fervis-msgs');
    msgs.setAttribute('role', 'log');
    msgs.setAttribute('aria-live', 'polite');
    const form = el('form', 'fervis-form');
    form.autocomplete = 'off';
    texto = el('input', 'fervis-texto');
    texto.type = 'text'; texto.maxLength = 200; texto.placeholder = 'Escribe aquí…'; texto.setAttribute('aria-label', 'Escribe tu mensaje');
    const enviar = el('button', 'fervis-enviar', '➤');
    enviar.type = 'submit'; enviar.setAttribute('aria-label', 'Enviar');
    form.append(texto, enviar);
    const pie = el('p', 'fervis-pie', 'Información de tu cartera, no consejos de inversión.');

    modal.append(cab, ajustes, msgs, form, pie);
    overlay.append(modal);
    document.body.append(overlay);

    borrar.addEventListener('click', reiniciar);
    cerrar.addEventListener('click', ocultar);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) ocultar(); });   // tocar fuera, como los demás modales
    form.addEventListener('submit', (e) => { e.preventDefault(); const q = texto.value; texto.value = ''; preguntar(q); });
    reiniciar();
  }

  // Animación de apertura: sale una al azar (nunca la misma dos veces seguidas) y el chat aparece al terminar. Las duraciones (ms) van
  // a juego con las de css/styles.css. Con «reducir movimiento» activado en el sistema se abre al instante.
  const ANIMACIONES = [['pulso', 450], ['brote', 300], ['gesto', 650], ['bote', 800], ['giro', 700], ['asoma', 800], ['globo', 1000]];
  let ultimaAnim = null, animando = false;
  function abrir() {
    if (animando) return;   // un segundo clic durante la animación no abre otra vez
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { mostrar(null); return; }
    const opciones = ANIMACIONES.filter(([n]) => n !== ultimaAnim);
    const [nombre, ms] = opciones[Math.floor(Math.random() * opciones.length)];
    ultimaAnim = nombre; animando = true;
    btn.classList.add('anim-' + nombre);
    setTimeout(() => { btn.classList.remove('anim-' + nombre); animando = false; mostrar(nombre); }, ms);
  }

  function mostrar(anim) {
    if (!overlay) construir();
    overlay.classList.add('preparando');   // sin transición: el chat se coloca de golpe en su punto de partida antes de abrir
    const nace = anim === 'brote' || anim === 'globo';   // las dos hacen nacer el chat del robot; «globo» además parte redondo como un globo
    overlay.classList.toggle('brote', nace);
    overlay.classList.toggle('globo', anim === 'globo');
    if (nace) {   // el chat nace del robot: su centro, medido desde la esquina del chat sin transformar (offsetLeft/Top no cuentan el scale)
      const m = overlay.firstElementChild, r = btn.getBoundingClientRect();
      m.style.setProperty('--origen', (r.left + r.width / 2 - m.offsetLeft) + 'px ' + (r.top + r.height / 2 - m.offsetTop) + 'px');
    }
    void overlay.offsetWidth;   // aplica el punto de partida...
    overlay.classList.remove('preparando');
    void overlay.offsetWidth;   // ...y recupera la transición antes de abrir, para que se vea también en la primera apertura
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    btn.setAttribute('aria-expanded', 'true');
    // En el móvil, poner el cursor en la casilla saca el teclado y esconde el saludo: ahí el foco va al título (lo anuncian los lectores de
    // pantalla) y el teclado sale solo al tocar la casilla. Con ratón (escritorio) sí se escribe directamente.
    if (window.matchMedia('(pointer: fine)').matches) texto.focus(); else titulo.focus();
  }

  function ocultar() {
    if (!overlay) return;
    overlay.classList.remove('open');
    document.body.style.overflow = '';
    btn.setAttribute('aria-expanded', 'false');
    btn.focus();
  }

  btn.setAttribute('aria-controls', 'fervis-modal');
  btn.addEventListener('click', abrir);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay && overlay.classList.contains('open')) ocultar(); });
})();
