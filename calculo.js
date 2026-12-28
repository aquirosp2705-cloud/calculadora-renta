/* Cálculo del impuesto a la renta de una persona natural en Ecuador, paso a paso y listo para explicarlo.
   Lo usan igual la computadora, el iPhone y el iPad: todo se calcula en el propio aparato.

   Base legal (texto vigente a diciembre de 2026):
   - Tabla: LRTI art. 36 y resolución anual del SRI (tablas.json).
   - Rebaja por gastos personales: LRTI, artículo agregado después del art. 10, y art. 34 del Reglamento: 18 % del menor
     valor entre los gastos y N canastas de enero (100 con discapacidad o enfermedad catastrófica, rara o huérfana, propia
     o de una carga). El tope es uno solo para todos los rubros juntos; no hay un máximo por rubro (formulario SRI-GP 2026).
     Aquí no se puede escribir más que ese tope: lo que lo supera ya no baja el impuesto.
   - Exoneraciones de adulto mayor y discapacidad: LRTI art. 9, num. 12 (no se suman: la más beneficiosa).
   - Dividendos: LRTI art. 39.2 (R.O. 112-3S, 28-ago-2025): impuesto único del 12 %, con 3 salarios básicos exentos por
     sociedad y año. Lo distribuido antes de esa fecha en 2025 va a la renta global por el 40 %.
   - Sociedad conyugal: LRTI art. 5. Pérdidas: LRTI art. 11. RIMPE: LRTI art. 97.6. */
const Calculo = (() => {
"use strict";
const ANIO_BASE = 2026, ANIO_MIN = 2025;         // el año con todos los valores definitivos; el primero que se puede elegir
const DIVIDENDO_PCT = 12, DIVIDENDO_SBU = 3, DIVIDENDO_ANTES_PCT = 40;
const RIMPE_CUOTAS = [[0, 0], [2500, 5], [5000, 15], [10000, 35], [15000, 60]];           // sobre el ingreso bruto
const RIMPE_TABLA = [[20000, 60, 1], [50000, 360, 1.25], [75000, 672.5, 1.5], [100000, 1047.5, 1.75], [200000, 2797.52, 2]];
const TOPE_POPULAR = 20000, TOPE_RIMPE = 300000;
const DISCAPACIDAD = [[30, 60], [50, 70], [75, 80], [85, 100]];                           // desde qué grado, qué % le corresponde
const GASTOS = [["vivienda", "Vivienda"], ["salud", "Salud"], ["educacion", "Educación, arte y cultura"], ["alimentacion", "Alimentación"],
  ["vestimenta", "Vestimenta"], ["turismo", "Turismo en Ecuador"]];
const ESTADOS = {soltero:"Soltero/a", casado:"Casado/a", union:"Unión de hecho", divorciado:"Divorciado/a", viudo:"Viudo/a"};
const REGIMENES = {GENERAL:"Régimen general", RIMPE_EMPRENDEDOR:"RIMPE Emprendedor", RIMPE_NEGOCIO_POPULAR:"RIMPE Negocio popular"};
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CONCEPTOS = {sueldo:"Sueldo", extras:"Extras, comisiones y bonos", utilidades:"Utilidades", e_retenido:"Impuesto descontado",
  f_ingresos:"Lo que factura", f_gastos:"Gastos de su actividad", f_iess:"Aporte propio al IESS", f_retenido:"Retenciones de sus facturas",
  o_arriendos:"Arriendos", o_gastos_arriendo:"Gastos del bien arrendado", o_intereses:"Intereses", o_otros:"Otros ingresos",
  o_retenido:"Retenciones de otros ingresos", g_vivienda:"Vivienda", g_salud:"Salud", g_educacion:"Educación, arte y cultura",
  g_alimentacion:"Alimentación", g_vestimenta:"Vestimenta", g_turismo:"Turismo en Ecuador"};
const SON_INGRESO = ["sueldo", "extras", "utilidades", "f_ingresos", "o_arriendos", "o_intereses", "o_otros"];
const SIGUE_EL_ULTIMO = ["sueldo", "e_retenido"];     // se sugiere el valor del último mes; en los demás, el promedio

// ---------------------------------------------------------------- números y textos
const r2 = x => { x = +x || 0; const v = Math.round(Math.abs(x) * 100 * (1 + 1e-12)) / 100; return (x < 0 ? -v : v) + 0; };
const num = (v, max = 1e10) => { const x = Number(v); return x > 0 ? Math.min(x, max) : 0; };          // vacío o mal escrito = 0
const hay = v => v !== "" && v !== null && v !== undefined;
const N = "\u00A0";                   // espacio que no se parte: el $ y el % no se separan de su número
const usd = x => "$" + N + r2(x).toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2});
const usd0 = x => Number.isInteger(r2(x)) ? "$" + N + r2(x).toLocaleString("en-US") : usd(x);
const pct = x => +(+x).toFixed(2) + N + "%";
const mayus = t => t ? t[0].toUpperCase() + t.slice(1) : t;
const tramoMeses = (a, b) => a === b ? MESES[a] : `${MESES[a]} a ${MESES[b]}`;
const baja = x => Math.floor(x * 100 + 1e-6) / 100;           // al centavo, sin pasarse
const suma = l => l.reduce((a, x) => a + x.valor, 0);

