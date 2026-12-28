/* El informe para quien consulta. Se describe una sola vez, por bloques, y con eso se dibujan la pantalla, la hoja impresa
   y el PDF. El PDF se arma en el propio aparato: no necesita internet ni otro programa. */
const Informe = (() => {
"use strict";
const {r2, usd, usd0, pct, fechaLarga} = Calculo;
const us = x => (x < 0 ? "−\u00A0" : "") + usd(Math.abs(x)), entero = x => Number(x).toLocaleString("en-US");
const mayus = t => t ? t[0].toUpperCase() + t.slice(1) : t, cargasTexto = n => n ? n + (n === 1 ? " carga" : " cargas") : "ninguna carga";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));

const resultado = R => R.saldo > 0 ? ["pagar", "Le toca pagar", usd(R.saldo)] : R.saldo < 0 ? ["favor", "Tiene saldo a favor", usd(-R.saldo)] : ["cero", "No le toca pagar", usd(0)];
function plazo(R){
  if (R.saldo <= 0 && !R.impuesto && !R.pagado) return "";
  if (R.fecha) return R.vencida ? `El plazo para declarar venció el ${R.fecha}` : `Se declara hasta el ${R.fecha}`;
  return R.vencida ? `El plazo para declarar fue en ${R.mes_declaracion}` : `Se declara en ${R.mes_declaracion}`;
}
const archivo = (R, D) => `Impuesto a la renta ${R.anio} - ${String(D.contribuyente.nombre || "Consulta").replace(/[\\/:*?"<>|%\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)}`;

