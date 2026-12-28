/* La pantalla: lo que se llena, el resultado y el informe. Es la misma en la computadora, el iPhone y el iPad.
   En la computadora (data-modo="pc") el programa guarda las consultas y pide el RUC al SRI. En el teléfono y la tableta
   (data-modo="web") todo queda en el propio aparato y no se envía a ninguna parte. */
"use strict";
const $ = id => document.getElementById(id), PC = document.documentElement.dataset.modo === "pc";
const {usd, pct, r2, baja} = Calculo, {us, esc, AYUDA_GASTO} = Informe;
const MES = Calculo.MESES.map(m => m[0].toUpperCase() + m.slice(1));
const COLS = {e:[["sueldo", "Sueldo"], ["extras", "Extras y bonos"], ["utilidades", "Utilidades"], ["e_retenido", "Impuesto descontado"]],
  g:[["g_vivienda", "Vivienda"], ["g_salud", "Salud"], ["g_educacion", "Educación"], ["g_alimentacion", "Alimentación"], ["g_vestimenta", "Vestimenta"], ["g_turismo", "Turismo"]]};
const EN_REJILLA = /^(sueldo|extras|utilidades|e_retenido|g_)/;          // se llenan en cuadrícula, siempre mes por mes
const MODOS = [["total", "Un solo total"], ["meses", "Mes a mes"], ["igual", "Igual cada mes"]];
const SRI_RUC = "https://srienlinea.sri.gob.ec/sri-en-linea/SriRucWeb/ConsultaRuc/Consultas/consultaRuc";
let D = Calculo.vacia(2026), R = null, ID = null, OFICIAL = {}, INI = {preparado:"CONFIPRES.EC", guardado:{}}, buscando = false, msgRuc = "", sucio = false, forzarPreg = false, alSeguir = null, ultimoPDF = null, topado = "", recortado = false;
let GUARDADOS = [], ANTES_DE = "", abiertas = new Set(), elegir = null;        // lo guardado; de qué fecha es si se abrió cómo estaba antes; las líneas desplegadas del informe; la pregunta abierta

// ---------------------------------------------------------------- dónde se guarda
async function api(url, json){
  let r, j;
  try { r = await fetch(url, json === undefined ? {} : json instanceof FormData ? {method:"POST", body:json}
    : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(json)}); }
  catch(e){ throw new Error("El programa se cerró. Ábralo otra vez con su ícono; no cierre esta ventana y lo que llenó no se pierde."); }
  try { j = await r.json(); } catch(e){ throw new Error("El programa no respondió bien. Ciérrelo y vuelva a abrirlo."); }
  if (!j.ok) throw new Error(j.error || "No se pudo completar");
  return j;
}
const caja = {
  leer(k, d){ try { const v = localStorage.getItem("cr_" + k); return v ? JSON.parse(v) : d; } catch(e){ return d; } },
  poner(k, v){ try { localStorage.setItem("cr_" + k, JSON.stringify(v)); } catch(e){ throw new Error("Este aparato no dejó guardar. Revise que tenga espacio y que no esté en navegación privada."); } },
  quitar(k){ try { localStorage.removeItem("cr_" + k); } catch(e){} }
};
const dos = x => String(x).padStart(2, "0"), ahora = (f = new Date()) => `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())} ${dos(f.getHours())}:${dos(f.getMinutes())}`;
function anotarTabla(clave, anio, valor){ const t = caja.leer("tablas", {}); t[clave] = {...t[clave], [anio]:valor}; caja.poner("tablas", t); }
const ALMACEN = PC ? {
  inicio:() => api("/api/inicio"),
  preparado:texto => api("/api/preparado", {texto}),
  lista:async () => (await api("/api/consultas")).consultas,
  leer:async id => (await api("/api/consulta/" + id)).datos,
  guardar:async x => (await api("/api/guardar", x)).id,
  borrar:id => api("/api/borrar", {id}),
  valor:(clave, anio, valor) => api("/api/tablas/" + clave, {anio, valor}),
  reglas:(anio, r) => api("/api/tablas/reglas", {anio, ...r}),
  filas(anio, texto, archivo){ const d = new FormData(); d.append("anio", anio); if (texto) d.append("texto", texto); else d.append("archivo", archivo); return api("/api/tablas/subir", d); }
} : {
  inicio:async () => ({preparado:caja.leer("preparado", "CONFIPRES.EC"), guardado:caja.leer("tablas", {})}),
  preparado:async texto => caja.poner("preparado", texto.trim().slice(0, 120)),
  lista:async () => caja.leer("consultas", []).sort((a, b) => b.actualizado.localeCompare(a.actualizado)).map(x => ({...x, anteriores:((x.datos || {}).anteriores || []).length})),
  async leer(id){ const x = caja.leer("consultas", []).find(y => y.id === id); if (!x) throw new Error("Esa consulta ya no está guardada."); return x.datos; },
  async guardar(x){
    const l = caja.leer("consultas", []), i = l.findIndex(y => y.id === x.id), id = i < 0 ? Math.max(0, ...l.map(y => y.id)) + 1 : x.id;
    const n = {id, nombre:x.datos.contribuyente.nombre, ruc:x.datos.contribuyente.ruc || "", anio:x.anio, saldo:x.saldo, actualizado:ahora(), datos:x.datos};
    if (i < 0) l.push(n); else l[i] = n;
    caja.poner("consultas", l); return id;
  },
  borrar:async id => caja.poner("consultas", caja.leer("consultas", []).filter(x => x.id !== id)),
  valor:async (clave, anio, v) => anotarTabla(clave === "sbu" ? "sbu" : "canastas", anio, Calculo.valorDeAnio(clave, v)),
  reglas:async (anio, r) => anotarTabla("reglas", anio, Calculo.reglasDeAnio(r.rebaja_pct, r.cargas, r.catastrofica)),
  async filas(anio, texto){ const f = Calculo.leerFilas(texto); anotarTabla("tablas", anio, f); anotarTabla("subidas", anio, {fecha:ahora(), archivo:"pegada a mano"}); }
};
const temporal = PC ? sessionStorage : localStorage;
function borrador(){ try { temporal.setItem("cr_borrador", JSON.stringify({D, ID, sucio, antes:ANTES_DE, hora:Date.now()})); } catch(e){} }

// ---------------------------------------------------------------- mensajes y ventanas
function toast(t, ms = 3600){ const x = $("toast"); const v = window.visualViewport, tapa = v ? innerHeight - v.offsetTop - v.height : 0;      // lo que tapa el teclado del teléfono
  x.style.bottom = tapa > 80 ? tapa + 16 + "px" : ""; x.textContent = t; x.classList.add("on"); clearTimeout(x._t); x._t = setTimeout(() => x.classList.remove("on"), ms); }
function modal(html){ $("modal").innerHTML = html; $("velo").classList.add("on"); $("modal").scrollTop = 0; $("modal").focus({preventScroll:true}); }
function cerrar(){ $("velo").classList.remove("on"); responder(null); }
function responder(v){ const f = elegir; elegir = null; if (f) f(v); }
const preguntar = html => new Promise(f => { responder(null); modal(html); elegir = f; });          // espera a que se toque un botón de la ventana; al cerrarla, nada
function menu(si){ $("acciones").classList.toggle("on", si); document.querySelector(".b-menu").setAttribute("aria-expanded", si); }
document.addEventListener("keydown", e => { if (e.key === "Escape"){ cerrar(); menu(false); } });
$("velo").addEventListener("mousedown", e => { if (e.target === $("velo")) cerrar(); });
document.addEventListener("click", e => {
  const b = e.target.closest("[data-ac]"), a = b && b.dataset.ac; if (a !== "menu") menu(false);
  if (b && !b.disabled) ACCIONES[a](b);
});