// ---------------------------------------------------------------- tablas y valores del año
let OFICIAL = {}, GUARDADO = {};      // lo que trae el programa y lo que se actualizó en este aparato
function usarTablas(oficial, guardado){
  OFICIAL = oficial || {}; GUARDADO = JSON.parse(JSON.stringify(guardado || {}));
  for (const a of Object.keys(GUARDADO.subidas || {}))         // la oficial que llega después manda sobre la que se pegó a mano
    if ((OFICIAL.tablas || {})[a] && String(GUARDADO.subidas[a].fecha).slice(0, 10) < OFICIAL.fecha && GUARDADO.tablas) delete GUARDADO.tablas[a];
}
const juntar = clave => { const o = {}; for (const x of [OFICIAL[clave], GUARDADO[clave]]) for (const a in x || {}) o[+a] = x[a]; return o; };
function vigente(valores, anio){       // [valor, año del que sale]: el del año o, si aún no existe, el último anterior
  const l = Object.keys(valores).map(Number).sort((a, b) => a - b), previos = l.filter(a => a <= anio), a = previos.length ? previos[previos.length - 1] : l[0];
  return [valores[a], a];
}
function resolucion(anio){
  const de = x => (x || {})[anio];
  return de(OFICIAL.resoluciones) || de(GUARDADO.resoluciones) || (de(GUARDADO.subidas) || {}).resolucion || "";
}
function parametros(anio){             // todos los valores del año y cuáles son provisionales
  const [tabla, aTabla] = vigente(juntar("tablas"), anio), [canasta, aCanasta] = vigente(juntar("canastas"), anio), [sbu, aSbu] = vigente(juntar("sbu"), anio);
  const [reglas] = vigente(juntar("reglas"), anio), pendientes = [];
  if (aTabla !== anio) pendientes.push({que:"tabla", texto:`la tabla del impuesto a la renta ${anio} (se usa la de ${aTabla})`});
  if (aCanasta !== anio) pendientes.push({que:"canasta", texto:`la canasta básica de enero de ${anio} (se usa la de ${aCanasta}: ${usd(canasta)})`});
  if (aSbu !== anio) pendientes.push({que:"sbu", texto:`el salario básico de ${anio} (se usa el de ${aSbu}: ${usd0(sbu)})`});
  return {anio, anio_tabla:aTabla, tabla:tabla.map((f, i) => ({desde:f[0], hasta:i + 1 < tabla.length ? tabla[i + 1][0] : null, fijo:f[1], pct:f[2]})),
    resolucion:resolucion(aTabla), fraccion_basica:tabla[1][0], canasta, sbu, rebaja_pct:reglas.rebaja_pct, cargas:reglas.cargas, catastrofica:reglas.catastrofica, pendientes};
}
function impuesto(base, tabla){        // [impuesto, fila en que cae]
  let fila = tabla[0]; for (const f of tabla) if (base > f.desde) fila = f;
  return [r2(fila.fijo + (base - fila.desde) * fila.pct / 100), fila];
}
function anios(hoy = new Date()){      // desde 2025 hasta el siguiente al actual (o el último con tabla)
  const ultimo = Math.max(hoy.getFullYear() + 1, 2027, ...Object.keys(juntar("tablas")).map(Number)), l = [];
  for (let a = ANIO_MIN; a <= ultimo; a++) l.push(a);
  return l;
}
// año con el que se abre: hasta mayo, el que se está declarando; desde junio, el que corre
const anioBase = (hoy = new Date()) => Math.max(ANIO_BASE, hoy.getFullYear() - (hoy.getMonth() < 5 ? 1 : 0));
const porcentajeDiscapacidad = grado => { let p = 0; for (const [desde, x] of DISCAPACIDAD) if (grado >= desde) p = x; return p; };