// ---------------------------------------------------------------- qué dice el informe
function bloques(R, D, preparado, hoy = new Date()){
  const c = D.contribuyente, [, t, v] = resultado(R), g = R.gastos_personales, p = R.parametros, T = R.tramo, B = [], F = []; let n = 0;
  const paso = (a, b) => F.push(["paso", `${++n}. ${a}`, b]), fila = (a, b, x = "") => F.push(["fila", a, b, x]), nota = x => F.push(["nota", x]);
  const general = R.total_gravado > 0 || !R.rimpe;
  B.push({t:"cab", titulo:`Estimación del Impuesto a la Renta ${R.anio}`, der:[preparado, fechaLarga(hoy)].filter(Boolean)});
  B.push({t:"quien", nombre:c.nombre || "Nombre del contribuyente", linea:[c.ruc && (c.ruc.length === 13 ? "RUC " : "Cédula ") + c.ruc, c.tipo && /NATURAL/i.test(c.tipo) && "Persona natural", R.regimen_texto,
    R.estado_civil, R.cargas ? R.cargas + (R.cargas === 1 ? " carga familiar" : " cargas familiares") : "Sin cargas familiares"].filter(Boolean).join(" · ")});
  B.push({t:"caja", titulo:t, valor:v, texto:[plazo(R), R.impuesto && R.de_cada_100 ? `De cada $ 100 que gana, ${usd(R.de_cada_100)} son para este impuesto.` : ""].filter(Boolean).join(". ")});

  if (general){
    paso(R.ingreso_proyectado ? "Lo que gana en el año, real más proyectado" : "Lo que ganó en el año", us(R.total_gravado)); R.ingresos.forEach(x => fila(x.texto, us(x.valor), x.explica));
    paso("Lo que la ley permite restar", us(-R.total_restas)); R.restas.length ? R.restas.forEach(x => fila(x.texto, us(-x.valor), x.explica)) : fila("Nada que restar", us(0));
    paso("Base para calcular el impuesto", us(R.base)); paso("Impuesto según la tabla del SRI", us(R.causado));
    nota(T.pct ? `Su base pasa de ${usd0(T.desde)}: ${T.fijo ? `paga ${usd0(T.fijo)} fijos más` : "paga"} el ${pct(T.pct)} del exceso (${pct(T.pct)} de ${usd(T.excedente)} = ${usd(T.variable)})` : `Hasta ${usd0(p.fraccion_basica)} al año no se paga impuesto`);
    if (R.causado){
      paso("Rebaja por gastos personales", us(-R.rebaja));
      nota(g.total ? `El ${pct(p.rebaja_pct)} de ${usd(g.usado)}. Tiene ${usd(g.total)} en gastos y, con ${cargasTexto(R.cargas)}${g.especial ? " y su condición especial" : ""}, cuentan hasta ${usd(g.tope)}${R.rebaja < g.posible ? ". La rebaja no puede pasar del impuesto" : ""}`
        : `No registró gastos personales. Podría usar hasta ${usd(g.tope)}`);
    }
  }
  if (R.rimpe){ paso("Impuesto RIMPE por su negocio", us(R.rimpe.impuesto)); fila("Facturado en el año", us(R.rimpe.ingresos), R.rimpe.explica); }
  if (R.dividendos){
    paso("Impuesto por dividendos", us(R.dividendos.impuesto));
    R.dividendos.filas.forEach(f => f.antes ? fila(f.empresa, us(f.monto), "Repartidos antes del 28 de agosto de 2025: están sumados arriba, al 40 %")
      : fila(`${f.empresa}: ${usd(f.monto)}`, us(f.impuesto), `Los primeros ${usd0(R.dividendos.franja)} (3 salarios básicos) no pagan; del resto se paga el ${pct(R.dividendos.pct)}`));
  }
  paso("Lo que ya pagó", us(-R.pagado)); R.pagos.length ? R.pagos.forEach(x => fila(x.texto, us(-x.valor))) : fila("Sin retenciones registradas", us(0));
  F.push(["fin", t, v]);
  B.push({t:"h2", x:"Cómo se llega a este valor"}, {t:"pasos", filas:F});
  if (R.mensual) B.push({t:"p", x:`Si separa ${usd(R.mensual)} cada mes, llega a ${R.mes_declaracion} con el dinero listo.`});

  if (R.meses.length) B.push({t:"tabla", titulo:"Lo real y lo proyectado", cols:[["Concepto", "i", .49], ["Real", "d", .17], ["Proyectado", "d", .17], ["Total del año", "d", .17]], filas:R.meses.map(x => ({c:[x.texto, us(x.real), x.proyectado ? us(x.proyectado) : "–", us(x.total)],
    sub:mayus(x.meses_real) + (!x.faltan ? "" : x.respuesta !== "si" ? "; no se proyecta a los meses que faltan" : x.modo === "total" ? `; proyectado al año: ÷ ${x.hasta} × 12` : x.topado && !x.valor ? "; ya no cabe proyectar: llegó al máximo" : `; de ${x.meses_faltan}, ${usd(x.valor)} al mes${x.topado ? ", hasta el máximo" : ""}`)}))});
  if (general && (g.total || R.causado)) B.push({t:"tabla", titulo:"Gastos personales: cuánto puede poner en cada rubro",
    nota:`La ley pone un solo máximo para todos los rubros juntos: ${usd(g.tope)} al año (${entero(g.canastas)} canastas de ${usd(p.canasta)}, con ${cargasTexto(R.cargas)}${g.especial ? " y su condición especial" : ""}).`,
    cols:[["Rubro", "i", .5], ["Lo que lleva", "d", .25], ["Máximo aquí", "d", .25]], filas:[...g.detalle.map(x => ({c:[x.nombre, x.valor ? us(x.valor) : "–", us(x.maximo)]})), {c:["Todos juntos", us(g.total), us(g.tope)], fuerte:true}]});
  if (general && R.causado){
    const parte = f => Math.max(0, Math.min(R.base, f.hasta ?? Infinity) - f.desde), max = Math.max(...p.tabla.map(parte), 1);
    B.push({t:"tabla", titulo:`Dónde cae en la tabla ${p.anio_tabla}`, cols:[["Desde", "d", .13], ["Hasta", "d", .15], ["Impuesto fijo", "d", .17], ["% del exceso", "d", .17], ["Su dinero en cada tramo", "b", .38]],
      filas:p.tabla.filter((f, i) => f.desde < R.base || (i && p.tabla[i - 1].desde < R.base)).map(f => ({c:[entero(f.desde), f.hasta ? entero(f.hasta) : "en adelante", entero(f.fijo), pct(f.pct), parte(f) ? usd(parte(f)) : ""], aqui:f.desde === T.desde, barra:parte(f) / max}))});
  }
  if (R.consejos.length) B.push({t:"lista", titulo:"Qué le conviene hacer", x:R.consejos});
  if (R.avisos.length || R.notas.length) B.push({t:"lista", titulo:"Tome en cuenta", x:[...R.avisos, ...R.notas]});
  if (D.nota) B.push({t:"h2", x:"Observaciones"}, ...String(D.nota).split(/\n+/).map(x => ({t:"p", x})));
  B.push({t:"pie", x:`Estimación hecha con los datos que entregó el contribuyente; no reemplaza la declaración en el SRI. Tabla del impuesto ${p.anio_tabla}${p.resolucion ? ": Resolución " + p.resolucion : ""}.`});
  return B;
}