// ---------------------------------------------------------------- piezas del formulario
function leerMonto(s){   // 2,500.50 · 2.500,50 · 2500 · 2,500: tres cifras después de un solo signo son miles
  s = String(s ?? "").replace(/[^\d.,]/g, ""); if (!/\d/.test(s)) return "";
  const c = s.lastIndexOf(","), p = s.lastIndexOf("."), i = Math.max(c, p); if (i < 0) return +s;
  const dec = s.slice(i + 1);
  if (s.split(s[i]).length > 2 || ((c < 0 || p < 0) && dec.length === 3)) return +s.replace(/[.,]/g, "");
  return +(s.slice(0, i).replace(/[.,]/g, "") + "." + dec);
}
const fmt = (n, d = 2) => (Number(n) || 0).toLocaleString("en-US", {minimumFractionDigits:d, maximumFractionDigits:d});
const verMonto = v => v === "" || v == null || isNaN(v) ? "" : fmt(baja(v), Number.isInteger(baja(v)) ? 0 : 2);      // al centavo, sin subir
const esSociedad = () => !!D.contribuyente.tipo && !/NATURAL/i.test(D.contribuyente.tipo);
const val = k => k.split(".").reduce((o, p) => (o || {})[p], D);
function poner(k, v){ const p = k.split("."), u = p.pop(); let o = D; p.forEach(x => o = o[x] = o[x] || {}); o[u] = v; }
const mesesDe = k => D.meses[k] = D.meses[k] || Array(12).fill("");
const plata = (k, t, a = "", mas = "") => `<label class="c"><span>${t}</span><span class="plata"><input type="text" inputmode="decimal" autocomplete="off" data-m="1" data-k="${k}" value="${esc(verMonto(val(k)))}"></span>${mas}${a ? `<small>${a}</small>` : ""}</label>`;
const entero = (k, t, a = "", max = 20) => `<label class="c"><span>${t}</span><input type="number" inputmode="numeric" min="0" max="${max}" step="1" data-k="${k}" value="${esc(val(k) ?? 0)}">${a ? `<small>${a}</small>` : ""}</label>`;
const texto = (k, t, a = "", mas = "") => `<label class="c alto ${mas}"><span>${t}</span><input type="text" data-k="${k}" value="${esc(val(k) || "")}" autocomplete="off" autocapitalize="characters" spellcheck="false">${a ? `<small>${a}</small>` : ""}</label>`;
const marca = (k, t, a = "") => `<label class="chk"><input type="checkbox" data-k="${k}" data-r="1" ${val(k) ? "checked" : ""}><span>${t}${a ? `<small>${a}</small>` : ""}</span></label>`;
const opciones = (k, l, g = "", act = val(k) ?? l[0][0]) => `<div class="ops ${l.length === 3 ? "tres" : ""}">${l.map(([v, t]) => `<label class="op ${g}"><input type="radio" name="${k}" data-k="${k}" data-r="1" value="${v}" ${String(act) === String(v) ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>`;
const lista = (k, t, l, a = "", act = val(k)) => `<label class="c sel"><span>${t}</span><select data-k="${k}" data-r="1">${l.map(([v, x]) => `<option value="${v}" ${String(act) === String(v) ? "selected" : ""}>${x}</option>`).join("")}</select>${a ? `<small>${a}</small>` : ""}</label>`;

const celdas = (k, t) => MES.map((m, i) => `<label><span>${m}</span><input type="text" inputmode="decimal" autocomplete="off" aria-label="${t}, ${m}" data-m="1" data-mes="${k}" data-i="${i}" value="${verMonto((D.meses[k] || [])[i])}"></label>`).join("");
const AYUDA_MESES = `<p class="peq muted">Deje vacíos los meses que faltan; si un mes no tuvo, escriba 0.<span class="solo-ancho"> Con Enter baja al mes siguiente y puede pegar columnas copiadas de Excel.</span></p>`;
const rejilla = (cols, conMax) => `<div class="rej" style="--n:${cols.length};--f:${conMax ? 15 : 14}"><div class="col nombres"><b>Mes</b>${MES.map(m => `<span>${m}</span>`).join("")}<b class="ft">Total del año</b>${conMax ? "<b>Máximo aquí</b>" : ""}</div>
  ${cols.map(([k, t]) => `<div class="col"><b>${t}</b>${celdas(k, t)}<b class="tot" data-tot="${k}"></b>${conMax ? `<b class="maxc" data-max="${k.slice(2)}"></b>` : ""}</div>`).join("")}</div>
  <div class="pregs" data-claves="${cols.map(x => x[0]).join(",")}"></div>${AYUDA_MESES}`;
// un concepto en su propio apartado: un total hasta cierto mes, mes a mes o igual cada mes, y la pregunta de si se proyecta
function apartado(k, t, a = ""){
  const c = D.conceptos[k] || {}, modo = c.modo || "total", q = "conceptos." + k;
  return `<div class="ap ${modo === "meses" ? "ancha" : ""}" data-ap="${k}"><div class="ap-t"><b>${t}</b><span data-anual="${k}"></span></div>${a ? `<p class="peq muted">${a}</p>` : ""}${opciones(q + ".modo", MODOS, "poca", modo)}
    ${modo === "meses" ? `<div class="una"><div class="col">${celdas(k, t)}</div></div>` : `<div class="campos">${modo === "igual" ? plata(q + ".valor", "Valor de cada mes")
      : plata(q + ".acumulado", "Total acumulado") + lista(q + ".hasta", "Hasta el mes de", MES.map((m, i) => [i + 1, m]), "", c.hasta || Calculo.hastaPorDefecto(+D.anio))}</div>`}
    <div class="pregs" data-claves="${k}" data-sola="1"></div>${modo === "meses" ? AYUDA_MESES : ""}</div>`;
}

const lleno = k => (R && k.startsWith("g_") && R.meses.find(x => x.clave === k)) || Calculo.concepto(D, k, +D.anio, undefined, EN_REJILLA.test(k) ? "meses" : "");
function pregunta(m, sola){
  const op = (v, t) => `<label class="op"><input type="radio" name="pr_${m.clave}" data-pr="${m.clave}" value="${v}" ${m.respuesta === v ? "checked" : ""}><span>${t}</span></label>`;
  const de = `${m.meses_faltan.includes(" a ") ? "de" : "en"} ${esc(m.meses_faltan)}?`;
  return `<div class="preg ${m.respuesta ? "" : "falta"}" data-q="${m.clave}"><div>${sola ? "¿Se proyecta " + de : `<b>${esc(m.texto)}</b>: ¿se proyecta ${de}`}</div><div class="ops">${op("si", "Sí, proyectar")}${op("no", "No")}</div>
    ${m.respuesta === "si" && m.modo === "meses" && !(m.topado && !m.valor) ? `<label class="pv">$ <input type="text" inputmode="decimal" autocomplete="off" data-m="1" data-pv="${m.clave}" value="${verMonto(m.valor)}"> cada mes <span class="muted">${m.topado ? "(lo que cabe en el máximo)" : m.valor === m.sugerido ? "(" + esc(m.origen) + ")" : ""}</span></label>` : ""}
    <div class="cuenta">${esc(m.cuenta)}</div></div>`;
}
function pintarMeses(){
  document.querySelectorAll("[data-tot]").forEach(x => { const m = lleno(x.dataset.tot); x.textContent = m.meses_real ? fmt(m.total) : ""; });
  document.querySelectorAll("[data-anual]").forEach(x => { const m = lleno(x.dataset.anual); x.textContent = m.total ? "En el año: " + usd(m.total) : ""; });
  const M = {}; document.querySelectorAll("[data-mes]").forEach(x => { const k = x.dataset.mes, m = M[k] = M[k] || lleno(k); x.placeholder = m.respuesta === "si" && +x.dataset.i > 11 - m.faltan ? fmt(m.valor) : ""; });
  document.querySelectorAll(".pregs").forEach(q => {
    const l = q.dataset.claves.split(",").map(lleno).filter(m => m.faltan);
    if (q.contains(document.activeElement) && !forzarPreg) return l.forEach(m => { const c = q.querySelector(`[data-q="${m.clave}"] .cuenta`); if (c) c.textContent = m.cuenta; });
    q.innerHTML = l.map(m => pregunta(m, q.dataset.sola)).join("");
  });
  forzarPreg = false;
}
function faltaResponder(){
  if (!R || !R.sin_responder.length) return false;
  document.body.classList.remove("ver-informe"); toast("Falta responder si se proyecta: " + R.sin_responder.join(", "), 5000);
  const x = document.querySelector(".preg.falta"); if (x) x.scrollIntoView({block:"center"});
  return true;
}
// ---------------------------------------------------------------- gastos personales: nunca pasan del máximo del año
// cuánto cabe en un casillero, con lo que ya tienen los demás
function cupo({mes, pv, k, i}){
  const q = (/^(?:g_|gastos_personales\.)(\w+)$/.exec(mes || pv || k || "") || [])[1], x = q && R.gastos_personales.detalle.find(y => y.clave === q);
  if (!x) return Infinity;
  return mes ? x.maximo - x.real + (+x.celdas[i] || 0) : pv ? (x.maximo - x.real) / x.faltan : x.maximo / (D.gastos_periodo === "mes" ? 12 : 1);
}
// si el máximo bajó (menos cargas, otro año) se ve lo que cabe, pero se recuerda lo escrito; al tocar un gasto, lo que se ve es lo que queda
const fijarGastos = () => R.gastos_personales.detalle.forEach(x => { if (x.celdas) D.meses["g_" + x.clave] = [...x.celdas]; else D.gastos_personales[x.clave] = x.puesto || ""; });
function limitar(t){       // lo escrito en un casillero, o lo que cabe si se pasa
  const v = leerMonto(t.value), max = cupo(t.dataset); if (max === Infinity) return v;
  if (R.gastos_personales.quitado) fijarGastos();
  if (!(v > max + 1e-9)) return v;
  const queda = baja(max) || ""; t.value = verMonto(queda); topado = (t.dataset.mes || t.dataset.pv || t.dataset.k).replace(/^(g_|gastos_personales\.)/, "");
  toast(queda ? `No se puede pasar del máximo del año: aquí caben ${usd(queda)}${t.dataset.pv || (t.dataset.k && D.gastos_periodo === "mes") ? " al mes" : ""}` : "Ya llegó al máximo del año. Para poner aquí, baje otro rubro", 5000);
  return queda;
}
function pasarGastos(a){   // de valores al mes a valores del año, o al revés, el gasto sigue siendo el mismo
  const de = D.gastos_periodo === "meses" ? D.gastos_en || a : D.gastos_periodo; D.gastos_en = de; if (a === "meses" || a === de) return;
  Calculo.calcular({...D, gastos_periodo:de}).gastos_personales.detalle.forEach(x => D.gastos_personales[x.clave] = !x.valor ? "" : a === "anio" ? x.valor : x.valor / 12);
}
function pintarGastos(){   // los casilleros muestran solo lo que cabe
  const g = R.gastos_personales; if (!g.quitado && !recortado) return;
  recortado = g.quitado > 0; const pon = (sel, v) => { const t = $("form").querySelector(sel); if (t && baja(leerMonto(t.value)) !== baja(v)) t.value = verMonto(v); };
  g.detalle.forEach(x => x.celdas ? x.celdas.forEach((v, i) => pon(`[data-mes="g_${x.clave}"][data-i="${i}"]`, v)) : pon(`[data-k="gastos_personales.${x.clave}"]`, x.puesto));
}
// el máximo de cada rubro: lo que queda del tope único después de los demás
function pintarTope(){
  if (!R || !$("topeGP")) return;
  const g = R.gastos_personales, alMes = D.gastos_periodo === "mes", t = alMes ? " al mes" : " en el año", parte = v => alMes ? baja(v / 12) : v;
  g.detalle.forEach(x => document.querySelectorAll(`[data-max="${x.clave}"]`).forEach(e => {
    e.classList.toggle("pasa", x.clave === topado);
    e.textContent = e.tagName === "B" ? usd(x.maximo) : parte(x.maximo) ? `${x.clave === topado ? "No se puede pasar de" : "Máximo aquí:"} ${usd(parte(x.maximo))}${t}` : "Ya no cabe más: los otros rubros llenan el máximo";
  }));
  $("topeGP").innerHTML = `<p><b>Máximo entre todos: ${usd(g.tope)} en el año</b>, unos ${usd(baja(g.tope / 12))} al mes <span class="muted">(${fmt(g.canastas, 0)} canastas de ${usd(R.parametros.canasta)}, con ${R.cargas ? R.cargas + (R.cargas === 1 ? " carga" : " cargas") : "ninguna carga"}${g.especial ? " y su condición especial" : ""})</span></p><div class="uso ${g.lleno ? "lleno" : ""}"><i style="width:${Math.min(g.total / g.tope * 100, 100)}%"></i></div>
    <p>Lleva <b>${usd(g.total)}</b> en el año. ${g.lleno ? "<b>Llegó al máximo</b>: ya no se puede poner más." : `Todavía caben <b>${usd(g.tope - g.total)}</b>.`}</p>
    ${g.quitado ? `<div class="aviso a">Lo que había puesto pasa de este máximo: se quitaron ${usd(g.quitado)}, empezando por los últimos rubros.</div>` : ""}
    <p class="muted">La ley no pone un máximo por rubro, sino uno solo para todos juntos: el de cada rubro baja conforme se llenan los demás. Los valores van sin IVA.</p>`;
}

function personaHTML(){
  const c = D.contribuyente; if (buscando) return `<p class="muted">Consultando al SRI…</p>`;
  const tags = [c.tipo && (/NATURAL/i.test(c.tipo) ? "Persona natural" : "Sociedad"), c.regimen_sri && (Calculo.REGIMENES[c.regimen_sri] || c.regimen_sri),
    c.obligado && (c.obligado === "SI" ? "Obligado a llevar contabilidad" : "No obligado a llevar contabilidad"), c.especial === "SI" && "Contribuyente especial",
    c.agente === "SI" && "Agente de retención", c.estado && "RUC " + c.estado.toLowerCase()].filter(Boolean);
  return `${msgRuc ? `<div class="aviso a">${esc(msgRuc)}</div>` : ""}
    ${tags.length ? `<div class="persona">${PC ? `<b>${esc(c.nombre)}</b>` : ""}<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}</span>`).join("")}${PC ? "" : `<a class="btn chico" href="${SRI_RUC}" target="_blank" rel="noopener">Ver nombre y régimen en el SRI</a>`}</div>
      ${c.actividad ? `<div class="peq muted" style="margin-top:5px">${esc(c.actividad)}</div>` : ""}</div>` : ""}
    ${esSociedad() ? `<div class="aviso r">Este RUC es de una sociedad. La calculadora es para personas naturales.</div>` : ""}`;
}
function dividendosHTML(){
  const antes = +D.anio === 2025;
  return `<div class="dentro">${D.dividendos.map((x, i) => `<div class="campos" style="margin-bottom:10px;align-items:end">${texto(`dividendos.${i}.empresa`, "Empresa que los paga")}${plata(`dividendos.${i}.monto`, "Dividendos del año")}
      ${antes ? `<label class="chk"><input type="checkbox" data-k="dividendos.${i}.antes" ${x.antes ? "checked" : ""}><span>Repartidos antes del 28 de agosto de 2025</span></label>` : ""}
      ${D.dividendos.length > 1 ? `<div><button class="btn chico" data-ac="quitarDiv" data-i="${i}">Quitar</button></div>` : ""}</div>`).join("")}
    <button class="btn chico" data-ac="otraDiv">+ Otra empresa</button>
    ${marca("dividendos_retenidos", "La empresa ya le retuvo el impuesto", "Es lo normal: la empresa retiene todo el impuesto al repartir")}
    ${antes ? `<div class="campos">${plata("ret_dividendos_antes", "Retención de los repartidos antes del 28 de agosto")}</div>` : ""}</div>`;
}
function pintarForm(){
  const f = document.activeElement, foco = f && $("form").contains(f) && f.dataset.r ? `[data-k="${f.dataset.k}"]${f.type === "radio" ? `[value="${f.value}"]` : ""}` : "";
  const pareja = ["casado", "union"].includes(D.estado_civil), emp = D.modo !== "factura", fac = D.modo !== "empleado", rimpe = fac && D.factura.regimen !== "GENERAL";
  const aps = (...l) => `<div class="aps">${l.join("")}</div>`, mg = D.gastos_periodo === "mes" ? " al mes" : " en el año";
  const iess = lista("empleado.iess", "Aporte al IESS", [[9.45, "Privado: 9.45 %"], [11.45, "Público: 11.45 %"], [0, "No aporta"]], "Se resta solo");
  $("form").innerHTML = `
  <section class="card"><h2><i>1</i>¿Quién consulta?</h2>
    <div class="campos"><label class="c alto"><span>RUC o cédula</span><input type="text" inputmode="numeric" maxlength="13" id="ruc" data-k="contribuyente.ruc" value="${esc(D.contribuyente.ruc)}" autocomplete="off"><small>${PC ? "El nombre y el tipo de contribuyente salen solos" : "Se puede dejar en blanco"}</small></label>
      ${texto("contribuyente.nombre", "Nombre", "", "doble")}</div>
    <div id="persona">${personaHTML()}</div><div id="guardado"></div></section>
  <section class="card"><h2><i>2</i>Situación familiar</h2>
    ${opciones("estado_civil", [["soltero", "Soltero/a"], ["casado", "Casado/a"], ["union", "Unión de hecho"], ["divorciado", "Divorciado/a"], ["viudo", "Viudo/a"]])}
    ${pareja ? marca("conyuge_carga", "Su pareja depende de esta persona", "No tiene ingresos que paguen impuesto y nadie más la registra como carga") : ""}
    <div class="campos" style="margin-top:8px">${entero("hijos", "Hijos que dependen", "Hasta 21 años, o de cualquier edad con discapacidad")}${entero("padres", "Padres que dependen", "Sin ingresos que paguen impuesto", 2)}
      ${lista("discapacidad", "Discapacidad (o es sustituto)", [[0, "No tiene"], [30, "30 % a 49 %"], [50, "50 % a 74 %"], [75, "75 % a 84 %"], [85, "85 % a 100 %"]], "Según el carné")}</div>
    ${marca("tercera_edad", "Tiene 65 años o más")}
    ${marca("carga_especial", "Tiene a cargo a alguien con discapacidad, o hay una enfermedad catastrófica, rara o huérfana", "Con carné o certificado: sube el tope de gastos personales a 100 canastas")}</section>
  <section class="card"><h2><i>3</i>¿Cómo recibe sus ingresos?</h2>
    ${opciones("modo", [["empleado", "Empleado"], ["factura", "Por factura"], ["mixto", "Mixto (los dos)"]], "grande")}
    ${emp ? `<h3>Como empleado</h3>${opciones("empleado.periodo", [["igual", "Igual todos los meses"], ["meses", "Mes por mes"]])}
      ${D.empleado.periodo === "meses" ? rejilla(COLS.e) + `<div class="campos">${iess}</div>` : `<div class="campos">${plata("empleado.sueldo", "Sueldo al mes", "Sin décimos ni fondos de reserva")}${entero("empleado.meses", "Meses trabajados en el año", "", 12)}
      ${plata("empleado.extras", "Extras, comisiones, bonos", "Total del año")}${plata("empleado.utilidades", "Utilidades", "Lo que recibió en el año")}${iess}
      ${plata("empleado.retenido", "Impuesto descontado", "Lo que le retuvieron en el año (formulario 107)")}</div>`}` : ""}
    ${fac ? `<h3>Por factura</h3><div class="campos">${lista("factura.regimen", "Régimen", Object.entries(Calculo.REGIMENES), D.contribuyente.regimen_sri ? "Según el RUC; se puede cambiar" : "Está en el RUC. Si no dice RIMPE, es el general")}</div>
      ${aps(apartado("f_ingresos", "Lo que factura", "Sin IVA"), rimpe ? "" : apartado("f_gastos", "Gastos de su actividad", "Con factura y sin IVA") + apartado("f_iess", "Aporte propio al IESS", "Si está afiliado por su cuenta"),
        apartado("f_retenido", "Retenciones de renta", "Las que le hicieron en sus facturas"))}` : ""}
    <h3>Otros ingresos</h3>
    ${marca("con_dividendos", "Recibe dividendos de una empresa")}${D.con_dividendos ? dividendosHTML() : ""}
    ${marca("con_arriendos", "Recibe arriendos")}${D.con_arriendos ? aps(apartado("o_arriendos", "Arriendos", "Sin IVA"), apartado("o_gastos_arriendo", "Gastos del bien arrendado", "Predio, mantenimiento, seguro")) : ""}
    ${marca("con_intereses", "Recibe intereses", "Solo ahorros y pólizas de menos de 180 días; los demás no pagan")}${D.con_intereses ? aps(apartado("o_intereses", "Intereses")) : ""}
    ${marca("con_otros", "Recibe otros ingresos que pagan impuesto")}${D.con_otros ? aps(apartado("o_otros", "Otros ingresos")) : ""}
    ${D.con_arriendos || D.con_intereses || D.con_otros ? aps(apartado("o_retenido", "Retenciones de estos ingresos", "Las que le hicieron el banco, el inquilino u otros")) + (pareja ? marca("sociedad_conyugal", "Son de los dos (sociedad conyugal)", "Cada uno declara la mitad") : "") : ""}</section>
  <section class="card"><h2><i>4</i>Gastos personales con factura</h2>
    ${opciones("gastos_periodo", [["mes", "Valores al mes"], ["anio", "Valores del año"], ["meses", "Mes por mes"]])}
    <div class="tope" id="topeGP"></div>
    ${D.gastos_periodo === "meses" ? rejilla(COLS.g, true) : `<div class="campos">${Calculo.GASTOS.map(([k, t]) => plata("gastos_personales." + k, t + mg, AYUDA_GASTO[k], `<small class="max" data-max="${k}"></small>`)).join("")}</div>`}</section>
  <section class="card"><h2><i>5</i>Para terminar</h2>
    <div class="campos">${plata("credito", "Saldo a favor del año anterior", "Si quedó en su última declaración")}
    <label class="c alto doble"><span>Observaciones para el informe</span><textarea rows="2" data-k="nota">${esc(D.nota || "")}</textarea></label>
    <label class="c alto"><span>Preparado por</span><input type="text" id="prep" value="${esc(INI.preparado)}" autocomplete="off"></label></div></section>`;
  if (foco){ const x = $("form").querySelector(foco); if (x) x.focus({preventScroll:true}); }
  forzarPreg = true;
}