// ---------------------------------------------------------------- actualizar las tablas en el propio aparato
function leerNumero(t){
  t = t.trim();
  if (/^[-–—]$/.test(t)) return 0;                                                       // el SRI pone un guion en lugar de 0
  const c = t.lastIndexOf(","), p = t.lastIndexOf(".");
  if (c >= 0 && p > c) t = t.replace(/,/g, "");                                          // 12,208.00
  else if (c >= 0 && !/,\d{3}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");     // 11.310,00
  else if (c >= 0) t = t.replace(/,/g, "");                                              // 12,208
  else if (/\.\d{3}$/.test(t)) t = t.replace(/\./g, "");                                 // 12.208
  return parseFloat(t);
}
function leerFilas(texto){             // filas pegadas: desde, hasta, impuesto fijo, %
  const rx = /^\s*([\d.,]+|[-–—])\s+([\d.,]+|en adelante)\s+([\d.,]+|[-–—])\s+([\d.,]+)\s*%/gim, filas = []; let m;
  texto = String(texto || "").replace(/\r/g, "").replace(/US\$|USD|\$/g, " ");
  while ((m = rx.exec(texto))) filas.push([Math.round(leerNumero(m[1])), leerNumero(m[3]), leerNumero(m[4])]);
  filas.sort((a, b) => a[0] - b[0]);
  const bien = filas.length >= 5 && filas[0][0] === 0 && filas[0][1] === 0 && filas[filas.length - 1][2] <= 50
    && filas.every((f, i) => !i || (f[0] > filas[i - 1][0] && f[1] >= filas[i - 1][1] && f[2] >= filas[i - 1][2]));
  if (!bien) throw new Error("No se reconoció la tabla. Cada fila lleva: desde, hasta, impuesto y %. La primera empieza en 0 y la última dice «en adelante».");
  return filas;
}
function valorDeAnio(clave, valor){
  const [min, max, nombre] = clave === "sbu" ? [300, 3000, "el salario básico"] : [300, 5000, "la canasta básica"], v = r2(valor);
  if (!(v >= min && v <= max)) throw new Error(`Revise ${nombre}: debe estar entre ${usd0(min)} y ${usd0(max)}.`);
  return v;
}
function reglasDeAnio(rebaja, cargas, especial){
  const x = {rebaja_pct:Number(rebaja), cargas:cargas.map(Number), catastrofica:Number(especial)};
  if (!(x.rebaja_pct > 0 && x.rebaja_pct <= 100)) throw new Error("El % de rebaja debe estar entre 1 y 100.");
  if (x.cargas.length !== 6 || ![...x.cargas, x.catastrofica].every(c => c > 0 && c <= 1000)) throw new Error("Las canastas deben ser números mayores que 0.");
  return x;
}

// ---------------------------------------------------------------- fecha para declarar
const dia = (a, m, d) => new Date(a, m - 1, d), soloDia = f => dia(f.getFullYear(), f.getMonth() + 1, f.getDate());
function viernesSanto(anio){
  const q = (x, y) => Math.floor(x / y), a = anio % 19, b = q(anio, 100), c = anio % 100, d = q(b, 4), e = b % 4, g = q(b - q(b + 8, 25) + 1, 3),
    h = (19 * a + b - d - g + 15) % 30, i = q(c, 4), k = c % 4, m = (32 + 2 * e + 2 * i - h - k) % 7, n = q(a + 11 * h + 22 * m, 451), t = h + m - 7 * n + 114;
  return dia(anio, q(t, 31), t % 31 + 1 - 2);
}
function fechaDeclaracion(identificacion, anio, rimpe){   // según el noveno dígito: marzo (régimen general) o mayo (RIMPE)
  const ident = String(identificacion || "").replace(/\D/g, ""); if (ident.length < 10) return null;
  const noveno = +ident[8], a = anio + 1, f = dia(a, rimpe ? 5 : 3, noveno === 0 ? 28 : 8 + 2 * noveno);
  const feriados = [viernesSanto(a), dia(a, 5, 1), dia(a, 5, 24)].map(Number);
  while (f.getDay() === 0 || f.getDay() === 6 || feriados.includes(+f)) f.setDate(f.getDate() + 1);
  return f;
}
const fechaLarga = f => `${f.getDate()} de ${MESES[f.getMonth()]} de ${f.getFullYear()}`;

// ---------------------------------------------------------------- lo que se llena
const vacia = anio => ({anio, contribuyente:{ruc:"", nombre:""}, estado_civil:"soltero", conyuge_carga:false, sociedad_conyugal:false, hijos:0, padres:0,
  carga_especial:false, tercera_edad:false, discapacidad:0, modo:"empleado", empleado:{periodo:"igual", meses:12, iess:9.45}, factura:{regimen:"GENERAL"},
  conceptos:{f_iess:{modo:"igual"}}, meses:{}, proyecta:{}, proyecta_valor:{}, con_dividendos:false, dividendos:[{}], dividendos_retenidos:true,
  con_arriendos:false, con_intereses:false, con_otros:false, gastos_periodo:"mes", gastos_personales:{}, credito:"", nota:""});

function migrar(d){                    // consultas guardadas cuando toda la sección se llenaba de una sola forma
  d = JSON.parse(JSON.stringify(d && typeof d === "object" ? d : {}));
  if (d.conceptos) return d;
  const f = d.factura || {}, o = d.otros || {}, meses = d.meses || {}; d.conceptos = {};
  const pasar = (clave, v, periodo) => d.conceptos[clave] = periodo === "meses" ? {modo:"meses"} : periodo === "mes" ? {modo:"igual", valor:v} : {modo:"total", acumulado:v, hasta:12};
  pasar("f_ingresos", f.ingresos, f.periodo); pasar("f_gastos", f.gastos, f.periodo); pasar("f_iess", f.iess, f.periodo); pasar("f_retenido", f.retenido, f.periodo === "meses" ? "meses" : "");
  for (const k of ["arriendos", "gastos_arriendo", "intereses", "otros", "retenido"]) pasar("o_" + k, o[k], o.periodo === "meses" ? "meses" : "");
  const tenia = !!d.con_otros, lleno = k => tenia && (o.periodo === "meses" ? Object.values(meses["o_" + k] || {}).some(hay) : num(o[k]) > 0);
  [d.con_arriendos, d.con_intereses, d.con_otros] = [lleno("arriendos") || lleno("gastos_arriendo"), lleno("intereses"), lleno("otros")];
  if (lleno("retenido") && !d.con_arriendos && !d.con_intereses) d.con_otros = true;      // solo tenía una retención anotada
  return d;
}
// hasta qué mes va un total si no se dice: en el año que corre, el mes actual; en los demás, todo el año
const hastaPorDefecto = (anio, hoy = new Date()) => anio === hoy.getFullYear() ? hoy.getMonth() + 1 : 12;

/* Un concepto se llena de tres formas: igual cada mes, un solo total acumulado hasta un mes, o mes a mes.
   Si faltan meses, la persona decide si se proyecta: el acumulado a julio se divide para 7 y se multiplica por 12. */
function concepto(d, clave, anio, hoy, forzar){
  const c = (d.conceptos || {})[clave] || {}, modo = forzar || c.modo || "total";
  const x = {clave, texto:CONCEPTOS[clave], modo, real:0, proyectado:0, total:0, faltan:0, respuesta:"", valor:0, sugerido:0, origen:"", cuenta:"", meses_real:"", meses_faltan:"", explica:"", hasta:12};
  if (modo === "igual"){
    x.valor = num(c.valor); x.total = r2(x.valor * 12); x.explica = x.valor ? `${usd(x.valor)} al mes por 12 meses` : "";
    return x;
  }
  let ultimo, exacto, promedio = modo === "total";      // último mes con dato (0 = enero) y valor de cada mes que falta, sin redondear
  if (modo === "total"){
    x.real = r2(num(c.acumulado)); if (!x.real) return x;
    x.hasta = Math.min(Math.max(parseInt(c.hasta) || hastaPorDefecto(anio, hoy), 1), 12); ultimo = x.hasta - 1; exacto = x.real / x.hasta;
    x.meses_real = tramoMeses(0, ultimo); x.explica = x.hasta === 12 ? "Total del año" : `Acumulado a ${MESES[ultimo]}: ${usd(x.real)}`;
  } else {
    const puestos = Array.from({length:12}, (_, i) => ((d.meses || {})[clave] || {})[i]), conDato = puestos.map((v, i) => hay(v) ? i : -1).filter(i => i >= 0);
    if (!conDato.length) return x;     // un cero escrito cuenta como dato; un casillero vacío, no
    const primero = conDato[0], propio = (d.proyecta_valor || {})[clave]; ultimo = conDato[conDato.length - 1];
    x.hasta = ultimo + 1; x.real = r2(conDato.reduce((a, i) => a + num(puestos[i]), 0)); x.meses_real = tramoMeses(primero, ultimo);
    const sigue = SIGUE_EL_ULTIMO.includes(clave); promedio = !sigue && !primero && !hay(propio); exacto = sigue ? num(puestos[ultimo]) : x.real / (ultimo - primero + 1);
    x.celdas = puestos.map(v => hay(v) ? num(v) : ""); x.sugerido = r2(exacto); x.origen = sigue || ultimo === primero ? `igual que en ${MESES[ultimo]}` : `promedio de ${x.meses_real}`;
    if (hay(propio)) exacto = num(propio);
    x.explica = `${mayus(x.meses_real)}, mes a mes`;
  }
  x.valor = r2(exacto); x.faltan = 11 - ultimo;
  if (x.faltan){
    x.meses_faltan = tramoMeses(ultimo + 1, 11);
    const r = (d.proyecta || {})[clave]; x.respuesta = r === "si" || r === "no" ? r : "";
    const no = ". No se proyecta a los meses que faltan";
    if (modo === "total"){
      if (x.respuesta === "si"){ x.total = r2(x.real / x.hasta * 12); x.proyectado = r2(x.total - x.real); x.explica += ` ÷ ${x.hasta} × 12`; } else x.explica += no;
    } else if (x.respuesta === "si"){
      x.proyectado = r2(exacto * x.faltan); x.explica = `${mayus(x.meses_real)}: ${usd(x.real)}. Proyectado de ${x.meses_faltan}: ${usd(x.proyectado)} (${usd(x.valor)} al mes)`;
    } else x.explica = mayus(x.meses_real) + no;
  }
  x.total = r2(x.real + x.proyectado);
  if (x.respuesta === "no") x.cuenta = `Cuenta solo lo que puso: ${usd(x.real)}`;
  else if (x.respuesta) x.cuenta = promedio ? `${usd(x.real)} ÷ ${x.hasta} × 12 = ${usd(x.total)} en el año` : `${usd(x.real)} + ${usd(x.proyectado)} proyectado = ${usd(x.total)} en el año`;
  return x;
}

function impuestoRimpe(ingresos){      // [impuesto, explicación] sobre el ingreso bruto del año
  if (ingresos <= TOPE_POPULAR){
    let cuota = 0; for (const [desde, v] of RIMPE_CUOTAS) if (ingresos > desde) cuota = v;
    return [r2(cuota), `Por ingresos de hasta ${usd0(TOPE_POPULAR)} paga una cuota fija de ${usd(cuota)}.`];
  }
  let fila = RIMPE_TABLA[0]; for (const f of RIMPE_TABLA) if (ingresos > f[0]) fila = f;
  return [r2(fila[1] + (ingresos - fila[0]) * fila[2] / 100), `${usd(fila[1])} fijos más el ${pct(fila[2])} de lo que pasa de ${usd0(fila[0])}.`];
}

// ---------------------------------------------------------------- el cálculo completo
function calcular(datos, hoy = new Date()){
  const d = migrar(datos), anio = Math.min(Math.max(parseInt(d.anio) || ANIO_BASE, ANIO_MIN), 2100);
  const p = parametros(anio), fb = p.fraccion_basica, avisos = [], notas = [], ingresos = [], restas = [], llenados = [], conceptos = {};
  const gana = (texto, valor, explica = "", clave = "") => ingresos.push({texto, valor, explica, clave}), resta = (texto, valor, explica = "", clave = "") => restas.push({texto, valor, explica, clave});      // clave: lo que se despliega en el informe
  const tomar = (clave, forzar) => { const x = conceptos[clave] = concepto(d, clave, anio, hoy, forzar); if (x.modo === "meses" ? x.meses_real : x.faltan) llenados.push(x); return x; };

  // ---- situación familiar
  const estado = ESTADOS[d.estado_civil] ? d.estado_civil : "soltero", pareja = estado === "casado" || estado === "union";
  const cargas = (pareja && d.conyuge_carga ? 1 : 0) + Math.trunc(num(d.hijos, 30)) + Math.trunc(num(d.padres, 2));
  const grado = num(d.discapacidad, 100), pctDisc = porcentajeDiscapacidad(grado), especial = !!d.carga_especial || pctDisc > 0;
  const modo = ["empleado", "factura", "mixto"].includes(d.modo) ? d.modo : "empleado";

  // ---- empleado (relación de dependencia)
  const e = d.empleado || {}; let netoEmpleo = 0, retEmpleo = 0, empleo = null;
  if (modo !== "factura"){
    let sueldo, extras, utilidades, exS, exE = "Total del año", exU = "También pagan impuesto a la renta";
    if (e.periodo === "meses"){
      const s = tomar("sueldo", "meses"), x = tomar("extras", "meses"), u = tomar("utilidades", "meses"); retEmpleo = tomar("e_retenido", "meses").total;
      [sueldo, exS, extras, exE, utilidades, exU] = [s.total, s.explica, x.total, x.explica, u.total, u.explica];
    } else {
      const meses = hay(e.meses) ? num(e.meses, 12) : 12;
      sueldo = num(e.sueldo) * meses; extras = num(e.extras); utilidades = num(e.utilidades); retEmpleo = num(e.retenido); exS = `${usd(num(e.sueldo))} al mes por ${meses} meses`;
    }
    const tasa = hay(e.iess) && !isNaN(e.iess) ? Math.min(Math.max(+e.iess, 0), 25) : 9.45, aporte = r2((sueldo + extras) * tasa / 100);
    empleo = {mes:num(e.sueldo), meses:hay(e.meses) ? num(e.meses, 12) : 12, sueldo:r2(sueldo), extras:r2(extras), tasa, aporte};
    if (sueldo) gana("Sueldo", sueldo, exS, "sueldo");
    if (extras) gana("Horas extras, comisiones y bonos", extras, exE, "extras");
    if (utilidades) gana("Utilidades de la empresa (15 %)", utilidades, exU, "utilidades");
    if (aporte) resta("Aporte personal al IESS", aporte, `El ${pct(tasa)} de su sueldo, horas extras y comisiones`, "iess");
    netoEmpleo = sueldo + extras + utilidades - aporte;
    if (sueldo) notas.push("El décimo tercero, el décimo cuarto y los fondos de reserva no pagan impuesto a la renta: por eso no están sumados.");
  }

  // ---- por factura
  let regimen = REGIMENES[(d.factura || {}).regimen] ? d.factura.regimen : "GENERAL", netoFactura = 0, retFactura = 0, brutoRimpe = 0, bruto = 0, gastos = 0, rimpe = false;
  if (modo !== "empleado"){
    const i = tomar("f_ingresos"); bruto = i.total;
    const nada = {total:0, explica:""}, general = regimen === "GENERAL" || bruto > TOPE_RIMPE;      // en el RIMPE los gastos no se restan
    const g = general ? tomar("f_gastos") : nada, v = general ? tomar("f_iess") : nada; gastos = g.total; retFactura = tomar("f_retenido").total;
    if (regimen !== "GENERAL" && bruto > TOPE_RIMPE){ avisos.push(`Con ingresos sobre ${usd0(TOPE_RIMPE)} ya no puede estar en el RIMPE: se calculó con el régimen general.`); regimen = "GENERAL"; }
    if (regimen === "RIMPE_NEGOCIO_POPULAR" && bruto > TOPE_POPULAR){ avisos.push(`Pasó de ${usd0(TOPE_POPULAR)} al año, el límite del Negocio popular: se calculó como RIMPE Emprendedor.`); regimen = "RIMPE_EMPRENDEDOR"; }
    rimpe = regimen !== "GENERAL";
    if (rimpe){ brutoRimpe = bruto; if (bruto) notas.push("En el RIMPE el impuesto se calcula sobre lo facturado: los gastos del negocio no se restan."); }
    else {
      if (bruto) gana("Ingresos por factura", bruto, "Sin IVA. " + i.explica, "f_ingresos");
      if (gastos) resta("Gastos de su actividad", gastos, g.explica, "f_gastos");
      if (v.total) resta("Aporte propio al IESS", v.total, v.explica, "f_iess");
      netoFactura = bruto - gastos - v.total;
      if (netoFactura < 0){
        avisos.push(`Los gastos de la actividad pasan a los ingresos por ${usd(-netoFactura)}. Esa pérdida no se puede restar del sueldo (art. 11 de la Ley), así que aquí cuenta como cero.`);
        resta("Pérdida que no se puede usar", netoFactura, "No se resta de los demás ingresos"); netoFactura = 0;
      }
    }
  }

  // ---- arriendos, intereses y otros
  const conOtros = d.con_arriendos || d.con_intereses || d.con_otros, parte = conOtros && pareja && d.sociedad_conyugal ? .5 : 1; let netoOtros = 0, retOtros = 0;
  if (conOtros){
    const mitad = parte === .5 ? " (su mitad, por la sociedad conyugal)" : "", dos = t => t && parte === .5 ? t + ". Son los valores de los dos, antes de partir a la mitad" : t;
    const o = (si, clave) => si ? tomar(clave) : {total:0, explica:""};
    const a = o(d.con_arriendos, "o_arriendos"), ga = o(d.con_arriendos, "o_gastos_arriendo"), i = o(d.con_intereses, "o_intereses"), x = o(d.con_otros, "o_otros"), r = tomar("o_retenido");
    const arr = a.total * parte, gArr = Math.min(ga.total * parte, arr), inte = i.total * parte, otr = x.total * parte; retOtros = r.total * parte;
    if (arr) gana("Arriendos" + mitad, arr, dos(a.explica), "o_arriendos");
    if (gArr) resta("Gastos del bien arrendado" + mitad, gArr, dos(ga.explica), "o_gastos_arriendo");
    if (inte) gana("Intereses que pagan impuesto" + mitad, inte, dos(i.explica), "o_intereses");
    if (otr) gana("Otros ingresos que pagan impuesto" + mitad, otr, dos(x.explica), "o_otros");
    netoOtros = arr - gArr + inte + otr;
  }

  // ---- dividendos
  let impDiv = 0, exentoDiv = 0, totalDiv = 0, retDiv = 0, divAntes = 0; const filasDiv = [], franja = DIVIDENDO_SBU * p.sbu;
  if (d.con_dividendos){
    for (const x of (d.dividendos || []).slice(0, 30)){
      const monto = num(x.monto); if (!monto) continue;
      const empresa = String(x.empresa || "").trim().slice(0, 80) || `Empresa ${filasDiv.length + 1}`;
      if (anio === 2025 && x.antes){ divAntes += monto; filasDiv.push({empresa, monto:r2(monto), exento:0, impuesto:null, antes:true}); continue; }
      const ex = Math.min(monto, franja), imp = r2((monto - ex) * DIVIDENDO_PCT / 100); totalDiv += monto; exentoDiv += ex; impDiv += imp;
      filasDiv.push({empresa, monto:r2(monto), exento:r2(ex), impuesto:imp, antes:false});
    }
    if (divAntes){
      const grav = r2(divAntes * DIVIDENDO_ANTES_PCT / 100); gana("Dividendos de antes del 28 de agosto de 2025", grav, `Paga sobre el 40 % de los ${usd(divAntes)} recibidos`);
      netoOtros += grav; retOtros += num(d.ret_dividendos_antes);
    }
    retDiv = d.dividendos_retenidos === false ? 0 : impDiv;
  }

  // ---- exoneración: tercera edad o discapacidad (la que más convenga, no se suman)
  const neto = netoEmpleo + netoFactura + netoOtros, exDisc = r2(2 * fb * pctDisc / 100), exEdad = d.tercera_edad ? fb : 0;
  const exonera = r2(Math.min(Math.max(exDisc, exEdad), Math.max(neto, 0)));
  if (exonera) exDisc >= exEdad ? resta("Exoneración por discapacidad", exonera, `El ${pct(pctDisc)} de dos fracciones básicas (${usd0(2 * fb)})`)
    : resta("Exoneración por tener 65 años o más", exonera, `Una fracción básica (${usd0(fb)})`);
  if (exDisc && exEdad) notas.push("Las exoneraciones por edad y por discapacidad no se suman: se aplicó la que más le conviene.");
  const base = r2(Math.max(neto - exonera, 0)), [causado, fila] = impuesto(base, p.tabla);

  // ---- rebaja por gastos personales: un solo máximo al año para todos los rubros, y nunca se pasa de él.
  // Primero ocupa lugar lo escrito, en orden; lo proyectado toma lo que quede.
  const canastas = especial ? p.catastrofica : p.cargas[Math.min(cargas, 5)], tope = r2(canastas * p.canasta), veces = d.gastos_periodo === "mes" ? 12 : 1;
  let libre = tope, escrito = 0, corto = false;
  const cabe = v => { const max = libre / veces, si = v <= max + 1e-9 ? v : baja(max); corto = corto || si < v; escrito += v * veces; libre = r2(libre - si * veces); return si; };
  const detalle = GASTOS.map(([clave, nombre]) => {
    const x = {clave, nombre, valor:0}, m = (d.meses || {})["g_" + clave] || {};
    if (d.gastos_periodo === "meses") x.celdas = Array.from({length:12}, (_, i) => hay(m[i]) ? cabe(num(m[i])) : "");
    else { x.puesto = cabe(num((d.gastos_personales || {})[clave])); x.valor = r2(x.puesto * veces); }
    return x;
  });
  if (veces > 1 && libre && libre < .12){       // centavos que no alcanzan para 12 meses: van al último rubro y el máximo cuadra con el del SRI
    const x = detalle.filter(y => y.valor).pop(); if (x){ x.valor = r2(x.valor + libre); libre = 0; }
  }
  const quitado = corto ? Math.max(r2(escrito - tope + libre), .01) : 0;        // lo escrito que ya no cabe
  for (const x of detalle) if (x.celdas){
    (d.meses = d.meses || {})["g_" + x.clave] = x.celdas; const m = tomar("g_" + x.clave, "meses");
    if (m.proyectado > libre){
      m.topado = true; m.valor = baja(libre / m.faltan); m.proyectado = m.valor ? libre : 0; m.total = r2(m.real + m.proyectado);
      m.explica = `${mayus(m.meses_real)}: ${usd(m.real)}. ` + (m.valor ? `Proyectado de ${m.meses_faltan} hasta el máximo del año: ${usd(m.proyectado)}` : "Ya no cabe proyectar: llegó al máximo del año");
      m.cuenta = m.valor ? `${usd(m.real)} + ${usd(m.proyectado)} proyectado = ${usd(m.total)}: hasta ahí llega el máximo del año` : `Cuenta ${usd(m.real)}. Ya no cabe proyectar: llegó al máximo del año`;
    }
    libre = r2(libre - m.proyectado); x.real = m.real; x.faltan = m.faltan; x.valor = m.total;
  }
  for (const x of detalle) x.maximo = r2(x.valor + libre);        // hasta cuánto puede llegar ese rubro con lo que ya tienen los demás
  const gp = r2(suma(detalle));
  const posible = r2(gp * p.rebaja_pct / 100), rebaja = r2(Math.min(posible, causado)), impGeneral = r2(causado - rebaja);

  // ---- RIMPE (aparte, sin rebajas)
  const [impRimpe, textoRimpe] = rimpe && brutoRimpe ? impuestoRimpe(brutoRimpe) : [0, ""];
  if (rimpe && modo === "mixto") avisos.push("Tiene sueldo y negocio en RIMPE. Aquí se calculan por separado: el sueldo con la tabla general y el negocio con la tabla RIMPE. Revise en el SRI que su RUC siga en el RIMPE.");
  if (rimpe && gp && modo === "factura") notas.push("La rebaja por gastos personales no se aplica al impuesto RIMPE.");

  // ---- resultado
  const total = r2(impGeneral + impRimpe + impDiv);
  const pagos = [["Retenciones de su empleador", retEmpleo, "e_retenido"], ["Retenciones en sus facturas", retFactura, "f_retenido"], ["Retenciones de bancos, arriendos y otros", retOtros, "o_retenido"],
    ["Impuesto que ya le retuvo la empresa por los dividendos", retDiv], ["Saldo a favor del año anterior", num(d.credito)]].map(([texto, v, clave = ""]) => ({texto, valor:r2(v), clave})).filter(x => x.valor);
  const pagado = r2(suma(pagos)), saldo = r2(total - pagado), gravado = suma(ingresos);
  const totalIngresos = r2(gravado + brutoRimpe + totalDiv + (divAntes - r2(divAntes * DIVIDENDO_ANTES_PCT / 100)));
  if (filasDiv.length) notas.push("Los dividendos se informan en la declaración aunque el impuesto ya esté retenido.");
  if (totalIngresos > 0 && totalIngresos <= fb && !rimpe) notas.push(`Con ingresos de hasta ${usd0(fb)} al año no está obligado a declarar${saldo < 0 ? ", pero debe hacerlo si quiere recuperar lo que le retuvieron" : ""}.`);
  else if (modo === "empleado" && !conOtros && !filasDiv.length) notas.push("Si tuvo un solo empleador y no hay que corregir sus gastos personales, el formulario 107 que le entrega la empresa vale como declaración.");

  // ---- fecha para declarar y cuánto separar al mes
  const soloRimpe = rimpe && modo === "factura" && !netoOtros, fecha = fechaDeclaracion((d.contribuyente || {}).ruc, anio, soloRimpe), limite = fecha || dia(anio + 1, soloRimpe ? 5 : 3, 10);
  const enMeses = f => f.getFullYear() * 12 + f.getMonth(), faltan = Math.max(enMeses(limite) - enMeses(hoy), 0), mensual = saldo > 0 && faltan > 1 ? r2(saldo / faltan) : 0;

  // ---- consejos
  const consejos = [], sinResponder = llenados.filter(x => x.faltan && !x.respuesta).map(x => x.texto);
  if (impGeneral > 0 && tope - gp >= 1){
    const cabe = Math.min(tope - gp, impGeneral / (p.rebaja_pct / 100));
    consejos.push(`Todavía puede sumar hasta ${usd(cabe)} en gastos personales con factura (a su nombre o de sus cargas). Eso le bajaría el impuesto en ${usd(cabe * p.rebaja_pct / 100)}.`);
  }
  if (modo !== "empleado" && !rimpe && bruto && !gastos) consejos.push("No hay gastos de su actividad. Si paga arriendo de oficina, internet, insumos o ayudantes, pida factura: se restan de lo que gana.");
  if (modo === "empleado" && impGeneral > 0 && !retEmpleo) consejos.push(`Su empleador debería descontarle cerca de ${usd(impGeneral / 12)} cada mes. Entréguele la proyección de gastos personales para que le descuente lo justo.`);
  if (saldo < 0) consejos.push("Puede pedir al SRI que le devuelva el saldo a favor, o usarlo para pagar este impuesto en los 3 años siguientes.");
  if (gp) consejos.push("Guarde sus facturas: para usar la rebaja hay que presentar el anexo de gastos personales al SRI.");
  if (sinResponder.length) avisos.push(`Falta responder si se proyecta a los meses que faltan: ${sinResponder.join(", ")}. Por ahora cuenta solo lo escrito.`);
  if (p.pendientes.length) avisos.push(`Cálculo provisional: falta ${p.pendientes.map(x => x.texto).join(" y ")}.`);

  const redondos = l => l.map(x => ({...x, valor:r2(x.valor)}));
  return {anio, parametros:p, modo, estado_civil:ESTADOS[estado], cargas, regimen:modo !== "empleado" ? regimen : "", regimen_texto:modo !== "empleado" ? REGIMENES[regimen] : "",
    ingresos:redondos(ingresos), total_gravado:r2(gravado), restas:redondos(restas), total_restas:r2(gravado - base), base, causado,
    conceptos, parte, empleo, ret_antes:divAntes ? r2(num(d.ret_dividendos_antes)) : 0,
    tramo:{desde:fila.desde, fijo:fila.fijo, pct:fila.pct, excedente:r2(Math.max(base - fila.desde, 0)), variable:r2(Math.max(base - fila.desde, 0) * fila.pct / 100)},
    gastos_personales:{detalle, total:gp, canastas, tope, usado:gp, posible, especial, lleno:libre < .12, quitado}, rebaja, impuesto_general:impGeneral,
    rimpe:rimpe ? {ingresos:r2(brutoRimpe), impuesto:impRimpe, explica:textoRimpe} : null,
    dividendos:filasDiv.length ? {filas:filasDiv, total:r2(totalDiv + divAntes), exento:r2(exentoDiv), impuesto:r2(impDiv), retenido:r2(retDiv), franja:r2(franja), pct:DIVIDENDO_PCT} : null,
    impuesto:total, pagos, pagado, saldo, total_ingresos:totalIngresos, de_cada_100:totalIngresos ? r2(total / totalIngresos * 100) : 0,
    fecha:fecha ? fechaLarga(fecha) : "", mes_declaracion:`${MESES[limite.getMonth()]} de ${limite.getFullYear()}`, vencida:fecha ? fecha < soloDia(hoy) : enMeses(limite) < enMeses(hoy),
    mensual, meses_faltan:faltan, meses:llenados, sin_responder:sinResponder, consejos, avisos, notas,
    ingreso_proyectado:r2(llenados.filter(x => SON_INGRESO.includes(x.clave)).reduce((a, x) => a + x.proyectado * (x.clave.startsWith("o_") ? parte : 1), 0))};
}

// ---------------------------------------------------------------- lo que dice el propio número de cédula o RUC
function leerIdentificacion(v){        // {tipo, aviso}; el nombre solo lo tiene el SRI
  v = String(v || "").replace(/\D/g, ""); if (v.length !== 10 && v.length !== 13) return {tipo:"", aviso:""};
  if (v[2] === "6" || v[2] === "9") return {tipo:"SOCIEDAD", aviso:""};
  const s = [...v.slice(0, 9)].reduce((a, x, i) => { let y = +x * (i % 2 ? 1 : 2); if (y > 9) y -= 9; return a + y; }, 0), prov = +v.slice(0, 2);
  const bien = (10 - s % 10) % 10 === +v[9] && ((prov >= 1 && prov <= 24) || prov === 30) && +v[2] < 6;
  return {tipo:"PERSONA NATURAL", aviso:bien ? "" : "Revise el número: no cuadra con el dígito de control de una cédula."};
}

return {calcular, migrar, vacia, concepto, parametros, anios, anioBase, usarTablas, leerFilas, valorDeAnio, reglasDeAnio, leerIdentificacion, hastaPorDefecto, fechaDeclaracion, fechaLarga,
  r2, baja, usd, usd0, pct, hay, GASTOS, REGIMENES, MESES, CONCEPTOS, ANIO_MIN};
})();
if (typeof module !== "undefined") module.exports = Calculo;
