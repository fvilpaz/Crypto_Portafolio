// ═══════════════════════════════════════════════════════════════
// MI CARTERA CRYPTO — Datos + API + Lógica
// ═══════════════════════════════════════════════════════════════

const App = (() => {
  // Cambio €/$: cuántos euros vale 1 dólar. Se pide en vivo al arrancar (misma
  // fuente que CryptoTrace) y se guarda el último bueno en este navegador.
  // 0.85 era el cambio fijo hasta sep-2026: queda como arranque si nunca se ha
  // podido pedir, y para reconstruir los euros de los movimientos de entonces.
  const LEGACY_EUR_USD = 0.85;
  const RATE_KEY = 'miCartera.rate.v1';
  const RATE_URL = 'https://open.er-api.com/v6/latest/USD';
  let EUR_USD = parseFloat(localStorage.getItem(RATE_KEY)) || LEGACY_EUR_USD;
  const COINGECKO_IMG = 'https://coin-images.coingecko.com/coins/images';

  // Catálogo de las monedas que farmeo. Sirve para el selector de "Añadir" y
  // para crear la tenencia la primera vez que compro una nueva (p.ej. USDC).
  const COINS = {
    BTC:  { name: 'Bitcoin',  coingeckoId: 'bitcoin',  icon: `${COINGECKO_IMG}/1/small/bitcoin.png`,      color: '#f7931a', cssClass: 'btc' },
    ETH:  { name: 'Ethereum', coingeckoId: 'ethereum', icon: `${COINGECKO_IMG}/279/small/ethereum.png`,   color: '#627eea', cssClass: 'eth' },
    ATOM: { name: 'Cosmos',   coingeckoId: 'cosmos',   icon: `${COINGECKO_IMG}/1481/small/cosmos_hub.png`, color: '#8c94a8', cssClass: 'atom' },
    TIA:  { name: 'Celestia', coingeckoId: 'celestia', icon: `${COINGECKO_IMG}/31967/small/tia.jpg`,       color: '#cd9eff', cssClass: 'tia' },
    USDC: { name: 'USD Coin', coingeckoId: 'usd-coin', icon: `${COINGECKO_IMG}/6319/small/usdc.png`,       color: '#2775ca', cssClass: 'usdc' },
    PI:    { name: 'Pi Network', coingeckoId: 'pi-network', icon: `${COINGECKO_IMG}/54342/small/pi_network.jpg`, color: '#0ecb81', cssClass: 'pi' },
    ATONE: { name: 'AtomOne', coingeckoId: 'atomone', icon: `${COINGECKO_IMG}/33230/small/atomone_200x200.jpg`, color: '#1e90ff', cssClass: 'atone' },
    MODE:  { name: 'Mode', coingeckoId: 'mode', icon: `${COINGECKO_IMG}/34979/small/MODE.jpg`, color: '#f0b90b', cssClass: 'mode' },
    SOL:   { name: 'Solana', coingeckoId: 'solana', icon: `${COINGECKO_IMG}/4128/small/solana.png`, color: '#9945ff', cssClass: 'sol' },
  };

  // Tokens que cuentan como satélites: los de tu reparto interno de Satélites (settings.satSplit, el del lápiz de la tarjeta). Para que una moneda
  // nueva salga en la tarjeta y en las recomendaciones, añádela ahí.
  function getSatTokens() {
    const ks = Object.keys(settings.satSplit || {}), base = ['ATOM', 'TIA', 'SOL'];   // las de siempre, en su orden de siempre; las nuevas detrás
    return [...base.filter(t => ks.includes(t)), ...ks.filter(t => !base.includes(t))];
  }
  // Igual para el Núcleo: las monedas de su reparto interno (settings.coreSplit); BTC y ETH primero y en ese orden, las demás detrás.
  function getCoreTokens() {
    const ks = Object.keys(settings.coreSplit || {}), base = ['BTC', 'ETH'];
    return [...base.filter(t => ks.includes(t)), ...ks.filter(t => !base.includes(t))];
  }
  const REPARTO_OPEN = new Set();   // grupos (crypto/bolsa) que tienes abiertos: renderReparto repinta todo

  // La cartera es UN SOLO monedero. Cada moneda lleva un tag:
//   'portfolio' → cartera normal
//   'staking'   → desviada al chart de staking
//   'airdrop'   → desviada al chart de airdrops
// Los filtros derivados reemplazan a los antiguos arrays fijos.

  // Refugio: igual que Núcleo y Satélites, un reparto interno (settings.refugioSplit, el del lápiz de su tarjeta); sin configurar = USDC.
  // (refugioTokens era la versión anterior: una lista sin porcentajes; se lee como partes iguales.)
  const getRefugioSplit = () => {
    const ok = (o) => Object.fromEntries(Object.entries(o).filter(([t]) => COINS[t] && COINS[t].kind !== 'stock'));
    if (settings.refugioSplit && typeof settings.refugioSplit === 'object') return ok(settings.refugioSplit);
    if (Array.isArray(settings.refugioTokens)) { const l = settings.refugioTokens.filter(t => COINS[t] && COINS[t].kind !== 'stock'); return Object.fromEntries(l.map(t => [t, 1 / l.length])); }
    return { USDC: 1 };
  };
  const getRefugioTokens = () => Object.keys(getRefugioSplit());
  // A qué cubo pertenece una moneda (cripto): 'core' | 'sat' | 'refugio' | null. Se cambia desde su ficha (setBucket).
  const bucketDe = (tok) => settings.coreSplit?.[tok] != null ? 'core' : settings.satSplit?.[tok] != null ? 'sat' : getRefugioTokens().includes(tok) ? 'refugio' : null;
  function setBucket(tok, dest) {
    const sinTok = (obj) => { const o = Object.assign({}, obj); delete o[tok]; const ks = Object.keys(o), s = ks.reduce((x, k) => x + o[k], 0); if (s > 0) ks.forEach(k => { o[k] = o[k] / s; }); return o; };   // quita y reparte el resto a 100 %
    settings.coreSplit = sinTok(settings.coreSplit); settings.satSplit = sinTok(settings.satSplit); settings.refugioSplit = sinTok(getRefugioSplit());
    if (dest === 'core' || dest === 'sat' || dest === 'refugio') {
      const key = dest === 'core' ? 'coreSplit' : dest === 'sat' ? 'satSplit' : 'refugioSplit', k = Object.keys(settings[key]).length, o = {};
      Object.keys(settings[key]).forEach(t => { o[t] = settings[key][t] * k / (k + 1); });   // la nueva entra a partes iguales y las demás ceden
      o[tok] = 1 / (k + 1); settings[key] = o;
    }
  }
  const getStakingAssets = () => portfolio.filter(a => a.tag === 'staking');
  const getAirdropAssets = () => portfolio.filter(a => a.tag === 'airdrop');

  const cosmosTopPct = () => (settings.satTarget ?? DEFAULT_SAT_TARGET) / 100;
  const DEFAULT_DCA_TARGET = 200;   // objetivo DCA inicial en €, hasta que lo edites
  const DEFAULT_DEFENSE_TARGET = 20;   // objetivo de refugio (USDC) en % de la cartera
  const DEFAULT_CORE_TARGET = 60;      // objetivo de núcleo (BTC+ETH) en % de la cartera
  const DEFAULT_SAT_TARGET = 20;       // objetivo de satélites en % de la cartera

  // Plantillas de reparto del dinero nuevo: % que va a Refugio / Núcleo / Satélites.
  const STRATEGIES = {
    // bolsaNucleo: % del dinero de bolsa que va al núcleo (el ETF); el resto, a las demás acciones.
    conservadora: { refugio: 50, core: 35, satelites: 15, bolsaNucleo: 50 },
    moderada:     { refugio: 30, core: 50, satelites: 20, bolsaNucleo: 25 },
    agresiva:     { refugio: 15, core: 60, satelites: 25, bolsaNucleo: 10 },
    // Sin porcentajes fijos: reparte hacia los objetivos de cubo (ver computeReparto).
    objetivos:    { byTargets: true },
  };
  const DEFAULT_STRATEGY = 'moderada';
  // coreSplit y satSplit ahora viven en settings (editables y persistidos)

  // ── PERSISTENCIA (localStorage) ──
  // La cartera, los movimientos y los airdrops viven SOLO en el navegador.
  // Primera vez: todo a 0. Nada de datos hardcodeados en el código.
  const STORE_KEY = 'miCartera.v1';

  // Snapshot de precios en vivo (último tick bueno). Sobrevive al rate limit
  // de CoinGecko: si todas las fuentes fallan, se usan estos precios hasta 20 min.
  const PRICE_CACHE_KEY = 'miCartera.prices.v1';
  const CACHE_MAX_MIN = 20;   // ventana en la que el snapshot se considera utilizable

  const clone = (x) => JSON.parse(JSON.stringify(x));

  function saveStore(data) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('No se pudo guardar en localStorage:', e);
    }
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.portfolio) && Array.isArray(data.transactions)) {
          if (data.updatedAt == null) data.updatedAt = Date.now();
          return data;
        }
      }
    } catch (e) {
      console.warn('localStorage ilegible, parto de cero:', e);
    }
    // Primera vez (o datos corruptos): parte de cero.
    const empty = { portfolio: [], transactions: [], updatedAt: 0 };
    saveStore(empty);
    return empty;
  }

  // ── SNAPSHOT DE PRECIOS (fallback al rate limit) ──
  // Guarda solo los precios que vinieron de una API (nunca avgPrice de compra).
  function loadCachedPrices() {
    try {
      const raw = localStorage.getItem(PRICE_CACHE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.prices && typeof d.prices === 'object') {
          return { ts: d.ts || 0, prices: d.prices };
        }
      }
    } catch (e) {
      console.warn('Snapshot de precios ilegible:', e);
    }
    return { ts: 0, prices: {} };
  }

  function saveCachedPrices() {
    // Guarda cada token con su propio timestamp de adquisición (prices[t].ts):
    // si un tick falla pero los datos vivos aún son recientes, la edad del
    // snapshot refleja el cambio real y no "renueva" un precio viejo.
    const snap = {};
    let newest = 0;
    liveTokens.forEach(t => {
      const p = prices[t];
      if (p && p.price > 0) {
        snap[t] = { price: p.price, change24h: p.change24h || 0, ts: p.ts || 0 };
        newest = Math.max(newest, p.ts || 0);
      }
    });
    if (Object.keys(snap).length === 0) return;
    try {
      const ts = newest || Date.now();
      localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify({ ts, prices: snap }));
      cachedPrices = { ts, prices: snap };
    } catch (e) {
      console.warn('No se pudo guardar el snapshot de precios:', e);
    }
  }

  const _store = loadStore();
  let portfolio = _store.portfolio;
  let transactions = _store.transactions;
  const _hayDatos = _store.portfolio.length > 0 || _store.transactions.length > 0;
  let settings = Object.assign({ dcaTarget: DEFAULT_DCA_TARGET, defenseTarget: DEFAULT_DEFENSE_TARGET, coreTarget: DEFAULT_CORE_TARGET, satTarget: DEFAULT_SAT_TARGET, strategy: DEFAULT_STRATEGY, coreSplit: _hayDatos ? { BTC: 0.6, ETH: 0.4 } : {}, satSplit: _hayDatos ? { SOL: 0.5, ATOM: 0.3, TIA: 0.2 } : {} }, _store.settings || {});   // quien instala la app empieza sin satélites (los elige con el lápiz); quien ya tiene datos y nunca guardó ajustes conserva el reparto de siempre   // dcaTarget en €, defenseTarget en %, strategy = plantilla de reparto

  // Nombre de una moneda o acción venida de fuera (CoinGecko, buscador, JSON importado), listo para ir dentro del HTML: se quitan < > " ' y el & se escribe
  // como &amp; (sin esto "Vanguard S&P 500" quedaba como "Vanguard SP 500"). Se puede aplicar dos veces sin duplicar el &amp;.
  const limpiaNombre = (s) => String(s).replace(/[<>"']/g, '').replace(/&(?!(amp|lt|gt|quot);)/g, '&amp;');

  // Monedas añadidas por búsqueda (settings.customCoins): se registran en COINS y el resto del código las trata como una más.
  // Lo que viene de fuera (CoinGecko, un JSON importado) se limpia, y una moneda de fuera nunca pisa una del catálogo.
  function registerCustomCoins() {
    Object.entries(settings.customCoins || {}).forEach(([tok, m]) => {
      const ya = COINS[tok];
      if (!/^[A-Z0-9]{1,12}$/.test(tok) || !/^[a-z0-9-]+$/.test(m?.coingeckoId || '') || (ya && ya.coingeckoId !== m.coingeckoId)) return;
      COINS[tok] = { name: limpiaNombre(m.name || tok), coingeckoId: m.coingeckoId, icon: /^https:\/\//.test(m.icon) ? m.icon : '', color: '#8c94a8', cssClass: '' };
    });
  }
  registerCustomCoins();

  // Acciones/ETF añadidos por búsqueda (settings.customStocks): se registran en COINS con kind 'stock'. Sin coingeckoId no hay
  // precio en vivo, así que valen a precio de compra. Nunca pisan una moneda del catálogo; el nombre se limpia.
  // Logo de los ETF por gestora (el icono de la web de la gestora): los europeos no tienen logo propio en la otra fuente. Sin gestora conocida, null.
  const GESTORAS = [[/vanguard/i, 'vanguard.com'], [/spdr|state street/i, 'ssga.com'], [/ishares|blackrock/i, 'ishares.com'], [/amundi/i, 'amundi.com'], [/invesco/i, 'invesco.com'],
    [/xtrackers/i, 'etf.dws.com'], [/franklin/i, 'franklintempleton.com'], [/vaneck/i, 'vaneck.com'], [/global x/i, 'globalxetfs.eu']];
  // Si el nombre es solo el símbolo (ETF importados de Revolut: SPYL, VUAA...), se reconoce la gestora por el símbolo de los ETF más habituales.
  const GESTORA_DE_ETF = { SPYL: 'ssga.com', SPY: 'ssga.com', VUAA: 'vanguard.com', VUSA: 'vanguard.com', VWCE: 'vanguard.com', VWRL: 'vanguard.com', VOO: 'vanguard.com', VTI: 'vanguard.com',
    VT: 'vanguard.com', VXUS: 'vanguard.com', VUG: 'vanguard.com', VYM: 'vanguard.com', CSPX: 'ishares.com', SXR8: 'ishares.com', IUSA: 'ishares.com', IWDA: 'ishares.com',
    EUNL: 'ishares.com', SWDA: 'ishares.com', EMIM: 'ishares.com', CNDX: 'ishares.com', XNAS: 'etf.dws.com', IVV: 'ishares.com', EQQQ: 'invesco.com', QQQ: 'invesco.com',IS3N: 'ishares.com', IUSN: 'ishares.com', SPYI: 'ssga.com' };
  // SPDR (SPYL, SPY...) se ve como en Revolut: un círculo verde con las letras SPDR, no el logo de State Street.
  const esSpdr = (nombre, tok) => /spdr|state street/i.test(nombre || '') || tok === 'SPYL' || tok === 'SPY' || tok === 'SPYI';
  const esBbva = (nombre, tok) => /bbva/i.test(nombre || '') || tok === '0P00000V7Q';   // fondo BBVA Megatendencia Tecnología A (símbolo de Yahoo)
  const esFondo = (tok) => /^0P[0-9A-Z]{8}$/.test(tok);   // los fondos no tienen ticker: usan el símbolo de Yahoo (0P…)
  const insignia = (nombre, tok) => (esSpdr(nombre, tok) ? { letras: 'SPDR', cls: 'spdr' } : esBbva(nombre, tok) ? { letras: 'BBVA', cls: 'bbva' }
    : esFondo(tok) ? { letras: String(nombre || '').replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, ' ').trim().split(' ')[0].slice(0, 4).toUpperCase() || 'FI', cls: 'fondo' } : null);
  const LOGO_GESTORA = { 'ishares.com': 'icons/etf/ishares.svg', 'vanguard.com': 'icons/etf/vanguard.svg', 'etf.dws.com': 'icons/etf/xtrackers.svg',
    'invesco.com': 'icons/etf/invesco.svg', 'amundi.com': 'icons/etf/amundi.svg', 'vaneck.com': 'icons/etf/vaneck.svg' };
  // ETF de la misma gestora que se distinguen por color: IWDA (World) verde, IUSN (Small Cap) amarillo; el resto de iShares, el azul de siempre.
  const LOGO_POR_ETF = { IWDA: 'icons/etf/ishares-verde.svg', IUSN: 'icons/etf/ishares-amarillo.svg' };
  const logoGestora = (nombre, tok) => { if (LOGO_POR_ETF[tok]) return LOGO_POR_ETF[tok]; const g = GESTORAS.find(([re]) => re.test(nombre || '')); const dom = g ? g[1] : GESTORA_DE_ETF[tok]; return dom ? (LOGO_GESTORA[dom] || `https://www.google.com/s2/favicons?domain=${dom}&sz=64`) : null; };
  function registerCustomStocks() {
    Object.entries(settings.customStocks || {}).forEach(([tok, m]) => {
      if (!/^[A-Z0-9.]{1,10}$/.test(tok) || COINS[tok]) return;
      COINS[tok] = { name: limpiaNombre(m?.name || tok), kind: 'stock', color: '#2dd4bf', cssClass: insignia(m?.name, tok)?.cls || 'stk', letras: insignia(m?.name, tok)?.letras || '',
        // logo público; si no carga, iconHtml vuelve a las letras. Los Vanguard (también los UCITS europeos, que la otra fuente no tiene) llevan el logo de la gestora.
        icon: logoGestora(m?.name, tok) || `https://financialmodelingprep.com/image-stock/${tok}.png` };
    });
  }
  registerCustomStocks();
  let storeVersion = _store.updatedAt || 0;
  let showHidden = false;   // mostrar temporalmente las monedas ocultas en la tabla
  let pendingImportFormat = null;   // 'json' | 'csv' elegido antes de abrir el file picker

  // Normaliza activos (al cargar y al importar un JSON): tag por defecto y, para
  // monedas conocidas, refresca coingeckoId/icono/color desde el catálogo COINS.
  // Corrige ids obsoletos guardados antes (p.ej. PI/MODE con id malo → precio 0€).
  // 'ATOMONE' es como mucha gente guardó AtomOne en el export; aquí se alía al
  // símbolo del catálogo ('ATONE') para que recupere coingeckoId y precio en vivo.
  const TOKEN_ALIASES = { ATOMONE: 'ATONE' };
  // Todo lo que viene de fuera (backup JSON, gist de sync, localStorage manipulado) se limpia antes de pintarse con innerHTML: se quitan < > " ' ` de los textos
  // (así ni un nombre, ni un token, ni un icono pueden abrir una etiqueta o salirse de un atributo) y los números se fuerzan a número. No se borra ninguna moneda ni movimiento.
  function saneaEstado(pf, tx) {
    const limpia = (arr, nums) => (Array.isArray(arr) ? arr : []).forEach(o => {
      if (!o || typeof o !== 'object') return;
      Object.keys(o).forEach(k => { if (typeof o[k] === 'string') o[k] = o[k].replace(/[<>"'`]/g, ''); });
      nums.forEach(k => { if (o[k] != null && typeof o[k] !== 'number') o[k] = Number(o[k]) || 0; });
    });
    limpia(pf, ['qty', 'costUsd', 'avgPrice', 'apr']);
    limpia(tx, ['price', 'qty', 'totalUsd', 'totalEur']);
  }
  function normalizePortfolio(list) {
    if (!Array.isArray(list)) return;
    list.forEach(a => {
      if (!a) return;
      if (!a.tag) a.tag = 'portfolio';
      const cat = COINS[a.token] || COINS[TOKEN_ALIASES[a.token]];
      if (cat) {
        a.coingeckoId = cat.coingeckoId;   // fuente de verdad del precio en vivo
        if (!a.icon) a.icon = cat.icon;
        if (!a.color) a.color = cat.color;
        if (!a.cssClass) a.cssClass = cat.cssClass;
        if (!a.name) a.name = cat.name;
        else if (cat.kind === 'stock' && a.name !== cat.name && a.name === cat.name.replace(/&amp;/g, '')) a.name = cat.name;   // repara los guardados con el & perdido ("Vanguard SP 500")
      }
    });
  }
  saneaEstado(portfolio, transactions);
  normalizePortfolio(portfolio);

  // Guarda el estado actual (holdings + movimientos) tras cada edición.
  function persist() {
    storeVersion = Date.now();
    saveStore({ portfolio, transactions, settings, updatedAt: storeVersion });
    syncSchedulePush();   // si el sync está activo, sube al gist (debounced)
  }

  // Cada movimiento necesita un id estable para poder editar/borrar por fila.
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  transactions.forEach(t => { if (t.id == null) t.id = uid(); });

  // Cada movimiento guarda también los euros que se teclearon (totalEur), para
  // que no bailen cuando cambia el €/$. Los anteriores al cambio en vivo no lo
  // traen: se metieron todos a 0.85, así que se reconstruyen exactos con ese cambio.
  function fillTotalEur(list) {
    list.forEach(t => {
      if (t.totalEur == null) t.totalEur = Math.round((t.totalUsd || 0) * LEGACY_EUR_USD * 100) / 100;
    });
  }
  fillTotalEur(transactions);

  async function fetchEurUsd() {
    try {
      const data = await (await fetch(RATE_URL)).json();
      const rate = data?.rates?.EUR;
      if (data?.result !== 'success' || !(rate > 0)) return;
      EUR_USD = rate;
      localStorage.setItem(RATE_KEY, String(rate));
      render();
    } catch (e) {
      console.warn('No se pudo pedir el cambio €/$ (se usa el último guardado):', e);
    }
  }

  // ── ESTADO ──
  let currency = 'USD';
  let prices = {};
  let liveTokens = new Set();   // tokens con precio confirmado por API en esta sesión
  let cachedPrices = loadCachedPrices();
  // Siembra inicial: al abrir, ya se ve el último snapshot guardado mientras
  // llega el primer precio vivo. El render usa price/change24h, ignora 'ts'.
  Object.entries(cachedPrices.prices).forEach(([t, p]) => {
    if (p && p.price > 0) prices[t] = { price: p.price, change24h: p.change24h || 0, ts: p.ts || 0 };
  });
  let sparklineData = {};
  let chartInstance = null;
  let chartBolsaInstance = null;   // rosca de la Bolsa en Distribución
  const grupoVista = { cart: 'crypto', dist: 'crypto', evo: 'crypto', mov: 'crypto' };   // grupo (crypto / bolsa) que muestra cada sección con selector
  let evolutionChart = null;
  let refreshInterval = null;
  let txFilter = '';
  let prevTotal = null;
  let prevPnl = null;
  let isInitialLoad = true;

  // ── FORMATEO ──
  // Cantidades SIEMPRE con 2 decimales como máximo (0 → 0.00), salvo valores
  // sin dígitos (enteros/porcentajes) que explícitamente piden 0 decimales.
  // Cantidad de una posición: las acciones admiten fracciones (1 € de TSLA son 0,0029 unidades) y fmt() las dejaría en 0.00.
  const fmtQty = (n, token, decimals) => COINS[token]?.kind === 'stock' && n > 0 && n < 100
    ? n.toLocaleString('en-US', { maximumFractionDigits: 6 })
    // Monedas: se respetan los decimales que pide cada sitio (BTC 8, resto 4 o 2), con mínimo 2; fmt() los recortaba a 2 y 0,095 BTC salía 0,10.
    : (n === null || n === undefined || isNaN(n)) ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Math.max(2, Math.min(decimals || 2, 8)) });
  const fmt = (n, decimals = 2) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const d = Math.max(0, Math.min(decimals, 2));
    return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };

  const fmtCurrency = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const value = currency === 'EUR' ? n * EUR_USD : n;
    return currency === 'EUR' ? fmt(value) + ' €' : '$' + fmt(value);   // espacio duro: el € no salta de línea
  };

  // Importe de UN movimiento (su total o su precio, en $). En € usa los euros
  // exactos del movimiento (totalEur), no los dólares reconvertidos al cambio de hoy.
  const fmtTxAmount = (tx, usd) => {
    if (currency !== 'EUR' || !(tx.totalUsd > 0) || tx.totalEur == null) return fmtCurrency(usd);
    return fmt(usd * tx.totalEur / tx.totalUsd) + ' €';
  };

  const fmtPct = (n) => {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const sign = n >= 0 ? '+' : '';
    return sign + (n * 100).toFixed(2) + '%';
  };

  // APR guardado como fracción (0.12) → texto '12.00%'. Único sitio del formato.
  const fmtApr = (apr) => `${((apr || 0) * 100).toFixed(2)}%`;

  const pnlClass = (n) => n > 0 ? 'positive' : n < 0 ? 'negative' : 'neutral';

  // Tamaño de los iconos de activo en las baldosas y en las listas (cartera, staking, airdrops, movimientos, reparto, ventana de cada
  // baldosa): el mismo en todas (también en styles.css, .card-coins y .reparto-coin). Más pequeños solo en chips y buscadores; 56 en la ficha
  const ICON_SIZE = 34;
  function iconHtml(token, cssClass, size = 32) {
    const all = portfolio;
    const asset = all.find(a => a.token === token) || COINS[token];
    // En las acciones/ETF manda el logo del catálogo (se calcula por gestora o por símbolo) y no el que guardó la posición al crearse (p. ej. el de otra fuente que no tiene los ETF europeos).
    const letras = COINS[token]?.letras;   // insignia con letras propias (SPDR): sin imagen
    const icon = letras ? '' : (COINS[token]?.kind === 'stock' && COINS[token].icon) || asset?.icon || COINS[token]?.icon;
    if (icon) {
      return `<img src="${icon}" alt="${token}" width="${size}" height="${size}" style="border-radius:50%;object-fit:cover;" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="token-icon ${cssClass}" style="display:none;width:${size}px;height:${size}px;font-size:${size * 0.38}px;">${token.substring(0, 2)}</div>`;
    }
    const texto = letras || token.substring(0, 2);
    return `<div class="token-icon ${letras ? COINS[token].cssClass : cssClass}" style="width:${size}px;height:${size}px;font-size:${size * (texto.length > 3 ? 0.27 : 0.38)}px;">${texto}</div>`;
  }

  // ── SKELETON LOADING ──
  function renderSkeletons() {
    const assetTbody = document.getElementById('asset-tbody');
    if (assetTbody) {
      assetTbody.innerHTML = Array(4).fill('').map(() => `
        <tr><td colspan="9"><div class="skeleton-row">
          <div class="skeleton skeleton-circle"></div>
          <div style="display:flex;flex-direction:column;gap:6px;flex:1">
            <div class="skeleton skeleton-line w80"></div>
            <div class="skeleton skeleton-line w60"></div>
          </div>
          <div class="skeleton skeleton-line w100"></div>
          <div class="skeleton skeleton-line w80"></div>
          <div class="skeleton skeleton-line w60"></div>
          <div class="skeleton skeleton-line w100"></div>
          <div class="skeleton skeleton-line w80"></div>
          <div class="skeleton skeleton-line w60"></div>
        </div></td></tr>
      `).join('');
    }

    const stakingGrid = document.getElementById('staking-grid');
    if (stakingGrid) {
      stakingGrid.innerHTML = Array(2).fill('').map(() => `
        <div class="staking-card skeleton-card">
          <div class="skeleton skeleton-line h20" style="margin-bottom:16px"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div><div class="skeleton skeleton-line h14" style="width:50px;margin-bottom:6px"></div><div class="skeleton skeleton-line h20" style="width:80px"></div></div>
            <div><div class="skeleton skeleton-line h14" style="width:50px;margin-bottom:6px"></div><div class="skeleton skeleton-line h20" style="width:80px"></div></div>
            <div><div class="skeleton skeleton-line h14" style="width:50px;margin-bottom:6px"></div><div class="skeleton skeleton-line h20" style="width:80px"></div></div>
            <div><div class="skeleton skeleton-line h14" style="width:50px;margin-bottom:6px"></div><div class="skeleton skeleton-line h20" style="width:80px"></div></div>
          </div>
        </div>
      `).join('');
    }

    const txTbody = document.getElementById('tx-tbody');
    if (txTbody) {
      txTbody.innerHTML = Array(8).fill('').map(() => `
        <tr><td colspan="6"><div class="skeleton-row">
          <div class="skeleton skeleton-line w80"></div>
          <div class="skeleton skeleton-circle" style="width:24px;height:24px"></div>
          <div class="skeleton skeleton-line w60"></div>
          <div class="skeleton skeleton-line w100"></div>
          <div class="skeleton skeleton-line w80"></div>
          <div class="skeleton skeleton-line w60"></div>
        </div></td></tr>
      `).join('');
    }
  }

  // ── ANIMATE VALUE (counter) ──
  function animateValue(el, start, end, duration, formatter) {
    // Cada llamada anula las animaciones anteriores del mismo elemento. Sin esto, la de 1,2 s de la primera carga (con los precios de compra)
    // seguía viva cuando llegaban los precios en vivo y su último fotograma escribía ENCIMA del total nuevo: la cabecera se quedaba con un
    // total viejo hasta el siguiente cambio de precio (visto con la cartera real de Nando el 9-nov-2026: 4.517 $ en vez de 4.675 $).
    const turno = el.__turnoAnimacion = (el.__turnoAnimacion || 0) + 1;
    if (start === null || start === undefined) start = end;
    if (Math.abs(end - start) < 0.01) {
      el.textContent = formatter(end);
      return;
    }
    const startTime = performance.now();
    function tick(now) {
      if (el.__turnoAnimacion !== turno) return;   // ya hay una más nueva: esta se retira sin escribir
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = start + (end - start) * eased;
      el.textContent = formatter(current);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // URLs de precios (simple/price) o sparklines (coins/markets). La directa de
  // CoinGecko funciona desde el navegador gracias a la API key de js/config.js
  // (responde CORS). Sin proxy de por medio. El _t= rompe cualquier caché.
  function coingeckoUrls(type, ids) {
    const key = COINGECKO_API_KEY ? `&${COINGECKO_API_PARAM}=${COINGECKO_API_KEY}` : '';
    const direct = (type === 'markets'
      ? `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h`
      : `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`) + key;
    return [direct + '&_t=' + Date.now()];
  }

  // Fetch a CoinGecko resistente al rate limit (HTTP 429): reintenta un par de
  // veces respetando Retry-After (o backoff exponencial si no viene) y pasa el
  // turno a los fallbacks cuanto antes. no-store evita caché navegador/PWA.
  async function fetchCoinGecko(urls, retries = 2) {
    if (!Array.isArray(urls)) urls = [urls];
    let lastErr = null;
    for (const url of urls) {
      for (let intento = 0; ; intento++) {
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (res.ok) return res;
          if (res.status === 429 && intento < retries) {
            const retryAfter = parseInt(res.headers.get('retry-after'), 10);
            const espera = (retryAfter > 0 ? retryAfter : Math.pow(2, intento)) * 1000;
            await new Promise(r => setTimeout(r, espera));
            continue;
          }
          lastErr = new Error(`HTTP ${res.status}`);
          break; // ni 429 ni OK → siguiente fuente
        } catch (e) {
          lastErr = e;
          break; // red caída → siguiente fuente
        }
      }
    }
    throw lastErr || new Error('HTTP --');
  }

  // Aplica un precio de API (vivo) y lo marca para persistirlo en el snapshot.
  // Nunca guarda avgPrice de compra: evitaría que el total cayera a precio de compra.
  function applyPrice(token, price, change24h) {
    if (typeof price !== 'number' || !isFinite(price) || price <= 0) return;
    prices[token] = {
      price,
      change24h: change24h || 0,
      ts: Date.now(),
    };
    liveTokens.add(token);
  }

  // ── FALLBACKS SIN API KEY ──
  // Binance: un batch en /ticker/24hr da precio + cambio de todos los pares.
  async function fetchFromBinance(symbols) {
    if (!symbols.length) return {};
    const q = encodeURIComponent(JSON.stringify(symbols));
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${q}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
    const data = await res.json();
    const out = {};
    (Array.isArray(data) ? data : [data]).forEach(d => {
      const last = parseFloat(d.lastPrice);
      if (last > 0) out[d.symbol] = { price: last, change24h: parseFloat(d.priceChangePercent) || 0 };
    });
    return out;
  }

  // OKX: un ticker por instId (PI Network y similares no cotizan en Binance).
  async function fetchFromOkx(instIds) {
    const out = {};
    await Promise.all(instIds.map(async (instId) => {
      try {
        const res = await fetch(`https://www.okx.com/api/v5/market/ticker?instId=${instId}`, { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        const t = d?.data?.[0];
        if (t && parseFloat(t.last) > 0) {
          const last = parseFloat(t.last);
          const open = parseFloat(t.open24h);
          out[instId] = { price: last, change24h: open > 0 ? ((last - open) / open) * 100 : 0 };
        }
      } catch (e) { /* un fallo no tumba el resto */ }
    }));
    return out;
  }

  // Kraken: sin key, CORS abierto. Par formato XBTUSD para BTC, resto normal.
  async function fetchFromKraken(pairs) {
    if (!pairs.length) return {};
    const out = {};
    await Promise.all(pairs.map(async ({ token, pair }) => {
      try {
        const res = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${pair}`, { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        const ticker = Object.values(d.result || {})[0];
        if (ticker) {
          const price = parseFloat(ticker.c[0]);
          const open = parseFloat(ticker.o);
          if (price > 0) out[token] = { price, change24h: open > 0 ? ((price - open) / open) * 100 : 0 };
        }
      } catch (e) { /* fallo silencioso */ }
    }));
    return out;
  }

  // DeFiLlama: agregador con CORS abierto y sin key. Un solo batch de ids.
  async function fetchFromLlama(ids) {
    if (!ids.length) return {};
    const key = ids.map(id => `coingecko:${id}`).join(',');
    const res = await fetch(`https://coins.llama.fi/prices/current/${key}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`DeFiLlama HTTP ${res.status}`);
    const d = await res.json();
    const out = {};
    Object.entries(d.coins || {}).forEach(([k, v]) => {
      if (v && parseFloat(v.price) > 0) out[k] = { price: v.price, change24h: 0 };
    });
    return out;
  }

  // Lanza Binance, Kraken y DeFiLlama en paralelo y devuelve la media
  // de los precios recibidos por cada token. Más fuentes = más estable.
  async function fillMissingFromFallbacks(assets) {
    const fetched = new Map();

    const binanceAssets = assets.filter(a => (PRICE_SOURCES[a.token] || {}).binance);
    const krakenAssets  = assets.filter(a => (PRICE_SOURCES[a.token] || {}).kraken);
    const llamaAssets   = assets.filter(a => (PRICE_SOURCES[a.token] || {}).llama);

    const [binanceRes, krakenRes, llamaRes] = await Promise.all([
      binanceAssets.length
        ? fetchFromBinance(binanceAssets.map(a => PRICE_SOURCES[a.token].binance))
            .catch(() => ({}))
        : {},
      krakenAssets.length
        ? fetchFromKraken(krakenAssets.map(a => ({ token: a.token, pair: PRICE_SOURCES[a.token].kraken })))
            .catch(() => ({}))
        : {},
      llamaAssets.length
        ? fetchFromLlama(llamaAssets.map(a => PRICE_SOURCES[a.token].llama))
            .catch(() => ({}))
        : {},
    ]);

    // Por cada token, promediar todos los precios recibidos.
    assets.forEach(a => {
      const src = PRICE_SOURCES[a.token] || {};
      const prices = [];
      const changes = [];
      const b = src.binance && binanceRes[src.binance];
      const k = krakenRes[a.token];
      const l = src.llama && llamaRes[`coingecko:${src.llama}`];
      if (b) { prices.push(b.price); changes.push(b.change24h); }
      if (k) { prices.push(k.price); changes.push(k.change24h); }
      if (l) { prices.push(l.price); changes.push(0); }
      if (prices.length > 0) {
        const avg = p => p.reduce((s, v) => s + v, 0) / p.length;
        fetched.set(a.token, { price: avg(prices), change24h: avg(changes) });
      }
    });

    return fetched;
  }

  // ── SPARKLINE DATA ──
  async function fetchSparklines() {
    // Sparklines requieren CoinGecko (datos históricos 7d), sin alternativa gratuita.
    // Desactivadas mientras la key demo siga dando 429.
  }

  function renderSparkline(token, isPositive) {
    const canvasId = `spark-${token}`;
    const data = sparklineData[token];
    if (!data || data.length === 0) return '<div class="sparkline-cell"></div>';

    const color = isPositive ? '#0ecb81' : '#f6465d';
    return `<div class="sparkline-cell"><canvas id="${canvasId}" width="80" height="32"></canvas></div>`;
  }

  function drawSparklines() {
    portfolio.forEach(asset => {
      const data = sparklineData[asset.token];
      if (!data || data.length === 0) return;
      const canvas = document.getElementById(`spark-${asset.token}`);
      if (!canvas) return;

      const ctx = canvas.getContext('2d');
      const w = 80;
      const h = 32;
      canvas.width = w * 2;
      canvas.height = h * 2;
      ctx.scale(2, 2);

      const min = Math.min(...data);
      const max = Math.max(...data);
      const range = max - min || 1;
      const change = prices[asset.token]?.change24h || 0;
      const color = change >= 0 ? '#0ecb81' : '#f6465d';

      ctx.clearRect(0, 0, w, h);
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';

      data.forEach((val, i) => {
        const x = (i / (data.length - 1)) * w;
        const y = h - ((val - min) / range) * (h - 4) - 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, color + '30');
      gradient.addColorStop(1, color + '00');
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
    });
  }

  // ── COINGECKO API ──
  let fetchingPrices = false;   // evita ticks solapados (interval 60s + refresh manual)
  // Precios de acciones/ETF: los baja la Action 'Actualizar precios de acciones' (Twelve Data, clave en un secreto de GitHub) a data/precios.json;
  // aquí solo se lee ese archivo. Sin precio reciente (más de 5 días) o en otra moneda, la acción sigue valiendo a precio de compra.
  async function fetchStockPrices() {
    // También las acciones añadidas con el buscador que aún no están en cartera: así una primera compra con solo el importe ya sabe el precio.
    const toks = [...new Set([...portfolio.filter(a => a.kind === 'stock').map(a => a.token), ...Object.keys(settings.customStocks || {})])];
    if (!toks.length) return;
    try {
      const res = await fetch('data/precios.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const d = await res.json();
      toks.forEach(tok => {
        const a = { token: tok };
        const p = d.precios?.[a.token];
        if (!p || !(p.price > 0) || Date.now() - Date.parse(p.ts || d.updated) > 5 * 86400000) return;
        const usd = p.currency === 'USD' ? p.price : p.currency === 'EUR' ? p.price / EUR_USD : null;   // EUR_USD = € por $
        if (usd) applyPrice(a.token, usd, p.change || 0);
      });
    } catch (e) { console.warn('Precios de acciones no disponibles:', e.message); }
  }

  async function fetchPrices() {
    if (fetchingPrices) return;
    fetchingPrices = true;
    try {
      await fetchStockPrices();
      await fetchPricesImpl();
    } finally {
      fetchingPrices = false;
    }
  }

  async function fetchPricesImpl() {
    const assets = portfolio.filter(a => a.coingeckoId);
    if (assets.length === 0) {
      // No hay nada en cartera: sin llamadas, render vacío limpio.
      setLiveState('ok');
      updateLastUpdate();
      render();
      return;
    }

    const gotThisRound = new Map();   // token → {price, change24h} obtenidos AHORA

    // CoinGecko primero (mejor precio, algoritmo VWAP propio).
    // Con intervalo de 270s gastamos ~320 llamadas/día → aguanta todo el mes.
    try {
      const urls = coingeckoUrls('price', assets.map(a => a.coingeckoId).join(','));
      const res = await fetchCoinGecko(urls);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      assets.forEach(a => {
        const c = data[a.coingeckoId];
        if (c && c.usd > 0) gotThisRound.set(a.token, { price: c.usd, change24h: c.usd_24h_change || 0 });
      });
    } catch (err) {
      console.warn('CoinGecko fetch failed:', err.message);
    }

    // Fallback: Binance + Kraken + DeFiLlama en paralelo para lo que CoinGecko no dio.
    const missed = assets.filter(a => !gotThisRound.has(a.token));
    if (missed.length > 0) {
      const fbResults = await fillMissingFromFallbacks(missed);
      fbResults.forEach((v, t) => gotThisRound.set(t, v));
    }

    // Aplica los vivos y guarda el snapshot en localStorage (se sobrescribe).
    gotThisRound.forEach((v, t) => applyPrice(t, v.price, v.change24h));
    saveCachedPrices();

    // Token sin precio vivo en esta ronda → muestra el último snapshot guardado
    // (si existe). El render ya cae a avgPrice como último recurso.
    const notLive = assets.filter(a => !gotThisRound.has(a.token));

    const cacheMins = cachedPrices.ts
      ? Math.max(0, Math.floor((Date.now() - cachedPrices.ts) / 60000))
      : null;
    const missingAny = assets.filter(a => !(prices[a.token] && prices[a.token].price > 0));

    // Estado del punto: verde si toda la cartera tiene precio de este tick; ámbar
    // si algo viene del snapshot; rojo solo si no hay ni precio ni snapshot.
    let mode = 'ok';
    let mins = null;
    if (missingAny.length > 0 && !cachedPrices.ts) {
      mode = 'error';
    } else if (notLive.length > 0 && cachedPrices.ts) {
      mode = 'stale';
      mins = cacheMins;
    }
    setLiveState(mode, mins);
    if (mode === 'ok') updateLastUpdate();
    render();
    if (Object.keys(sparklineData).length === 0) {
      fetchSparklines().then(() => {
        render();
      });
    }
  }

  // ── CÁLCULOS ──
  // Precio de una posición: el de mercado si hay; si no, el que pusiste a mano (acciones sin precio en vivo, settings.manualPrices); si no, el de compra.
  function precioUsd(asset) {
    return prices[asset.token]?.price || settings.manualPrices?.[asset.token]?.usd || asset.avgPrice;
  }

  function getAssetValue(asset) {
    if (!asset) return 0;
    return asset.qty * precioUsd(asset);
  }

  function getAssetPnl(asset) {
    return getAssetValue(asset) - asset.costUsd;
  }

  function getAirdropValue(ad) {
    // Valor del airdrop SOLO con el precio en vivo de CoinGecko. Nunca con un
    // valor fijo: si no hay precio, el airdrop no aporta al total (coste real 0).
    return ad.qty * (prices[ad.token]?.price || 0);
  }

  function getTotalPortfolioValue() {
    return portfolio.reduce((sum, a) => sum + getAssetValue(a), 0);
  }

  function getTotalCost() {
    return portfolio.reduce((sum, a) => sum + a.costUsd, 0);
  }

  function getTotalAirdropValue() {
    return getAirdropAssets().reduce((sum, a) => sum + getAirdropValue(a), 0);
  }

  // Base de reparto (cubos, % de la cartera, reparto del mes, Plan): TODA la cartera, airdrops incluidos. Hasta el 9-nov-2026 los
  // airdrops quedaban fuera por ser «coste 0»; decidido con Nando que cuentan: si mañana PI vale 500 €, son 500 € suyos y el
  // reparto tiene que saberlo. Se deja la función (la usan 6 sitios) para que esa base viva en un solo lugar.
  function getInvestedValue() {
    return getTotalPortfolioValue();
  }

  function getTotalStakingIncomeYearly() {
    return getStakingAssets().reduce((sum, s) => {
      const p = prices[s.token]?.price || s.avgPrice || 0;
      return sum + (s.qty * p * (s.apr || 0));
    }, 0);
  }

  function getSatPct() {
    const invested = getInvestedValue();
    if (invested === 0) return 0;
    const satVal = getSatTokens().reduce((sum, tok) => {
      return sum + getAssetValue(portfolio.find(a => a.token === tok));
    }, 0);
    return satVal / invested;
  }
  const getCosmosPct = getSatPct;   // alias para no romper llamadas internas

  // ── RENDER ──
  // ── RESERVAS ── dinero en euros sin invertir (settings.reservas: [{ nombre, eur, tae }]). Solo suma en el total de arriba:
  // no es un activo, así que no entra en Crypto, Bolsa, porcentajes, plan, tarjeta del mes ni ganancias.
  const getReservas = () => (Array.isArray(settings.reservas) ? settings.reservas : []);
  const getTotalReservasEur = () => getReservas().reduce((s, r) => s + (Number(r?.eur) || 0), 0);
  const parseSaldo = (v) => Math.max(/^\s*\d+\.\d{1,2}\s*$/.test(v) ? parseFloat(v) : parseNum(v), 0);   // admite 1000,50 y 1000.50

  const pintaTotalReservas = () => { document.getElementById('reservas-total').textContent = fmtCurrency(getTotalReservasEur() / EUR_USD); };

  let reservaEditando = null;   // índice de la tarjeta abierta en edición (lápiz)

  // Una tarjeta como las de Staking; con el lápiz se edita en la propia tarjeta.
  function renderReservas() {
    pintaTotalReservas();
    const lista = document.getElementById('reservas-lista');
    if (lista.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // no repintar mientras escribes (la cartera se refresca sola)
    const enEuros = (eur) => fmtCurrency(eur / EUR_USD);
    lista.replaceChildren(...getReservas().map((r, i) => {
      const eur = Number(r.eur) || 0, tae = Number(r.tae) || 0, anual = eur * tae / 100, mensual = eur * (Math.pow(1 + tae / 100, 1 / 12) - 1);
      const card = document.createElement('div'); card.className = 'staking-card';
      card.innerHTML = `
        <div class="staking-card-header">
          <div class="token-info"><span class="reserva-icono">€</span>
            <div><button type="button" class="reserva-titulo" title="Cambiar el nombre"><span class="token-name"></span> ✎</button><div class="reserva-tipo">Cuenta remunerada</div></div>
          </div>
          <button type="button" class="staking-apr reserva-editar" title="Editar">${tae ? fmtInput(tae, 2) + '% TAE ' : ''}✎</button>
        </div>`;
      card.querySelector('.token-name').textContent = r.nombre || 'Sin nombre';   // el nombre va como texto, nunca como HTML
      const abre = (cual) => () => {
        reservaEditando = reservaEditando === i ? null : i; document.activeElement.blur(); renderReservas();
        lista.querySelectorAll('.reserva-form input')[cual]?.focus();
      };
      card.querySelector('.reserva-titulo').addEventListener('click', abre(0));
      card.querySelector('.reserva-editar').addEventListener('click', abre(2));

      if (reservaEditando !== i) {
        card.insertAdjacentHTML('beforeend', `
          <div class="staking-stats">
            <div class="reserva-ancho"><div class="staking-stat-label">Saldo</div><div class="staking-stat-value">${enEuros(eur)}</div></div>
            <div><div class="staking-stat-label">Ingreso/año</div><div class="staking-stat-value positive">${enEuros(anual)}</div></div>
            <div><div class="staking-stat-label">Ingreso/mes</div><div class="staking-stat-value positive">${enEuros(mensual)}</div></div>
          </div>`);
        return card;
      }

      const form = document.createElement('form'); form.className = 'reserva-form';
      const campo = (etiqueta, valor, decimal) => {
        const label = document.createElement('label'); label.className = 'staking-stat-label'; label.textContent = etiqueta;
        const el = document.createElement('input'); el.type = 'text'; el.value = valor; if (decimal) el.inputMode = 'decimal';
        label.append(el); form.append(label); return el;
      };
      const nombre = campo('Nombre', r.nombre || '', false); nombre.placeholder = 'Entidad';
      const saldo = campo('Saldo en €', eur ? fmtInput(eur, 2) : '', true);
      const interes = campo('TAE %', tae ? fmtInput(tae, 2) : '', true);
      const botones = document.createElement('div'); botones.className = 'reserva-botones';
      botones.innerHTML = '<button type="submit" class="hide-btn reservas-btn">Guardar</button><button type="button" class="hide-btn reservas-btn reserva-quitar">Quitar</button>';
      form.append(botones);
      const cierra = () => { reservaEditando = null; document.activeElement.blur(); persist(); renderHero(); renderReservas(); };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        settings.reservas = getReservas().map((x, j) => (j === i ? { nombre: nombre.value.trim(), eur: parseSaldo(saldo.value), tae: parseSaldo(interes.value) } : x));
        cierra();
      });
      botones.querySelector('.reserva-quitar').addEventListener('click', () => {
        if (!confirm('¿Quitar esta reserva?')) return;
        settings.reservas = getReservas().filter((_, j) => j !== i); cierra();
      });
      card.append(form);
      return card;
    }));
  }

  function render() {
    renderHero();
    renderCards();
    renderReparto();
    renderDcaSummary();
    renderCosmosBar();
    renderAssetTable();
    renderAllocation();
    renderEvolutionChart();
    renderStaking();
    renderReservas();
    renderAirdrops();

    renderTransactions();
    if (isInitialLoad) isInitialLoad = false;
  }

  function renderHero() {
    // portfolio ya incluye TODAS las monedas (también las tag staking/airdrop).
    // NO sumar getTotalAirdropValue por encima: duplicaría los airdrops.
    const invertido = getTotalPortfolioValue();
    const totalValue = invertido + getTotalReservasEur() / EUR_USD;
    const totalCost = getTotalCost();
    const totalPnl = invertido - totalCost;
    const totalPnlPct = totalCost > 0 ? totalPnl / totalCost : 0;

    const heroEl = document.getElementById('hero-value');
    if (isInitialLoad) {
      animateValue(heroEl, 0, totalValue, 1200, (v) => fmtCurrency(v));
    } else if (prevTotal !== null && Math.abs(prevTotal - totalValue) > 0.01) {
      animateValue(heroEl, prevTotal, totalValue, 600, (v) => fmtCurrency(v));
    } else {
      animateValue(heroEl, totalValue, totalValue, 0, (v) => fmtCurrency(v));   // escribe ya el valor y, de paso, anula cualquier animación vieja
    }
    prevTotal = totalValue;

    const pnlEl = document.getElementById('hero-pnl');
    pnlEl.className = `hero-pnl ${pnlClass(totalPnl)}`;
    pnlEl.innerHTML = `
      <span id="hero-pnl-amount">${fmtCurrency(totalPnl)}</span>
      <span class="badge ${pnlClass(totalPnl)}" style="background:${totalPnl >= 0 ? 'var(--accent-green-bg)' : 'var(--accent-red-bg)'}; color:${totalPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'}">
        ${fmtPct(totalPnlPct)}
      </span>
    `;
  }

  // Chips del detalle de un cubo: lo que pesa en la cartera y su objetivo con la diferencia (verde si llega, amarillo si se pasa, rojo si falta).
  // Los usan el detalle y el panel del Reparto.
  function chipPesoHtml(pct) {
    return `<span style="display:inline-flex;align-items:center;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;background:var(--bg-input);color:var(--text-secondary);">${pct.toFixed(1)}% de la cartera</span>`;
  }
  function chipObjetivoHtml(actualPct, targetPct, margenSup = '4px') {
    if (targetPct == null) return '';
    const diffPct = actualPct - targetPct, ok = Math.abs(diffPct) < 1, over = diffPct > 1;
    const color = ok ? 'var(--accent-green)' : over ? 'var(--accent-yellow)' : 'var(--accent-red)';
    const bg    = ok ? 'var(--accent-green-bg)' : over ? 'var(--accent-yellow-bg, rgba(240,185,11,.12))' : 'var(--accent-red-bg)';
    const sign  = diffPct >= 0 ? '+' : '';
    return `<span style="display:inline-flex;align-items:center;gap:4px;margin-top:${margenSup};padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;background:${bg};color:${color};">
          Objetivo ${targetPct.toFixed(1)}% &nbsp;·&nbsp; ${sign}${diffPct.toFixed(1)}%
        </span>`;
  }

  function setBarMark(wrapId, targetPct) {
    const wrap = document.getElementById(wrapId);
    if (!wrap || !targetPct) return;
    let mark = wrap.querySelector('.card-bar-mark');
    if (!mark) { mark = document.createElement('div'); mark.className = 'card-bar-mark'; wrap.appendChild(mark); }
    mark.style.left = `${Math.min(Math.max(targetPct, 0), 100)}%`;
  }

  function barColor(ratio, okColor) {
    if (ratio >= 1)    return okColor || '#0ecb81';
    if (ratio >= 0.85) return '#f0b90b';
    if (ratio >= 0.6)  return '#e87c2a';
    return '#f6465d';
  }

  // Fila de iconos de una tarjeta: todos del mismo tamaño y con espacio entre ellos; si no caben se desliza (dedo, rueda o arrastrando con el ratón)
  // y el borde se difumina para avisar de que hay más.
  function marcaDeslizable(id) {
    const e = document.getElementById(id); if (!e) return;
    if (!e.dataset.desliza) {
      e.dataset.desliza = '1';
      e.addEventListener('wheel', (ev) => { if (e.scrollWidth > e.clientWidth && Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { e.scrollLeft += ev.deltaY; ev.preventDefault(); } }, { passive: false });
      e.addEventListener('scroll', () => marcaDeslizable(id), { passive: true });
      let x0 = null, s0 = 0;   // arrastrar con el ratón (el dedo ya desliza solo)
      e.addEventListener('mousedown', (ev) => { x0 = ev.clientX; s0 = e.scrollLeft; });
      window.addEventListener('mousemove', (ev) => { if (x0 !== null) { e.scrollLeft = s0 - (ev.clientX - x0); ev.preventDefault(); } });
      window.addEventListener('mouseup', () => { x0 = null; });
    }
    e.classList.toggle('mas-der', e.scrollWidth - e.clientWidth - e.scrollLeft > 2);
    e.classList.toggle('mas-izq', e.scrollLeft > 2);
  }
  window.addEventListener('resize', () => ['btceth-icons', 'cosmos-icons', 'defense-icons', 'bolsa-icons'].forEach(marcaDeslizable));

  function renderCards() {
    const total = getInvestedValue();   // base de cubos: capital invertido, sin airdrops (suman 100%)
    const coreAssets = getCoreTokens().map(t => portfolio.find(a => a.token === t));
    const btcEth = coreAssets.reduce((s, x) => s + getAssetValue(x), 0);
    const coreCost = coreAssets.reduce((s, x) => s + (x?.costUsd || 0), 0);
    const corePnlPct = coreCost > 0 ? (btcEth - coreCost) / coreCost : 0;
    const coreWeight = total > 0 ? btcEth / total : 0;
    const cosmosPct = getCosmosPct();
    const stakingMonthly = getTotalStakingIncomeYearly() / 12;

    // Pone (o actualiza) una marca vertical en la barra al % del objetivo
    // Nucleo: peso en la cartera vs objetivo editable por el usuario.
    const coreTarget = settings.coreTarget ?? DEFAULT_CORE_TARGET;
    document.getElementById('card-btceth-pct').textContent = `${(coreWeight * 100).toFixed(1)}%`;
    const btcEthBar = document.getElementById('btceth-bar-fill');
    if (btcEthBar) {
      btcEthBar.style.width = `${Math.min(coreWeight * 100, 100)}%`;
      btcEthBar.style.background = barColor(coreTarget > 0 ? (coreWeight * 100) / coreTarget : 1, 'var(--accent-green)');
      btcEthBar.className = 'progress-fill';
    }
    setBarMark('btceth-bar-wrap', coreTarget);
    const btcEthLabel = document.getElementById('btceth-bar-label');
    if (btcEthLabel) {
      btcEthLabel.textContent = `Objetivo ${coreTarget}%`;
      btcEthLabel.style.color = barColor(coreTarget > 0 ? (coreWeight * 100) / coreTarget : 1, 'var(--accent-green)');
    }
    const iconsEl = document.getElementById('btceth-icons');
    if (iconsEl && iconsEl.dataset.sig !== getCoreTokens().join()) {   // se repinta si cambia la lista del núcleo
      iconsEl.dataset.sig = getCoreTokens().join();
      iconsEl.innerHTML = getCoreTokens().map(tok => { const c = COINS[tok]; return c ? iconHtml(tok, c.cssClass, ICON_SIZE) : ''; }).join('');
    }
    const btcEthSub = document.getElementById('card-btceth-sub');
    if (btcEthSub) {
      btcEthSub.textContent = getCoreTokens().length ? '' : 'Añade monedas a Núcleo con el lápiz';
    }
    // Satelites: todos los tokens de getSatTokens() presentes en la cartera.
    const cosmosNum = document.getElementById('card-cosmos-pct');
    cosmosNum.textContent = `${(cosmosPct * 100).toFixed(1)}%`;
    cosmosNum.classList.remove('negative');   // pasarse del objetivo ya no se pinta en rojo (como en Núcleo, Refugio y Bolsa)
    const cosmosIconsEl = document.getElementById('cosmos-icons');
    if (cosmosIconsEl && cosmosIconsEl.dataset.sig !== getSatTokens().join()) {   // se repinta si cambia la lista de satélites
      cosmosIconsEl.dataset.sig = getSatTokens().join();
      cosmosIconsEl.innerHTML = getSatTokens()
        .map(tok => { const c = COINS[tok]; return c ? iconHtml(tok, c.cssClass, ICON_SIZE) : ''; })
        .join('');
    }
    const cosmosStakingEl = document.getElementById('card-cosmos-staking');
    if (cosmosStakingEl) {
      cosmosStakingEl.textContent = getSatTokens().length ? '' : 'Añade monedas a Satélites con el lápiz';
    }

    // Refugio (por defecto USDC, configurable): peso actual vs objetivo editable (defenseTarget en %).
    const usdcVal = getRefugioTokens().reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0);
    const defenseTargetFrac = (settings.defenseTarget || 0) / 100;
    const defenseWeight = total > 0 ? usdcVal / total : 0;
    const reached = defenseTargetFrac > 0 && defenseWeight >= defenseTargetFrac;
    document.getElementById('card-defense-pct').textContent = `${(defenseWeight * 100).toFixed(1)}%`;
    const defenseIconsEl = document.getElementById('defense-icons');
    const refTokens = getRefugioTokens();
    if (defenseIconsEl && defenseIconsEl.dataset.tokens !== refTokens.join(',')) { defenseIconsEl.dataset.tokens = refTokens.join(','); defenseIconsEl.innerHTML = refTokens.map(t => iconHtml(t, (COINS[t] || {}).cssClass || t.toLowerCase(), ICON_SIZE)).join(''); }
    const defenseBar = document.getElementById('defense-bar-fill');
    const defRatio = defenseTargetFrac > 0 ? defenseWeight / defenseTargetFrac : 1;
    if (defenseBar) {
      defenseBar.style.width = `${Math.min(defenseWeight * 100, 100)}%`;
      defenseBar.style.background = barColor(defRatio, 'var(--accent-blue)');
      defenseBar.className = 'progress-fill';
    }
    setBarMark('defense-bar-wrap', settings.defenseTarget || 0);
    const need = defenseTargetFrac < 1 ? Math.max((defenseTargetFrac * total - usdcVal) / (1 - defenseTargetFrac), 0) : 0;
    const defenseLabel = document.getElementById('defense-bar-label');
    if (defenseLabel) {
      defenseLabel.textContent = reached
        ? `Objetivo ${settings.defenseTarget}% · Cubierto`
        : `Objetivo ${settings.defenseTarget}% · Faltan ${fmtCurrency(need)}`;
      defenseLabel.style.color = barColor(defRatio, 'var(--accent-blue)');
    }
    const defenseSub = document.getElementById('card-defense-sub');
    if (defenseSub) defenseSub.innerHTML = reached ? `<span class="positive">✓ Colchon cubierto</span>` : '';
    // Bolsa (acciones/ETF): lo registrado con kind 'stock'. Sin precio en vivo valen a precio de compra.
    const stocks = portfolio.filter(a => a.kind === 'stock');
    const bolsaVal = stocks.reduce((s, a) => s + getAssetValue(a), 0);
    const bolsaWeight = total > 0 ? bolsaVal / total : 0, bolsaTarget = settings.bolsaTarget || 0;
    document.getElementById('card-bolsa-pct').textContent = `${(bolsaWeight * 100).toFixed(1)}%`;
    document.getElementById('bolsa-icons').innerHTML = stocks.map(a => iconHtml(a.token, a.cssClass || 'stk', ICON_SIZE)).join('');   // todos: la fila se desliza si no caben
    ['btceth-icons', 'cosmos-icons', 'defense-icons', 'bolsa-icons'].forEach(marcaDeslizable);
    const bolsaBar = document.getElementById('bolsa-bar-fill');
    const bolsaRatio = bolsaTarget > 0 ? (bolsaWeight * 100) / bolsaTarget : 1;
    bolsaBar.style.width = `${Math.min(bolsaWeight * 100, 100)}%`;
    bolsaBar.style.background = barColor(bolsaRatio, 'var(--accent-teal)');
    setBarMark('bolsa-bar-wrap', bolsaTarget);
    const bolsaLabel = document.getElementById('bolsa-bar-label');
    const bolsaFrac = Math.min(bolsaTarget / 100, 1);
    const bolsaNeed = bolsaFrac > 0 && bolsaFrac < 1 ? Math.max((bolsaFrac * total - bolsaVal) / (1 - bolsaFrac), 0) : 0;   // lo que hay que comprar para llegar
    bolsaLabel.textContent = bolsaTarget > 0 ? (bolsaNeed > 0 ? `Objetivo ${bolsaTarget}% · Faltan ${fmtCurrency(bolsaNeed)}` : `Objetivo ${bolsaTarget}% · Cubierto`) : 'Sin objetivo';
    bolsaLabel.style.color = bolsaTarget > 0 ? barColor(bolsaRatio, 'var(--accent-teal)') : '';
    document.getElementById('card-bolsa-sub').textContent = stocks.length ? `${stocks.length} ${stocks.length === 1 ? 'posición' : 'posiciones'} · ${stocks.every(a => liveTokens.has(a.token)) ? 'a precio de mercado' : stocks.every(a => liveTokens.has(a.token) || settings.manualPrices?.[a.token]) ? 'con precios de mercado y puestos por ti' : stocks.some(a => liveTokens.has(a.token) || settings.manualPrices?.[a.token]) ? 'algunas a precio de compra' : 'a precio de compra'}` : 'Sin posiciones todavía';
    // listeners de edición de cubos — se registran en init(), no aquí
  }

  // Cuánto de lo que entra este mes va a bolsa y cuánto a crypto, según lo que le falta a cada lado para su objetivo tras aportar
  // (mismo mecanismo que la plantilla "objetivos"): el lado más lejos recibe más; si uno ya llega, todo va al otro. Todo en USD.
  function splitByGaps(total, stocks, monthly, target) {
    if (target <= 0 || monthly <= 0) return { bolsa: 0, crypto: monthly };
    const after = total + monthly;
    const gapB = Math.max(target * after - stocks, 0), gapC = Math.max((1 - target) * after - (total - stocks), 0);
    const gaps = gapB + gapC;
    const bolsa = gaps >= monthly ? monthly * gapB / gaps : gapB + (monthly - gaps) * target;
    return { bolsa, crypto: monthly - bolsa };
  }

  // Dinero mensual para invertir (settings.dcaTarget, en €) repartido entre bolsa y crypto según el ratio que defines con el
  // objetivo de bolsa (el resto es crypto). Sin objetivo de bolsa, todo es crypto como antes.
  function monthlySplit() {
    const totalUsd = (settings.dcaTarget || 0) / EUR_USD;
    const target = Math.min(Math.max((settings.bolsaTarget || 0) / 100, 0), 1);
    const stocks = portfolio.filter(a => a.kind === 'stock').reduce((s, a) => s + getAssetValue(a), 0);
    const { bolsa, crypto } = splitByGaps(getInvestedValue(), stocks, totalUsd, target);
    return { totalUsd, target, stocks, bolsaUsd: bolsa, cryptoUsd: crypto };
  }

  // Calcula el reparto de una plantilla: cuánto va a cada sitio este mes.
  // Las plantillas fijas (Conservadora/Moderada/Agresiva) reparten el dinero por sus % puros y, dentro de cada cubo, por los % de cada
  // moneda (coreSplit/satSplit), SIN mirar lo que ya tienes. Solo "Objetivos" analiza lo que tienes y lo que falta para llegar al objetivo.
  function computeReparto(strat) {
    // Cuánto del dinero mensual va a crypto y cuánto a bolsa (€ a USD interno):
    //  - Conservadora/Moderada/Agresiva: se divide por el ratio fijado (400 € al 50/50 → 200 y 200), sin mirar lo que ya tienes;
    //  - Objetivos: según lo que falta a cada lado (si en crypto vas sobrado, todo a bolsa, que es donde falta).
    const split0 = monthlySplit();
    const monthlyUsd = strat.byTargets ? split0.cryptoUsd : split0.totalUsd * (1 - split0.target);
    const bolsaUsd = strat.byTargets ? split0.bolsaUsd : split0.totalUsd * split0.target;
    const satBlocked = getCosmosPct() >= (cosmosTopPct() - 0.05);
    const coreTokens = Object.keys(settings.coreSplit);
    const coreVals = {};
    coreTokens.forEach(tok => { coreVals[tok] = getAssetValue(portfolio.find(a => a.token === tok)); });
    const coreTotal0 = coreTokens.reduce((s, tok) => s + coreVals[tok], 0);

    let toRefugio, toCore, toSat;
    if (strat.byTargets) {
      // Plantilla "objetivos": el dinero va a los cubos en proporción a lo que le
      // falta a cada uno para llegar a su objetivo tras aportar (mismo mecanismo
      // que BTC/ETH más abajo). Un cubo que ya llega no recibe; por eso no hay freno.
      const after = getInvestedValue() + monthlySplit().totalUsd;   // tras aportar todo el dinero, también el de bolsa
      const targets = [settings.defenseTarget || 0, settings.coreTarget ?? DEFAULT_CORE_TARGET, settings.satTarget ?? DEFAULT_SAT_TARGET];
      const vals = [
        getRefugioTokens().reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0),
        coreTotal0,
        getSatTokens().reduce((s, tok) => s + getAssetValue(portfolio.find(a => a.token === tok)), 0),
      ];
      const gaps = targets.map((t, i) => Math.max(t / 100 * after - vals[i], 0));
      const gapSum = gaps[0] + gaps[1] + gaps[2];
      const targetSum = targets[0] + targets[1] + targets[2] || 1;
      [toRefugio, toCore, toSat] = gaps.map((g, i) => {
        if (gapSum <= 0) return monthlyUsd * targets[i] / targetSum;
        if (gapSum >= monthlyUsd) return monthlyUsd * g / gapSum;
        return g + (monthlyUsd - gapSum) * targets[i] / targetSum;
      });
    } else {
      const wR = strat.refugio, wC = strat.core, wS = strat.satelites;
      const sum = wR + wC + wS || 1;
      toRefugio = monthlyUsd * wR / sum;
      toCore = monthlyUsd * wC / sum;
      toSat = monthlyUsd * wS / sum;
    }

    // Núcleo: mismo mecanismo que los satélites, para las monedas de coreSplit.
    const coreAfter = coreTotal0 + toCore;
    const coreGaps = {};
    coreTokens.forEach(tok => { coreGaps[tok] = Math.max(settings.coreSplit[tok] * coreAfter - coreVals[tok], 0); });
    const coreGapSum = coreTokens.reduce((s, tok) => s + coreGaps[tok], 0);
    const coreAlloc = {};
    coreTokens.forEach(tok => {
      if (!strat.byTargets || coreGapSum <= 0) {
        coreAlloc[tok] = toCore * settings.coreSplit[tok];
      } else if (coreGapSum >= toCore) {
        coreAlloc[tok] = toCore * (coreGaps[tok] / coreGapSum);
      } else {
        const rest = toCore - coreGapSum;
        coreAlloc[tok] = coreGaps[tok] + rest * settings.coreSplit[tok];
      }
    });

    // Gap-logic para satelites: mismo mecanismo que el nucleo.
    const satTokens = Object.keys(settings.satSplit);
    const satVals = {};
    satTokens.forEach(tok => { satVals[tok] = getAssetValue(portfolio.find(a => a.token === tok)); });
    const satTotal = satTokens.reduce((s, tok) => s + satVals[tok], 0);
    const satAfter = satTotal + toSat;
    const satGaps = {};
    satTokens.forEach(tok => { satGaps[tok] = Math.max(settings.satSplit[tok] * satAfter - satVals[tok], 0); });
    const satGapSum = satTokens.reduce((s, tok) => s + satGaps[tok], 0);
    const satAlloc = {};
    satTokens.forEach(tok => {
      if (!strat.byTargets || satGapSum <= 0) {
        satAlloc[tok] = toSat * settings.satSplit[tok];
      } else if (satGapSum >= toSat) {
        satAlloc[tok] = toSat * (satGaps[tok] / satGapSum);
      } else {
        const rest = toSat - satGapSum;
        satAlloc[tok] = satGaps[tok] + rest * settings.satSplit[tok];
      }
    });

    return { toCore, coreAlloc, toRefugio, toSat, satAlloc, satBlocked, monthlyUsd, bolsaUsd };
  }

  // Una fila del Reparto (crypto o bolsa). pct = null: sin barra de progreso.
  function repartoRowHtml({ icon, label, amountText, pct = null, barColor = '', idle = false }) {
    const bar = pct === null ? '' : `
                <div class="reparto-prog-wrap">
                  <div class="reparto-prog-bar" style="width:${pct}%;background:${barColor}"></div>
                </div>`;
    return `
            <div class="reparto-row ${idle ? 'idle' : ''}">
              <span class="reparto-coin">${icon}</span>
              <div class="reparto-mid">
                <span class="reparto-name">${label}</span>${bar}
              </div>
              <span class="reparto-amt">${amountText}</span>
            </div>`;
  }

  // Grupo plegable (Crypto / Bolsa) dentro de una plantilla, con su subtotal.
  function repartoGroupHtml(key, title, totalUsd, inner) {
    return `<details class="reparto-group" data-g="${key}"${REPARTO_OPEN.has(key) ? ' open' : ''}><summary class="reparto-group-sum"><span>${title}</span><span class="reparto-group-tot">${fmtCurrency(totalUsd)}<svg class="strat-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span></summary>${inner}</details>`;
  }

  // Reparto del mes: un desplegable por plantilla y, dentro, cuánto meter en cada
  // sitio este mes según esa estrategia. Abres las tres para comparar.
  // Panel "Plan de inversión": entradas (dinero, ratio, % dentro de cada lado) y resultado, todo leído de UN cálculo (Plan.modelo, js/modelo.js).
  // Escribe en los ajustes que ya existen (dcaTarget, bolsaTarget, coreTarget/satTarget/defenseTarget) y en stockSplit (% de cada acción de la bolsa).
  const PL_ICONO = { nucleo: 'sp', satelites: 'cush', refugio: 'sv' }, PL_COLOR = { crypto: 'var(--accent-green)', bolsa: 'var(--accent-teal)' };
  const PL_NOMBRE = { nucleo: 'Núcleo', satelites: 'Satélites', refugio: 'Refugio' };
  const PL_TONO = { crypto: 'background:var(--accent-green-bg);color:var(--accent-green);', bolsa: 'background:rgba(45,212,191,.12);color:var(--accent-teal);',
    bien: 'background:var(--accent-green-bg);color:var(--accent-green);', mal: 'background:var(--accent-red-bg);color:var(--accent-red);' };
  const plPct = (f) => (f * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';

  // Lo ya comprado este mes (mismo mes que llena la tarjeta DCA), en USD interno
  function dcaMonthBoughtUsd() {
    const n = new Date(), hoy = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`, mk = dcaMonthKey(hoy);
    return transactions.filter(tx => dcaMonthKey(tx.date) === mk && tx.type === 'Compra' && tx.totalUsd > 0).reduce((s, tx) => s + tx.totalUsd, 0);
  }

  function planInput() {
    const val = (toks) => toks.reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0);   // airdrops incluidos (ver getInvestedValue)
    const bolsa = settings.bolsaTarget || 0, rc = 100 - bolsa;
    const t = [settings.coreTarget ?? DEFAULT_CORE_TARGET, settings.satTarget ?? DEFAULT_SAT_TARGET, settings.defenseTarget || 0].map(v => rc > 0 ? v * 100 / rc : 0);
    const nuc = bolsaNucleo(), pn = nuc ? plBolsaActual()[nuc] : 0, bs = { nucleo: pn, satelites: 100 - pn };   // núcleo = la acción marcada; satélites = el resto
    const stk = portfolio.filter(a => a.kind === 'stock');
    // Total REAL de cada lado (toda la cartera, no solo lo asignado a un cubo): si tienes una moneda que no es núcleo, satélite ni refugio, cuenta
    // igual (es tuya) aunque el modelo no sepa en qué cubo recomendar comprarla. Antes se sumaban los cubos y una moneda sin asignar desaparecía
    // del total (hallazgo de Nando, 9-nov-2026). Mismo criterio que la cabecera y los chips Crypto/Bolsa: airdrops incluidos (ver getInvestedValue).
    const totalReal = { crypto: portfolio.filter(a => a.kind !== 'stock').reduce((s, a) => s + getAssetValue(a), 0), bolsa: stk.reduce((s, a) => s + getAssetValue(a), 0) };
    return { mensual: Math.max(monthlySplit().totalUsd - dcaMonthBoughtUsd(), 0), ratioCrypto: rc, totalReal,
      pesos: { crypto: { nucleo: t[0], satelites: t[1], refugio: t[2] }, bolsa: { nucleo: bs.nucleo, satelites: bs.satelites } },
      valores: { crypto: { nucleo: val(getCoreTokens()), satelites: val(getSatTokens()), refugio: val(getRefugioTokens()) },
        bolsa: { nucleo: stk.filter(a => a.token === nuc).reduce((s, a) => s + getAssetValue(a), 0), satelites: stk.filter(a => a.token !== nuc).reduce((s, a) => s + getAssetValue(a), 0) } } };
  }

  // Dónde cae el dinero de un cubo: reparto interno de la app (coreSplit / satSplit; bolsa: S&P 500 y el resto a partes iguales)
  function planDonde(lado, cubo, usd) {
    let pos;
    if (lado === 'crypto') pos = cubo === 'nucleo' ? Object.entries(settings.coreSplit) : cubo === 'satelites' ? Object.entries(settings.satSplit) : Object.entries(getRefugioSplit());
    else { const nuc = bolsaNucleo(), pb = plBolsaActual(); pos = bolsaLista().filter(x => (cubo === 'nucleo') === (x[0] === nuc)).map(x => [x[1], pb[x[0]]]); }
    const s = pos.reduce((x, [, w]) => x + w, 0);
    if (s <= 0) return '';
    return pos.map(([n, w]) => `${n} ${fmtCurrency(usd * w / s)}`).join(' · ');
  }

  // Panel del Reparto del mes: dinero al mes y ratio crypto/bolsa (reajusta Núcleo/Satélites/Refugio con fitTargetsTo100). El reparto de la bolsa
  // por acción (stockSplit) y su núcleo (bolsaCore) se editan con el lápiz de la tarjeta Bolsa.
  // Tus acciones/ETF reales: las que has añadido con el buscador (settings.customStocks) y las que tienes en cartera. [token, nombre, clase del icono]
  function bolsaListaReal() {
    const toks = [...new Set([...Object.keys(settings.customStocks || {}), ...portfolio.filter(a => a.kind === 'stock').map(a => a.token)])];
    return toks.map(t => [t, COINS[t]?.name || t, COINS[t]?.cssClass || 'stk']);
  }
  // Núcleo de la bolsa: la que marques con la estrella; si no, el primer ETF del S&P 500 que tengas (europeo o americano); si no tienes ninguno, el S&P 500 ('SP', virtual).
  function bolsaNucleo() {
    const l = bolsaListaReal().map(x => x[0]);
    return l.includes(settings.bolsaCore) ? settings.bolsaCore : ['VUAA', 'VUSA', 'CSPX', 'SXR8', 'SPYL', 'VOO', 'SPY', 'IVV', 'SPLG'].find(t => l.includes(t)) || 'SP';
  }
  // Lista que se reparte: tus acciones y, si ninguna es núcleo, el S&P 500 delante como núcleo a comprar (sin posición todavía).
  function bolsaLista() {
    const l = bolsaListaReal(), nuc = bolsaNucleo();
    const lista = nuc === 'SP' && !l.some(x => x[0] === 'SP') ? [['SP', 'S&P 500', 'sp'], ...l] : l;
    return [...lista].sort((x, y) => (y[0] === nuc) - (x[0] === nuc));   // el núcleo, el primero
  }
  // Nombre CORTO de una acción/ETF de tu lista, para el editor de la Bolsa (una fila = una línea): los ETF habituales con una etiqueta que dice qué
  // son (no es lo mismo "Global" que "S&P 500"); el resto, el nombre sin sufijos legales y con dos palabras como mucho.
  const ETF_CORTO = { 
  VUAA: 'S&P 500', VUSA: 'S&P 500 Dist', CSPX: 'S&P 500', SXR8: 'S&P 500', SPYL: 'S&P 500', VOO: 'S&P 500', SPY: 'S&P 500', IVV: 'S&P 500',
  VWCE: 'Global', VWRL: 'Global Dist', VT: 'Global', IWDA: 'MSCI World', EUNL: 'MSCI World', SWDA: 'MSCI World', VTI: 'USA total', VXUS: 'Internacional',
  EQQQ: 'Nasdaq 100', CNDX: 'Nasdaq 100', XNAS: 'Nasdaq 100', QQQ: 'Nasdaq 100', EMIM: 'Emergentes', VUG: 'Growth', SCHD: 'Dividendos', VYM: 'Dividendos',
  IS3N: 'Emergentes', IUSN: 'Small Cap', SPYI: 'ACWI IMI' 
};
  // Nombre corto para la tabla: la lista de la SEC trae el título legal ("Shell plc American Depositary Shares (Each representing…)"); se corta antes de la clase de valor.
  const nombreCorto = (n) => String(n).replace(/\s+(American Depositary|Class [A-Z]|Common Stock|Ordinary Shares|Depositary).*$/i, '');
  function bolsaNombre(tok) {
    if (ETF_CORTO[tok]) return ETF_CORTO[tok];
    const nombre = limpiaNombre(bolsaLista().find(x => x[0] === tok)?.[1] || COINS[tok]?.name || tok);
    const sufijos = new Set(['inc', 'corp', 'corporation', 'co', 'ltd', 'plc', 'holdings', 'common', 'stock', 'ordinary', 'share', 'shares', 'class', 'a', 'b', 'c']);
    return nombre.replace(/[,.]/g, ' ').split(' ').filter(w => w && !sufijos.has(w.toLowerCase())).slice(0, 2).join(' ') || nombre;
  }
  // % que lleva por defecto el núcleo de la bolsa (el resto, a partes iguales entre los satélites). Se cambia aquí y en el editor de la Bolsa.
  const NUCLEO_BOLSA_DEFECTO = 25;
  // % de cada acción sobre el total de bolsa. Sin reparto guardado: el núcleo lleva NUCLEO_BOLSA_DEFECTO % (si solo hay núcleo, todo) y los
  // satélites se reparten el resto a partes iguales. Con reparto guardado: el que fijaste (una acción que aún no está en él cuenta 0 hasta que la repartas).
  function plBolsaActual() {
    const l = bolsaLista(), nuc = bolsaNucleo(), sp = settings.stockSplit || {}, peso = {};
    if (!Object.keys(sp).length) {
      const sats = l.filter(x => x[0] !== nuc).length;
      l.forEach(([t]) => { peso[t] = t === nuc ? (sats ? NUCLEO_BOLSA_DEFECTO : 100) : (100 - NUCLEO_BOLSA_DEFECTO) / sats; });
      return peso;
    }
    l.forEach(([t]) => { peso[t] = (sp[t] ?? 0) * 100; });
    return peso;
  }

  // Bolsa de una plantilla: el dinero se reparte con el reparto de la Bolsa (el del editor del lápiz de la tarjeta: % del núcleo y de cada acción).
  // Si los % guardados no suman 100, se reescalan. Las plantillas con bolsaNucleo fijan el % del núcleo y el resto va a las demás acciones
  // en la proporción que tengas guardada (partes iguales si no hay); "Objetivos" usa el reparto del editor tal cual.
  function bolsaPorPlantilla(strat, usd) {
    const l = bolsaLista().map(x => x[0]), pb = plBolsaActual(), suma = l.reduce((s, t) => s + pb[t], 0);
    const nuc = bolsaNucleo(), sats = l.filter(t => t !== nuc), sumaSats = sats.reduce((s, t) => s + pb[t], 0);
    if (strat.bolsaNucleo != null && l.includes(nuc)) {
      const n = sats.length ? strat.bolsaNucleo / 100 : 1;
      return Object.fromEntries(l.map(t => [t, t === nuc ? usd * n : usd * (1 - n) * (sumaSats > 0 ? pb[t] / sumaSats : 1 / sats.length)]));
    }
    return Object.fromEntries(l.map(t => [t, suma > 0 ? usd * pb[t] / suma : 0]));
  }

  // Plan del mes: de lo que aportas en total al mes (settings.presupuestoMes), lo que se invierte (dcaTarget) se reparte por el ratio y el resto es
  // "Fondo restante" (antes "Ahorro y gastos"): lo que queda de la aportación tras invertir; no es inversión salvo que subas el dinero al mes. Con presupuesto 0 no se muestra el reparto.
  let planMeses = 12;   // meses de la proyección del peso de la bolsa (deslizador; no se guarda)
  function planMesHtml(rc) {
    const inv = settings.dcaTarget || 0, pres = settings.presupuestoMes || 0, e = (eur) => fmtCurrency(eur / EUR_USD);
    const partes = [['Crypto', inv * rc / 100, 'core'], ['Bolsa', inv * (100 - rc) / 100, 'bolsa'], ['Fondo restante', Math.max(pres - inv, 0), 'refugio']];
    const base = Math.max(pres, inv) || 1;
    const detalle = pres > 0 ? `<div class="strat-bar" style="margin-top:10px">${partes.map(([, v, c]) => `<span class="seg seg-${c}" style="width:${v / base * 100}%"></span>`).join('')}</div>
      <div class="strat-head" style="flex-wrap:wrap;gap:4px 12px">${partes.map(([n, v, c]) => `<span class="strat-legend lg-${c}">${n} ${e(v)} · ${(v / base * 100).toFixed(0)} %</span>`).join('')}</div>
      <div class="card-sub">Fondo restante: lo que queda de tu aportación después de invertir. Es para ahorro, gastos y colchón, y si quieres invertir más, sube "Dinero al mes para invertir".</div>
      ${inv > pres ? '<div class="card-sub" style="color:var(--accent-red)">Inviertes más de lo que aportas al mes</div>' : ''}` : '<div class="card-sub">Pon lo que aportas en total al mes para ver cuánto queda para ahorro y gastos</div>';
    return `<div class="card"><div class="card-label">Aportación total del mes (€)</div><div class="add-field"><input type="number" min="0" step="10" data-plan="presupuesto" value="${pres}"></div>${detalle}</div>`;
  }

  function planPanelesHtml() {
    const rc = 100 - (settings.bolsaTarget || 0);
    return `<div class="cards-grid">
        ${planMesHtml(rc)}
        <div class="card"><div class="card-label">Dinero al mes para invertir (€)</div><div class="add-field"><input type="number" min="0" step="10" data-plan="dca" value="${settings.dcaTarget || 0}"></div></div>
        <div class="card"><div class="card-label">Ratio crypto / bolsa</div><input type="range" class="pl-rango" min="0" max="100" step="1" data-plan="rc" value="${rc}">
          <div class="strat-head"><span class="strat-legend lg-core">Crypto ${rc} %</span><span class="strat-legend lg-bolsa">Bolsa ${100 - rc} %</span></div>
          <div class="strat-bar"><span class="seg seg-core" style="width:${rc}%"></span><span class="seg seg-bolsa" style="width:${100 - rc}%"></span></div>
          <div class="pl-chips" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap" title="Un toque para dejar el ratio justo en ese punto de crypto">${[25, 50, 75].map(v => `<button type="button" data-rc-set="${v}" style="cursor:pointer;border:0;font:inherit;font-size:12px;font-weight:600;padding:5px 12px;border-radius:999px;${v === rc ? 'background:var(--accent-green-bg);color:var(--accent-green)' : 'background:var(--bg-input);color:var(--text-secondary)'}">Crypto ${v} %</button>`).join('')}</div></div>
      </div>`;
  }

  function renderPlanPanel() {
    const box = document.getElementById('plan-panel');
    if (!box || typeof Plan === 'undefined') return;
    const p = planInput(), m = Plan.modelo(p), pr = Plan.proyeccion({ ...p, mensual: monthlySplit().totalUsd }, [12, 24]);   // la proyección usa el mes entero
    const rc = p.ratioCrypto, prN = Plan.proyeccion({ ...p, mensual: monthlySplit().totalUsd }, [planMeses]);   // proyección a los meses del deslizador
    // "No en 20 años" no distingue por qué no llega: sin dinero al mes o sin objetivo de bolsa (ratio 100 / 0) nunca habrá reparto que alcanzar.
    const mensualTotal = monthlySplit().totalUsd, sinObjetivoBolsa = rc >= 100 && m.lados.bolsa.valor > 0;
    const llega = pr.llega === 0 ? 'Ya estás' : mensualTotal <= 0 ? 'Sin dinero al mes' : sinObjetivoBolsa ? 'Sin objetivo de bolsa' : pr.llega === null ? 'Más de 20 años' : `${pr.llega} ${pr.llega === 1 ? 'mes' : 'meses'}`;
    const llegaSub = mensualTotal <= 0 ? 'Pon el dinero al mes arriba' : sinObjetivoBolsa ? 'Baja el ratio crypto para fijar un objetivo de bolsa' : `ratio ${rc} / ${100 - rc}, con ${fmtCurrency(mensualTotal)} al mes`;
    // Los cuatro objetivos (Núcleo, Satélites, Refugio y Bolsa) deben sumar 100 %: si al editar uno ya no suman, se dice cuánto suman cada uno y el total.
    const objs = [['Núcleo', settings.coreTarget ?? DEFAULT_CORE_TARGET], ['Satélites', settings.satTarget ?? DEFAULT_SAT_TARGET], ['Refugio', settings.defenseTarget || 0], ['Bolsa', settings.bolsaTarget || 0]];
    const sumaObjs = objs.reduce((s, [, v]) => s + v, 0);
    const avisoObjs = Math.abs(sumaObjs - 100) > 0.05 ? `Tus objetivos suman ${+sumaObjs.toFixed(1)} % y deberían sumar 100 %: ${objs.map(([n, v]) => `${n} ${v} %`).join(' · ')}. Corrige uno de ellos o mueve el ratio de arriba para que se reajusten.` : '';
    const chip = (lado, txt) => `<span class="section-badge" style="${PL_TONO[lado]}white-space:nowrap">${txt}</span>`;
    const lados = Plan.LADOS.map((l) => {
      const L = m.lados[l];
      const filas = L.cubos.map((hj) => `
        <div class="reparto-row ${hj.rec < 0.005 ? 'idle' : ''}">
          <span class="reparto-coin"><span class="token-icon ${PL_ICONO[hj.cubo]}">${PL_NOMBRE[hj.cubo][0]}</span></span>
          <div class="reparto-mid"><span class="reparto-name">${PL_NOMBRE[hj.cubo]}</span>
            <span style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">${chipPesoHtml(hj.peso * 100)}${chipObjetivoHtml(hj.peso * 100, hj.objetivo * 100, '0')}</span>
            ${hj.rec >= 0.005 ? `<span class="card-sub" style="margin:0;color:var(--text-muted)">${planDonde(l, hj.cubo, hj.rec)}</span>` : ''}</div>
          <span class="reparto-amt">${hj.rec >= 0.005 ? fmtCurrency(hj.rec) : '—'}</span></div>`).join('');
      return `<div class="card" style="border-top:3px solid ${PL_COLOR[l]}">
        <div class="strat-head"><span class="strat-name" style="color:${PL_COLOR[l]}">${l === 'crypto' ? 'Crypto' : 'Bolsa'}</span><span style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end">${chipPesoHtml(L.peso * 100)}${chipObjetivoHtml(L.peso * 100, L.objetivo * 100, '0')}</span></div>
        <div class="cosmos-bar-wrap"><div class="progress-bar"><div class="progress-fill" style="width:${Math.min(L.peso * 100, 100)}%;background:${PL_COLOR[l]}"></div><div class="card-bar-mark" style="left:${L.objetivo * 100}%"></div></div></div>
        <div class="card-sub">Este mes: <strong>${fmtCurrency(L.rec)}</strong></div>
        ${L.rec < 0.005 && L.peso > L.objetivo ? '<div style="margin-top:6px"><span style="display:inline-flex;align-items:center;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;background:var(--accent-yellow-bg, rgba(240,185,11,.12));color:var(--accent-yellow);">Este mes no recibe: ya pasa su objetivo</span></div>' : ''}<div class="reparto-group">${filas}</div></div>`;
    }).join('');
    box.innerHTML = `
      ${planPanelesHtml()}
      <div class="cards-grid" style="margin-top:14px">
        <div class="card"><div class="card-label">Cartera</div><div class="card-value">${fmtCurrency(m.total)}</div>
          <div class="pl-chips">${chip('crypto', `Crypto <b>${fmtCurrency(m.lados.crypto.valor)}</b>`)}${chip('bolsa', `Bolsa <b>${fmtCurrency(m.lados.bolsa.valor)}</b>`)}</div></div>
        <div class="card"><div class="card-label">Este mes a crypto</div><div class="card-value" style="color:${PL_COLOR.crypto}">${fmtCurrency(m.lados.crypto.rec)}</div><div class="card-sub">de los ${fmtCurrency(p.mensual)} que te faltan este mes</div></div>
        <div class="card"><div class="card-label">Este mes a bolsa</div><div class="card-value" style="color:${PL_COLOR.bolsa}">${fmtCurrency(m.lados.bolsa.rec)}</div><div class="card-sub">de los ${fmtCurrency(p.mensual)} que te faltan este mes</div></div>
        <div class="card"><div class="card-label">Llegas al ratio en</div><div class="card-value">${llega}</div><div class="card-sub">${llegaSub}</div></div>
      </div>
      ${[avisoObjs, ...m.avisos.filter(x => !(avisoObjs && x.startsWith('Dentro de')))].filter(Boolean).map(x => `<div class="warning-banner">⚠ ${x}</div>`).join('')}
      <div class="card" style="margin-top:12px"><div class="card-label">Peso de la bolsa en la cartera</div>
        <div class="pl-chips" style="margin:6px 0 10px">${chip('crypto', `Crypto <b>${plPct(m.lados.crypto.peso)}</b> → ${plPct(pr.pesos[12].crypto)} en 12 m → ${plPct(pr.pesos[24].crypto)} en 24 m`)}${chip('bolsa', `Bolsa <b>${plPct(m.lados.bolsa.peso)}</b> → ${plPct(pr.pesos[12].bolsa)} en 12 m → ${plPct(pr.pesos[24].bolsa)} en 24 m`)}</div>
        <div class="strat-head"><span>Dentro de <b>${planMeses}</b> ${planMeses === 1 ? 'mes' : 'meses'}</span></div>
        <input type="range" class="pl-rango" min="1" max="36" step="1" data-plan="meses" value="${planMeses}">
        <div class="card-sub">En ${planMeses} ${planMeses === 1 ? 'mes' : 'meses'}: bolsa <strong>${plPct(prN.pesos[planMeses].bolsa)}</strong> · crypto <strong>${plPct(prN.pesos[planMeses].crypto)}</strong> (objetivo de bolsa ${100 - rc} %). ${prN.llega === 0 ? 'Ya estás en el ratio.' : prN.llega === null ? 'No llegas al ratio en 20 años.' : `Llegas al ratio en ${prN.llega} ${prN.llega === 1 ? 'mes' : 'meses'}.`} Sin contar variaciones de precio.</div></div>
      <div class="cards-grid">${lados}</div>`;
  }

  function onPlanPanelChange(e) {
    const k = e.target.dataset?.plan;
    if (!k) return;
    const num = (i) => Math.max(parseFloat(i.value) || 0, 0);
    if (k === 'dca') settings.dcaTarget = num(e.target);
    else if (k === 'presupuesto') settings.presupuestoMes = num(e.target);
    else if (k === 'meses') planMeses = Math.min(Math.max(Math.round(num(e.target)), 1), 36);
    else if (k === 'rc') { settings.bolsaTarget = 100 - Math.min(num(e.target), 100); fitTargetsTo100(); }   // el ratio fija la bolsa y los otros tres se reajustan, como con el lápiz de Bolsa
    persist();
    render();
  }

  function renderReparto() {
    renderPlanPanel();
    const split = monthlySplit(), monthlyUsd = split.cryptoUsd, bolsaUsd = split.bolsaUsd;   // bolsaUsd 0 = sin objetivo de bolsa
    const badge = document.getElementById('reparto-amount-badge');
    if (badge) badge.textContent = `${fmtCurrency(split.totalUsd)}/mes`;

    const stratWrap = document.getElementById('reparto-strategies');
    if (stratWrap) {
      stratWrap.innerHTML = Object.entries(STRATEGIES).map(([key, s]) => {
        const name = key.charAt(0).toUpperCase() + key.slice(1);
        const r = computeReparto(s);
        // Cabecera (números y barra): los % fijos de la plantilla o, en "objetivos", los que salen hoy.
        const share = (usd) => r.monthlyUsd > 0 ? Math.round(usd / r.monthlyUsd * 100) : 0;
        const mix = s.byTargets ? { refugio: share(r.toRefugio), core: share(r.toCore), satelites: share(r.toSat) } : s;
        // Progreso actual de cada token respecto a su objetivo
        const coreTotal = getCoreTokens().reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0);
        const satTotal  = getSatTokens().reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0);
        const invTotal  = getInvestedValue();
        const defFrac   = (settings.defenseTarget || 0) / 100;

        function rowProgress(token) {
          const val = getAssetValue(portfolio.find(a => a.token === token));
          if (settings.coreSplit[token] > 0) return coreTotal > 0 ? Math.min((val / coreTotal) / settings.coreSplit[token], 1) : 0;
          if (getRefugioTokens().includes(token)) return defFrac > 0 && invTotal > 0 ? Math.min((val / invTotal) / defFrac, 1) : 0;
          const split = settings.satSplit[token];
          return (split > 0 && satTotal > 0) ? Math.min((val / satTotal) / split, 1) : 0;
        }

        const satRows = getSatTokens().map(tok => {
          const c = COINS[tok] || { cssClass: tok.toLowerCase() };
          const amount = r.satAlloc?.[tok] ?? 0;
          return { token: tok, cssClass: c.cssClass, amount, label: tok };
        });
        const coreRows = getCoreTokens().map(tok => ({ token: tok, cssClass: (COINS[tok] || { cssClass: tok.toLowerCase() }).cssClass, amount: r.coreAlloc?.[tok] ?? 0, label: tok }));
        const rows = [
          ...coreRows,
          ...getRefugioTokens().map(t => ({ token: t, cssClass: (COINS[t] || {}).cssClass || t.toLowerCase(), amount: r.toRefugio * (getRefugioSplit()[t] || 0), label: t })),
          ...satRows,
        ];
        const detail = rows.map(row => {
          const on = row.amount >= 0.01;
          const prog = rowProgress(row.token);
          const pct = (prog * 100).toFixed(0);
          const barColor = prog >= 1 ? 'var(--accent-green)' : prog >= 0.8 ? 'var(--accent-yellow)' : 'var(--accent-blue)';
          return repartoRowHtml({ icon: iconHtml(row.token, row.cssClass, ICON_SIZE), label: row.label, amountText: on ? fmtCurrency(row.amount) : `${pct}%`, pct, barColor, idle: !on });
        }).join('');
        const bAmt = bolsaPorPlantilla(s, r.bolsaUsd), bNuc = bolsaNucleo();
        const stockRows = bolsaLista().length ? bolsaLista().map(([tok, name, css]) => repartoRowHtml({ icon: iconHtml(tok, css, ICON_SIZE), label: name + (tok === bNuc ? ' · núcleo' : ''), amountText: fmtCurrency(bAmt[tok]) })).join('')
          : '<div class="card-sub" style="padding:8px 12px">Añade acciones con el buscador del botón + para repartir la bolsa.</div>';
        return `
          <details class="strat-block ${key === settings.strategy ? 'active' : ''}" data-strat="${key}" open>
            <summary class="strat-sum">
              <div class="strat-head">
                <span class="strat-name">${name}</span>
                <span class="strat-head-right">
                  <span class="strat-legend"><span class="lg-refugio">${mix.refugio}</span> · <span class="lg-core">${mix.core}</span> · <span class="lg-sat">${mix.satelites}</span></span>
                  <svg class="strat-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </span>
              </div>
              <div class="strat-bar">
                <span class="seg seg-refugio" style="width:${mix.refugio}%"></span>
                <span class="seg seg-core" style="width:${mix.core}%"></span>
                <span class="seg seg-sat" style="width:${mix.satelites}%"></span>
              </div>
            </summary>
            <div class="reparto-list">${settings.bolsaTarget > 0 ? repartoGroupHtml('crypto', 'Crypto', r.monthlyUsd, detail) + repartoGroupHtml('bolsa', 'Bolsa', r.bolsaUsd, stockRows) : detail}</div>
          </details>`;
      }).join('');
    }
    if (stratWrap && !stratWrap.dataset.bound) {
      stratWrap.dataset.bound = '1';
      // Clic en una plantilla la marca como la tuya (se guarda y viaja por el gist),
      // sin re-renderizar para no cerrar los desplegables que tengas abiertos.
      stratWrap.addEventListener('click', (e) => {
        if (e.target.closest('.reparto-group-sum')) return;   // plegar/desplegar un grupo no elige la plantilla
        const block = e.target.closest('.strat-block');
        if (!block) return;
        settings.strategy = block.dataset.strat;
        persist();
        stratWrap.querySelectorAll('.strat-block').forEach(b => b.classList.toggle('active', b === block));
      });
      // `toggle` no burbujea: se escucha en captura para recordar qué grupos tienes abiertos.
      stratWrap.addEventListener('toggle', (e) => {
        const g = e.target.dataset && e.target.dataset.g;
        if (g) { e.target.open ? REPARTO_OPEN.add(g) : REPARTO_OPEN.delete(g); }
      }, true);
    }
  }

  function editDcaTarget() {
    const cur = settings.dcaTarget;
    const input = prompt('Dinero mensual para invertir, crypto y bolsa (en €):', cur);
    if (input === null) return;
    const val = parseFloat(String(input).replace(',', '.'));
    if (isNaN(val) || val < 0) return;
    settings.dcaTarget = val;
    persist();
    render();
  }

  // Ajusta Núcleo, Satélites y Refugio en proporción para que, con la Bolsa, los cuatro objetivos sumen 100 %.
  // El reparto interno de cada cubo (BTC/ETH, satélites) no se toca. El redondeo lo absorbe el núcleo.
  function fitTargetsTo100() {
    const libre = 100 - (settings.bolsaTarget || 0);
    const actual = [settings.coreTarget ?? DEFAULT_CORE_TARGET, settings.satTarget ?? DEFAULT_SAT_TARGET, settings.defenseTarget || 0];
    const suma = actual.reduce((s, v) => s + v, 0);
    if (suma <= 0) return;   // nada que repartir
    const nuevo = actual.map(v => Math.round(v * libre / suma));
    nuevo[0] += libre - nuevo.reduce((s, v) => s + v, 0);
    [settings.coreTarget, settings.satTarget, settings.defenseTarget] = nuevo;
  }

  function editBolsaTarget() {
    openBucketEditModal({ title: 'Bolsa', targetKey: 'bolsaTarget', splitKey: 'stockSplit', defaultTarget: 0, color: 'var(--accent-teal)', stock: true });
  }

  function editDefenseTarget() {
    openBucketEditModal({ title: 'Refugio', targetKey: 'defenseTarget', splitKey: 'refugioSplit', defaultTarget: DEFAULT_DEFENSE_TARGET, color: 'var(--accent-blue)' });
  }

  // Modal de edición de cubo: % objetivo + tokens con sus % internos
  function openBucketEditModal({ title, targetKey, splitKey, defaultTarget, color, stock = false }) {
    const curTarget = settings[targetKey] ?? defaultTarget;
    // Bolsa (stock): las acciones salen de tu lista (bolsaLista) con su % (stockSplit) y la ★ marca el núcleo
    const curSplit  = stock ? Object.fromEntries(Object.entries(plBolsaActual()).map(([t, p]) => [t, p / 100])) : splitKey === 'refugioSplit' ? { ...getRefugioSplit() } : { ...(settings[splitKey] || {}) };
    let nucleo = stock ? bolsaNucleo() : null;

    const ov = document.createElement('div');
    ov.className = 'modal-overlay open';
    ov.innerHTML = `
      <div class="modal" style="max-width:440px;">
        <div class="add-modal-head">
          <h3 style="color:${color};margin:0;">${title}</h3>
          <button type="button" class="modal-close" aria-label="Cerrar">&times;</button>
        </div>

        <div style="padding:0 24px 24px;">

          <div style="margin-top:20px;">
            <label style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);display:block;margin-bottom:10px;">% objetivo del cubo en la cartera</label>
            <div style="display:flex;align-items:center;gap:10px;">
              <input type="number" id="bucket-target" min="0" max="100" step="1" value="${curTarget}"
                style="width:80px;background:var(--bg-input);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:22px;font-weight:700;padding:8px 12px;outline:none;text-align:center;">
              <span style="color:var(--text-muted);font-size:18px;">%</span>
            </div>
          </div>

          <div style="margin-top:24px;">
            <label style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);display:block;margin-bottom:10px;">${stock ? 'Acciones y reparto interno (★ marca el núcleo)' : 'Monedas y reparto interno'}</label>
            <div style="position:relative;margin-bottom:12px;">
              <div class="search-wrap" style="cursor:text;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input type="text" id="bucket-search" class="tx-search" placeholder="${stock ? 'Añadir acción o ETF (p. ej. VUAA, NVDA)…' : 'Añadir moneda...'}" style="width:100%;">
                <svg id="bucket-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color:var(--text-muted);flex-shrink:0;cursor:pointer;"><polyline points="6 9 12 15 18 9"/></svg>
              </div>
              <div id="bucket-suggestions" style="display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:200;background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);max-height:180px;overflow-y:auto;box-shadow:0 8px 24px rgba(0,0,0,.4);"></div>
            </div>
            <div id="bucket-tokens" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--text-muted);margin-top:20px;padding-top:16px;border-top:1px solid var(--border);">
            <span>Total asignado: <strong id="bucket-total" style="color:var(--text-primary);font-size:14px;">0%</strong></span>
            <span id="bucket-warn" style="color:var(--accent-red);display:none;font-weight:600;">Debe sumar 100%</span>
          </div>

          <div class="sync-actions" style="margin-top:20px;">
            <button type="button" id="bucket-save" class="add-submit">Guardar</button>
            <button type="button" class="add-cancel modal-close">Cancelar</button>
          </div>

        </div>
      </div>`;
    document.body.appendChild(ov);

    const close = () => ov.remove();
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('.modal-close')) close(); });

    // tokens actualmente en el split
    const tokenMap = { ...curSplit }; // token → fracción
    const borrados = new Set();       // activos sin posición que se quitan de la lista al pulsar Guardar

    function renderTokens() {
      const total = Object.values(tokenMap).reduce((s, v) => s + v * 100, 0);
      document.getElementById('bucket-total').textContent = `${Math.round(total)}%`;
      document.getElementById('bucket-warn').style.display = Math.abs(total - 100) > 1 && Object.keys(tokenMap).length > 0 ? '' : 'none';
      document.getElementById('bucket-tokens').innerHTML = (stock ? Object.entries(tokenMap).sort((x, y) => (y[0] === nucleo) - (x[0] === nucleo)) : Object.entries(tokenMap)).map(([tok, frac]) => `
        <div style="display:flex;align-items:center;gap:12px;background:var(--bg-input);border-radius:var(--radius-sm);padding:10px 14px;">
          ${iconHtml(tok, COINS[tok]?.cssClass || '', 26)}
          <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;font-size:14px;" title="${stock ? bolsaLista().find(x => x[0] === tok)?.[1] || tok : tok}">${tok}${stock ? ` <span style="font-weight:400;font-size:12px;color:var(--text-muted);">${bolsaNombre(tok)}${tok === nucleo ? ' · núcleo' : ''}</span>` : ''}</span>
          <input type="number" min="0" max="100" step="1" value="${Math.round(frac * 100)}"
            data-tok="${tok}"
            style="width:64px;background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:15px;font-weight:600;padding:5px 10px;outline:none;text-align:center;">
          <span style="color:var(--text-muted);font-size:13px;">%</span>
          ${stock ? `<button type="button" class="tx-btn" data-star="${tok}" title="Marcar como núcleo de la bolsa" style="width:34px;padding:0;text-align:center;${tok === nucleo ? 'color:var(--accent-yellow);' : ''}">${tok === nucleo ? '★' : '☆'}</button>` : ''}
          ${stock && tok === 'SP' ? '' : `<button type="button" class="tx-btn tx-del" data-remove="${tok}" title="${stock ? 'Eliminar de mi lista' : 'Quitar'}" aria-label="Quitar">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
          </button>`}
        </div>`).join('');

      // eventos de los inputs y botones de borrar
      document.querySelectorAll('#bucket-tokens input[data-tok]').forEach(inp => {
        inp.addEventListener('input', () => {
          tokenMap[inp.dataset.tok] = parseFloat(inp.value) / 100 || 0;
          const t = Object.values(tokenMap).reduce((s, v) => s + v * 100, 0);
          document.getElementById('bucket-total').textContent = `${Math.round(t)}%`;
          document.getElementById('bucket-warn').style.display = Math.abs(t - 100) > 1 && Object.keys(tokenMap).length > 0 ? '' : 'none';
        });
      });
      document.querySelectorAll('#bucket-tokens button[data-remove]').forEach(btn => {
        btn.addEventListener('click', () => {
          const tok = btn.dataset.remove;
          if (!stock) { delete tokenMap[tok]; renderTokens(); return; }   // crypto: solo sale del reparto
          if (portfolio.some(a => a.token === tok)) {   // con posición no se puede quitar de la lista
            alert(`Tienes posición en ${tok}: no se puede quitar de la lista. Ponle 0% si no quieres asignarle dinero.`);
            return;
          }
          if (!confirm(`¿Eliminar ${tok} de tu lista de bolsa? No tienes posición.`)) return;
          borrados.add(tok); delete tokenMap[tok]; renderTokens();
        });
      });
      document.querySelectorAll('#bucket-tokens [data-star]').forEach(b => {
        b.addEventListener('click', () => {
          const nuevo = b.dataset.star;
          if (nuevo !== nucleo) {   // hereda el % más alto: intercambia con quien lo tenga (a igualdad, con el núcleo de antes)
            const claves = Object.keys(tokenMap);
            const top = claves.reduce((m, t) => tokenMap[t] > tokenMap[m] ? t : m, claves.includes(nucleo) ? nucleo : claves[0]);
            if (top !== nuevo) { const tmp = tokenMap[top]; tokenMap[top] = tokenMap[nuevo]; tokenMap[nuevo] = tmp; }
            nucleo = nuevo;
          }
          renderTokens();
        });
      });
    }
    renderTokens();

    // buscador + desplegable
    const searchEl  = document.getElementById('bucket-search');
    const sugEl     = document.getElementById('bucket-suggestions');
    const portfolioTokens = portfolio.map(a => a.token);
    const allTokens = [...new Set([...portfolioTokens, ...Object.keys(COINS)])];

    // Bolsa: el buscador de acciones (el mismo del botón +); al elegir una se registra en tu lista de acciones
    const sugDatos = {};
    let esperaSug;
    function showStockSuggestions(q) {
      clearTimeout(esperaSug);
      const pintar = (lista) => {
        lista.forEach(c => { sugDatos[c.symbol] = c; });
        if (!lista.length) { sugEl.style.display = 'none'; return; }
        sugEl.style.display = '';
        sugEl.innerHTML = lista.map(c => {
          const sym = c.symbol, nombre = limpiaNombre(c.name || ''), yaEsta = tokenMap[sym] != null;
          return `<div data-add="${sym}" style="display:flex;align-items:center;gap:10px;padding:9px 14px;cursor:pointer;opacity:${yaEsta ? '.45' : '1'};">
            ${iconHtml(sym, COINS[sym]?.cssClass || 'stk', 22)}
            <span style="font-size:13px;font-weight:600;">${sym}</span>
            <span style="font-size:11px;color:var(--text-muted);margin-left:auto;">${nombre}</span>
            ${yaEsta ? '<span style="font-size:10px;color:var(--text-muted);">ya añadida</span>' : ''}
          </div>`;
        }).join('');
        sugEl.querySelectorAll('[data-add]').forEach(el => {
          el.addEventListener('mouseenter', () => el.style.background = 'var(--bg-input)');
          el.addEventListener('mouseleave', () => el.style.background = '');
          el.addEventListener('mousedown', e => {
            e.preventDefault();
            const c = sugDatos[el.dataset.add], sym = c.symbol;
            if (COINS[sym] && COINS[sym].kind !== 'stock') return;   // ese símbolo ya es una moneda crypto
            if (!settings.customStocks?.[sym] && sym !== 'SP') {   // también si lo quitaste de la lista: se puede volver a añadir
              const previo = settings.customStocks;
              settings.customStocks = Object.assign({}, previo, { [sym]: { name: c.name } });
              registerCustomStocks();
              if (!COINS[sym]) { settings.customStocks = previo; return; }   // rechazada: no se guarda
              persist();
            }
            if (tokenMap[sym] == null) tokenMap[sym] = 0;
            searchEl.value = ''; sugEl.style.display = 'none';
            renderTokens();
          });
        });
      };
      if (!q) { pintar(bolsaLista().map(([t, n]) => ({ symbol: t, name: n }))); return; }
      esperaSug = setTimeout(async () => { try { pintar(await searchStocks(q)); } catch (e) { sugEl.style.display = 'none'; } }, 400);
    }

    function showSuggestions(q) {
      if (stock) { showStockSuggestions(q); return; }
      const matches = q
        ? allTokens.filter(t => t.includes(q) || (COINS[t]?.name || '').toUpperCase().includes(q)).slice(0, 10)
        : portfolioTokens.slice(0, 10);   // sin texto → monedas del portfolio
      if (!matches.length) { sugEl.style.display = 'none'; return; }
      sugEl.style.display = '';
      sugEl.innerHTML = matches.map(t => {
        const inMap = !!tokenMap[t];
        return `<div data-add="${t}" style="display:flex;align-items:center;gap:10px;padding:9px 14px;cursor:pointer;opacity:${inMap ? '.45' : '1'};">
          ${iconHtml(t, COINS[t]?.cssClass || '', 22)}
          <span style="font-size:13px;font-weight:600;">${t}</span>
          <span style="font-size:11px;color:var(--text-muted);margin-left:auto;">${COINS[t]?.name || ''}</span>
          ${inMap ? '<span style="font-size:10px;color:var(--text-muted);">ya añadida</span>' : ''}
        </div>`;
      }).join('');
      sugEl.querySelectorAll('[data-add]').forEach(el => {
        el.addEventListener('mouseenter', () => el.style.background = 'var(--bg-input)');
        el.addEventListener('mouseleave', () => el.style.background = '');
        el.addEventListener('mousedown', e => {
          e.preventDefault();
          if (!tokenMap[el.dataset.add]) tokenMap[el.dataset.add] = 0;
          searchEl.value = '';
          sugEl.style.display = 'none';
          renderTokens();
        });
      });
    }

    const chevronEl = document.getElementById('bucket-chevron');

    searchEl.addEventListener('input', () => showSuggestions(searchEl.value.trim().toUpperCase()));
    chevronEl.addEventListener('click', () => {
      if (sugEl.style.display === 'none') showSuggestions(searchEl.value.trim().toUpperCase());
      else sugEl.style.display = 'none';
    });
    document.addEventListener('click', e => {
      if (!sugEl.contains(e.target) && e.target !== searchEl && e.target !== chevronEl) sugEl.style.display = 'none';
    });

    // guardar
    document.getElementById('bucket-save').addEventListener('click', () => {
      const target = parseFloat(document.getElementById('bucket-target').value);
      if (isNaN(target) || target < 0 || target > 100) return;
      const total = Object.values(tokenMap).reduce((s, v) => s + v * 100, 0);
      if (Object.keys(tokenMap).length > 0 && Math.abs(total - 100) > 1) {
        document.getElementById('bucket-warn').style.display = '';
        return;
      }
      const solapan = splitKey === 'refugioSplit' ? Object.keys(tokenMap).filter(t => settings.coreSplit?.[t] != null || settings.satSplit?.[t] != null) : [];
      if (solapan.length) { alert(`${solapan.join(', ')} ya están en Núcleo o Satélites: muévelas desde su ficha (sección Cubo) para que no cuenten dos veces.`); return; }
      settings[targetKey] = target;
      settings[splitKey]  = { ...tokenMap };
      if (stock) {   // el núcleo de la bolsa y, si con la bolsa los objetivos ya no suman 100, los otros tres se reajustan en proporción
        borrados.forEach(t => { if (settings.customStocks) delete settings.customStocks[t]; });   // solo al Guardar: Cancelar no borra nada
        settings.bolsaCore = borrados.has(nucleo) ? null : nucleo;
        const suma = (settings.coreTarget ?? DEFAULT_CORE_TARGET) + (settings.satTarget ?? DEFAULT_SAT_TARGET) + (settings.defenseTarget || 0) + target;
        if (Math.abs(suma - 100) > 0.05) fitTargetsTo100();
      }
      persist();
      render();
      close();
    });
  }

  function editCoreTarget() {
    openBucketEditModal({ title: 'Núcleo', targetKey: 'coreTarget', splitKey: 'coreSplit', defaultTarget: DEFAULT_CORE_TARGET, color: 'var(--accent-green)' });
  }

  function editSatTarget() {
    openBucketEditModal({ title: 'Satélites', targetKey: 'satTarget', splitKey: 'satSplit', defaultTarget: DEFAULT_SAT_TARGET, color: 'var(--accent-yellow)' });
  }

  // Mes al que se imputa una compra: del día 28 en adelante cuenta ya como gasto
  // del mes siguiente. La fecha guardada del movimiento no cambia.
  const DCA_CUTOFF_DAY = 27;
  function dcaMonthKey(isoDate) {
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const first = new Date(y, m - 1 + (d > DCA_CUTOFF_DAY ? 1 : 0), 1);
    return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`;
  }

  function renderDcaSummary() {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const monthKey = dcaMonthKey(today);
    const [keyYear, keyMonth] = monthKey.split('-');
    const period = new Date(keyYear, keyMonth - 1);   // mes que se está llenando (no siempre el del calendario)
    const dcaTargetEur = settings.dcaTarget;   // objetivo en €

    const monthBuys = transactions
      .filter(tx => dcaMonthKey(tx.date) === monthKey && tx.type === 'Compra' && tx.totalUsd > 0);
    const investedUsd = monthBuys.reduce((sum, tx) => sum + tx.totalUsd, 0);
    const investedEur = monthBuys.reduce((sum, tx) => sum + tx.totalEur, 0);   // euros exactos tecleados
    const sp = monthlySplit();   // con objetivo de bolsa, el total se desglosa en crypto y bolsa
    const bolsaBoughtEur = monthBuys.filter(tx => COINS[tx.token]?.kind === 'stock').reduce((sum, tx) => sum + tx.totalEur, 0);

    const invested = currency === 'EUR' ? investedEur : investedUsd;
    const target = currency === 'EUR' ? dcaTargetEur : dcaTargetEur / EUR_USD;
    const pct = target > 0 ? Math.min((invested / target) * 100, 100) : 0;
    const remaining = Math.max(target - invested, 0);
    const symFmt = (v, d = 2) => currency === 'EUR' ? fmt(v, d) + ' €' : '$' + fmt(v, d);

    // Cabecera: objetivo siempre en € (es como lo piensa el usuario).
    const headerDca = document.getElementById('header-dca');
    if (headerDca) headerDca.textContent = `${fmt(dcaTargetEur, 0)} €`;

    const el = document.getElementById('dca-summary');
    if (!el) return;
    el.innerHTML = `
      <div class="dca-top">
        <span class="dca-month">${period.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</span>
      </div>
      <div class="dca-amount">
        <span class="dca-invested">${symFmt(invested)}</span>
        <span class="dca-target">de ${symFmt(target)}</span>
      </div>
      <div class="dca-bar">
        <div class="dca-fill ${pct >= 100 ? 'complete' : ''}" style="width:${pct}%"></div>
      </div>
      <div class="dca-footer">
        ${pct >= 100
          ? '<span class="positive">✓ Mes completo</span>'
          : `<span style="color:var(--text-muted)">Faltan ${symFmt(remaining)}</span>`}
      </div>
      ${settings.bolsaTarget > 0 ? `<div class="dca-footer" style="color:var(--text-muted)">Crypto ${symFmt(currency === 'EUR' ? investedEur - bolsaBoughtEur : (investedEur - bolsaBoughtEur) / EUR_USD)} de ${symFmt(currency === 'EUR' ? sp.cryptoUsd * EUR_USD : sp.cryptoUsd)} · <span style="color:var(--accent-teal)">Bolsa ${symFmt(currency === 'EUR' ? bolsaBoughtEur : bolsaBoughtEur / EUR_USD)} de ${symFmt(currency === 'EUR' ? sp.bolsaUsd * EUR_USD : sp.bolsaUsd)}</span></div>` : ''}
    `;
    const amountEl = document.getElementById('dca-amount');
    if (amountEl) amountEl.addEventListener('click', editDcaTarget);
  }

  function renderCosmosBar() {
    const cosmosPct = getCosmosPct() * 100;
    const bar = document.getElementById('cosmos-bar-fill');
    const label = document.getElementById('cosmos-bar-label');
    const banner = document.getElementById('cosmos-warning');
    if (!bar || !label) return;

    const satTarget = settings.satTarget ?? DEFAULT_SAT_TARGET;
    const satRatio = satTarget > 0 ? cosmosPct / satTarget : 1;

    // Igual que Núcleo, Refugio y Bolsa: verde si llega al objetivo o lo supera; amarillo, naranja o rojo según lo lejos que esté.
    const barCol = barColor(satRatio, '#0ecb81');

    bar.style.width = `${Math.min(cosmosPct, 100)}%`;
    bar.style.background = barCol;
    bar.className = 'progress-fill';
    setBarMark('cosmos-bar-wrap', cosmosTopPct() * 100);

    label.textContent = `Objetivo ${satTarget}%`;
    label.className = 'cosmos-label';
    label.style.color = barCol;
    if (banner) banner.style.display = 'none';
  }

  function renderAssetTable() {
    const tbody = document.getElementById('asset-tbody');
    const total = getTotalPortfolioValue();

    const hiddenCount = portfolio.filter(a => a.hidden).length;
    const visible = portfolio.filter(a => showHidden || !a.hidden);

    const badge = document.getElementById('asset-count-badge');
    if (badge) badge.textContent = `${portfolio.length} activo${portfolio.length === 1 ? '' : 's'}`;
    const sorted = [...visible].sort((a, b) => getAssetValue(b) - getAssetValue(a));

    const rowHtml = (asset, i) => {
      const p = precioUsd(asset);
      const change = prices[asset.token]?.change24h || 0;
      const value = getAssetValue(asset);
      const pnl = getAssetPnl(asset);
      const pnlPct = asset.costUsd > 0 ? pnl / asset.costUsd : 0;
      const weight = total > 0 ? value / total : 0;

      return `
        <tr data-token="${asset.token}" class="fade-in-up" style="cursor:pointer;animation-delay:${i * 0.06}s;${asset.hidden ? 'opacity:0.45;' : ''}">
          <td>
            <div class="token-cell">
              ${iconHtml(asset.token, asset.cssClass, ICON_SIZE)}
              <div>
                <div class="token-name" title="${asset.name}">${nombreCorto(asset.name)}${asset.hidden ? ' <span class="hidden-tag">oculta</span>' : ''}</div>
                <div class="token-symbol">${asset.token}</div>
              </div>
            </div>
          </td>
          <td class="text-right">${fmtQty(asset.qty, asset.token, asset.token === 'BTC' ? 8 : 4)}</td>
          <td class="text-right">${fmtCurrency(p)}</td>
          <td class="text-right ${pnlClass(change / 100)}">${change >= 0 ? '+' : ''}${change.toFixed(2)}%</td>
          <td>${renderSparkline(asset.token, change >= 0)}</td>
          <td class="text-right">${fmtCurrency(value)}</td>
          <td class="text-right ${pnlClass(pnl)}">${fmtCurrency(pnl)}</td>
          <td class="text-right ${pnlClass(pnlPct)}">${fmtPct(pnlPct)}</td>
          <td class="text-right">${(weight * 100).toFixed(1)}%</td>
        </tr>
      `;
    };
    // Con acciones en la cartera se ven dos carteras independientes (Crypto y Bolsa), cada una con su subtotal; el total sigue sumando las dos.
    // El subtotal (importe, nº de activos y % de cartera) cuenta TODAS las posiciones del grupo, también las ocultas (ocultar es solo de la vista
    // y no cambia el valor, como el total de la cabecera); la lista de filas de abajo enseña solo las visibles.
    const grupoHtml = (nombre, color, lista, todas) => {
      const v = todas.reduce((s, a) => s + getAssetValue(a), 0);
      return `<tr class="asset-group-row"><td colspan="9"><span class="asset-group-name" style="color:${color}">${nombre}</span>
        <span>${todas.length} activo${todas.length === 1 ? '' : 's'} · ${fmtCurrency(v)} · ${total > 0 ? (v / total * 100).toFixed(1) : '0.0'}% de la cartera</span></td></tr>`;
    };
    const cryptoList = sorted.filter(a => a.kind !== 'stock'), bolsaList = sorted.filter(a => a.kind === 'stock');
    const cryptoTodas = portfolio.filter(a => a.kind !== 'stock'), bolsaTodas = portfolio.filter(a => a.kind === 'stock');   // con las ocultas, para los subtotales
    // Con acciones hay un selector Crypto | Bolsa (como en las demás secciones): la tabla enseña solo el grupo elegido; el % de cartera sigue siendo sobre el total y cada botón dice cuánto hay en su grupo.
    const g = pintaSelector('seg-cart', 'cart', cryptoList.length > 0, bolsaList.length > 0);
    const segCart = document.getElementById('seg-cart');
    if (segCart) {
      const suma = l => fmtCurrency(l.reduce((s, a) => s + getAssetValue(a), 0));
      segCart.querySelector('[data-g="crypto"]').textContent = `Crypto · ${suma(cryptoTodas)}`;
      segCart.querySelector('[data-g="bolsa"]').textContent = `Bolsa · ${suma(bolsaTodas)}`;
    }
    tbody.innerHTML = bolsaList.length
      ? (g === 'bolsa' ? [['Bolsa', 'var(--accent-teal)', bolsaList, bolsaTodas]] : [['Crypto', 'var(--accent-green)', cryptoList, cryptoTodas]])
          .filter(x => x[2].length).map(([n, col, l, todas]) => grupoHtml(n, col, l, todas) + l.map(rowHtml).join('')).join('')
      : sorted.map(rowHtml).join('');

    if (hiddenCount > 0) {
      tbody.innerHTML += `
        <tr class="asset-hidden-toggle">
          <td colspan="9" style="text-align:center;padding:12px;">
            <button type="button" id="toggle-hidden-btn" class="link-btn">
              ${showHidden ? 'Ocultar de nuevo' : `Ver ${hiddenCount} moneda${hiddenCount > 1 ? 's' : ''} oculta${hiddenCount > 1 ? 's' : ''}`}
            </button>
          </td>
        </tr>`;
      const tbtn = document.getElementById('toggle-hidden-btn');
      if (tbtn) tbtn.addEventListener('click', () => { showHidden = !showHidden; renderAssetTable(); });
    }

    setTimeout(drawSparklines, 50);
  }

  // Todas las acciones llevan el mismo color turquesa: en una rosca no se distinguirían, así que la de la Bolsa usa esta paleta.
  const PALETA_BOLSA = ['#2dd4bf', '#38bdf8', '#a78bfa', '#f472b6', '#fbbf24', '#34d399', '#fb923c', '#94a3b8'];

  // Una rosca con su lista para un grupo de la cartera (Crypto o Bolsa). Devuelve la gráfica nueva (o null si el grupo está vacío).
  function dibujaDistribucion(lista, canvasId, listId, anterior, paleta) {
    const segments = lista.map((a, i) => ({ token: a.token, value: getAssetValue(a), color: paleta ? paleta[i % paleta.length] : a.color }));
    segments.sort((x, y) => y.value - x.value);
    if (paleta) segments.forEach((s, i) => { s.color = paleta[i % paleta.length]; });   // el color sigue el orden por valor
    const total = segments.reduce((sum, s) => sum + s.value, 0);

    if (anterior) anterior.destroy();
    const lis = document.getElementById(listId);
    if (segments.length === 0) { if (lis) lis.innerHTML = ''; return null; }
    const ctx = document.getElementById(canvasId).getContext('2d');

    // Borde de los segmentos = fondo de la tarjeta; hover = texto principal.
    const csA = getComputedStyle(document.body);
    const segBorder = csA.getPropertyValue('--bg-secondary').trim() || '#1e2329';
    const segHover = csA.getPropertyValue('--text-primary').trim() || '#eaecef';

    const grafica = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: segments.map(s => s.token),
        datasets: [{
          data: segments.map(s => s.value),
          backgroundColor: segments.map(s => s.color),
          borderColor: segBorder,
          borderWidth: 3,
          hoverBorderColor: segHover,
          hoverBorderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        cutout: '65%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#2b3139',
            titleColor: '#eaecef',
            bodyColor: '#eaecef',
            borderColor: '#363c45',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => {
                const pct = ((ctx.raw / total) * 100).toFixed(1);
                return ` ${ctx.label}: ${fmtCurrency(ctx.raw)} (${pct}%)`;
              },
            },
          },
        },
      },
    });

    lis.innerHTML = segments.map(s => {
      const pct = total > 0 ? (s.value / total) * 100 : 0;
      return `
        <div class="allocation-item">
          <div class="allocation-item-left">
            <div class="allocation-dot" style="background:${s.color}"></div>
            <span class="token-name">${s.token}</span>
          </div>
          <div style="display:flex;align-items:center;gap:12px;">
            <span class="allocation-pct">${pct.toFixed(1)}%</span>
            <span style="color:var(--text-secondary);font-size:13px;">${fmtCurrency(s.value)}</span>
          </div>
        </div>
      `;
    }).join('');
    return grafica;
  }

  // Selector Crypto / Bolsa de una sección (Distribución, Evolución): solo se ve si hay de las dos cosas; devuelve el grupo que toca mostrar.
  function pintaSelector(id, seccion, hayCrypto, hayBolsa) {
    let g = grupoVista[seccion];
    if (g === 'bolsa' && !hayBolsa) g = 'crypto';
    if (g === 'crypto' && !hayCrypto && hayBolsa) g = 'bolsa';
    const seg = document.getElementById(id);
    if (seg) {
      seg.hidden = !(hayCrypto && hayBolsa);
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.g === g));
    }
    return g;
  }

  // Distribución: Crypto y Bolsa son dos carteras; con acciones hay un selector y se dibuja solo la elegida. El % es dentro de su grupo.
  function renderAllocation() {
    const visibles = portfolio.filter(a => !a.hidden);
    const crypto = visibles.filter(a => a.kind !== 'stock'), bolsa = visibles.filter(a => a.kind === 'stock');
    const hayBolsa = bolsa.length > 0, hayCrypto = crypto.length > 0;
    const g = pintaSelector('seg-dist', 'dist', hayCrypto, hayBolsa);
    document.getElementById('allocation-crypto').hidden = g === 'bolsa';   // primero se muestra el bloque y luego se dibuja: una gráfica creada en un bloque oculto sale con otro tamaño
    document.getElementById('allocation-bolsa').hidden = g !== 'bolsa';
    chartInstance = dibujaDistribucion(g === 'crypto' ? crypto : [], 'allocation-chart', 'allocation-list', chartInstance);
    chartBolsaInstance = dibujaDistribucion(g === 'bolsa' ? bolsa : [], 'allocation-chart-bolsa', 'allocation-list-bolsa', chartBolsaInstance, PALETA_BOLSA);

    const totalVisible = visibles.reduce((s, a) => s + getAssetValue(a), 0);
    const titulo = (id, nombre, color, lista) => {
      const e = document.getElementById(id), v = lista.reduce((s, a) => s + getAssetValue(a), 0);
      e.hidden = !(hayBolsa && hayCrypto);   // con un solo grupo no hace falta título (como antes)
      e.innerHTML = `<span class="asset-group-name" style="color:${color}">${nombre}</span> ${lista.length} activo${lista.length === 1 ? '' : 's'} · ${fmtCurrency(v)} · ${totalVisible > 0 ? (v / totalVisible * 100).toFixed(1) : '0.0'}% de la cartera`;
    };
    titulo('allocation-title-crypto', 'Crypto', 'var(--accent-green)', crypto);
    titulo('allocation-title-bolsa', 'Bolsa', 'var(--accent-teal)', bolsa);
  }

  function renderEvolutionChart() {
    const ctx = document.getElementById('evolution-chart');
    if (!ctx) return;

    // Colores del chart según el tema (se leen al recrearlo en cada render).
    const cs = getComputedStyle(document.body);
    const tickColor = cs.getPropertyValue('--text-muted').trim() || '#5e6673';
    const gridColor = cs.getPropertyValue('--chart-grid').trim() || 'rgba(43,49,57,0.5)';
    const legendColor = cs.getPropertyValue('--text-secondary').trim() || '#848e9c';

    // Las dos series van ya en la moneda elegida; el tooltip y el eje solo ponen el símbolo.
    const inEur = currency === 'EUR';
    const money = (v) => inEur ? fmt(v) + ' €' : '$' + fmt(v);
    // Crypto y Bolsa son dos carteras: con acciones hay un selector y la gráfica es del grupo elegido; sin acciones, todo como antes.
    const esBolsaTx = (tx) => COINS[tx.token]?.kind === 'stock';
    const hayBolsa = portfolio.some(a => a.kind === 'stock'), hayCrypto = portfolio.some(a => a.kind !== 'stock');
    const grupo = pintaSelector('seg-evo', 'evo', hayCrypto, hayBolsa);
    const delGrupo = (tx) => !hayBolsa || (grupo === 'bolsa') === esBolsaTx(tx);
    const monthlyInvest = {};
    transactions.forEach(tx => {
      if (tx.type === 'Compra' && tx.totalUsd > 0 && delGrupo(tx)) {
        const month = dcaMonthKey(tx.date);
        monthlyInvest[month] = (monthlyInvest[month] || 0) + (inEur ? tx.totalEur : tx.totalUsd);
      }
    });

    const sorted = Object.keys(monthlyInvest).sort();
    let cumulative = 0;
    const labels = [];
    const invested = [];

    sorted.forEach(m => {
      cumulative += monthlyInvest[m];
      const [y, mo] = m.split('-');
      const date = new Date(y, parseInt(mo) - 1);
      labels.push(date.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }));
      invested.push(parseFloat(cumulative.toFixed(2)));
    });

    if (evolutionChart) evolutionChart.destroy();

    const todo = getTotalPortfolioValue();   // ya incluye airdrops/staking; no re-sumar
    const bolsaNow = portfolio.filter(a => a.kind === 'stock').reduce((s, a) => s + getAssetValue(a), 0);
    const totalNow = !hayBolsa ? todo : grupo === 'bolsa' ? bolsaNow : todo - bolsaNow;
    const currentVal = inEur ? totalNow * EUR_USD : totalNow;

    evolutionChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Invertido',
            data: invested,
            borderColor: '#1e90ff',
            backgroundColor: 'rgba(30, 144, 255, 0.1)',
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointBackgroundColor: '#1e90ff',
            borderWidth: 2,
          },
          {
            label: 'Valor actual',
            data: invested.map(() => currentVal),
            borderColor: '#0ecb81',
            borderDash: [6, 4],
            pointRadius: 0,
            borderWidth: 2,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: legendColor, font: { size: 12 } } },
          tooltip: {
            backgroundColor: '#2b3139',
            titleColor: '#eaecef',
            bodyColor: '#eaecef',
            borderColor: '#363c45',
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (ctx) => ` ${ctx.dataset.label}: ${money(ctx.raw)}`,
            },
          },
        },
        scales: {
          x: { ticks: { color: tickColor, font: { size: 11 } }, grid: { color: gridColor } },
          y: {
            ticks: { color: tickColor, font: { size: 11 }, callback: (v) => inEur ? v.toLocaleString() + ' €' : '$' + v.toLocaleString() },
            grid: { color: gridColor },
          },

        },
      },
    });
  }

  function renderStaking() {
    const stakingAssets = getStakingAssets();
    if (stakingAssets.length === 0) {
      document.getElementById('staking-grid').innerHTML =
        '<div class="empty-state">Sin monedas en staking. Marca una moneda como Staking desde su ficha.</div>';
      return;
    }
    document.getElementById('staking-grid').innerHTML = stakingAssets.map((s, i) => {
      const p = prices[s.token]?.price || s.avgPrice || 0;
      const yearlyTokens = s.qty * s.apr;      // tokens generados al año (no depende del precio)
      const monthlyTokens = yearlyTokens / 12;
      const yearlyIncome = yearlyTokens * p;
      const monthlyIncome = yearlyIncome / 12;

      return `
        <div class="staking-card fade-in-up" style="animation-delay:${i * 0.08}s">
          <div class="staking-card-header">
            <div class="token-info">
              ${iconHtml(s.token, s.cssClass || '', ICON_SIZE)}
              <span class="token-name">${s.token} Staking</span>
            </div>
            <span class="staking-apr" data-apr-edit="${s.token}" title="Toca para cambiar el APR" style="cursor:pointer">${fmtApr(s.apr)} APR ✎</span>
          </div>
          <div class="staking-stats">
            <div>
              <div class="staking-stat-label">Stakeado</div>
              <div class="staking-stat-value">${fmt(s.qty, s.qty < 10 ? 2 : 0)} ${s.token}</div>
            </div>
            <div>
              <div class="staking-stat-label">Valor</div>
              <div class="staking-stat-value">${fmtCurrency(s.qty * p)}</div>
            </div>
            <div>
              <div class="staking-stat-label">Ingreso/año</div>
              <div class="staking-stat-value positive">${fmtCurrency(yearlyIncome)}</div>
              <div class="staking-stat-sub">${fmt(yearlyTokens, 2)} ${s.token}</div>
            </div>
            <div>
              <div class="staking-stat-label">Ingreso/mes</div>
              <div class="staking-stat-value positive">${fmtCurrency(monthlyIncome)}</div>
              <div class="staking-stat-sub">${fmt(monthlyTokens, 2)} ${s.token}</div>
            </div>
          </div>
          <div style="margin-top:12px;font-size:12px;color:var(--text-muted);">${s.note || ''}</div>
        </div>
      `;
    }).join('');
  }

  function renderAirdrops() {
    const airdropAssets = getAirdropAssets();
    const tbody = document.getElementById('airdrop-tbody');
    if (airdropAssets.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">Sin airdrops. Marca una moneda como Airdrop desde su ficha.</td></tr>';
      return;
    }
    tbody.innerHTML = airdropAssets.map((a, i) => {
      const price = prices[a.token]?.price || 0;
      const value = getAirdropValue(a);
      return `
        <tr>
          <td>
            <div class="token-cell">
              ${iconHtml(a.token, a.cssClass, ICON_SIZE)}
              <div>
                <div class="token-name">${a.name}</div>
                <div class="token-symbol">${a.token}</div>
              </div>
            </div>
          </td>
          <td class="text-right">${fmt(a.qty, 0)}</td>
          <td class="text-right">${fmtCurrency(price)}</td>
          <td class="text-right">${fmtCurrency(value)}</td>
          <td style="color:var(--text-muted);font-size:12px;">${a.note || ''}</td>
        </tr>
      `;
    }).join('');
  }

  function renderTransactions() {
    const tbody = document.getElementById('tx-tbody');
    let filtered = [...transactions].reverse();
    // Crypto y Bolsa por separado, con el mismo selector que Distribución y Evolución; sin acciones no hay selector.
    const esBolsa = (tx) => COINS[tx.token]?.kind === 'stock';
    const hayBolsa = transactions.some(esBolsa), hayCrypto = transactions.some(tx => !esBolsa(tx));
    const grupo = pintaSelector('seg-mov', 'mov', hayCrypto, hayBolsa);
    if (hayBolsa && hayCrypto) filtered = filtered.filter(tx => (grupo === 'bolsa') === esBolsa(tx));
    else if (hayBolsa) filtered = filtered.filter(esBolsa);
    if (txFilter) {
      const q = txFilter.toLowerCase();
      filtered = filtered.filter(tx =>
        tx.token.toLowerCase().includes(q) ||
        tx.type.toLowerCase().includes(q) ||
        tx.date.includes(q)
      );
    }

    tbody.innerHTML = filtered.slice(0, 20).map(tx => {
      const allAssets = portfolio;
      const txAsset = allAssets.find(a => a.token === tx.token);
      return `
      <tr>
        <td style="color:var(--text-secondary);">${tx.date}</td>
        <td>
          <div class="token-cell">
            ${iconHtml(tx.token, txAsset?.cssClass || '', ICON_SIZE)}
            <span class="token-name">${tx.token}</span>
          </div>
        </td>
        <td>
          <span style="color:${tx.type === 'Compra' ? 'var(--accent-green)' : 'var(--accent-blue)'};">${tx.type}</span>
        </td>
        <td class="text-right">${tx.price > 0 ? fmtTxAmount(tx, tx.price) : '—'}</td>
        <td class="text-right">${fmtQty(tx.qty, tx.token, tx.token === 'BTC' ? 8 : 2)}</td>
        <td class="text-right">${tx.totalUsd > 0 ? fmtTxAmount(tx, tx.totalUsd) : '—'}</td>
        <td class="text-right tx-actions">
          <button type="button" class="tx-btn tx-edit" data-txid="${tx.id}" title="Editar" aria-label="Editar">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button type="button" class="tx-btn tx-del" data-txid="${tx.id}" title="Borrar" aria-label="Borrar">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
          </button>
        </td>
      </tr>
      `;
    }).join('');
  }

  function updateLastUpdate() {
    const now = new Date();
    document.getElementById('last-update').textContent =
      `Actualizado: ${now.toLocaleTimeString('es-ES')} ${now.toLocaleDateString('es-ES')}`;
  }

  // Marca visualmente la frescura de los precios:
//   'ok'    → punto verde: toda la cartera con precio vivo en el último tick.
//   'stale' → punto ámbar: parte de los precios viene del snapshot guardado
//             (hasta 20 min tras el último tick bueno).
// Formatos de antigüedad legibles: <60 min → "X min", <24 h → "X h", luego días.
  const humanAge = (mins) => {
    if (mins == null) return '?';
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    if (h < 24) return `${h} h ${mins % 60} min`;
    const d = Math.floor(h / 24);
    return `${d} día${d > 1 ? 's' : ''} ${h % 24} h`;
  };

  // Marca visualmente la frescura de los precios:
//   'ok'    → punto verde: toda la cartera con precio vivo en el último tick.
//   'stale' → punto ámbar: parte de los precios viene del snapshot guardado
//             (hasta 20 min tras el último tick bueno).
//   'error' → punto rojo: sin conexión y sin snapshot que mostrar.
  function setLiveState(mode, mins) {
    const dot = document.querySelector('.live-dot');
    if (dot) {
      dot.classList.toggle('offline', mode === 'error');
      dot.classList.toggle('stale', mode === 'stale');
      dot.title = mode === 'ok'
        ? 'Precios en vivo'
        : mode === 'stale'
          ? `Precios del último snapshot · hace ${humanAge(mins)}`
          : 'Sin conexión y sin precio guardado';
    }
    const el = document.getElementById('last-update');
    if (!el) return;
    if (mode === 'stale') {
      el.textContent = mins != null
        ? `Precios guardados desde hace ${humanAge(mins)} (API caída)`
        : 'Precios guardados (API caída)';
    } else if (mode === 'error') {
      el.textContent = 'Sin conexión · sin precio guardado';
    }
  }

  // ── TOGGLE MONEDA ──
  // Un único botón: muestra la moneda activa y al pulsarlo alterna a la otra.
  function setCurrency(c) {
    currency = c;
    const glyph = document.getElementById('currency-glyph');
    const code = document.getElementById('currency-code');
    if (glyph) glyph.textContent = c === 'USD' ? '$' : '€';
    if (code) code.textContent = c;
    try { localStorage.setItem('miCartera.moneda', c); } catch (e) { /* sin almacenamiento: no se recuerda */ }   // preferencia de este navegador, no viaja en la copia
    render();
  }

  // ── TABLA ORDENABLE ──
  function setupSortable(tableId) {
    const table = document.getElementById(tableId);
    if (!table) return;
    table.querySelectorAll('thead th[data-sort]').forEach((th) => {
      const idx = th.cellIndex;   // columna real de la cabecera (la primera, Activo, no se ordena: contar solo las que tienen data-sort la desplazaba)
      th.addEventListener('click', () => {
        const tbody = table.querySelector('tbody');
        const rows = Array.from(tbody.querySelectorAll('tr'));
        const dir = th.dataset.dir === 'asc' ? 'desc' : 'asc';
        th.dataset.dir = dir;

        const cmp = (a, b) => {
          let va = a.cells[idx]?.textContent.trim() || '';
          let vb = b.cells[idx]?.textContent.trim() || '';
          const na = parseFloat(va.replace(/[$€,%+\s]/g, ''));
          const nb = parseFloat(vb.replace(/[$€,%+\s]/g, ''));
          if (!isNaN(na) && !isNaN(nb)) return dir === 'asc' ? na - nb : nb - na;
          return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
        };

        if (tbody.querySelector('.asset-group-row')) {   // tabla con carteras separadas: cada una se ordena por su cuenta
          const grupos = [], toggle = rows.filter(r => r.classList.contains('asset-hidden-toggle'));
          rows.forEach(r => { if (r.classList.contains('asset-group-row')) grupos.push({ head: r, rows: [] }); else if (grupos.length && !toggle.includes(r)) grupos[grupos.length - 1].rows.push(r); });
          grupos.forEach(g => { g.rows.sort(cmp); tbody.appendChild(g.head); g.rows.forEach(r => tbody.appendChild(r)); });
          toggle.forEach(r => tbody.appendChild(r));
        } else {
          rows.sort(cmp);
          rows.forEach(r => tbody.appendChild(r));
        }
      });
    });
  }

  // Quita una moneda de la cartera con copia de seguridad y un aviso con Deshacer durante unos segundos.
  function quitarMoneda(token) {
    const activo = portfolio.find(a => a.token === token), movs = transactions.filter(t => t.token === token);
    if (!activo) return;
    const copia = { fecha: new Date().toISOString(), activo: clone(activo), movimientos: clone(movs) };
    try { const p = JSON.parse(localStorage.getItem('miCartera.papelera') || '[]'); p.unshift(copia); localStorage.setItem('miCartera.papelera', JSON.stringify(p.slice(0, 10))); } catch (e) { /* sin almacenamiento: queda solo el Deshacer */ }
    portfolio = portfolio.filter(a => a.token !== token);
    transactions = transactions.filter(t => t.token !== token);
    persist(); closeModal(); render();
    const aviso = document.createElement('div');
    aviso.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9999;background:var(--bg-secondary);color:var(--text-primary);border:1px solid var(--border);border-radius:12px;padding:12px 16px;box-shadow:0 8px 30px rgba(0,0,0,.4);display:flex;gap:14px;align-items:center';
    aviso.append(`${token} quitada de tu cartera.`);
    const deshacer = document.createElement('button'); deshacer.type = 'button'; deshacer.className = 'link-btn'; deshacer.textContent = 'Deshacer';
    deshacer.addEventListener('click', () => { portfolio.push(copia.activo); transactions.push(...copia.movimientos); persist(); render(); aviso.remove(); });
    aviso.append(deshacer); document.body.append(aviso); setTimeout(() => aviso.remove(), 12000);
  }

  // ── TOKEN DETAIL MODAL ──
  function openTokenModal(token) {
    const asset = portfolio.find(a => a.token === token);
    if (!asset) return;

    const p = precioUsd(asset);
    const change = prices[asset.token]?.change24h || 0;
    const value = getAssetValue(asset);
    const pnl = getAssetPnl(asset);
    const pnlPct = asset.costUsd > 0 ? pnl / asset.costUsd : 0;
    const total = getTotalPortfolioValue();
    const weight = total > 0 ? value / total : 0;

    const txs = transactions
      .filter(tx => tx.token === token)
      .sort((a, b) => a.date.localeCompare(b.date));

    const totalInvested = txs.reduce((s, tx) => s + (tx.totalUsd || 0), 0);
    const avgBuy = txs.length > 0
      ? txs.reduce((s, tx) => s + (tx.price * tx.qty), 0) / asset.qty
      : asset.avgPrice;

    const yearlyIncome = asset.tag === 'staking' ? asset.qty * p * (asset.apr || 0) : 0;

    const buyVsNow = p > 0 ? ((p - avgBuy) / avgBuy) * 100 : 0;

    document.getElementById('modal-header').innerHTML = `
      <div class="modal-hero" style="border-left:4px solid ${asset.color}">
        <div class="modal-hero-top">
          <div class="modal-token-cell">
            ${iconHtml(asset.token, asset.cssClass, 56)}
            <div>
              <div class="modal-token-name">${asset.name}</div>
              <div class="modal-token-symbol">${asset.token}</div>
            </div>
          </div>
          <button class="modal-close" id="modal-close-btn">&times;</button>
        </div>
        <div class="modal-hero-price">
          <span class="modal-price">${fmtCurrency(p)}</span>
          <span class="modal-change-badge ${change >= 0 ? 'positive' : 'negative'}">
            ${change >= 0 ? '↑' : '↓'} ${Math.abs(change).toFixed(2)}%
          </span>
        </div>
        <div class="modal-chart-area" id="modal-chart-area"></div>
      </div>
    `;

    document.getElementById('modal-body').innerHTML = `
      <div class="modal-section">
        <div class="modal-section-label">Resumen</div>
        <div class="modal-grid-3">
          <div class="modal-stat-card">
            <div class="modal-stat-label">Cantidad</div>
            <div class="modal-stat-big">${fmtQty(asset.qty, asset.token, asset.token === 'BTC' ? 8 : 4)}</div>
            <div class="modal-stat-sub">${asset.token}</div>
          </div>
          <div class="modal-stat-card">
            <div class="modal-stat-label">Valor actual</div>
            <div class="modal-stat-big">${fmtCurrency(value)}</div>
            <div class="modal-stat-sub">${(weight * 100).toFixed(1)}% del portfolio</div>
          </div>
          <div class="modal-stat-card">
            <div class="modal-stat-label">P&L</div>
            <div class="modal-stat-big ${pnlClass(pnl)}">${fmtCurrency(pnl)}</div>
            <div class="modal-stat-sub ${pnlClass(pnlPct)}">${fmtPct(pnlPct)}</div>
          </div>
        </div>
      </div>

      ${asset.kind === 'stock' || !liveTokens.has(token) ? `
      <div class="modal-section">
        <div class="modal-section-label">Precio</div>
        <div class="modal-tag-hint">${liveTokens.has(token) ? 'Tiene precio de mercado automático.' : settings.manualPrices?.[token] ? `Sin precio automático: usa el que pusiste el ${new Date(settings.manualPrices[token].ts).toLocaleDateString('es-ES')}.` : 'Sin precio automático: vale lo que pagaste. Pon el precio actual por unidad para que la cartera lo use.'}</div>
        <div class="add-field" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="text" inputmode="decimal" id="manual-price" placeholder="Precio por unidad en €" value="${settings.manualPrices?.[token] ? (settings.manualPrices[token].usd * EUR_USD).toFixed(2).replace('.', ',') : ''}">
          <button type="button" class="hide-btn" id="manual-price-save" style="margin:0;width:auto;padding:0 16px">Guardar</button>
          ${settings.manualPrices?.[token] ? '<button type="button" class="hide-btn" id="manual-price-del" style="margin:0;width:auto;padding:0 16px">Quitar</button>' : ''}</div>
      </div>` : ''}

      ${asset.kind === 'stock' ? '' : `<div class="modal-section">
        <div class="modal-section-label">Cubo</div>
        <div class="modal-tag-selector">
          ${[['core', 'Núcleo'], ['sat', 'Satélites'], ['refugio', 'Refugio'], [null, 'Ninguno']].map(([k, t]) => `<button type="button" class="tag-btn ${bucketDe(token) === k ? 'active tag-portfolio' : ''}" data-bucket="${k}">${t}</button>`).join('')}
        </div>
        <div class="modal-tag-hint">Dónde cuenta esta moneda en el reparto. Al moverla entra a partes iguales con las demás (se ajusta con el lápiz de cada tarjeta).</div>
      </div>`}

      <div class="modal-section">
        <div class="modal-section-label">Categoría</div>
        <div class="modal-tag-selector">
          <button class="tag-btn ${asset.tag === 'portfolio' ? 'active tag-portfolio' : ''}" data-tag="portfolio">Cartera</button>
          <button class="tag-btn ${asset.tag === 'staking' ? 'active tag-staking' : ''}" data-tag="staking">Staking</button>
          <button class="tag-btn ${asset.tag === 'airdrop' ? 'active tag-airdrop' : ''}" data-tag="airdrop">Airdrop</button>
        </div>
        <div class="modal-tag-hint" id="tag-hint">${asset.tag === 'staking' ? `APR ${fmtApr(asset.apr)} · se desvía al chart de staking` : asset.tag === 'airdrop' ? 'Se desvía al chart de airdrops' : 'Cuenta dentro del portfolio general'}</div>
        <button type="button" id="hide-btn" class="hide-btn">${asset.hidden ? 'Mostrar en la cartera' : 'Ocultar de la cartera'}</button>
        <div class="modal-tag-hint">Ocultar solo esconde la moneda de la lista y del gráfico. No cambia el valor total de la cartera.</div>
        <div id="quitar-zona" style="margin-top:14px"><button type="button" id="quitar-btn" class="hide-btn" style="color:var(--accent-red)">Quitar de mi cartera</button></div>
      </div>

      <div class="modal-section">
        <div class="modal-section-label">Coste</div>
        <div class="modal-grid-2">
          <div class="modal-stat-card">
            <div class="modal-stat-label">Invertido total</div>
            <div class="modal-stat-big">${fmtCurrency(totalInvested || asset.costUsd)}</div>
          </div>
          <div class="modal-stat-card">
            <div class="modal-stat-label">Precio medio</div>
            <div class="modal-stat-big">${fmtCurrency(avgBuy)}</div>
          </div>
        </div>
        <div class="modal-buy-bar">
          <div class="modal-buy-bar-label">
            <span>Tu precio medio</span>
            <span>Precio actual</span>
          </div>
          <div class="modal-buy-bar-track">
            <div class="modal-buy-bar-marker" style="left:50%"></div>
            <div class="modal-buy-bar-fill ${buyVsNow >= 0 ? 'positive' : 'negative'}" style="width:${Math.min(Math.abs(buyVsNow), 100)}%;${buyVsNow >= 0 ? 'left:50%' : `left:${50 - Math.min(Math.abs(buyVsNow), 50)}%`}"></div>
          </div>
          <div class="modal-buy-bar-result ${pnlClass(buyVsNow)}">
            ${buyVsNow >= 0 ? '+' : ''}${buyVsNow.toFixed(1)}% vs tu entrada
          </div>
        </div>
      </div>

      ${asset.tag === 'staking' ? `
        <div class="modal-section">
          <div class="modal-section-label">Staking</div>
          <div class="modal-grid-3">
            <div class="modal-stat-card">
              <div class="modal-stat-label">Stakeado</div>
              <div class="modal-stat-big">${fmt(asset.qty, 0)} ${token}</div>
            </div>
            <div class="modal-stat-card">
              <div class="modal-stat-label">APR</div>
              <div class="modal-stat-big positive" data-apr-edit="${token}" title="Toca para cambiar el APR" style="cursor:pointer">${fmtApr(asset.apr)} ✎</div>
            </div>
            <div class="modal-stat-card">
              <div class="modal-stat-label">Ingreso / año</div>
              <div class="modal-stat-big positive">${fmtCurrency(yearlyIncome)}</div>
              <div class="modal-stat-sub">${fmtCurrency(yearlyIncome / 12)}/mes</div>
            </div>
          </div>
          ${asset.note ? `<div class="modal-staking-note">${asset.note}</div>` : ''}
        </div>
      ` : ''}

      <div class="modal-section">
        <div class="modal-section-label">Historial (${txs.length} compras)</div>
        <div class="modal-tx-list">
          ${txs.length === 0 ? '<div class="modal-empty">Sin transacciones registradas</div>' :
            txs.map(tx => `
              <div class="modal-tx-row">
                <div class="modal-tx-left">
                  <div class="modal-tx-date">${tx.date}</div>
                  <div class="modal-tx-qty">${fmtQty(tx.qty, tx.token, tx.token === 'BTC' ? 8 : 4)} ${tx.token}</div>
                </div>
                <div class="modal-tx-right">
                  <div class="modal-tx-price">${tx.price > 0 ? fmtTxAmount(tx, tx.price) : '—'}</div>
                  <div class="modal-tx-total">${tx.totalUsd > 0 ? fmtTxAmount(tx, tx.totalUsd) : '—'}</div>
                </div>
              </div>
            `).join('')}
        </div>
      </div>
    `;

    const modal = document.getElementById('token-modal');
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    document.getElementById('modal-close-btn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.querySelectorAll('.tag-btn[data-bucket]').forEach(btn => btn.addEventListener('click', () => {
      const dest = btn.dataset.bucket === 'null' ? null : btn.dataset.bucket;
      if (dest === bucketDe(token)) return;
      setBucket(token, dest); persist(); closeModal(); render();
    }));
    document.querySelectorAll('.tag-btn[data-tag]').forEach(btn => {
      btn.addEventListener('click', () => {
        const newTag = btn.dataset.tag;
        if (newTag === asset.tag) return;
        let apr = asset.apr || 0;
        if (newTag === 'staking') {
          const input = prompt(`Introduce el APR de ${token} (en %, solo número, p.ej. 12.5):`, ((asset.apr || 0) * 100));
          if (input === null) return;
          const parsed = parseFloat(String(input).replace(',', '.'));
          apr = (isNaN(parsed) || parsed < 0) ? 0 : parsed / 100;
        }
        asset.tag = newTag;
        asset.apr = apr;
        persist();
        closeModal();
        render();
      });
    });

    const guardaPrecio = (usd) => {
      const m = Object.assign({}, settings.manualPrices);
      if (usd > 0) m[token] = { usd, ts: Date.now() }; else delete m[token];
      settings.manualPrices = m;
      persist(); closeModal(); render();
    };
    const mpSave = document.getElementById('manual-price-save');
    if (mpSave) mpSave.addEventListener('click', () => { const eur = parseNum(document.getElementById('manual-price').value); if (eur > 0) guardaPrecio(eur / EUR_USD); });
    const mpDel = document.getElementById('manual-price-del');
    if (mpDel) mpDel.addEventListener('click', () => guardaPrecio(0));

    // Quitar la moneda: se borran la posición y sus movimientos, pero antes se guarda una copia (miCartera.papelera, las últimas 10) y se ofrece Deshacer.
    const quitarBtn = document.getElementById('quitar-btn');
    if (quitarBtn) quitarBtn.addEventListener('click', () => {
      const zona = document.getElementById('quitar-zona'), propios = transactions.filter(t => t.token === token).length;
      zona.innerHTML = `<div class="modal-tag-hint" style="color:var(--text-primary)">¿Quitar ${token} de tu cartera? Se borran la posición y sus ${propios} movimiento${propios === 1 ? '' : 's'}. Se guarda una copia por si te arrepientes.</div>
        <div style="display:flex;gap:10px;margin-top:8px"><button type="button" id="quitar-si" class="hide-btn" style="color:var(--accent-red)">Sí, quitar</button><button type="button" id="quitar-no" class="hide-btn">Cancelar</button></div>`;
      document.getElementById('quitar-no').addEventListener('click', () => { zona.innerHTML = '<button type="button" id="quitar-btn2" class="hide-btn" style="color:var(--accent-red)">Quitar de mi cartera</button>'; document.getElementById('quitar-btn2').addEventListener('click', () => quitarBtn.click()); });
      document.getElementById('quitar-si').addEventListener('click', () => quitarMoneda(token));
    });

    const hideBtn = document.getElementById('hide-btn');
    if (hideBtn) hideBtn.addEventListener('click', () => {
      asset.hidden = !asset.hidden;
      persist();
      closeModal();
      render();
    });

    drawModalSparkline(token, asset.color);
  }

  function drawModalSparkline(token, color) {
    const data = sparklineData[token];
    const container = document.getElementById('modal-chart-area');
    if (!data || data.length === 0 || !container) return;

    container.innerHTML = '<canvas id="modal-spark-canvas"></canvas>';
    const canvas = document.getElementById('modal-spark-canvas');
    const ctx = canvas.getContext('2d');
    const w = container.offsetWidth || 440;
    const h = 80;
    canvas.width = w * 2;
    canvas.height = h * 2;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.scale(2, 2);

    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;

    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    data.forEach((val, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - ((val - min) / range) * (h - 12) - 6;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, color + '25');
    gradient.addColorStop(1, color + '00');
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
  }

  function closeModal() {
    document.getElementById('token-modal').classList.remove('open');
    document.body.style.overflow = '';
  }

  function openBucketModal(bucket) {
    const total = getInvestedValue();
    const buckets = {
      core: {
        label: 'Nucleo',
        color: 'var(--accent-green)',
        tokens: getCoreTokens(),
        target: null,
      },
      satelites: {
        label: 'Satelites',
        color: 'var(--accent-yellow)',
        tokens: getSatTokens(),
        target: settings.satTarget ?? DEFAULT_SAT_TARGET,   // el mismo objetivo que la tarjeta Satélites (antes: un 35 escrito a mano)
      },
      refugio: {
        label: 'Refugio',
        color: 'var(--accent-blue)',
        tokens: getRefugioTokens(),
        target: settings.defenseTarget || null,
      },
      bolsa: {
        label: 'Bolsa',
        color: 'var(--accent-teal)',
        tokens: portfolio.filter(a => a.kind === 'stock').map(a => a.token),
        target: settings.bolsaTarget || null,
      },
    };
    const b = buckets[bucket];
    if (!b) return;

    const rows = b.tokens.map(tok => {
      const asset = portfolio.find(a => a.token === tok);
      const c = COINS[tok] || {};
      const val = getAssetValue(asset);
      const cost = asset?.costUsd || 0;
      const pnl = val - cost;
      const pnlPct = cost > 0 ? pnl / cost : 0;
      const weight = total > 0 ? val / total : 0;
      const bucketTotal = b.tokens.reduce((s, t) => s + getAssetValue(portfolio.find(a => a.token === t)), 0);
      const bucketWeight = bucketTotal > 0 ? val / bucketTotal : 0;

      // Objetivo individual = objetivo del cubo × split interno del token
      let targetPct = null;
      if (bucket === 'core' && settings.coreSplit?.[tok] != null) {
        targetPct = (settings.coreTarget ?? DEFAULT_CORE_TARGET) * (settings.coreSplit[tok]);
      } else if (bucket === 'satelites' && settings.satSplit?.[tok] != null) {
        targetPct = (settings.satTarget ?? DEFAULT_SAT_TARGET) * (settings.satSplit[tok]);
      } else if (bucket === 'refugio' && settings.defenseTarget) {
        targetPct = settings.defenseTarget;
      }
      const actualPct = weight * 100;
      const diffPct = targetPct != null ? actualPct - targetPct : null;
      const chipHtml = chipObjetivoHtml(actualPct, targetPct);

      const accentColor = c.color || 'var(--accent-blue)';
      return `
        <div class="bucket-row" style="border-right:3px solid ${accentColor};">

          <div class="bucket-row-left">
            ${iconHtml(tok, c.cssClass || tok.toLowerCase(), ICON_SIZE)}
            <div class="bucket-row-info">
              <div class="bucket-row-name">${c.name || tok} <span class="bucket-row-sym">${tok}</span></div>
              <div class="bucket-row-sub" style="display:flex;flex-direction:column;align-items:flex-start;gap:4px;">
                ${chipPesoHtml(actualPct)}
                ${chipHtml}
              </div>
            </div>
          </div>
          <div class="bucket-row-right">
            <div class="bucket-row-val">${fmtCurrency(val)}</div>
            <div class="bucket-row-pnl ${pnlClass(pnl)}">${pnl >= 0 ? 'Ganancias' : 'Perdidas'} ${fmtPct(Math.abs(pnlPct))} · ${fmtCurrency(Math.abs(pnl))}</div>
            <div class="bucket-row-bar">
              <div class="bucket-bar-fill" style="width:${(bucketWeight * 100).toFixed(1)}%;background:${c.color || 'var(--accent-blue)'}; opacity:0.0"></div>
            </div>
          </div>
        </div>`;
    }).join('');

    const bucketTotal = b.tokens.reduce((s, tok) => s + getAssetValue(portfolio.find(a => a.token === tok)), 0);
    const bucketCost  = b.tokens.reduce((s, tok) => s + (portfolio.find(a => a.token === tok)?.costUsd || 0), 0);
    const bucketPnl   = bucketTotal - bucketCost;
    const bucketPnlPct = bucketCost > 0 ? bucketPnl / bucketCost : 0;
    const bucketPct = total > 0 ? bucketTotal / total : 0;

    document.getElementById('modal-header').innerHTML = `
      <div class="modal-hero" style="border-left:4px solid ${b.color}">
        <div class="modal-hero-top">
          <div class="modal-token-cell">
            <div>
              <div class="modal-token-name">${b.label}</div>
              <div class="modal-token-symbol">${fmtCurrency(bucketTotal)} · ${(bucketPct * 100).toFixed(1)}% de la cartera${b.target ? ` · objetivo ${b.target}%` : ''}</div>
            </div>
          </div>
          <button class="modal-close" id="modal-close-btn">&times;</button>
        </div>
        <div class="modal-hero-price">
          <span class="modal-price ${pnlClass(bucketPnl)}">${fmtCurrency(bucketPnl)}</span>
          <span class="modal-change-badge ${pnlClass(bucketPnl)}">${bucketPnl >= 0 ? 'Ganancias' : 'Perdidas'} ${fmtPct(Math.abs(bucketPnlPct))}</span>
        </div>
      </div>`;

    document.getElementById('modal-body').innerHTML = `<div class="bucket-list">${rows}</div>`;

    const modal = document.getElementById('token-modal');
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    document.getElementById('modal-close-btn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  }

  // ── AÑADIR MOVIMIENTO (Compra / Venta) ──
  let addState = { token: 'BTC', type: 'Compra' };
  let editingId = null;

  // Chips del modal: solo lo que tienes en cartera (y el token elegido, aunque no lo tengas todavía). Para el resto, el buscador.
  function renderAddChips() {
    const ocultos = new Set(settings.chipsOcultos || []);
    const enCartera = new Set(portfolio.map(a => a.token));
    const toks = [...new Set([...enCartera, addState.token])]
      .filter(t => t === addState.token || !ocultos.has(t));
    document.getElementById('add-coin-chips').innerHTML = toks.map(t => `
      <button type="button" class="coin-chip${t === addState.token ? ' active' : ''}" data-token="${t}">
        ${iconHtml(t, COINS[t]?.cssClass || '', 20)}<span>${t}</span>${enCartera.has(t) && t !== addState.token ? `<span class="chip-hide" data-hide="${t}" title="Ocultar de esta lista">×</span>` : ''}
      </button>`).join('');
  }

  // Selecciona una moneda en el modal y recalcula lo que dependa de ella (lo hace el clic en un chip y la búsqueda).
  function selectToken(token) {
    addState.token = token;
    if (settings.chipsOcultos?.includes(token)) {   // si lo habías ocultado, vuelve a la lista
      settings.chipsOcultos = settings.chipsOcultos.filter(t => t !== token);
      persist();
    }
    document.getElementById('add-price-manual').value = '';
    renderAddChips();
    renderAddPrice();
    if (parseNum(document.getElementById('add-amount').value) > 0) onAmountInput();
    else if (parseNum(document.getElementById('add-qty').value) > 0) onQtyInput();
  }

  // Buscar monedas que no están en el catálogo (CoinGecko). Solo propone: no se guarda nada hasta que eliges una.
  async function searchCoins(q) {
    const key = COINGECKO_API_KEY ? `&${COINGECKO_API_PARAM}=${COINGECKO_API_KEY}` : '';
    const res = await fetchCoinGecko([`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}${key}`]);
    return (await res.json()).coins.slice(0, 8).map(c => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/[<>"'`]/g, '') : v])));   // lo que viene de fuera se limpia
  }

  // ETF habituales, para encontrarlos por nombre ("sp500", "global vanguard"...): la búsqueda de Twelve Data es literal y solo entiende símbolos y
  // nombres exactos, y deja fuera todo lo que no cotiza en EE. UU. Primero los UCITS europeos (los que se compran desde España, p. ej. en Revolut);
  // después los americanos. [símbolo, nombre, palabras clave, mercado (opcional)]
  const UCITS = 'Europa (UCITS)';
  const ETF_POPULARES = [
    ['VUAA', 'Vanguard S&P 500 UCITS ETF (Acc)', 'sp500 s&p vanguard ucits acc', UCITS], ['VUSA', 'Vanguard S&P 500 UCITS ETF (Dist)', 'sp500 s&p vanguard ucits dist', UCITS],
    ['CSPX', 'iShares Core S&P 500 UCITS ETF (Acc)', 'sp500 s&p ishares ucits acc', UCITS], ['SXR8', 'iShares Core S&P 500 UCITS ETF (Acc, Xetra)', 'sp500 s&p ishares ucits acc xetra', UCITS],
    ['SPYL', 'SPDR S&P 500 UCITS ETF', 'sp500 s&p spdr ucits', UCITS],
    ['VWCE', 'Vanguard FTSE All-World UCITS ETF (Acc)', 'vanguard global world mundo allworld ucits acc', UCITS], ['VWRL', 'Vanguard FTSE All-World UCITS ETF (Dist)', 'vanguard global world mundo allworld ucits dist', UCITS],
    ['IWDA', 'iShares Core MSCI World UCITS ETF (Acc)', 'global world mundo msci ishares ucits acc', UCITS], ['EUNL', 'iShares Core MSCI World UCITS ETF (Acc, Xetra)', 'global world mundo msci ishares ucits acc xetra', UCITS],
    ['SWDA', 'iShares Core MSCI World UCITS ETF (Acc, Londres)', 'global world mundo msci ishares ucits acc londres', UCITS],
    ['SEC0', 'iShares MSCI Global Semiconductors UCITS ETF (Acc)', 'semiconductores semiconductors chips global msci ishares ucits acc IE000I8KRLL9', UCITS],
    ['EQQQ', 'Invesco EQQQ NASDAQ-100 UCITS ETF', 'nasdaq 100 invesco ucits tecnologia', UCITS], ['CNDX', 'iShares NASDAQ 100 UCITS ETF (Acc)', 'nasdaq 100 ishares ucits acc tecnologia', UCITS],
    ['XNAS', 'Xtrackers NASDAQ 100 UCITS ETF (Acc)', 'nasdaq 100 xtrackers ucits acc', UCITS],
    ['EMIM', 'iShares Core MSCI EM IMI UCITS ETF (Acc)', 'emergentes emerging msci ishares ucits acc', UCITS],
    ['IS3N', 'iShares Core MSCI EM IMI UCITS ETF (Acc)', 'is3n emi msci emergentes ucits acc', UCITS],
    ['IUSN', 'iShares MSCI World Small Cap UCITS ETF (Acc)', 'iusn small cap pymes msci ucits acc', UCITS],
    ['SPYI', 'SPDR MSCI ACWI IMI UCITS ETF (Acc)', 'spyi acwi imi todo en uno ucits acc', UCITS],
    ['VOO', 'Vanguard S&P 500 ETF', 'sp500 s&p vanguard'], ['SPY', 'SPDR S&P 500 ETF Trust', 'sp500 s&p spdr'], ['IVV', 'iShares Core S&P 500 ETF', 'sp500 s&p ishares'],
    ['VTI', 'Vanguard Total Stock Market ETF', 'vanguard total usa bolsa'], ['VT', 'Vanguard Total World Stock ETF', 'vanguard global world mundo total'],
    ['VXUS', 'Vanguard Total International Stock ETF', 'vanguard global internacional mundo'], ['QQQ', 'Invesco QQQ Trust', 'nasdaq 100 tecnologia'],
    ['VUG', 'Vanguard Growth ETF', 'vanguard growth crecimiento'], ['SCHD', 'Schwab U.S. Dividend Equity ETF', 'dividendos dividend schwab'], ['VYM', 'Vanguard High Dividend Yield ETF', 'vanguard dividendos dividend'],
  ];

  // Buscar acciones/ETF (Twelve Data: la búsqueda no pide clave). Solo cotizaciones de EE. UU., una por símbolo.
  // Fondos de inversión (data/fondos.json): se buscan por nombre o ISIN junto a las acciones y ETF; su valor liquidativo lo baja la Action desde Yahoo.
  let fondosCargados = null;
  function cargaFondos() {
    if (!fondosCargados) fondosCargados = fetch('data/fondos.json').then(r => r.json()).then(x => {
      (x.fondos || []).forEach(f => { if (/^[A-Z0-9.]{1,10}$/.test(f.symbol || '') && !ETF_POPULARES.some(e => e[0] === f.symbol)) ETF_POPULARES.push([f.symbol, f.nombre, `fondo inversion fi ${f.isin} ${f.nombre}`, 'Fondo']); });
    }).catch(() => {});
    return fondosCargados;
  }
  async function searchStocks(q) {
    await cargaFondos();
    const norm = (s) => String(s).toLowerCase().replace(/[\s&.\-]/g, '');
    const palabras = String(q).toLowerCase().split(/\s+/).map(norm).filter(Boolean);
    const vistos = new Set();
    // 1) los ETF habituales que encajan por nombre o palabras clave (todas las palabras tienen que aparecer)
    const locales = palabras.length ? ETF_POPULARES.filter(([sym, nom, claves]) => { const t = norm(`${sym} ${nom} ${claves}`); return palabras.every(p => t.includes(p)); })
      .map(([symbol, name, , exchange]) => ({ kind: 'stock', symbol, name, exchange: exchange || 'EE. UU.' })) : [];
    locales.forEach(x => vistos.add(x.symbol));
    // 2) la búsqueda de Twelve Data (más resultados que antes, antes de quedarnos solo con EE. UU.)
    let remotos = [];
    try {
      const res = await fetch(`https://api.twelvedata.com/symbol_search?symbol=${encodeURIComponent(q)}&outputsize=30`);
      remotos = ((await res.json()).data || [])
        .filter(x => x.country === 'United States' && /^[A-Z][A-Z0-9.]{0,9}$/.test(x.symbol) && !vistos.has(x.symbol) && vistos.add(x.symbol))   // sin códigos que empiezan por número (ids de fondos, no tickers)
        .map(x => ({ kind: 'stock', symbol: x.symbol, name: x.instrument_name, exchange: x.exchange }));
    } catch (e) { /* sin red: quedan los ETF habituales */ }
    return [...locales, ...remotos].slice(0, 12);
  }

  function renderCoinResults(list) {
    const box = document.getElementById('add-coin-results');
    box.replaceChildren(...(list || []).map(c => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'coin-chip';
      const sym = document.createElement('span'); sym.textContent = c.kind === 'stock' && /^[0-9]/.test(c.symbol) ? c.name : c.symbol.toUpperCase();   // los fondos no tienen ticker: el chip lleva su nombre
      if (c.kind === 'stock') {   // acción/ETF: sin imagen y con el borde turquesa de la Bolsa
        b.title = `${c.name} · ${c.exchange} (bolsa)`; b.style.borderColor = 'var(--accent-teal)';
        b.append(sym);
        b.addEventListener('click', () => chooseStock(c));
      } else {
        b.title = c.name;
        const img = new Image(20, 20); img.src = c.thumb; img.alt = '';
        b.append(img, sym);
        b.addEventListener('click', () => chooseCoin(c));
      }
      return b;
    }));
    if (list && !list.length) box.textContent = 'Sin resultados';
  }

  async function chooseCoin(c) {
    const token = c.symbol.toUpperCase(), err = document.getElementById('add-error');
    if (COINS[token] && COINS[token].coingeckoId !== c.id) { err.textContent = `Ya tienes otra moneda con el símbolo ${token}.`; return; }
    if (!COINS[token]) {
      const previo = settings.customCoins;
      settings.customCoins = Object.assign({}, previo, { [token]: { name: c.name, coingeckoId: c.id, icon: c.large || c.thumb } });
      registerCustomCoins();
      if (!COINS[token]) { settings.customCoins = previo; err.textContent = 'No se pudo añadir esa moneda.'; return; }   // rechazada: no se guarda
      persist();
    }
    err.textContent = '';
    document.getElementById('add-coin-search').value = '';
    renderCoinResults(null);
    selectToken(token);
    try {   // aún no está en cartera: su precio en vivo hay que pedirlo aparte
      const d = await (await fetchCoinGecko(coingeckoUrls('price', c.id))).json();
      applyPrice(token, d[c.id]?.usd, d[c.id]?.usd_24h_change);
      renderAddPrice();
    } catch (e) { /* sin precio en vivo: se escribe el importe a mano */ }
  }

  async function chooseStock(c) {
    const token = c.symbol, err = document.getElementById('add-error');
    if (COINS[token] && COINS[token].kind !== 'stock') {
      // Una crypto añadida por búsqueda con el símbolo de una acción (p. ej. TSLA de Backpack) se pasa a acción: sale del catálogo crypto y,
      // si la tenías en cartera, esa posición (y sus movimientos, que van por símbolo) pasa a la Bolsa con las mismas cantidades.
      if (!settings.customCoins?.[token]) { err.textContent = `El símbolo ${token} ya es una moneda crypto de tu catálogo.`; return; }
      const { [token]: _quitada, ...resto } = settings.customCoins; settings.customCoins = resto; delete COINS[token];
      settings.customStocks = Object.assign({}, settings.customStocks, { [token]: { name: c.name } });
      registerCustomStocks();
      portfolio.filter(x => x.token === token).forEach(x => {
        const m = COINS[token]; x.kind = 'stock'; x.name = m.name; x.icon = m.icon; x.color = m.color; x.cssClass = m.cssClass; delete x.coingeckoId;
      });
      delete prices[token]; liveTokens.delete(token);   // el precio de la crypto no vale para la acción
      persist(); render();
    }
    if (!COINS[token]) {
      const previo = settings.customStocks;
      settings.customStocks = Object.assign({}, previo, { [token]: { name: c.name } });
      registerCustomStocks();
      if (!COINS[token]) { settings.customStocks = previo; err.textContent = 'No se pudo añadir esa acción.'; return; }   // rechazada: no se guarda
      persist();
    }
    err.textContent = '';
    document.getElementById('add-coin-search').value = '';
    renderCoinResults(null);
    selectToken(token);
    await fetchStockPrices();   // aún no está en cartera: se pide su precio para que el importe se convierta en unidades
    if (addState.token === token) renderAddPrice();
  }

  // Parseo robusto: acepta coma decimal (0,044) y punto (0.044).
  const parseNum = (v) => parseFloat(String(v).replace(/\./g, '').replace(',', '.')) || 0;
  const fmtInput = (n, dec) => n.toLocaleString('es-ES', { maximumFractionDigits: dec, useGrouping: false });

  // Precio en vivo de la moneda seleccionada, en €.
  function addPriceEur() {
    const t = addState.token;
    // El precio de compra (avgPrice) solo vale como precio de una crypto; en una acción no: una compra anterior de 1 € como 1 unidad lo dejaría como "precio" y el importe volvería a dar 1 unidad.
    const usd = prices[t]?.price || settings.manualPrices?.[t]?.usd || (COINS[t]?.kind === 'stock' ? 0 : portfolio.find(a => a.token === t)?.avgPrice) || (t === 'USDC' ? 1 : 0);
    return usd * EUR_USD;
  }

  // Acción sin ningún precio conocido: no se pueden calcular las unidades con el importe, así que se pide el precio por unidad (una vez; queda guardado).
  const addSinPrecio = () => !!COINS[addState.token] && addState.type !== 'Recompensa' && !(addPriceEur() > 0);   // acciones y monedas que ninguna fuente valora
  function renderAddPrice() {
    const pe = addPriceEur();
    const pf = document.getElementById('add-price-field');
    if (pf) pf.hidden = addState.type === 'Recompensa';   // el precio por unidad se puede dar siempre; si lo pones, manda sobre el de mercado
    if (addSinPrecio()) {
      document.getElementById('add-price-live').textContent = `Sin precio de ${addState.token} en vivo. Pon el precio por unidad (una vez, queda guardado) y con el importe se calculan las unidades.`;
      return;
    }
    document.getElementById('add-price-live').textContent = pe > 0
      ? `Precio ${addState.token} en vivo: ${pe.toLocaleString('es-ES', { maximumFractionDigits: pe < 1 ? 6 : 2 })} €/ud`
      : `Sin precio de ${addState.token} en vivo. Pon importe y cantidad, o solo el importe (se guarda como 1 unidad al precio que pagaste)`;
  }

  function updateEffective() {
    const amount = parseNum(document.getElementById('add-amount').value);
    const qty = parseNum(document.getElementById('add-qty').value);
    document.getElementById('add-derived').textContent = (amount > 0 && qty > 0)
      ? `≈ ${(amount / qty).toLocaleString('es-ES', { maximumFractionDigits: 6 })} €/ud`
      : '';
  }

  // Recompensa (staking/airdrop) = monedas gratis: solo cantidad, coste 0€.
  // Oculta el importe y avisa. Compra/Venta muestran el importe normal.
  function updateTypeUI() {
    const isReward = addState.type === 'Recompensa';
    const amountField = document.getElementById('add-amount-field');
    if (amountField) amountField.style.display = isReward ? 'none' : '';
    const priceLive = document.getElementById('add-price-live');
    const pfm = document.getElementById('add-price-field');
    if (pfm && isReward) pfm.hidden = true;
    if (isReward && priceLive) priceLive.textContent = 'Recompensa: monedas gratis a 0€ (solo suma cantidad, no cuenta como invertido).';
    else renderAddPrice();
    // Cerrado: el nombre seleccionado conserva su color (solo el texto, borde neutro).
    const sel = document.getElementById('add-type');
    if (sel) {
      sel.classList.remove('sel-compra', 'sel-venta', 'sel-recompensa');
      sel.classList.add(addState.type === 'Venta' ? 'sel-venta' : addState.type === 'Recompensa' ? 'sel-recompensa' : 'sel-compra');
    }
  }

  // Metes € → calcula la cantidad. Metes cantidad → calcula los €. (Precio en vivo.)
  // Precio por unidad que pones a mano en el formulario (€): si lo rellenas, prevalece sobre el de mercado al calcular importe/cantidad.
  const addPrecioMano = () => parseNum(document.getElementById('add-price-manual').value) || 0;
  function onAmountInput() {
    const pe = addPrecioMano() || addPriceEur();
    const amount = parseNum(document.getElementById('add-amount').value);
    if (pe > 0 && amount > 0) document.getElementById('add-qty').value = fmtInput(amount / pe, 8);
    updateEffective();
  }
  // Cambiar el precio a mano con la cantidad ya puesta: la cantidad NO cambia, se recalcula el importe. Sin cantidad, se calcula desde el importe.
  function onPriceInput() {
    const qty = parseNum(document.getElementById('add-qty').value), pe = addPrecioMano();
    if (qty > 0 && pe > 0) { document.getElementById('add-amount').value = fmtInput(qty * pe, 2); updateEffective(); }
    else onAmountInput();
  }
  function onQtyInput() {
    const pe = addPrecioMano() || addPriceEur();
    const qty = parseNum(document.getElementById('add-qty').value);
    if (pe > 0 && qty > 0) document.getElementById('add-amount').value = fmtInput(qty * pe, 2);
    updateEffective();
  }

  // Aplica el efecto de un movimiento sobre las tenencias.
  function applyMovement(tx) {
    const h = portfolio.find(a => a.token === tx.token);
    if (tx.type === 'Venta') {
      if (!h) return;
      h.qty -= tx.qty;
      if (h.qty <= 1e-9) portfolio = portfolio.filter(a => a.token !== tx.token);
      else h.costUsd = h.avgPrice * h.qty;
      return;
    }
    // Compra, Airdrop o cualquier ENTRADA de monedas: suma a la tenencia.
    // Un airdrop trae coste 0 (moneda gratis) pero es una tenencia real.
    if (h) {
      h.qty += tx.qty;
      h.costUsd += tx.totalUsd;
      h.avgPrice = h.qty > 0 ? h.costUsd / h.qty : 0;
    } else {
      const m = COINS[tx.token] || {};
      portfolio.push({
        token: tx.token, name: m.name || tx.token, qty: tx.qty,
        costUsd: tx.totalUsd, avgPrice: tx.price || 0,
        coingeckoId: m.coingeckoId, icon: m.icon, color: m.color, cssClass: m.cssClass, kind: m.kind,
        tag: 'portfolio',
      });
    }
  }

  // Deshace el efecto (para borrar o editar un movimiento).
  function reverseMovement(tx) {
    const h = portfolio.find(a => a.token === tx.token);
    if (tx.type === 'Venta') { // revertir una Venta = devolver las monedas
      if (h) { h.qty += tx.qty; h.costUsd = h.avgPrice * h.qty; }
      else {
        const m = COINS[tx.token] || {};
        portfolio.push({ token: tx.token, name: m.name || tx.token, qty: tx.qty, costUsd: tx.price * tx.qty, avgPrice: tx.price, coingeckoId: m.coingeckoId, icon: m.icon, color: m.color, cssClass: m.cssClass, kind: m.kind });
      }
    } else { // revertir Compra/Airdrop = quitar las monedas
      if (!h) return;
      h.qty -= tx.qty; h.costUsd -= tx.totalUsd;
      if (h.qty <= 1e-9) portfolio = portfolio.filter(a => a.token !== tx.token);
      else h.avgPrice = h.qty > 0 ? h.costUsd / h.qty : 0;
    }
  }

  function openAddModal(tx) {
    editingId = tx ? tx.id : null;
    addState = { token: tx ? tx.token : (portfolio[0]?.token || 'BTC'), type: tx ? tx.type : 'Compra' };   // por defecto, el primero de tu cartera
    document.getElementById('add-title').textContent = tx ? 'Editar movimiento' : 'Añadir movimiento';
    document.getElementById('add-date').value = tx ? tx.date : new Date().toISOString().slice(0, 10);
    document.getElementById('add-qty').value = tx ? fmtInput(tx.qty, 8) : '';
    document.getElementById('add-amount').value = tx ? fmtInput(tx.totalEur, 2) : '';
    document.getElementById('add-error').textContent = '';
    document.getElementById('add-derived').textContent = '';
    document.getElementById('add-coin-search').value = '';
    renderCoinResults(null);
    renderAddChips();
    renderAddPrice();
    updateEffective();
    document.getElementById('add-type').value = addState.type;
    updateTypeUI();
    document.getElementById('add-modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeAddModal() {
    editingId = null;
    document.getElementById('add-modal').classList.remove('open');
    document.body.style.overflow = '';
  }

  function submitAdd(e) {
    e.preventDefault();
    const errEl = document.getElementById('add-error');
    errEl.textContent = '';

    const token = addState.token;
    const type = addState.type;
    const date = document.getElementById('add-date').value;
    let qty = parseNum(document.getElementById('add-qty').value);
    const amountEur = parseNum(document.getElementById('add-amount').value);
    const isReward = type === 'Recompensa';
    // Compra sin precio conocido y solo importe: en una crypto se guarda como 1 unidad al precio pagado; en una acción hay que dar el precio por
    // unidad o la cantidad (con 1 unidad inventada, al llegar el precio real la posición valdría cientos de veces lo que pagaste).
    const precioManual = addSinPrecio() ? parseNum(document.getElementById('add-price-manual').value) : 0;   // € por unidad
    if (!precioManual && addPrecioMano() > 0 && !(qty > 0) && amountEur > 0) qty = amountEur / addPrecioMano();   // precio puesto a mano con precio de mercado disponible: manda el tuyo
    if (precioManual > 0) {
      if (!(qty > 0) && amountEur > 0) qty = amountEur / precioManual;
      settings.manualPrices = Object.assign({}, settings.manualPrices, { [token]: { usd: precioManual / EUR_USD, ts: Date.now() } });
    }
    if (!(qty > 0) && type === 'Compra' && amountEur > 0 && !(addPriceEur() > 0)) {
      errEl.textContent = 'Este activo no tiene precio automático: pon el precio por unidad (€) o la cantidad.'; return;
    }

    if (!date || !(qty > 0)) {
      errEl.textContent = 'Rellena fecha y cantidad (mayores que 0).';
      return;
    }
    if (!isReward && !(amountEur > 0)) {
      errEl.textContent = 'Rellena el importe (mayor que 0).';
      return;
    }

    // Recompensa = monedas gratis: coste 0€, sin precio de compra.
    // Al editar sin tocar el importe se conservan los $ con los que entró: si no,
    // corregir una cantidad o una fecha cambiaría el coste al cambio de hoy.
    const prevTx = editingId ? transactions.find(t => t.id === editingId) : null;
    const sameAmount = prevTx && prevTx.totalUsd > 0 && Math.abs(prevTx.totalEur - amountEur) < 0.005;
    const totalEur = isReward ? 0 : (sameAmount ? prevTx.totalEur : amountEur);
    const totalUsd = isReward ? 0 : (sameAmount ? prevTx.totalUsd : amountEur / EUR_USD);   // € → $ (la cartera calcula en USD)
    const priceUsd = isReward ? 0 : totalUsd / qty;

    // Si editamos, revertimos primero el movimiento viejo.
    let oldIdx = -1, oldTx = null;
    if (editingId) {
      oldIdx = transactions.findIndex(t => t.id === editingId);
      if (oldIdx >= 0) { oldTx = transactions[oldIdx]; if (oldTx.applied) reverseMovement(oldTx); }
    }

    if (type === 'Venta') {
      const h = portfolio.find(a => a.token === token);
      if (!h || qty > h.qty + 1e-9) {
        if (oldTx && oldTx.applied) applyMovement(oldTx); // deshacer la reversión
        errEl.textContent = h
          ? `No puedes vender ${fmt(qty, 6)} ${token}: solo tienes ${fmt(h.qty, 6)}.`
          : `No tienes ${token} para vender.`;
        return;
      }
    }

    const newTx = { id: editingId || uid(), date, token, type, price: priceUsd, qty, totalUsd, totalEur, applied: true };
    applyMovement(newTx);
    if (oldIdx >= 0) transactions[oldIdx] = newTx;
    else transactions.push(newTx);

    editingId = null;
    persist();
    closeAddModal();
    render();
  }

  function deleteTx(id) {
    const idx = transactions.findIndex(t => t.id === id);
    if (idx < 0) return;
    const tx = transactions[idx];
    if (tx.applied) reverseMovement(tx);   // solo revierte tenencias lo que se metió por el formulario
    transactions.splice(idx, 1);
    persist();
    render();
  }

  // ── EXPORT / IMPORT CSV (movimientos) ──
  const csvEscape = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  function exportCsv() {
    const header = ['date', 'token', 'type', 'price', 'qty', 'totalUsd', 'totalEur'];
    const rows = transactions.map(t => [t.date, t.token, t.type, t.price, t.qty, t.totalUsd, t.totalEur].map(csvEscape));
    const csv = [header.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mi-cartera-movimientos-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // Mini-modal para elegir formato (JSON completo vs CSV de movimientos).
  // Devuelve 'json' | 'csv' | null (si cancela).
  function pickFormat(title, subtitle) {
    return new Promise((resolve) => {
      const ov = document.createElement('div');
      ov.className = 'modal-overlay open';
      ov.innerHTML = `
        <div class="modal" style="max-width:440px;">
          <div class="add-modal-head">
            <h3>${title}</h3>
            <button type="button" class="modal-close" aria-label="Cerrar">&times;</button>
          </div>
          <p style="color:var(--text-secondary);font-size:13px;margin:0 0 16px;">${subtitle}</p>
          <div class="format-choice">
            <button type="button" data-fmt="json" class="format-btn">
              <span class="format-btn-title">JSON · todo</span>
              <span class="format-btn-sub">Monedas, tags, ocultos, APR y movimientos. Para llevar tu cartera a otro dispositivo.</span>
            </button>
            <button type="button" data-fmt="csv" class="format-btn">
              <span class="format-btn-title">CSV · movimientos</span>
              <span class="format-btn-sub">Solo el histórico de compras/ventas/recompensas.</span>
            </button>
          </div>
        </div>`;
      document.body.appendChild(ov);
      const done = (val) => { ov.remove(); resolve(val); };
      ov.addEventListener('click', (e) => {
        if (e.target === ov || e.target.closest('.modal-close')) return done(null);
        const b = e.target.closest('[data-fmt]');
        if (b) done(b.dataset.fmt);
      });
    });
  }

  // Export/import COMPLETO en JSON: todo el estado (monedas con tags/ocultos/APR
  // + movimientos). Sirve para llevar tu cartera idéntica a otro dispositivo.
  // Objeto de estado completo (lo comparten export a archivo y sync a Gist).
  function buildState() {
    return {
      schema: 'mi-cartera', version: 1,
      exportedAt: new Date().toISOString(),
      updatedAt: storeVersion,   // para resolver conflictos: gana el más reciente
      portfolio, transactions, settings,
    };
  }

  // Aplica un estado ya parseado (lo comparten import de archivo y pull del Gist).
  // No persiste ni pide precios: eso lo decide quien llama.
  function applyState(data) {
    if (!data || !Array.isArray(data.portfolio) || !Array.isArray(data.transactions)) {
      throw new Error('No es un backup de Mi Cartera (falta portfolio/transactions).');
    }
    portfolio = data.portfolio;
    transactions = data.transactions;
    saneaEstado(portfolio, transactions);
    fillTotalEur(transactions);
    if (data.settings) settings = Object.assign({ dcaTarget: DEFAULT_DCA_TARGET, defenseTarget: DEFAULT_DEFENSE_TARGET, strategy: DEFAULT_STRATEGY }, data.settings);
    settings.coreSplit = settings.coreSplit || {}; settings.satSplit = settings.satSplit || {};   // un backup viejo sin estos repartos rompía el pintado
    registerCustomCoins();
    registerCustomStocks();
    normalizePortfolio(portfolio);
  }

  const EXPORT_KEY = 'miCartera.ultimaExportacion', AVISO_HASTA_KEY = 'miCartera.avisoCopiaHasta';
  function exportState() {
    try { localStorage.setItem(EXPORT_KEY, String(Date.now())); } catch (e) { /* sin almacenamiento: el aviso semanal saldra siempre */ }
    const blob = new Blob([JSON.stringify(buildState(), null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mi-cartera-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function importState(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data?.portfolio)) throw new Error('No es un backup de Mi Cartera.');
        if (!confirm(`Se restaurará TODO: ${data.portfolio.length} monedas y ${data.transactions.length} movimientos (con tags, ocultos y APR). Reemplaza lo que tengas ahora. ¿Continuar?`)) return;
        applyState(data);
        persist();
        fetchPrices();   // precios en vivo tras restaurar
        alert(`Restaurado: ${portfolio.length} monedas y ${transactions.length} movimientos.`);
      } catch (e) {
        alert('Error al importar el JSON: ' + e.message);
      }
    };
    reader.readAsText(file);
  }

  // ── SYNC ENTRE DISPOSITIVOS (Gist privado de GitHub) ──
  // El "perfil" = un token de GitHub (solo permiso gists) guardado en ESTE
  // navegador. El estado (mismo JSON del export) vive en un gist privado.
  // Aviso de copia de seguridad: la cartera vive solo en este navegador. Si hace más de 7 días que no se exporta a un archivo (o nunca), sale un aviso arriba con un botón
  // de un toque; "mañana" lo aplaza un día. Si la nube está activa también se dice (esa copia se sube sola, pero no sustituye a tener un archivo).
  function avisoCopiaSemanal() {
    document.getElementById('aviso-copia')?.remove();
    if (!portfolio.length && !transactions.length) return;
    // Con la nube activa y subiendo en la última semana ya hay una copia continua: no se molesta. Y quien lo apaga a mano ('No avisar más') no lo vuelve a ver.
    const cfg = syncEnabled() ? getSync() : null;
    if (cfg && cfg.lastSync && Date.now() - cfg.lastSync < 7 * 86400000) return;
    let ultima = 0, hasta = 0, apagado = false;
    try { ultima = Number(localStorage.getItem(EXPORT_KEY)) || 0; hasta = Number(localStorage.getItem(AVISO_HASTA_KEY)) || 0; apagado = localStorage.getItem('miCartera.avisoCopiaApagado') === '1'; } catch (e) { /* sin almacenamiento */ }
    if (apagado) return;
    const dias = ultima ? Math.floor((Date.now() - ultima) / 86400000) : null;
    if ((dias !== null && dias < 7) || Date.now() < hasta) return;
    const main = document.querySelector('main.container:not(#mercado):not(#operaciones)'); if (!main) return;
    const nube = syncEnabled() ? ` Tu cartera además se copia sola en tu Gist privado${getSync().lastSync ? ' (última subida ' + new Date(getSync().lastSync).toLocaleString('es-ES') + ')' : ''}.` : '';
    const caja = document.createElement('div'); caja.id = 'aviso-copia'; caja.className = 'warning-banner';
    caja.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:12px 0';
    const txt = document.createElement('span'); txt.style.flex = '1 1 260px';
    txt.textContent = (dias === null ? 'Todavía no has guardado una copia de tu cartera en un archivo.' : `Hace ${dias} días que no guardas una copia de tu cartera en un archivo.`) + ' Los datos viven solo en este navegador: si lo borras, se pierden.' + nube;
    const ahora = document.createElement('button'); ahora.type = 'button'; ahora.className = 'link-btn'; ahora.textContent = 'Exportar ahora';
    ahora.addEventListener('click', () => { exportState(); caja.remove(); });
    const luego = document.createElement('button'); luego.type = 'button'; luego.className = 'link-btn'; luego.textContent = 'Mañana';
    luego.addEventListener('click', () => { try { localStorage.setItem(AVISO_HASTA_KEY, String(Date.now() + 86400000)); } catch (e) { /* sin almacenamiento */ } caja.remove(); });
    caja.append(txt, ahora);
    // En móvil (y donde el navegador lo permite) se puede compartir la copia como archivo: a Drive, WhatsApp, correo o Archivos. Pide un toque, como todo lo que sale del navegador.
    const copia = () => new File([JSON.stringify(buildState(), null, 2)], `mi-cartera-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.share) { try { if (navigator.canShare({ files: [copia()] })) {
      const comp = document.createElement('button'); comp.type = 'button'; comp.className = 'link-btn'; comp.textContent = 'Compartir copia';
      comp.addEventListener('click', async () => { try { await navigator.share({ files: [copia()], title: 'Mi Cartera: copia de seguridad' }); try { localStorage.setItem(EXPORT_KEY, String(Date.now())); } catch (e) { /* sin almacenamiento */ } caja.remove(); } catch (e) { /* cancelado */ } });
      caja.append(comp);
    } } catch (e) { /* este navegador no comparte archivos */ } }
    const nunca = document.createElement('button'); nunca.type = 'button'; nunca.className = 'link-btn'; nunca.textContent = 'No avisar más'; nunca.title = 'Ya tengo mis propias copias';
    nunca.addEventListener('click', () => { try { localStorage.setItem('miCartera.avisoCopiaApagado', '1'); } catch (e) { /* sin almacenamiento */ } caja.remove(); });
    caja.append(luego, nunca); main.prepend(caja);
  }

  const SYNC_KEY = 'miCartera.sync';
  const GIST_FILE = 'mi-cartera.json';
  let pushTimer = null;

  const getSync = () => {
    try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; }
    catch { return {}; }
  };
  const setSync = (obj) => localStorage.setItem(SYNC_KEY, JSON.stringify(obj));
  const syncEnabled = () => !!getSync().token;
  const gistHeaders = (token) => ({
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
  });

  function updateSyncStatus(kind, msg) {
    const el = document.getElementById('sync-status');
    if (el) {
      const cfg = getSync();
      const when = cfg.lastSync ? new Date(cfg.lastSync).toLocaleTimeString('es-ES') : '';
      el.className = `sync-status ${kind}`;
      el.textContent = kind === 'ok' ? `Sincronizado ${when ? '· ' + when : ''}`
        : kind === 'error' ? `Error de sync: ${msg || ''}`
        : kind === 'working' ? 'Sincronizando…'
        : '';
    }
    const dot = document.getElementById('sync-btn');
    if (dot) dot.classList.toggle('sync-on', syncEnabled());
  }

  // Aplica un estado que viene del gist SIN volver a empujarlo (evita ping-pong):
  // conserva el updatedAt remoto y guarda en local sin programar push.
  function applyRemote(data) {
    applyState(data);
    storeVersion = data.updatedAt || Date.now();
    saveStore({ portfolio, transactions, settings, updatedAt: storeVersion });
  }

  function syncSchedulePush() {
    if (!syncEnabled()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { syncPush(); }, 1500);
  }

  async function syncPush() {
    const cfg = getSync();
    if (!cfg.token) return;
    updateSyncStatus('working');
    const content = JSON.stringify(buildState(), null, 2);
    try {
      const url = cfg.gistId ? `https://api.github.com/gists/${cfg.gistId}` : 'https://api.github.com/gists';
      const res = await fetch(url, {
        method: cfg.gistId ? 'PATCH' : 'POST',
        headers: gistHeaders(cfg.token),
        body: JSON.stringify({
          description: 'Mi Cartera Crypto (sync)', public: false,
          files: { [GIST_FILE]: { content } },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const gist = await res.json();
      setSync({ ...cfg, gistId: gist.id, lastSync: Date.now() });
      updateSyncStatus('ok');
    } catch (e) {
      updateSyncStatus('error', e.message);
    }
  }

  async function syncPull() {
    const cfg = getSync();
    if (!cfg.token || !cfg.gistId) return;
    updateSyncStatus('working');
    try {
      const res = await fetch(`https://api.github.com/gists/${cfg.gistId}`, { headers: gistHeaders(cfg.token) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const gist = await res.json();
      const file = gist.files?.[GIST_FILE];
      if (!file) { updateSyncStatus('ok'); return; }
      const content = file.truncated ? await (await fetch(file.raw_url)).text() : file.content;
      const data = JSON.parse(content);
      if ((data.updatedAt || 0) > storeVersion) {
        applyRemote(data);
        render();
        fetchPrices();
      }
      setSync({ ...cfg, lastSync: Date.now() });
      updateSyncStatus('ok');
    } catch (e) {
      updateSyncStatus('error', e.message);
    }
  }

  // Conectar: guarda el token, busca un gist existente con nuestro archivo
  // (para enganchar un segundo dispositivo) o crea uno nuevo con el estado local.
  async function syncConnect(token) {
    setSync({ token, gistId: null });
    updateSyncStatus('working');
    try {
      const res = await fetch('https://api.github.com/gists?per_page=100', { headers: gistHeaders(token) });
      if (res.status === 401) throw new Error('Token inválido (401).');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const gists = await res.json();
      const found = gists.find(g => g.files && g.files[GIST_FILE]);
      if (found) {
        setSync({ token, gistId: found.id });
        await syncPull();          // ya había datos en la nube → los bajamos
      } else {
        await syncPush();          // primer dispositivo → creamos el gist
      }
      return true;
    } catch (e) {
      updateSyncStatus('error', e.message);
      throw e;
    }
  }

  function syncDisconnect() {
    localStorage.removeItem(SYNC_KEY);
    clearTimeout(pushTimer);
    updateSyncStatus('');
  }

  function openSyncModal() {
    const cfg = getSync();
    const connected = !!cfg.token;
    const ov = document.createElement('div');
    ov.className = 'modal-overlay open';
    ov.innerHTML = `
      <div class="modal" style="max-width:460px;">
        <div class="add-modal-head">
          <h3>Sync entre dispositivos</h3>
          <button type="button" class="modal-close" aria-label="Cerrar">&times;</button>
        </div>
        <p style="color:var(--text-secondary);font-size:13px;line-height:1.5;margin:0 0 14px;">
          Guarda tu cartera en un <strong>gist privado</strong> de GitHub para tenerla igual en todos tus dispositivos. Necesitas un token con permiso <strong>solo de gists</strong>.
          <a href="https://github.com/settings/tokens" target="_blank" rel="noopener" style="color:var(--accent-blue);">Crear token</a>.
        </p>
        ${connected ? `
          <div id="sync-status" class="sync-status ok"></div>
          <div class="sync-actions">
            <button type="button" id="sync-now-btn" class="add-submit">Sincronizar ahora</button>
            <button type="button" id="sync-disconnect-btn" class="add-cancel">Desconectar</button>
          </div>
        ` : `
          <label style="font-size:12px;color:var(--text-muted);">Token de GitHub</label>
          <input type="password" id="sync-token" placeholder="ghp_..." autocomplete="off" class="sync-input">
          <div id="sync-status" class="sync-status"></div>
          <div class="sync-actions">
            <button type="button" id="sync-connect-btn" class="add-submit">Conectar</button>
            <button type="button" class="add-cancel modal-close">Cancelar</button>
          </div>
        `}
      </div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.modal-close')) close(); });
    updateSyncStatus(connected ? 'ok' : '');

    const connectBtn = ov.querySelector('#sync-connect-btn');
    if (connectBtn) connectBtn.addEventListener('click', async () => {
      const token = ov.querySelector('#sync-token').value.trim();
      if (!token) { updateSyncStatus('error', 'Pega un token.'); return; }
      connectBtn.disabled = true;
      try { await syncConnect(token); close(); openSyncModal(); }
      catch { connectBtn.disabled = false; }
    });
    const nowBtn = ov.querySelector('#sync-now-btn');
    if (nowBtn) nowBtn.addEventListener('click', async () => { await syncPull(); await syncPush(); });
    const disBtn = ov.querySelector('#sync-disconnect-btn');
    if (disBtn) disBtn.addEventListener('click', () => {
      if (confirm('¿Desconectar el sync de este dispositivo? No borra el gist ni tus datos.')) { syncDisconnect(); close(); }
    });
  }

  function importCsvFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const lines = String(reader.result).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) throw new Error('El CSV está vacío o mal formado.');
        if (/^"?Last updated/.test(lines[0]) && lines.some(l => /^"Name","Price \(/.test(l))) { importCmcOverview(lines).catch(e => alert('CoinMarketCap Overview: ' + e.message)); return; }
        const header = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim());
        if (header.includes('Ticker') && header.includes('Price per share')) { importRevolut(lines, header); return; }
        if (header.includes('Token') && header.includes('Amount') && header.some(h => h.startsWith('Price ('))) { importCoinMarketCap(lines, header).catch(e => alert('CoinMarketCap: ' + e.message)); return; }
        const idx = {};
        ['date', 'token', 'type', 'price', 'qty', 'totalUsd', 'totalEur'].forEach(f => { idx[f] = header.indexOf(f); });
        if (idx.token < 0 || idx.type < 0) throw new Error('Cabecera CSV no reconocida. Usa: date,token,type,price,qty,totalUsd');

        const parsed = [];
        for (let i = 1; i < lines.length; i++) {
          const row = parseCsvLine(lines[i]);
          const get = (f) => (idx[f] >= 0 ? String(row[idx[f]] ?? '').replace(/^"|"$/g, '').trim() : '');
          const token = get('token').toUpperCase();
          const type = get('type');
          const date = get('date') || new Date().toISOString().slice(0, 10);
          const qty = parseFloat(get('qty'));
          const price = parseFloat(get('price'));
          const totalUsd = parseFloat(get('totalUsd')) || qty * price;
          // OJO: NO exigir price > 0. Los airdrops y las compras gratis (precio 0,
          // p.ej. ATOM/BTC recibidos) son tenencias reales; si se descartan aquí,
          // al reconstruir la cartera desde el CSV faltan y el total sale más bajo.
          if (!token || !type || !(qty > 0)) continue;
          const tx = { date, token, type, price: price > 0 ? price : 0, qty, totalUsd: totalUsd > 0 ? totalUsd : 0 };
          const totalEur = parseFloat(get('totalEur'));
          if (totalEur >= 0) tx.totalEur = totalEur;   // CSV antiguo sin la columna: lo rellena fillTotalEur
          parsed.push(tx);
        }
        fillTotalEur(parsed);
        if (!parsed.length) throw new Error('No se encontraron movimientos válidos en el CSV.');

        if (!confirm(`Se importarán ${parsed.length} movimientos y se reconstruirá la cartera. ¿Continuar?`)) return;

        // Reconstruye cartera desde cero aplicando los movimientos en orden cronológico.
        portfolio = [];
        const byDate = [...parsed].sort((a, b) => a.date.localeCompare(b.date));
        byDate.forEach(tx => {
          tx.applied = true;
          if (tx.id == null) tx.id = uid();
          applyMovement(tx);
        });
        transactions = byDate;
        persist();
        // Pide precios en vivo tras importar: si no, el P&L parte de los precios
        // de compra (cambio 0 → "$0.00 +0.00%") hasta que pulses refrescar a mano.
        fetchPrices();
        alert(`Importación completada: ${parsed.length} movimientos.`);
      } catch (e) {
        alert('Error al importar: ' + e.message);
      }
    };
    reader.readAsText(file);
  }

  // Extracto de transacciones de Revolut (Date, Ticker, Type, Quantity, Price per share, Total Amount, Currency, FX Rate). A diferencia del CSV de
  // la app, este se SUMA a lo que ya tienes (no reconstruye la cartera): solo entran las compras y ventas (BUY/SELL), se ignoran ingresos, retiradas y
  // dividendos, y un movimiento ya importado antes no se duplica.
  function importRevolut(lines, header) {
    const col = (n) => header.indexOf(n);
    const cD = col('Date'), cT = col('Ticker'), cY = col('Type'), cQ = col('Quantity'), cA = col('Total Amount'), cF = col('FX Rate');
    const money = (s) => { const m = String(s || '').match(/^([A-Z]{3})?\s*(-?[\d.]+)/); return m ? { cur: m[1] || 'USD', n: parseFloat(m[2]) } : { cur: 'USD', n: 0 }; };
    const nuevos = []; let ignoradas = 0, repetidas = 0;
    for (let i = 1; i < lines.length; i++) {
      const row = parseCsvLine(lines[i]).map(x => x.trim());
      const tipo = (row[cY] || '').toUpperCase(), tok = (row[cT] || '').toUpperCase(), qty = parseFloat(row[cQ]);
      const esCompra = tipo.startsWith('BUY'), esVenta = tipo.startsWith('SELL');
      if (!(esCompra || esVenta) || !/^[A-Z0-9.]{1,10}$/.test(tok) || !(qty > 0)) { ignoradas++; continue; }
      const { cur, n } = money(row[cA]), fx = parseFloat(row[cF]);   // FX Rate = dólares por euro
      if (!(n > 0)) { ignoradas++; continue; }
      const totalUsd = cur === 'EUR' ? n / EUR_USD : n, totalEur = cur === 'EUR' ? n : (fx > 0 ? n / fx : n * EUR_USD);
      const date = (row[cD] || '').slice(0, 10), rv = `${row[cD]}|${tok}|${tipo}|${qty}`;
      if (transactions.some(t => t.rv === rv)) { repetidas++; continue; }
      nuevos.push({ date, token: tok, type: esCompra ? 'Compra' : 'Venta', price: totalUsd / qty, qty, totalUsd, totalEur: Math.round(totalEur * 100) / 100, rv });
    }
    if (!nuevos.length) { alert(`No hay compras ni ventas nuevas en el extracto (${repetidas} ya importadas, ${ignoradas} filas ignoradas).`); return; }
    if (!confirm(`Revolut: se añadirán ${nuevos.length} movimientos (compras y ventas) a tu cartera sin borrar nada. Se ignoran ${ignoradas} filas (ingresos, retiradas, dividendos). ¿Continuar?`)) return;
    nuevos.sort((x, y) => x.date.localeCompare(y.date));
    const stocks = Object.assign({}, settings.customStocks);
    nuevos.forEach(tx => { if (!COINS[tx.token] && !stocks[tx.token]) stocks[tx.token] = { name: tx.token }; });
    settings.customStocks = stocks; registerCustomStocks();
    nuevos.forEach(tx => {
      if (!COINS[tx.token] || COINS[tx.token].kind !== 'stock') return;   // el símbolo ya es una crypto de tu catálogo: no se mezcla
      tx.applied = true; tx.id = uid();
      applyMovement(tx); transactions.push(tx);
    });
    persist(); render(); fetchPrices();
    alert(`Importación de Revolut completada: ${nuevos.length} movimientos.`);
  }

  // CSV "Overview" de CoinMarketCap: foto de tus tenencias actuales (Name, Amount, Avg Buy Price...), sin movimientos.
  // Ajusta cada moneda a la cantidad del archivo: si te falta, añade una Compra por la diferencia (a tu precio medio); si te sobra, una Venta. Nunca borra.
  async function importCmcOverview(lines) {
    const fecha = ((lines[0].match(/\d{4}-\d{2}-\d{2}/) || [])[0]) || new Date().toISOString().slice(0, 10);
    const h = lines.findIndex(l => /^"Name","Price \(/.test(l));
    const head = parseCsvLine(lines[h]).map(x => x.trim());
    const cN = head.indexOf('Name'), cQ = head.indexOf('Amount'), cA = head.findIndex(x => x.startsWith('Avg Buy'));
    const num = (s) => parseFloat(String(s || '').replace(/,/g, ''));
    const monedas = {}, cambios = [], sinMoneda = [], filasTok = new Set();
    for (let i = h + 1; i < lines.length; i++) {
      const row = parseCsvLine(lines[i]).map(x => x.trim()), name = row[cN], qty = num(row[cQ]), avg = num(row[cA]);
      if (!name || !(qty > 0)) continue;
      let tok = Object.keys(COINS).find(t => COINS[t].kind !== 'stock' && COINS[t].name.toLowerCase() === name.toLowerCase()) || (COINS[name.toUpperCase()] && COINS[name.toUpperCase()].kind !== 'stock' ? name.toUpperCase() : undefined);
      if (!tok) {
        try {
          const r = (await searchCoins(name)).filter(c => c.name.toLowerCase() === name.toLowerCase()).sort((x, y) => (x.market_cap_rank || 1e9) - (y.market_cap_rank || 1e9))[0];
          if (r && /^[A-Z0-9]{1,12}$/.test(r.symbol.toUpperCase()) && !COINS[r.symbol.toUpperCase()]) { tok = r.symbol.toUpperCase(); monedas[tok] = r; }
        } catch (e) { /* sin moneda */ }
        await new Promise(r => setTimeout(r, 250));
      }
      if (!tok) { sinMoneda.push(name); continue; }
      filasTok.add(tok);
      const tengo = (portfolio.find(x => x.token === tok) || {}).qty || 0, dif = qty - tengo;
      if (Math.abs(dif) > Math.max(qty * 0.0005, 1e-9)) cambios.push({ token: tok, name, dif, avg: avg > 0 ? avg : 0 });
    }
    const enArchivo = new Set(cambios.map(c => c.token));
    const fuera = portfolio.filter(x => x.kind !== 'stock' && x.qty > 0 && !enArchivo.has(x.token) && !filasTok.has(x.token));
    const nuevas = Object.keys(monedas);
    if (!cambios.length && !fuera.length) { alert(`CoinMarketCap Overview: tu cartera ya coincide${sinMoneda.length ? ` (no encontradas: ${sinMoneda.join(', ')})` : ''}.`); return; }
    const lista = cambios.map(c => `${c.dif > 0 ? '+' : ''}${+c.dif.toFixed(6)} ${c.token}`).join(', ');
    if (!confirm(`CoinMarketCap Overview: se ajustarán ${cambios.length} monedas a las cantidades del archivo (${lista}). No se borra nada${nuevas.length ? `\n\nMonedas nuevas: ${nuevas.map(t => `${t} = ${monedas[t].name}`).join(', ')}` : ''}${sinMoneda.length ? `\n\nNo encontradas (se saltan): ${sinMoneda.join(', ')}` : ''}.\n\n¿Continuar?`)) return;
    if (nuevas.length) {
      settings.customCoins = Object.assign({}, settings.customCoins, ...nuevas.map(t => ({ [t]: { name: monedas[t].name, coingeckoId: monedas[t].id, icon: monedas[t].large || monedas[t].thumb } })));
      registerCustomCoins();
    }
    // Monedas que tienes en la app y NO están en el archivo: solo se ponen a cero si lo confirmas aparte.
    const aCero = fuera.length && confirm(`Estas monedas están en tu cartera pero NO en el archivo: ${fuera.map(x => `${x.token} (${+x.qty.toFixed(6)})`).join(', ')}.

Aceptar = ponerlas a cero (se registra una Venta de todo). Cancelar = dejarlas como están.`);
    const txs = cambios.filter(c => COINS[c.token]).map(c => ({ date: fecha, token: c.token, type: c.dif > 0 ? 'Compra' : 'Venta', price: c.avg, qty: Math.abs(c.dif), totalUsd: Math.abs(c.dif) * c.avg }));
    if (aCero) fuera.forEach(x => txs.push({ date: fecha, token: x.token, type: 'Venta', price: x.avgPrice || 0, qty: x.qty, totalUsd: x.costUsd || 0 }));
    fillTotalEur(txs);
    txs.forEach(tx => { tx.applied = true; tx.id = uid(); applyMovement(tx); transactions.push(tx); });
    persist(); render(); fetchPrices();
    alert(`Overview de CoinMarketCap cargado: ${txs.length} monedas ajustadas.`);
  }

  // CSV de CoinMarketCap (Portfolio > Exportar): Date (UTC+2:00),Token,Type,Price (USD),Amount,Total value (USD),Fee,...
  // Solo AÑADE movimientos (como el de Revolut): no reconstruye la cartera, así que no toca tus acciones. Salta los que ya tengas (misma fecha, moneda y cantidad).
  // Las monedas que la app no conoce se buscan en CoinGecko (símbolo exacto, mejor puesto por capitalización) y SOLO se dan de alta si confirmas, con su nombre a la vista.
  async function importCoinMarketCap(lines, header) {
    const col = (p) => header.findIndex(h => h.startsWith(p));
    const cD = col('Date'), cT = col('Token'), cY = col('Type'), cP = col('Price'), cQ = col('Amount'), cV = col('Total value');
    const num = (s) => parseFloat(String(s || '').replace(/,/g, ''));   // "2,482.82" -> 2482.82
    const filas = []; let ignoradas = 0, repetidas = 0;
    for (let i = 1; i < lines.length; i++) {
      const row = parseCsvLine(lines[i]).map(x => x.trim());
      const tipo = (row[cY] || '').toLowerCase(), tok = (row[cT] || '').toUpperCase(), qty = num(row[cQ]), price = num(row[cP]);
      if ((tipo !== 'buy' && tipo !== 'sell') || !(qty > 0) || !/^[A-Z0-9]{1,12}$/.test(tok) || (COINS[tok] && COINS[tok].kind === 'stock')) { ignoradas++; continue; }
      filas.push({ tok, qty, price, tipo, date: (row[cD] || '').slice(0, 10), totalUsd: num(row[cV]) || qty * price || 0 });
    }
    const monedas = {}, sinMoneda = new Set(), dudosas = new Set();
    for (const tok of new Set(filas.map(f => f.tok).filter(t => !COINS[t]))) {
      try {
        const exactas = (await searchCoins(tok)).filter(c => c.symbol.toUpperCase() === tok).sort((x, y) => (x.market_cap_rank || 1e9) - (y.market_cap_rank || 1e9));
        if (exactas.length) { monedas[tok] = exactas[0]; if (exactas.length > 1) dudosas.add(tok); } else sinMoneda.add(tok);
      } catch (e) { sinMoneda.add(tok); }
      await new Promise(r => setTimeout(r, 250));   // sin ametrallar a CoinGecko
    }
    const nuevos = [];
    for (const f of filas) {
      if (!COINS[f.tok] && !monedas[f.tok]) { ignoradas++; continue; }
      const type = f.tipo === 'buy' ? 'Compra' : 'Venta';
      if (transactions.some(t => t.token === f.tok && t.type === type && t.date === f.date && Math.abs(t.qty - f.qty) <= f.qty * 0.001)) { repetidas++; continue; }
      nuevos.push({ date: f.date, token: f.tok, type, price: f.price > 0 ? f.price : f.totalUsd / f.qty, qty: f.qty, totalUsd: f.totalUsd });
    }
    const altas = Object.keys(monedas).filter(t => nuevos.some(n => n.token === t));
    const aviso = `${repetidas} ya estaban (misma fecha, moneda y cantidad), ${ignoradas} filas ignoradas${sinMoneda.size ? `; no encontradas en CoinGecko: ${[...sinMoneda].join(', ')}` : ''}`;
    if (!nuevos.length) { alert(`CoinMarketCap: no hay movimientos nuevos (${aviso}).`); return; }
    const lista = altas.map(t => `${t} = ${monedas[t].name}${dudosas.has(t) ? ' (elegida entre varias con ese símbolo)' : ''}`).join(', ');
    if (!confirm(`CoinMarketCap: se añadirán ${nuevos.length} movimientos a tu cartera sin borrar nada (${aviso}).${altas.length ? `\n\nMonedas nuevas que se darán de alta: ${lista}. Si alguna no es la tuya, cancela.` : ''}\n\n¿Continuar?`)) return;
    if (altas.length) {   // alta como al elegir una moneda en la búsqueda
      settings.customCoins = Object.assign({}, settings.customCoins, ...altas.map(t => ({ [t]: { name: monedas[t].name, coingeckoId: monedas[t].id, icon: monedas[t].large || monedas[t].thumb } })));
      registerCustomCoins();
    }
    const validos = nuevos.filter(n => COINS[n.token]);
    fillTotalEur(validos);
    validos.sort((x, y) => x.date.localeCompare(y.date));
    validos.forEach(tx => { tx.applied = true; tx.id = uid(); applyMovement(tx); transactions.push(tx); });
    persist(); render(); fetchPrices();
    alert(`Importación de CoinMarketCap completada: ${validos.length} movimientos${altas.length ? ` y ${altas.length} monedas nuevas` : ''}.`);
  }

  function parseCsvLine(line) {
    const out = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQ) {
        if (c === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  }

  // Restaura la app a cero: borra los movimientos de ESTE navegador, el service
  // worker y toda la caché del service worker (para que un deploy o archivos
  // nuevos no se queden atascados sirviendo la versión vieja).
  async function resetEverything() {
    const ok = confirm(
      '¿Poner la app a cero?\n\n' +
      'Se borrarán TODOS los movimientos, holdings y datos guardados en ESTE navegador.\n' +
      'También se elimina el service worker y toda la caché.\n\n' +
      '¿Continuar?'
    );
    if (!ok) return;
    // Cada paso de limpieza va aislado: si uno falla (SW/caché en mal estado o
    // bajo file://), NO debe impedir el reload final. Antes, un throw aquí dejaba
    // el localStorage borrado pero la vista intacta hasta pulsar F5 a mano.
    try {
      localStorage.removeItem(STORE_KEY);
    } catch (e) {
      console.warn('No se pudo limpiar localStorage:', e);
    }
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        regs.forEach((r) => r.unregister());
      }
    } catch (e) {
      console.warn('No se pudo desregistrar el service worker:', e);
    }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch (e) {
      console.warn('No se pudo limpiar la caché:', e);
    }
    location.reload();
  }

  // ── INIT ──
  async function init() {
    renderSkeletons();

    // Arranque con lo que ya hay en disco: si existe snapshot de precios, se
    // pinta YA (en vez de dejar skeleton 10 s mientras el primer fetch agota
    // retries). El estado del punto refleja su antigüedad y el fetch siguiente
    // lo actualizará a los precios vivos.
    // Render siempre al arrancar — transacciones, cartera y movimientos
    // no necesitan precios. Si hay snapshot cacheado se usan; si no, los
    // valores monetarios quedan en '—' hasta que llega la API.
    {
      const mins = cachedPrices.ts
        ? Math.max(0, Math.floor((Date.now() - cachedPrices.ts) / 60000))
        : null;
      if (cachedPrices.ts && mins > CACHE_MAX_MIN) setLiveState('stale', mins);
      render();
    }
    fetchEurUsd();   // cambio €/$ en vivo; vuelve a pintar cuando llega

    const refreshBtn = document.getElementById('refresh-prices');
    if (refreshBtn) refreshBtn.addEventListener('click', () => fetchPrices());

    // Al volver a la pestaña (viene del background) refresca al momento; en
    // background los ticks se dilatan y era fácil quedarse con precios viejos.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) fetchPrices();
    });

    // APR de staking editable: tocar el porcentaje (en la tarjeta de staking o en la ficha) pide el nuevo.
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-apr-edit]');
      const s = el && portfolio.find(x => x.token === el.dataset.aprEdit && x.tag === 'staking');
      if (!s) return;
      const input = prompt(`APR de ${s.token} (en %, solo número, p.ej. 12.5):`, +((s.apr || 0) * 100).toFixed(2));
      if (input === null) return;
      const v = parseFloat(String(input).replace(',', '.'));
      if (isNaN(v) || v < 0) return;
      s.apr = v / 100;
      persist();
      const ficha = document.getElementById('token-modal');
      if (ficha && ficha.classList.contains('open')) closeModal();
      render();
    });

    // Tocar "Mi Cartera" (arriba a la izquierda) vuelve al inicio de la página.
    const logo = document.querySelector('.logo');
    if (logo) {
      logo.style.cursor = 'pointer'; logo.setAttribute('role', 'button'); logo.setAttribute('tabindex', '0'); logo.title = 'Volver al inicio';
      const alInicio = () => window.scrollTo({ top: 0, behavior: 'smooth' });
      logo.addEventListener('click', alInicio);
      logo.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alInicio(); } });
    }

    document.getElementById('currency-switch').addEventListener('click', () => {
      setCurrency(currency === 'USD' ? 'EUR' : 'USD');
    });

    // Tema claro/oscuro: preferencia local de este navegador (no viaja por el gist).
    // El icono muestra el estado: sol de día (claro), luna de noche (oscuro).
    const THEME_KEY = 'miCartera.theme';
    const sunSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    const moonSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>';
    const themeBtn = document.getElementById('theme-btn');
    const applyTheme = (t) => {
      document.body.classList.toggle('light', t === 'light');
      if (themeBtn) themeBtn.innerHTML = t === 'light' ? sunSvg : moonSvg;
    };
    applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
    if (themeBtn) themeBtn.addEventListener('click', () => {
      const next = document.body.classList.contains('light') ? 'dark' : 'light';
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
      render();   // redibuja los gráficos con el tema nuevo
    });

    setupSortable('asset-table');
    setupSortable('tx-table');

    const planBox = document.getElementById('plan-panel');
    planBox.addEventListener('change', onPlanPanelChange);
    planBox.addEventListener('click', (e) => {   // 25 / 50 / 75 % de un toque: lo mismo que mover el deslizador del ratio, pero justo en ese punto
      const b = e.target.closest('[data-rc-set]'); if (!b) return;
      settings.bolsaTarget = 100 - Number(b.dataset.rcSet); fitTargetsTo100(); persist(); render();
    });

    document.getElementById('sec-cartera').addEventListener('click', (e) => {
      const editBtn = e.target.closest('.card-edit');
      if (editBtn) {
        if (editBtn.id === 'core-edit')    editCoreTarget();
        else if (editBtn.id === 'sat-edit')    editSatTarget();
        else if (editBtn.id === 'defense-edit') editDefenseTarget();
        else if (editBtn.id === 'bolsa-edit') editBolsaTarget();
        return;
      }
      const card = e.target.closest('.card[data-bucket]');
      if (card) openBucketModal(card.dataset.bucket);
    });

    document.getElementById('asset-tbody').addEventListener('click', (e) => {
      const row = e.target.closest('tr[data-token]');
      if (row) openTokenModal(row.dataset.token);
    });

    document.getElementById('export-btn').addEventListener('click', async () => {
      const fmt = await pickFormat('Exportar', '¿Qué quieres exportar?');
      if (fmt === 'json') exportState();
      else if (fmt === 'csv') exportCsv();
    });
    document.getElementById('import-btn').addEventListener('click', async () => {
      const fmt = await pickFormat('Importar', '¿Qué vas a importar?');
      if (!fmt) return;
      pendingImportFormat = fmt;
      const inp = document.getElementById('import-file');
      inp.accept = fmt === 'json' ? '.json,application/json' : '.csv,text/csv';
      inp.click();
    });
    document.getElementById('import-file').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) {
        if (pendingImportFormat === 'json') importState(f);
        else importCsvFile(f);
      }
      e.target.value = '';
      pendingImportFormat = null;
    });

    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetEverything);

    const syncBtn = document.getElementById('sync-btn');
    if (syncBtn) syncBtn.addEventListener('click', openSyncModal);
    updateSyncStatus(syncEnabled() ? 'ok' : '');
    avisoCopiaSemanal();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // pide al navegador que no borre los datos de esta web cuando le falte espacio
    if (syncEnabled()) syncPull();   // al arrancar, baja lo último de la nube

    const searchInput = document.getElementById('tx-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        txFilter = e.target.value;
        renderTransactions();
      });
    }

    const navLinks = document.querySelectorAll('.nav-link');
    const sections = document.querySelectorAll('[id^="sec-"]');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          navLinks.forEach(l => l.classList.remove('active'));
          const active = document.querySelector(`.nav-link[href="#${entry.target.id}"]`);
          if (active) active.classList.add('active');
        }
      });
    }, { rootMargin: '-120px 0px -60% 0px' });
    sections.forEach(s => observer.observe(s));

    // Apartados plegables: cada uno recuerda si lo dejaste cerrado (preferencia de este navegador, como la moneda).
    const PLEGADOS_KEY = 'miCartera.plegados';
    let plegados = [];
    try { plegados = JSON.parse(localStorage.getItem(PLEGADOS_KEY) || '[]'); } catch (e) { /* sin almacenamiento: todos abiertos */ }
    document.querySelectorAll('details.collapsible-section[id]').forEach(sec => {
      if (plegados.includes(sec.id)) sec.open = false;
      sec.addEventListener('toggle', () => {
        plegados = plegados.filter(id => id !== sec.id).concat(sec.open ? [] : [sec.id]);
        try { localStorage.setItem(PLEGADOS_KEY, JSON.stringify(plegados)); } catch (e) { /* sin almacenamiento: no se recuerda */ }
      });
    });
    // Reservas es al revés: plegada salvo que la hayas dejado abierta.
    const secReservas = document.getElementById('sec-reservas');
    try { secReservas.open = localStorage.getItem('miCartera.reservasAbierta') === '1'; } catch (e) { /* sin almacenamiento: plegada */ }
    secReservas.addEventListener('toggle', () => { try { localStorage.setItem('miCartera.reservasAbierta', secReservas.open ? '1' : '0'); } catch (e) { /* no se recuerda */ } });
    document.getElementById('reservas-add').addEventListener('click', () => {
      settings.reservas = [...getReservas(), { nombre: '', eur: 0 }]; reservaEditando = getReservas().length - 1; persist(); document.activeElement.blur(); renderReservas();
      document.querySelector('#reservas-lista .reserva-form input')?.focus();
    });
    // Un enlace del menú a un apartado cerrado lo abre (si no, saltaría a un título plegado)
    navLinks.forEach(l => l.addEventListener('click', () => {
      const sec = document.querySelector(l.getAttribute('href'));
      if (sec && sec.tagName === 'DETAILS') sec.open = true;
    }));

    // FAB + formulario "Añadir movimiento"
    document.getElementById('add-fab').addEventListener('click', () => openAddModal());
    document.getElementById('tx-tbody').addEventListener('click', (e) => {
      const del = e.target.closest('.tx-del');
      const ed = e.target.closest('.tx-edit');
      if (del) { if (confirm('¿Borrar este movimiento?')) deleteTx(del.dataset.txid); }
      else if (ed) { const t = transactions.find(x => x.id === ed.dataset.txid); if (t) openAddModal(t); }
    });
    document.getElementById('add-close').addEventListener('click', closeAddModal);
    document.getElementById('add-cancel').addEventListener('click', closeAddModal);
    document.getElementById('add-modal').addEventListener('click', (e) => {
      if (e.target.id === 'add-modal') closeAddModal();
    });
    document.getElementById('add-coin-chips').addEventListener('click', (e) => {
      const x = e.target.closest('.chip-hide');
      if (x) {   // ocultar del selector: no toca la cartera, solo la lista de chips
        if (!confirm(`¿Ocultar ${x.dataset.hide} de la lista? Tu posición no se toca.`)) return;
        settings.chipsOcultos = [...new Set([...(settings.chipsOcultos || []), x.dataset.hide])];
        persist();
        renderAddChips();
        return;
      }
      const chip = e.target.closest('.coin-chip');
      if (!chip) return;
      selectToken(chip.dataset.token);
    });
    // Dos buscadores separados: crypto (CoinGecko) o acción/ETF (Twelve Data). Mezclarlos ofrecía tokens crypto que imitan acciones
    // (p. ej. "Tesla (Backpack Securities)") junto a la acción de verdad, y quedaban clasificados como crypto.
    let modoBusqueda = 'crypto', esperaBusqueda, contadorBusqueda = 0;
    try { if (localStorage.getItem('buscarEn') === 'bolsa') modoBusqueda = 'bolsa'; } catch (e) { /* sin almacenamiento: crypto */ }
    const buscador = document.getElementById('add-coin-search');
    function pintarModoBusqueda() {
      document.querySelectorAll('#add-search-mode .coin-chip').forEach(b => b.classList.toggle('active', b.dataset.mode === modoBusqueda));
      buscador.placeholder = modoBusqueda === 'bolsa' ? 'Busca una acción o ETF (p. ej. NVDA, sp500, VUAA)' : '¿No está? Búscala (p. ej. usdt, sui…)';
    }
    pintarModoBusqueda();
    document.getElementById('add-search-mode').addEventListener('click', (e) => {
      const b = e.target.closest('.coin-chip');
      if (!b) return;
      modoBusqueda = b.dataset.mode;
      try { localStorage.setItem('buscarEn', modoBusqueda); } catch (err) { /* no se recuerda */ }
      pintarModoBusqueda();
      document.getElementById('add-error').textContent = '';
      renderCoinResults(null);
      if (buscador.value.trim().length >= 2) buscador.dispatchEvent(new Event('input'));
    });
    buscador.addEventListener('input', (e) => {
      clearTimeout(esperaBusqueda);
      const q = e.target.value.trim();
      if (q.length < 2) { renderCoinResults(null); return; }
      esperaBusqueda = setTimeout(async () => {
        const mio = ++contadorBusqueda, modo = modoBusqueda;
        try {
          const lista = modo === 'bolsa' ? await searchStocks(q) : await searchCoins(q);
          if (mio !== contadorBusqueda || modo !== modoBusqueda) return;   // llegó tarde: ya se buscó otra cosa u otro modo
          document.getElementById('add-error').textContent = '';
          renderCoinResults(lista);
        } catch (err) {
          if (mio === contadorBusqueda) document.getElementById('add-error').textContent = modo === 'bolsa' ? 'No se pudo buscar ahora; prueba en un minuto.' : 'No se pudo buscar ahora (límite de CoinGecko); prueba en un minuto.';
        }
      }, 450);
    });
    document.getElementById('add-type').addEventListener('change', (e) => {
      addState.type = e.target.value;
      updateTypeUI();
    });
    document.getElementById('add-qty').addEventListener('input', onQtyInput);
    document.getElementById('add-amount').addEventListener('input', onAmountInput);
    document.getElementById('add-price-manual').addEventListener('input', onPriceInput);
    document.getElementById('add-form').addEventListener('submit', submitAdd);

    document.querySelectorAll('.seg-grupo button').forEach(b => b.addEventListener('click', () => {
      grupoVista[b.parentElement.dataset.seccion] = b.dataset.g;
      renderAllocation(); renderEvolutionChart(); renderTransactions(); renderAssetTable();
    }));

    // Botón "atrás" del móvil: cada ventana abierta (modal) añade una entrada al historial; atrás cierra la ventana en vez de sacar de la app.
    // Si se cierra con su X, se retira esa entrada (history.go) y el popstate que provoca se ignora.
    let entradas = 0, ignorarPop = false;
    const abiertas = () => document.querySelectorAll('.modal-overlay.open');
    new MutationObserver(() => {
      const n = abiertas().length;
      while (entradas < n) { history.pushState({ ventana: true }, ''); entradas++; }
      if (entradas > n) { const sobran = entradas - n; entradas = n; ignorarPop = true; history.go(-sobran); }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.addEventListener('popstate', () => {
      if (ignorarPop) { ignorarPop = false; return; }
      if (entradas > 0) entradas--;
      const arriba = [...abiertas()].pop();
      const x = arriba && arriba.querySelector('.modal-close');
      if (x) x.click();
    });

    try { if (localStorage.getItem('miCartera.moneda') === 'EUR') setCurrency('EUR'); } catch (e) { /* sin almacenamiento */ }   // recuerda la moneda elegida
    // Render inmediato con snapshot cacheado — no espera a la API.
    // El usuario ve sus movimientos y cartera al instante; los precios
    // se actualizan en cuanto llega la respuesta de CoinGecko.
    render();

    await fetchPrices();
    refreshInterval = setInterval(fetchPrices, 270000);  // 270s = ~320 llamadas/día a CoinGecko

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal(); closeAddModal(); }
    });
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', App.init);

// ═══════════════════════════════════════════════════════════════
// PWA — registro del service worker (instalable en móvil)
// ═══════════════════════════════════════════════════════════════
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const localOnly = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  window.addEventListener('load', () => {
    if (localOnly) {
      // En desarrollo (localhost) NUNCA se usa service worker: su caché solo
      // lía (sirve código viejo de visitas previas aunque cambies archivos).
      // Desregistra cualquier SW viejo que quede de pruebas anteriores.
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister());
      });
    } else {
      navigator.serviceWorker.register('sw.js').catch((err) => {
        console.warn('No se pudo registrar el service worker:', err);
      });
    }
  });
}