// ---------------------------------------------------------------- lo que se escribe
function cambio(t){
  const {mes, pr, pv, k} = t.dataset, m = k && /^conceptos\.(\w+)\.(acumulado|hasta)$/.exec(k);
  if (t.id === "prep"){ INI.preparado = t.value; clearTimeout(t._t); t._t = setTimeout(() => ALMACEN.preparado(t.value).catch(() => {}), 700); return pintarInforme(); }
  if (!mes && !pr && !pv && !k) return;
  sucio = true; topado = "";
  if (mes){ const v = limitar(t); mesesDe(mes)[+t.dataset.i] = v; }
  else if (pr){ D.proyecta[pr] = t.value; forzarPreg = true; }
  else if (pv) D.proyecta_valor[pv] = limitar(t);
  else if (k === "contribuyente.ruc"){ t.value = t.value.replace(/\D/g, ""); return rucCambio(t.value); }
  else {
    if (k === "gastos_periodo") pasarGastos(t.value);
    poner(k, t.type === "checkbox" ? t.checked : t.dataset.m ? limitar(t) : t.value);
    if (m){ const c = D.conceptos[m[1]]; if (m[2] === "hasta"){ c.hasta = +t.value; c.solo = false; forzarPreg = true; } else if (!c.hasta){ c.hasta = Calculo.hastaPorDefecto(+D.anio); c.solo = true; } }
    if (t.dataset.r && !(m && m[2] === "hasta")) pintarForm();
  }
  recalcular();
  if (pr){ const x = document.querySelector(`[data-pr="${pr}"][value="${t.value}"]`); if (x) x.focus({preventScroll:true}); }
}
const deMarcar = t => t.type === "radio" || t.type === "checkbox" || t.tagName === "SELECT";
$("form").addEventListener("input", e => { if (!deMarcar(e.target)) cambio(e.target); });
$("form").addEventListener("change", e => { const t = e.target; if (deMarcar(t)) return cambio(t); if (t.dataset.m) t.value = verMonto(leerMonto(t.value)); if (t.dataset.pv){ forzarPreg = true; recalcular(); } });
$("form").addEventListener("keydown", e => {
  const t = e.target, paso = {Enter:1, ArrowDown:1, ArrowUp:-1}[e.key]; if (!t.dataset.mes || !paso) return;
  const x = $("form").querySelector(`[data-mes="${t.dataset.mes}"][data-i="${+t.dataset.i + paso}"]`); e.preventDefault(); if (x) x.focus(); else if (e.key === "Enter") t.blur();
});
$("form").addEventListener("paste", e => {   // columnas copiadas de Excel, desde el casillero donde se pega
  const t = e.target, q = t.dataset.mes; if (!q) return;
  const txt = e.clipboardData.getData("text").replace(/\r/g, "").replace(/\n+$/, ""); if (!/[\n\t]/.test(txt)) return;
  e.preventDefault(); sucio = true;
  const r = t.closest(".rej"), cols = r ? COLS[q.startsWith("g_") ? "g" : "e"].map(x => x[0]) : [q], c0 = cols.indexOf(q), i0 = +t.dataset.i;
  let f = txt.split("\n").map(x => x.split("\t")); if (f.length === 1 && f[0].length > cols.length - c0) f = f[0].map(v => [v]);
  const pega = []; f.forEach((x, i) => x.forEach((v, j) => { if (cols[c0 + j] && i0 + i < 12) pega.push([cols[c0 + j], i0 + i, leerMonto(v)]); }));
  if (q.startsWith("g_")){                      // se pega hasta donde alcance el máximo del año, sin quitar lo que ya estaba
    if (R.gastos_personales.quitado) fijarGastos();
    pega.forEach(([c, i]) => mesesDe(c)[i] = ""); let corto = false;
    for (const x of pega) if (x[2]){ R = Calculo.calcular(D); const max = cupo({mes:x[0], i:x[1]}); if (x[2] > max + 1e-9){ x[2] = baja(max) || ""; corto = true; } mesesDe(x[0])[x[1]] = x[2]; }
    if (corto) toast("Se pegó solo hasta llegar al máximo del año", 6000);
  }
  pega.forEach(([c, i, v]) => mesesDe(c)[i] = v);
  pintarForm(); recalcular();
});
$("form").addEventListener("focusin", e => { const t = e.target; if (t.dataset.m) setTimeout(() => { if (document.activeElement === t) t.setSelectionRange(0, t.value.length); }, 0); });
$("form").addEventListener("wheel", e => { if (e.target.type === "number") e.target.blur(); }, {passive:true});
$("anio").addEventListener("change", e => {
  D.anio = +e.target.value; sucio = true; Object.values(D.conceptos).forEach(c => { if (c.solo) c.hasta = Calculo.hastaPorDefecto(D.anio); });   // el mes que nadie eligió se ajusta al año
  pintarForm(); recalcular();
});