function resumen(R, D, preparado){     // el mensaje corto para WhatsApp
  const [, t, v] = resultado(R), l = (a, b) => `• ${a}: ${b}`;
  return [`${D.contribuyente.nombre ? D.contribuyente.nombre + "\n" : ""}Estimación de su Impuesto a la Renta ${R.anio}`, "",
    R.rimpe && l("Facturado en el año", us(R.rimpe.ingresos)), R.total_gravado && l("Ingresos del año", us(R.total_gravado)),
    R.ingreso_proyectado && l("De eso, proyectado a los meses que faltan", us(R.ingreso_proyectado)), R.total_restas && l("Lo que puede restar", us(-R.total_restas)),
    R.total_gravado && l("Base para el impuesto", us(R.base)), R.total_gravado && l("Impuesto según la tabla", us(R.causado)), R.rebaja && l("Rebaja por gastos personales", us(-R.rebaja)),
    R.rimpe && l("Impuesto RIMPE", us(R.rimpe.impuesto)), R.dividendos && l("Impuesto por dividendos", us(R.dividendos.impuesto)), R.pagado && l("Ya pagado o retenido", us(-R.pagado)),
    "", `*${t}: ${v}*`, plazo(R) && plazo(R) + ".", R.mensual && `Si separa ${us(R.mensual)} al mes, llega con el dinero listo.`, "",
    "Es una estimación con los datos que me dio.", preparado || null].filter((x, i) => x === "" ? i !== 0 : x).join("\n").replace(/\u00A0/g, " ");
}