// ---------------------------------------------------------------- RUC: nombre y tipo
let tRuc = 0, nRuc = 0;
function rucCambio(v){
  const antes = D.contribuyente.ruc_leido, x = GUARDADOS.find(y => y.id === ID); D.contribuyente.ruc = v; msgRuc = "";
  if (x && cedula(x.ruc) && cedula(v) && cedula(x.ruc) !== cedula(v)){ ID = null; ANTES_DE = ""; }          // es otra persona: lo guardado de la anterior no se toca
  if (!PC){ const x = Calculo.leerIdentificacion(v); D.contribuyente.tipo = x.tipo; msgRuc = x.aviso; $("persona").innerHTML = personaHTML(); return recalcular(); }
  if (antes && antes.slice(0, 10) !== v.slice(0, 10)){ D.contribuyente = {ruc:v, nombre:""}; ID = null; document.querySelector('[data-k="contribuyente.nombre"]').value = ""; $("persona").innerHTML = ""; }
  clearTimeout(tRuc);
  if (v.length === 13 || v.length === 10) tRuc = setTimeout(() => buscarRuc(v), v.length === 13 ? 150 : 700);
  recalcular();
}
async function buscarRuc(v){
  const n = ++nRuc; buscando = true; $("persona").innerHTML = personaHTML();
  let j = null, mal = "";
  try { j = (await api("/api/ruc?ruc=" + v)).contribuyente; } catch(e){ mal = e.message; }
  if (n !== nRuc) return;
  buscando = false;
  if (j){
    const reg = /RIMPE/i.test(j.regimen) ? (/POPULAR/i.test(j.categoria + " " + j.regimen) ? "RIMPE_NEGOCIO_POPULAR" : "RIMPE_EMPRENDEDOR") : "GENERAL";
    D.contribuyente = {ruc:j.ruc, ruc_leido:j.ruc, nombre:j.razon_social, tipo:j.tipo, regimen_sri:reg, obligado:(j.obligado_contabilidad || "").toUpperCase(),
      especial:(j.contribuyente_especial || "").toUpperCase(), agente:(j.agente_retencion || "").toUpperCase(), estado:j.estado, actividad:j.actividad};
    D.factura.regimen = reg; msgRuc = "";
  } else msgRuc = /no consta/i.test(mal) ? "No consta con RUC en el SRI. Si solo es empleado es normal: escriba el nombre." : mal + " Puede escribir el nombre a mano.";
  pintarForm(); recalcular();
}

// ---------------------------------------------------------------- resultado
let tInf = 0;
function recalcular(){
  D.anio = +D.anio; R = Calculo.calcular(D); pintarLado(); pintarGuardado(); pintarTope(); pintarGastos(); pintarMeses(); borrador();
  clearTimeout(tInf); tInf = setTimeout(pintarInforme, 250);
}
function pintarLado(){
  const soc = esSociedad(), [cl, t, v] = Informe.resultado(R), L = (a, b, c = "") => `<div class="lin ${c}"><span>${a}</span><b>${b}</b></div>`, plazo = Informe.plazo(R);
  $("abajoRes").innerHTML = soc ? "<small>Es una sociedad: aquí no se calcula</small>" : `<small>${t} · ${R.anio}</small><b>${v}</b>`; $("abajoVer").disabled = soc;
  if (soc){ $("lado").innerHTML = `<div class="aviso r">Este RUC es de una sociedad. Las sociedades pagan con otras reglas, así que aquí no se calcula.</div>`; return; }
  $("lado").innerHTML = `<div class="card"><div class="grande-res ${cl}"><small>${t} · ${R.anio}</small><b>${v}</b><small>${plazo}</small></div>
    ${R.rimpe ? L("Facturado en el año (RIMPE)", us(R.rimpe.ingresos)) : ""}${R.total_gravado || !R.rimpe ? L("Ingresos que entran al cálculo", us(R.total_gravado)) : ""}
    ${R.ingreso_proyectado ? L("De eso, proyectado", us(R.ingreso_proyectado)) : ""}
    ${R.total_gravado || !R.rimpe ? L("Lo que se resta", us(-R.total_restas)) + L("Base para el impuesto", us(R.base)) + L(`Impuesto según la tabla${R.tramo.pct ? " (" + pct(R.tramo.pct) + ")" : ""}`, us(R.causado)) : ""}${R.rebaja ? L("Rebaja por gastos personales", us(-R.rebaja)) : ""}
    ${R.rimpe ? L("Impuesto RIMPE", us(R.rimpe.impuesto)) : ""}${R.dividendos ? L("Impuesto por dividendos (12 %)", us(R.dividendos.impuesto)) : ""}
    ${L("Impuesto del año", us(R.impuesto), "t")}${R.pagado ? L("Ya pagado o retenido", us(-R.pagado)) : ""}
    ${R.mensual ? `<p class="peq">Para llegar tranquilo a ${esc(R.mes_declaracion)}: separar <b>${us(R.mensual)}</b> al mes.</p>` : ""}
    ${R.avisos.map(a => `<div class="aviso a">${esc(a)}</div>`).join("")}
    <div class="acc"><button class="btn pri todo" data-ac="informe">Ver informe para imprimir o enviar</button>
      <button class="btn" data-ac="guardar">${ID ? "Guardar cambios" : "Guardar"}</button><button class="btn" data-ac="resumen">${PC ? "Copiar para WhatsApp" : "Enviar resumen"}</button></div></div>`;
}
function pintarInforme(){
  clearTimeout(tInf); if (!R) return;
  const B = Informe.bloques(R, D, INI.preparado), falta = Informe.abribles(B).some(x => !abiertas.has(x));
  $("informe").innerHTML = `<div class="despl"><span>Toque una línea con flecha para ver lo que tiene dentro. Lo que deje desplegado sale también en el PDF${PC ? " y al imprimir" : ""}.</span>
    ${falta ? `<button class="btn chico" data-ac="desplegarTodo">Desplegar todo</button>` : ""}${abiertas.size ? `<button class="btn chico" data-ac="recogerTodo">Recoger todo</button>` : ""}</div>` + Informe.html(B, abiertas);
}
function desplegar(b){
  const d = b.dataset.d; if (!abiertas.delete(d)) abiertas.add(d);
  pintarInforme(); const x = $("informe").querySelector(`button[data-d="${d}"]`); if (x) x.focus({preventScroll:true});
}
function desplegarTodo(){ Informe.abribles(Informe.bloques(R, D, INI.preparado)).forEach(x => abiertas.add(x)); pintarInforme(); }
function modoInforme(si){
  if (si && (!D.contribuyente.nombre ? pedirNombre() : faltaResponder())) return;
  if (si) pintarInforme();
  document.title = si ? Informe.archivo(R, D) : "Calculadora de Impuesto a la Renta"; document.body.classList.toggle("ver-informe", si); scrollTo(0, 0);
}
function pedirNombre(){
  document.body.classList.remove("ver-informe"); toast(PC ? "Escriba primero el RUC o el nombre de la persona" : "Escriba primero el nombre de la persona");
  const x = PC ? $("ruc") : document.querySelector('[data-k="contribuyente.nombre"]'); x.scrollIntoView({block:"center"}); x.focus(); return true;
}