// ---------------------------------------------------------------- en pantalla
const HTML = {
  cab:b => `<div class="cab"><h1>${esc(b.titulo)}</h1><div>${b.der.map(esc).join("<br>")}</div></div>`,
  quien:b => `<p class="quien"><b>${esc(b.nombre)}</b><br>${esc(b.linea)}</p>`,
  caja:b => `<div class="caja"><div><span>${esc(b.titulo)}</span><p>${esc(b.texto)}</p></div><b>${esc(b.valor)}</b></div>`,
  h2:b => `<h2>${esc(b.x)}</h2>`, p:b => `<p class="parr">${esc(b.x)}</p>`, pie:b => `<div class="pie">${esc(b.x)}</div>`,
  lista:b => `<h2>${esc(b.titulo)}</h2><ul>${b.x.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`,
  pasos:b => `<table>${b.filas.map(([k, a, v, x]) => k === "nota" ? `<tr><td colspan="2"><small>${esc(a)}</small></td></tr>`
    : `<tr class="${k}"><td>${esc(a)}${x ? `<small>${esc(x)}</small>` : ""}</td><td class="n">${esc(v)}</td></tr>`).join("")}</table>`,
  tabla:b => `<div class="junto"><h2>${esc(b.titulo)}</h2>${b.nota ? `<p class="parr peq">${esc(b.nota)}</p>` : ""}<table class="tab"><thead><tr>${b.cols.map(c => `<th class="${c[1] === "d" ? "n" : ""}" style="width:${c[2] * 100}%">${esc(c[0])}</th>`).join("")}</tr></thead><tbody>${b.filas.map(f =>
    `<tr class="${f.aqui ? "aqui" : ""}${f.fuerte ? " fuerte" : ""}">${f.c.map((x, i) => `<td class="${b.cols[i][1] === "d" ? "n" : ""}">${b.cols[i][1] === "b" && x ? `<span class="barra" style="--b:${f.barra.toFixed(4)}"></span>` : ""}${esc(x)}${!i && f.sub ? `<small>${esc(f.sub)}</small>` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
};
const html = B => B.map(b => HTML[b.t](b)).join("");

// ---------------------------------------------------------------- en PDF (hoja A4, letra Helvetica, que todo lector ya tiene)
const ANCHOS = {n:[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  b:[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556]};           // ancho de cada letra, del código 32 al 255
const RAROS = {"\u2212":150, "\u2013":150, "\u2014":151, "\u2018":145, "\u2019":146, "\u201C":147, "\u201D":148, "\u2022":149, "\u2026":133, "\u20AC":128, "\u202F":32, "\t":32};
const codigos = s => Array.from(String(s ?? "").normalize("NFC"), ch => { const c = ch.length === 1 ? ch.charCodeAt(0) : 999; return RAROS[ch] || (c === 160 ? 32 : (c > 31 && c < 127) || (c > 160 && c < 256) ? c : 63); });
const ancho = (s, tam, b) => codigos(s).reduce((a, c) => a + ANCHOS[b ? "b" : "n"][c - 32], 0) * tam / 1000;
const AZUL = 0x1F4E79, NEGRO = 0x222222, GRIS = 0x5A5A5A;

function pdf(B, titulo){
  const W = 595.28, H = 841.89, X = 42, X2 = W - 42, ARR = 40, ABA = H - 48, hojas = []; let ops, y;
  const f2 = x => +x.toFixed(2), color = c => [c >> 16 & 255, c >> 8 & 255, c & 255].map(v => +(v / 255).toFixed(3)).join(" ");
  const hoja = () => { ops = []; hojas.push(ops); y = ARR; }, cabe = h => { if (y + h > ABA) hoja(); };
  const caja = (x, arr, w, h, relleno, borde) => ops.push(`${relleno === undefined ? "" : color(relleno) + " rg "}${borde === undefined ? "" : color(borde) + " RG .7 w "}${f2(x)} ${f2(H - arr - h)} ${f2(w)} ${f2(h)} re ${relleno === undefined ? "S" : borde === undefined ? "f" : "B"}`);
  const raya = (arr, grueso, c, x = X, x2 = X2) => ops.push(`${color(c)} RG ${grueso} w ${f2(x)} ${f2(H - arr)} m ${f2(x2)} ${f2(H - arr)} l S`);
  const letra = (s, x, pie, tam, {b = false, c = NEGRO, al = "i"} = {}) => { if (al === "d") x -= ancho(s, tam, b);
    ops.push(`BT /F${b ? 2 : 1} ${tam} Tf ${color(c)} rg ${f2(x)} ${f2(H - pie)} Td <${codigos(s).map(k => k.toString(16).padStart(2, "0")).join("")}> Tj ET`); };
  const partir = (s, max, tam, b) => { const l = []; let r = "";
    for (let w of String(s ?? "").split(/[ \t\n]+/)){ while (ancho(w, tam, b) > max){ let k = w.length - 1; while (k > 1 && ancho(w.slice(0, k), tam, b) > max) k--; if (r) l.push(r); r = ""; l.push(w.slice(0, k)); w = w.slice(k); }
      const j = r ? r + " " + w : w; if (ancho(j, tam, b) > max){ l.push(r); r = w; } else r = j; } if (r) l.push(r); return l; };
  const parrafo = (s, tam, alto, op = {}, x = X, max = X2 - X) => partir(s, max, tam, op.b).forEach(l => { cabe(alto); letra(l, x, y + alto * .76, tam, op); y += alto; });
  const titulillo = (x, sigue = 46) => { cabe(24 + sigue); y += 11; letra(x, X, y + 9, 11.6, {b:true, c:AZUL}); y += 15; };

  const DIBUJA = {
    cab(b){ const der = Math.max(...b.der.map(x => ancho(x, 8.8)), 0); let yt = y; partir(b.titulo, X2 - X - der - 14, 17, true).forEach(l => { letra(l, X, yt + 16, 17, {b:true, c:AZUL}); yt += 20; });
      b.der.forEach((x, i) => letra(x, X2, y + 6 + i * 11.5, 8.8, {c:GRIS, al:"d"})); y = Math.max(yt, y + b.der.length * 11.5) + 5; raya(y, 1.5, AZUL); y += 9; },
    quien(b){ parrafo(b.nombre, 12.4, 15.5, {b:true}); parrafo(b.linea, 9.4, 12.4); y += 7; },
    caja(b){ const wv = ancho(b.valor, 20, true), l = partir(b.texto, X2 - X - wv - 40, 9.2), h = 30 + Math.max(l.length, 1) * 11.6; caja(X, y, X2 - X, h, 0xF4F8FC, 0x9FB4C9); letra(b.titulo, X + 12, y + 20, 12.6, {b:true});
      l.forEach((x, i) => letra(x, X + 12, y + 34 + i * 11.6, 9.2, {c:0x444444})); letra(b.valor, X2 - 12, y + h / 2 + 7, 20, {b:true, c:AZUL, al:"d"}); y += h; },
    h2(b){ titulillo(b.x); }, p(b){ y += 5; parrafo(b.x, 9.6, 12.6); },
    pasos(b){ const max = X2 - X - 122;
      b.filas.forEach(([k, a, v, x], i) => {
        if (k === "nota"){ const l = partir(a, X2 - X - 14, 8.4); cabe(l.length * 10.4 + 5); l.forEach((s, j) => letra(s, X + 7, y + 9.6 + j * 10.4, 8.4, {c:GRIS})); y += l.length * 10.4 + 4.6; raya(y, .5, 0xE3E7EB); return; }
        const fuerte = k !== "fila", tam = k === "fin" ? 12.4 : 9.6, alto = k === "fin" ? 16 : 12, l = partir(a, max, tam, fuerte), s = x ? partir(x, max, 8.4) : [], h = l.length * alto + s.length * 10.2 + 5;
        cabe(h + (k === "paso" && i + 1 < b.filas.length ? 24 : 0)); if (k === "paso") caja(X, y, X2 - X, h, 0xEEF1F4); if (k === "fin"){ raya(y, 1.4, AZUL); y += 2; }
        l.forEach((t, j) => letra(t, X + 7, y + (k === "fin" ? 14 : 11) + j * alto, tam, {b:fuerte})); letra(v, X2 - 7, y + (k === "fin" ? 14 : 11), tam, {b:fuerte, al:"d"});
        s.forEach((t, j) => letra(t, X + 7, y + l.length * alto + 8.6 + j * 10.2, 8.4, {c:GRIS})); y += h; if (k === "fila") raya(y, .5, 0xE3E7EB); }); },
    tabla(b){ const w = b.cols.map(c => c[2] * (X2 - X)), xs = w.map((_, i) => X + w.slice(0, i).reduce((a, x) => a + x, 0)), nota = b.nota ? partir(b.nota, X2 - X, 8.8) : [];
      const altos = b.filas.map(f => 15.5 + (f.sub ? partir(f.sub, w[0] - 8, 8).length * 9.6 : 0)), junto = 26 + nota.length * 11 + 16 + altos.reduce((a, x) => a + x, 0); if (y + junto > ABA && junto < ABA - ARR) hoja();
      titulillo(b.titulo, 40); nota.forEach(x => { letra(x, X, y + 7, 8.8, {c:0x444444}); y += 11; }); if (nota.length) y += 2;
      const cabecera = () => { caja(X, y, X2 - X, 15.5, 0xEEF1F4); b.cols.forEach((c, i) => letra(c[0], c[1] === "d" ? xs[i] + w[i] - 6 : xs[i] + 6, y + 10.8, 8.6, {b:true, al:c[1] === "d" ? "d" : "i"})); y += 15.5; }; cabecera();
      b.filas.forEach((f, k) => { const h = altos[k]; if (y + h > ABA){ hoja(); cabecera(); } if (f.aqui) caja(X, y, X2 - X, h, 0xDCE9F6); const g = f.aqui || f.fuerte; if (f.fuerte) raya(y, 1, AZUL);
        f.c.forEach((x, i) => { let xx = xs[i] + 6; if (b.cols[i][1] === "b" && x){ const lb = Math.max(3, f.barra * w[i] * .5); caja(xx, y + 4.6, lb, 6.4, 0x2E6DA4); xx += lb + 5; } letra(x, b.cols[i][1] === "d" ? xs[i] + w[i] - 6 : xx, y + 10.8, 9.2, {b:g, al:b.cols[i][1] === "d" ? "d" : "i"}); });
        if (f.sub) partir(f.sub, w[0] - 8, 8).forEach((s, j) => letra(s, X + 6, y + 20.6 + j * 9.6, 8, {c:GRIS})); y += h; if (!f.fuerte) raya(y, .5, 0xE3E7EB); }); },
    lista(b){ titulillo(b.titulo, 26); b.x.forEach(x => { const l = partir(x, X2 - X - 16, 9.6); cabe(Math.min(l.length, 3) * 12.4); letra("•", X + 5, y + 9.4, 9.6); parrafo(x, 9.6, 12.4, {}, X + 16, X2 - X - 16); y += 1.6; }); },
    pie(b){ const l = partir(b.x, X2 - X, 8.2); cabe(l.length * 10 + 16); y += 10; raya(y, .6, 0xCBD2D9); y += 4; parrafo(b.x, 8.2, 10, {c:GRIS}); }
  };
  hoja(); for (const b of B) DIBUJA[b.t](b);
  if (hojas.length > 1) hojas.forEach((o, i) => { ops = o; letra(titulo, X, H - 24, 7.6, {c:0x888888}); letra(`Hoja ${i + 1} de ${hojas.length}`, X2, H - 24, 7.6, {c:0x888888, al:"d"}); });

  const obj = [""], pag = i => 5 + i * 2, fuente = n => `<</Type/Font/Subtype/Type1/BaseFont/${n}/Encoding/WinAnsiEncoding>>`;
  obj[1] = "<</Type/Catalog/Pages 2 0 R/Lang(es-EC)/ViewerPreferences<</DisplayDocTitle true>>>>"; obj[2] = `<</Type/Pages/Count ${hojas.length}/Kids[${hojas.map((_, i) => pag(i) + " 0 R").join(" ")}]>>`; obj[3] = fuente("Helvetica"); obj[4] = fuente("Helvetica-Bold");
  hojas.forEach((o, i) => { const s = o.join("\n"); obj[pag(i)] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${pag(i) + 1} 0 R>>`; obj[pag(i) + 1] = `<</Length ${s.length}>>\nstream\n${s}\nendstream`; });
  obj.push(`<</Title<FEFF${Array.from({length:titulo.length}, (_, i) => titulo.charCodeAt(i).toString(16).padStart(4, "0")).join("")}>>>`);
  let out = "%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n"; const pos = [];
  for (let k = 1; k < obj.length; k++){ pos.push(out.length); out += `${k} 0 obj\n${obj[k]}\nendobj\n`; }
  const xref = out.length; out += `xref\n0 ${obj.length}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${obj.length}/Root 1 0 R/Info ${obj.length - 1} 0 R>>\nstartxref\n${xref}\n%%EOF`;
  const b = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i);
  return b;
}
return {bloques, html, pdf, resumen, resultado, plazo, archivo, us, esc};
})();