// ---------------------------------------------------------------- enviar, guardar y PDF
async function enviarResumen(){
  if (!R || esSociedad() || faltaResponder()) return;
  const t = Informe.resumen(R, D, INI.preparado);
  if (!PC && navigator.share){ try { return await navigator.share({text:t}); } catch(e){ if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(t); toast(PC ? "Copiado. Péguelo en WhatsApp con Ctrl + V" : "Copiado. Péguelo en WhatsApp"); }
  catch(e){ modal(`<h2>Copie este mensaje</h2><textarea rows="14" id="mTxt">${esc(t)}</textarea><div class="pie"><button class="btn pri" data-ac="cerrar">Listo</button></div>`); $("mTxt").select(); }
}
// Se guarda por RUC y año: cada persona tiene una por año y al guardar otra vez se actualiza la misma. Si la que había era de
// otro día, no se pierde: queda en «Cómo estaba antes». Sin RUC, la persona se reconoce por el nombre.
const cedula = r => { r = String(r || "").replace(/\D/g, ""); return r.length >= 10 ? r.slice(0, 10) : ""; };        // la cédula y el RUC empiezan igual: es la misma persona
const llano = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const clienteDe = x => cedula(x.ruc) || "n:" + llano(x.nombre), paga = s => s > 0 ? "Paga " + us(s) : s < 0 ? "A favor " + us(-s) : "No paga";
const cuando = t => { const [f, h = ""] = String(t).split(" "), [a, m, d] = f.split("-"); return `${+d} de ${Calculo.MESES[m - 1]} de ${a}${h ? ", " + h.slice(0, 5) : ""}`; };
let guardando = null;           // un doble clic no guarda dos veces
const guardarConsulta = aviso => guardando = guardando || guardarAhora(aviso).finally(() => guardando = null);
async function guardarAhora(aviso){
  const c = D.contribuyente; if (!c.nombre && !cedula(c.ruc)){ pedirNombre(); return null; }
  try {
    const l = GUARDADOS = await ALMACEN.lista(), abierta = l.find(x => x.id === ID), iguales = l.filter(x => +x.anio === R.anio && clienteDe(x) === clienteDe(c)); let id = null, otra = !!ANTES_DE;
    if (iguales.some(x => x.id === ID)) id = ID;
    else if (iguales.length){
      const x = iguales[0], {anteriores:_, ...d} = await ALMACEN.leer(x.id), v = JSON.stringify(d) === JSON.stringify(D) ? "reemplazar" : await preguntar(`<h2>${cedula(c.ruc) ? "Este RUC" : "Esta persona"} ya tiene guardado el año ${R.anio}</h2><p><b>${esc(x.nombre || x.ruc)}</b><br><span class="muted">${esc(paga(x.saldo))}. Guardado el ${cuando(x.actualizado)}</span></p>
        <p>Si lo reemplaza con lo que está en la pantalla, lo guardado no se pierde: queda en «Cómo estaba antes».</p>
        <div class="pie"><button class="btn" data-ac="cerrar">Cancelar</button><button class="btn" data-ac="elegir" data-v="abrir">Abrir lo guardado</button><button class="btn pri" data-ac="elegir" data-v="reemplazar">Reemplazar</button></div>`);
      if (v === "abrir"){ document.body.classList.remove("ver-informe"); poneDatos(await ALMACEN.leer(x.id), x.id); scrollTo(0, 0); }
      if (v !== "reemplazar") return null;
      id = x.id; otra = true;
    } else if (abierta && +abierta.anio === R.anio && !(cedula(abierta.ruc) && cedula(c.ruc))) id = ID;          // se le puso el RUC, o se corrigió el nombre
    const x = id && l.find(y => y.id === id); let anteriores = [];
    if (x){
      const d = await ALMACEN.leer(id); anteriores = d.anteriores || []; delete d.anteriores;
      if ((otra || x.nombre !== c.nombre || String(x.actualizado).slice(0, 10) !== ahora().slice(0, 10)) && JSON.stringify(d) !== JSON.stringify(D)) anteriores = [{hora:x.actualizado, saldo:x.saldo, datos:d}, ...anteriores].slice(0, PC ? 24 : 6);
    }
    ID = await ALMACEN.guardar({id, datos:{...D, anteriores}, anio:R.anio, saldo:R.saldo}); sucio = false; ANTES_DE = ""; borrador(); await verGuardados(); pintarLado();
    if (aviso) toast(`Guardado: ${c.ruc ? (c.ruc.length === 13 ? "RUC " : "cédula ") + c.ruc : c.nombre}, año ${R.anio}`);
    return ID;
  } catch(e){ toast(e.message, 6000); return null; }
}
async function verGuardados(){ try { GUARDADOS = await ALMACEN.lista(); } catch(e){} pintarGuardado(); }
// debajo del RUC: si esa persona ya está guardada, para abrirla; y si lo que se ve ya está guardado
function pintarGuardado(){
  const e = $("guardado"), ab = GUARDADOS.find(x => x.id === ID), c = D.contribuyente; if (!e || !R) return;
  const otras = cedula(c.ruc) ? GUARDADOS.filter(x => x.id !== ID && clienteDe(x) === clienteDe(c)).sort((a, b) => b.anio - a.anio) : [];
  const t = !ab ? "" : ANTES_DE ? `Así estaba el ${cuando(ANTES_DE)}. Si la guarda, pasa a ser la actual.` : +ab.anio !== R.anio ? (otras.some(x => +x.anio === R.anio) ? "" : `Al guardar se crea el año ${R.anio}; el ${ab.anio} queda como está.`)
    : sucio ? `Hay cambios sin guardar. La última vez se guardó el ${cuando(ab.actualizado)}.` : `Guardado el ${cuando(ab.actualizado)}.`;
  e.innerHTML = (t ? `<p class="peq muted estado${sucio || ANTES_DE ? " falta" : ""}">${t}</p>` : "") + (otras.length ? `<div class="aviso i fila"><span>${ab ? "También tiene guardado" : `<b>${c.ruc.length === 13 ? "Este RUC" : "Esta cédula"} ya está guardad${c.ruc.length === 13 ? "o" : "a"}.</b> Puede abrir lo que tenía y modificarlo`}:</span>${
    otras.slice(0, 4).map(x => `<button class="btn chico${ab ? "" : " pri"}" data-ac="abrir" data-id="${x.id}">Abrir ${x.anio}</button>`).join("")}</div>` : "");
}
const base64 = b => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); };
async function hacerPDF(b){
  b.disabled = true;
  try {
    const titulo = Informe.archivo(R, D), bytes = Informe.pdf(Informe.bloques(R, D, INI.preparado), titulo, abiertas);
    if ((sucio || !ID) && !await guardarConsulta(false)) return;
    if (PC){
      ultimoPDF = {nombre:D.contribuyente.nombre, anio:R.anio}; const j = await api("/api/pdf", {...ultimoPDF, pdf:base64(bytes)});
      return modal(`<h2>El PDF está listo</h2><p>${esc(j.nombre)}</p><div class="pie"><button class="btn" data-ac="cerrar">Cerrar</button><button class="btn pri" data-ac="carpeta">Abrir la carpeta</button></div>`);
    }
    const f = new File([bytes], titulo + ".pdf", {type:"application/pdf"});
    if (navigator.canShare && navigator.canShare({files:[f]})){ try { return await navigator.share({files:[f]}); } catch(e){ if (e.name === "AbortError") return; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast("PDF guardado en Descargas");
  } catch(e){ toast(e.message, 7000); } finally { b.disabled = false; }
}
async function verCarpeta(){ cerrar(); try { await api("/api/carpeta", ultimoPDF); } catch(e){ toast(e.message, 6000); } }
async function abrirGuardadas(){
  try { GUARDADOS = await ALMACEN.lista(); } catch(e){ return toast(e.message, 6000); }
  modal(`<h2>Clientes guardados</h2>${GUARDADOS.length ? `<input type="text" id="buscaC" placeholder="Buscar por RUC o nombre" aria-label="Buscar por RUC o nombre" autocomplete="off" spellcheck="false">` : ""}<div id="listaC"></div>
    ${PC ? "" : `<p class="peq muted">Están solo en este aparato. No se comparten con los demás.</p>`}<div class="pie"><button class="btn" data-ac="cerrar">Cerrar</button></div>`);
  pintarLista();
}
function pintarLista(){          // cada cliente con sus años
  const q = llano($("buscaC") ? $("buscaC").value : ""), G = new Map();
  GUARDADOS.filter(x => !q || llano(x.nombre).includes(q) || String(x.ruc).includes(q)).forEach(x => { const k = clienteDe(x); if (!G.has(k)) G.set(k, []); G.get(k).push(x); });
  $("listaC").innerHTML = [...G.values()].map(l => `<div class="cli"><b>${esc(l[0].nombre || "Sin nombre")}</b> <span class="peq muted">${l[0].ruc ? (l[0].ruc.length === 13 ? "RUC " : "Cédula ") + esc(l[0].ruc) : "Sin RUC"}</span>${l.sort((a, b) => b.anio - a.anio).map(x => `
    <div class="item"><div>Año ${x.anio}: <b>${esc(paga(x.saldo))}</b><div class="peq muted">Guardado el ${cuando(x.actualizado)}</div></div><div class="bs">${x.anteriores ? `<button class="btn chico" data-ac="antes" data-id="${x.id}">Cómo estaba antes</button>` : ""}
      <button class="btn chico" data-ac="borrar" data-id="${x.id}">Borrar</button><button class="btn chico pri" data-ac="abrir" data-id="${x.id}">Abrir</button></div></div>`).join("")}</div>`).join("")
    || `<p class="muted">${GUARDADOS.length ? "No hay clientes con ese RUC o nombre." : "Todavía no hay clientes guardados."}</p>`;
}
$("modal").addEventListener("input", e => { if (e.target.id === "buscaC") pintarLista(); });
async function verAntes(b){
  try {
    const id = +b.dataset.id, d = await ALMACEN.leer(id), x = GUARDADOS.find(y => y.id === id);
    modal(`<h2>Cómo estaba antes</h2><p><b>${esc(x.nombre || x.ruc)}</b>, año ${x.anio}<br>Ahora: ${esc(paga(x.saldo))}</p>${(d.anteriores || []).map((v, i) => `<div class="item"><div><b>${esc(paga(v.saldo))}</b><div class="peq muted">Guardado el ${cuando(v.hora)}</div></div>
      <button class="btn chico pri" data-ac="abrirAntes" data-id="${id}" data-i="${i}">Abrir</button></div>`).join("")}<div class="pie"><button class="btn" data-ac="guardadas">Volver</button></div>`);
  } catch(e){ toast(e.message, 6000); }
}
const abrirAntes = b => cuidar(async () => { try { const id = +b.dataset.id, v = (await ALMACEN.leer(id)).anteriores[+b.dataset.i]; poneDatos(v.datos, id, false, v.hora); cerrar(); scrollTo(0, 0); } catch(e){ toast(e.message, 6000); } });
function poneDatos(d, id, cambiada, antes = ""){ D = {...Calculo.vacia(Calculo.anioBase()), ...Calculo.migrar(d)}; delete D.anteriores; ANTES_DE = antes; abiertas = new Set(); ID = id; msgRuc = topado = ""; nRuc++; buscando = false; sucio = !!cambiada; todo(); }
const abrir = b => cuidar(async () => { try { poneDatos(await ALMACEN.leer(+b.dataset.id), +b.dataset.id); cerrar(); scrollTo(0, 0); } catch(e){ toast(e.message, 6000); } });
async function borrarC(b){
  if (!b.dataset.si){ b.dataset.si = 1; b.textContent = "¿Seguro? Borrar"; return; }
  try { await ALMACEN.borrar(+b.dataset.id); if (ID === +b.dataset.id){ ID = null; ANTES_DE = ""; sucio = true; } await verGuardados(); pintarLado(); const q = $("buscaC") ? $("buscaC").value : ""; await abrirGuardadas(); if (q && $("buscaC")){ $("buscaC").value = q; pintarLista(); } } catch(e){ toast(e.message, 6000); }
}

// ---------------------------------------------------------------- no perder lo que no está guardado
// con solo el RUC y el nombre no hay nada que perder
const soloQuien = () => { const x = d => JSON.stringify({...d, contribuyente:0, factura:0, anio:0}); return x(D) === x(Calculo.vacia(0)); };
const hayAlgo = () => sucio && !soloQuien() && !!(D.contribuyente.nombre || (R && R.total_ingresos));
function cuidar(seguir){
  if (!hayAlgo()) return seguir();
  alSeguir = seguir;
  modal(`<h2>${ID ? "Hay cambios que no están guardados" : "Esta consulta no está guardada"}</h2><p>Si sigue sin guardar, se pierde lo que llenó.</p><div class="pie"><button class="btn" data-ac="cerrar">Cancelar</button>
    <button class="btn" data-ac="sinGuardar">Seguir sin guardar</button><button class="btn pri" data-ac="guardarYSeguir">Guardar y seguir</button></div>`);
}
addEventListener("beforeunload", e => { if (PC && hayAlgo()) e.preventDefault(); });
function ejemplo(){ cuidar(() => {   // caso inventado, para mostrar la calculadora sin datos de nadie
  const v = ["", "", "", ""], ocho = x => [...Array(8).fill(x), ...v];
  poneDatos({...Calculo.vacia(D.anio), contribuyente:{ruc:"", nombre:"MORA DÍAZ CARLOS (EJEMPLO)", tipo:"PERSONA NATURAL", regimen_sri:"GENERAL", obligado:"NO", estado:"ACTIVO", actividad:"Datos inventados para mostrar la calculadora"},
    estado_civil:"casado", hijos:1, modo:"mixto", empleado:{periodo:"meses", iess:9.45, meses:12}, factura:{regimen:"GENERAL"},
    conceptos:{f_ingresos:{modo:"meses"}, f_gastos:{modo:"total", acumulado:1600, hasta:8}, f_iess:{modo:"igual"}},
    meses:{sueldo:[...Array(6).fill(2000), 2200, 2200, ...v], utilidades:["", "", "", 1500, ...Array(8).fill("")], e_retenido:ocho(50), f_ingresos:[1000, 1200, 800, 1000, 1100, 900, 1000, 1000, ...v]},
    proyecta:{sueldo:"si", utilidades:"no", e_retenido:"si", f_ingresos:"si", f_gastos:"si"}, con_dividendos:true, dividendos:[{empresa:"EMPRESA DE EJEMPLO S.A.", monto:6000}],
    gastos_personales:{vivienda:200, salud:50, educacion:100, alimentacion:200}}, null); scrollTo(0, 0); }); }
const nueva = () => cuidar(() => { poneDatos(Calculo.vacia(D.anio), null); scrollTo(0, 0); if (PC) $("ruc").focus(); toast("Consulta nueva"); });

// ---------------------------------------------------------------- tablas del año
function abrirTablas(){
  const p = R.parametros, a = D.anio, ok = x => !p.pendientes.some(y => y.que === x), campo = (id, clave, v) => `<div class="bs"><input type="text" inputmode="decimal" autocomplete="off" id="${id}" value="${ok(clave) ? verMonto(v) : ""}" placeholder="${v}"><button class="btn chico" data-ac="valor" data-q="${clave}">Guardar</button></div>`;
  modal(`<h2>Tablas del año ${a}</h2>${p.pendientes.length ? `<div class="aviso a">Falta ${p.pendientes.map(x => esc(x.texto)).join(" y ")}.</div>` : `<p>Todo está al día para ${a}.</p>`}
    <div class="item"><div><b>Tabla del impuesto: ${ok("tabla") ? "cargada" : "falta"}</b><div class="peq muted">${ok("tabla") && p.resolucion ? esc(p.resolucion) + ". " : ""}El SRI la publica a fines de diciembre. ${PC ? "El programa también la busca solo al abrirse" : "Si todavía no aparece aquí, péguela más abajo"}</div></div>${PC ? `<button class="btn chico ${ok("tabla") ? "" : "pri"}" data-ac="buscarSRI">Buscar en el SRI</button>` : ""}</div>
    <div class="item"><div><b>Canasta básica de enero</b><div class="peq muted">La publica el INEC a inicios de febrero</div></div>${campo("tCan", "canasta", p.canasta)}</div>
    <div class="item"><div><b>Salario básico</b><div class="peq muted">Para la parte de los dividendos que no paga</div></div>${campo("tSbu", "sbu", p.sbu)}</div>
    <details style="margin-top:8px"><summary>Cargar la tabla ${a} a mano (${PC ? "PDF o copiada" : "copiada"})</summary>
      <p class="peq muted">${PC ? "Elija el PDF de tablas del SRI, o pegue las filas" : "Pegue las filas de la tabla del SRI"}: desde, hasta, impuesto y porcentaje.</p>${PC ? `<input type="file" id="tArch" accept=".pdf">` : ""}
      <textarea rows="5" id="tTxt" autocomplete="off" spellcheck="false" style="margin-top:8px;font-family:Consolas,Menlo,monospace" placeholder="0 12.208 0 0%&#10;12.208 15.549 0 5%&#10;…&#10;109.956 en adelante 24.572 37%"></textarea>
      <button class="btn chico" style="margin-top:8px" data-ac="subirTabla">Cargar tabla ${a}</button></details>
    <details style="margin-top:4px"><summary>Reglas de gastos personales desde ${a}</summary><p class="peq muted">Cámbielas solo si una ley nueva las modifica.</p>
      <div class="campos" style="grid-template-columns:repeat(auto-fit,minmax(118px,1fr))"><label class="c alto"><span>% de rebaja</span><input type="text" inputmode="decimal" id="tPct" value="${p.rebaja_pct}"></label>
      ${p.cargas.map((c, i) => `<label class="c alto"><span>Canastas, ${i === 5 ? "5 o más" : i} ${i === 1 ? "carga" : "cargas"}</span><input type="text" inputmode="decimal" class="tCar" value="${c}"></label>`).join("")}
      <label class="c alto"><span>Canastas, caso especial</span><input type="text" inputmode="decimal" id="tEsp" value="${p.catastrofica}"></label></div>
      <button class="btn chico" style="margin-top:8px" data-ac="guardarReglas">Guardar reglas</button></details>
    <div class="pie"><button class="btn" data-ac="cerrar">Cerrar</button></div>`);
}
async function trasActualizar(t){ INI = {...INI, ...(await ALMACEN.inicio())}; Calculo.usarTablas(OFICIAL, INI.guardado); todo(); abrirTablas(); toast(t, 5000); }
async function intentar(b, que, ms = 6000){ b.disabled = true; try { await que(); } catch(e){ toast(e.message, ms); } finally { b.disabled = false; } }
const buscarSRI = b => intentar(b, async () => { const j = await api("/api/tablas/buscar", {}); await trasActualizar(j.anios.includes(D.anio) ? `Tabla ${D.anio} al día, tomada del SRI` : `El SRI todavía no publica la tabla ${D.anio}`); }, 8000);
const guardarValor = b => intentar(b, async () => { const q = b.dataset.q, v = leerMonto($(q === "sbu" ? "tSbu" : "tCan").value); if (!v) throw new Error("Escriba el valor"); await ALMACEN.valor(q, D.anio, +v); await trasActualizar("Guardado para " + D.anio); });
const guardarReglas = b => intentar(b, async () => { await ALMACEN.reglas(D.anio, {rebaja_pct:$("tPct").value, cargas:[...document.querySelectorAll(".tCar")].map(x => x.value), catastrofica:$("tEsp").value}); await trasActualizar("Reglas guardadas desde " + D.anio); });
const subirTabla = b => intentar(b, async () => { const f = $("tArch") && $("tArch").files[0], x = $("tTxt").value.trim(); if (!f && !x) throw new Error(PC ? "Elija un archivo o pegue las filas" : "Pegue primero las filas");
  await ALMACEN.filas(D.anio, x, f); await trasActualizar("Tabla " + D.anio + " cargada. Revise que coincida con la del SRI"); }, 9000);

// ---------------------------------------------------------------- avisos del teléfono y arranque
const ES_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const INSTALADA = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
function pintarAvisos(){
  if (PC) return;
  const p = caja.leer("pendiente", null), f = p && new Date(p.hora);
  $("avisos").innerHTML = (p ? `<div class="aviso a fila"><span>Quedó una consulta sin guardar del ${f.getDate()} de ${Calculo.MESES[f.getMonth()]} a las ${dos(f.getHours())}:${dos(f.getMinutes())}.</span><button class="btn chico" data-ac="descartar">Descartar</button><button class="btn chico pri" data-ac="continuar">Continuar</button></div>` : "")
    + (ES_IOS && !INSTALADA && !caja.leer("sin_aviso", false) ? `<div class="aviso i fila"><span>Para tenerla como aplicación, toque <b>Compartir</b> y elija <b>Agregar a inicio</b>. Hágalo antes de guardar consultas: la aplicación empieza vacía.</span><button class="btn chico" data-ac="entendido">Entendido</button></div>` : "");
}
const ACCIONES = {menu:() => menu(!$("acciones").classList.contains("on")), tablas:abrirTablas, ejemplo, guardadas:abrirGuardadas, antes:verAntes, abrirAntes, elegir:b => { const v = b.dataset.v, f = elegir; elegir = null; cerrar(); if (f) f(v); }, desplegar, desplegarTodo, recogerTodo:() => { abiertas.clear(); pintarInforme(); }, nueva, volver:() => modoInforme(false), informe:() => modoInforme(true), resumen:enviarResumen, pdf:hacerPDF,
  imprimir:() => print(), guardar:() => guardarConsulta(true), cerrar, carpeta:verCarpeta, abrir, borrar:borrarC, sinGuardar:() => { cerrar(); sucio = false; alSeguir(); }, guardarYSeguir:async () => { cerrar(); if (await guardarConsulta(false)) alSeguir(); },
  otraDiv:() => { D.dividendos.push({}); pintarForm(); recalcular(); }, quitarDiv:b => { sucio = true; D.dividendos.splice(+b.dataset.i, 1); pintarForm(); recalcular(); }, buscarSRI, valor:guardarValor, guardarReglas, subirTabla,
  entendido:() => { try { caja.poner("sin_aviso", true); } catch(e){} pintarAvisos(); }, descartar:() => { caja.quitar("pendiente"); pintarAvisos(); },
  continuar:() => cuidar(() => { const p = caja.leer("pendiente", null); caja.quitar("pendiente"); if (p) poneDatos(p.D, p.ID, true, p.antes); pintarAvisos(); })};
function todo(){ $("anio").innerHTML = Calculo.anios().map(a => `<option ${a === +D.anio ? "selected" : ""}>${a}</option>`).join(""); pintarForm(); recalcular(); }
(async () => {
  try {
    const r = await fetch("tablas.json", {cache:"no-cache"}).catch(() => null); if (!r || !r.ok) throw new Error("No se pudieron abrir las tablas. Revise el internet y vuelva a abrir la calculadora.");
    OFICIAL = await r.json(); INI = {...INI, ...(await ALMACEN.inicio())}; Calculo.usarTablas(OFICIAL, INI.guardado);
    let b = null; try { b = JSON.parse(temporal.getItem("cr_borrador") || "null"); } catch(e){}
    if (b && b.D && (PC || Date.now() - b.hora < 18e5)) poneDatos(b.D, b.ID, b.sucio, b.antes);
    else {                                 // después de media hora empieza en blanco, para no mostrar a otra persona lo que quedó
      if (b && b.D && b.sucio && (b.D.contribuyente || {}).nombre) try { caja.poner("pendiente", b); } catch(e){}
      poneDatos(Calculo.vacia(Calculo.anioBase()), null);
    }
    pintarAvisos(); await verGuardados(); document.documentElement.dataset.listo = "1";
    if (PC){ setInterval(() => fetch("/api/vivo", {method:"POST"}).catch(() => {}), 20000); addEventListener("pagehide", () => navigator.sendBeacon("/api/adios")); }
    else if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  } catch(e){ $("form").innerHTML = `<div class="aviso r">${esc(e.message)}</div>`; }
})();
