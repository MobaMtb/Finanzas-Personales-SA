// =====================================================================
// FINANZAS PERSONALES — v3
// Novedades: gastos del día a día con categorías y presupuesto, préstamos
// en ambos sentidos con abonos, historial de aportes a metas, gastos fijos
// con mes de pago y vencimiento, ingresos recurrentes, búsqueda,
// exportar a Excel (CSV) e instalable como app (PWA).
//
// IMPORTANTE: antes de subir esta versión, corre migracion_v3.sql en Supabase.
// Requiere:  npm i @supabase/supabase-js recharts lucide-react
// =====================================================================
import React, { useState, useEffect, useMemo, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import {
  LayoutDashboard, Receipt, TrendingUp, Target, Plus, Trash2, Pencil, Check, X,
  Sun, Moon, Circle, CheckCircle2, ArrowUpRight, ArrowDownLeft, ArrowLeftRight,
  Wallet, LogOut, Upload, ChevronLeft, ChevronRight, MoreVertical, Cloud, CloudOff,
  Loader2, Copy, ShoppingBag, Search, Download, Smartphone, Repeat, Tags, Minus, Store, Link2, Briefcase, PiggyBank, Package, Scale, Undo2, Star, ShieldCheck, CalendarClock, Trophy, BadgeDollarSign,
} from "lucide-react";

// Versión visible en el menú del perfil (para saber si el celular ya tiene la última)
const APP_VERSION = "9 dic 2026 · Fondos";

// ───────────────────────── Supabase ─────────────────────────
// La anon key es pública por diseño (los datos los protege el RLS de Supabase).
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://rosyujphrgnqbtzezkct.supabase.co";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJvc3l1anBocmducWJ0emV6a2N0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ5MzMwNDEsImV4cCI6MjExMDUwOTA0MX0.-ZdnqQDN04I97cVLrKUtGyNM_ZhbQ7GL0G2XuJk-cAk";
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ───────────────────────── Revive Lab (ventas del negocio) ─────────────────────────
// La app de Revive Lab vive en OTRO proyecto de Supabase. Para leer sus ventas,
// el usuario inicia sesión con su cuenta de Revive Lab desde el menú (solo una vez por dispositivo).
// Esa sesión se guarda aparte para cada cuenta de Finanzas, así nadie más ve las ventas.
// Las ventas solo se LEEN: no se copian ni se pueden editar desde aquí.
const REVIVE_URL = "https://pibjdnuumvbfpgdvajhq.supabase.co";
const REVIVE_KEY = "sb_publishable_ti1Zszw23V48ErJGaVy5xg_lxDcPlqr"; // clave pública (la protege el RLS de Revive Lab)
const clientesRevive = {};
const reviveDe = (uid) =>
  (clientesRevive[uid] ||= createClient(REVIVE_URL, REVIVE_KEY, {
    auth: { storageKey: "finanzas-revive-" + uid, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  }));
// Lee la venta de Revive Lab y la completa con el detalle de cada producto (desde su inventario).
// Dinero que entró de verdad: en un intercambio con parte de pago puede ser menos que el total (o negativo si pagaste tú)
const num = (x) => Number(x) || 0;
const componentesDe = (lista, pz) => (lista || []).map((it) => {
  const p = pz[it.piezaId];
  const cant = num(it.cantidad) || 1;
  return { nombre: p?.nombre || "Pieza que ya no está en el inventario", categoria: p?.categoria || "", cantidad: cant, costo: num(p?.precioCosto) * cant };
});
const normVenta = (v, inv) => {
  if (!v || !v.id || !/^\d{4}-\d{2}-\d{2}/.test(v.fecha || "")) return null;
  const pz = inv.pz;
  const items = (v.items || []).map((i) => {
    const cant = num(i.cantidad) || 1;
    const venta = num(i.precioUnit) * cant, costo = num(i.costoUnit) * cant;
    const it = { tipo: i.tipo, nombre: i.nombre || "Producto", cantidad: cant, venta, costo, ganancia: venta - costo };
    if (i.tipo === "pieza") it.categoria = pz[i.refId]?.categoria || "";
    if (i.tipo === "pc") it.componentes = componentesDe(inv.pcs.find((x) => x.id === i.refId)?.piezas, pz);
    if (i.tipo === "notebook") {
      const n = inv.notebooks.find((x) => x.id === i.refId);
      if (n) it.compra = { compradoEn: n.compradoEn || "", fechaCompra: n.fechaCompra || "", pagado: num(n.costoCompra), otros: num(n.otrosGastos), retirado: num(n.retirado), repuestos: componentesDe(n.piezas, pz) };
    }
    return it;
  });
  return {
    id: v.id, fecha: v.fecha.slice(0, 10), total: num(v.total), costo: num(v.costo), ganancia: num(v.ganancia),
    subtotal: v.subtotal != null ? num(v.subtotal) : num(v.total), ajuste: num(v.ajuste),
    dinero: v.diferencia != null ? num(v.diferencia) : num(v.total) - num(v.recibido),
    intercambio: v.tipo === "intercambio" || num(v.recibido) > 0,
    partePago: (v.partePago || []).map((r) => ({ nombre: r.nombre || "Producto", cantidad: num(r.cantidad) || 1, valor: num(r.valor) })),
    cliente: v.cliente || "", medioPago: v.medioPago || "", items,
    detalle: items.map((i) => (i.cantidad > 1 ? i.cantidad + "× " : "") + i.nombre).join(", ") || "Venta",
  };
};
// Ganancia por tipo de producto (el descuento de cada venta se reparte entre sus productos)
const rentabilidad = (ventas) => {
  const g = {};
  for (const v of ventas) {
    const bruto = sum(v.items.map((i) => i.venta));
    for (const it of v.items) {
      const k = it.tipo === "pc" ? "PCs armados" : it.tipo === "notebook" ? "Notebooks" : it.categoria || "Piezas (sin categoría)";
      const ajuste = bruto ? Math.round((v.ajuste * it.venta) / bruto) : 0;
      const x = (g[k] ||= { k, unidades: 0, venta: 0, costo: 0, ganancia: 0 });
      x.unidades += it.cantidad; x.venta += it.venta + ajuste; x.costo += it.costo; x.ganancia += it.ganancia + ajuste;
    }
  }
  return Object.values(g).sort((a, b) => b.ganancia - a.ganancia);
};
const margenDe = (ganancia, venta) => (venta > 0 ? Math.round((ganancia / venta) * 100) : 0);
// Plata que tienes invertida en lo que todavía no vendes (las piezas de un PC armado ya salieron del stock)
const resumenInventario = (inv) => {
  const costoLista = (lista) => sum(componentesDe(lista, inv.pz).map((x) => x.costo));
  const piezas = inv.piezas.filter((p) => num(p.stock) > 0);
  const pcs = inv.pcs.filter((p) => p.estado !== "vendido");
  const nbs = inv.notebooks.filter((n) => n.estado !== "vendido");
  const grupos = [
    { k: "piezas", l: "Piezas sueltas", n: sum(piezas.map((p) => num(p.stock))), costo: sum(piezas.map((p) => num(p.stock) * num(p.precioCosto))), venta: sum(piezas.map((p) => num(p.stock) * num(p.precioVenta))), sinPrecio: piezas.filter((p) => !num(p.precioVenta)).length },
    { k: "pcs", l: "PCs armados", n: pcs.length, costo: sum(pcs.map((p) => costoLista(p.piezas))), venta: sum(pcs.map((p) => num(p.precioVenta))), sinPrecio: pcs.filter((p) => !num(p.precioVenta)).length },
    { k: "notebooks", l: "Notebooks", n: nbs.length, costo: sum(nbs.map((n) => num(n.costoCompra) + num(n.otrosGastos) + costoLista(n.piezas) - num(n.retirado))), venta: sum(nbs.map((n) => num(n.precioVenta))), sinPrecio: nbs.filter((n) => !num(n.precioVenta)).length },
  ];
  return { grupos, costo: sum(grupos.map((g) => g.costo)), venta: sum(grupos.map((g) => g.venta)), sinPrecio: sum(grupos.map((g) => g.sinPrecio)) };
};
const traducirRevive = (m = "") =>
  /invalid login credentials/i.test(m) ? "Correo o contraseña de Revive Lab incorrectos."
  : /invalid totp|invalid code|expired/i.test(m) ? "Código incorrecto o vencido. Escribe el que aparece ahora."
  : /email not confirmed/i.test(m) ? "Esa cuenta de Revive Lab no tiene el correo confirmado."
  : /failed to fetch|network/i.test(m) ? "Sin conexión. Revisa internet."
  : m;

// ───────────────────────── Negocio: reparto de cada venta en fondos ─────────────────────────
const FONDOS_SUGERIDOS = [
  { nombre: "Reinversión (stock)", porcentaje: 50, personal: false },
  { nombre: "Gastos del negocio", porcentaje: 10, personal: false },
  { nombre: "Deudas", porcentaje: 10, personal: false },
  { nombre: "Ahorro del negocio", porcentaje: 20, personal: false },
  { nombre: "Para mí", porcentaje: 10, personal: true },
];
// Para quien no tiene negocio conectado: la plata libre es "Para gastar"
const FONDOS_PERSONALES = [
  { nombre: "Para gastar", porcentaje: 60, personal: true },
  { nombre: "Ahorro", porcentaje: 20, personal: false },
  { nombre: "Emergencia", porcentaje: 10, personal: false },
  { nombre: "Deudas", porcentaje: 10, personal: false },
];
// Reparte "base" según el % de cada fondo. Si suman 100, el último absorbe el redondeo para que cuadre al peso.
const repartir = (base, fondos) => {
  const totalPct = sum(fondos.map((f) => f.porcentaje));
  let resto = base;
  return fondos.map((f, i) => {
    const m = i === fondos.length - 1 && totalPct === 100 ? resto : Math.round((base * f.porcentaje) / 100);
    resto -= m;
    return m;
  });
};
// Cálculo de los fondos del negocio.
// - Cada venta tiene un reparto sugerido; tú decides si lo agregas a los fondos ("aplicada") o no ("omitida").
// - Cuadre: declaras cuánta plata tienes de verdad. Ese total se reparte por % en los fondos y,
//   desde ese momento, todo lo que registres (ventas, ingresos, gastos, préstamos) lo va moviendo.
//   Los fondos del negocio cambian con las ventas que agregues y lo que uses; lo que sobra es tu plata libre.
// Reparte un monto entre varios fondos según su % (si todos tienen 0%, en partes iguales)
const repartirEntre = (monto, lista) => {
  const pesos = lista.map((x) => x.porcentaje || 0);
  const total = sum(pesos);
  let resto = monto;
  return lista.map((x, i) => {
    const m = i === lista.length - 1 ? resto : Math.round((monto * (total ? pesos[i] : 1)) / (total || lista.length));
    resto -= m;
    return m;
  });
};

function calcularNegocio({ ventas, fondos, movimientos, decisiones, cuadre, flujos, base, mes }) {
  const fs = [...fondos].sort((a, b) => a.orden - b.orden || a.id - b.id);
  const negocio = fs.filter((f) => !f.personal);
  const personales = fs.filter((f) => f.personal);
  let iCosto = fs.findIndex((f) => f.recibe_costo);
  if (iCosto < 0) iCosto = fs.findIndex((f) => !f.personal);
  if (iCosto < 0) iCosto = 0;

  // Reparto sugerido de una venta según el modo elegido
  const repartoCache = {};
  const repartoDe = (v) => {
    if (repartoCache[v.id]) return repartoCache[v.id];
    let r;
    if (!fs.length) r = [];
    else if (base === "costo_ganancia") {
      const costoParte = v.dinero > 0 ? Math.min(v.costo, v.dinero) : v.dinero;
      r = repartir(v.dinero - costoParte, fs);
      r[iCosto] += costoParte;
    } else r = repartir(base === "ganancia" ? v.ganancia : v.dinero, fs);
    return (repartoCache[v.id] = fs.map((f, i) => ({ fondo: f, monto: r[i] })));
  };

  // "Después del cuadre" se mide con la hora del servidor
  const tCuadre = cuadre ? Date.parse(cuadre.created_at) : null;
  const despues = (ts) => tCuadre == null || (ts != null && Date.parse(ts) > tCuadre);
  const estadoDe = (v) => {
    const dec = decisiones[v.id];
    if (!dec) return { estado: "pendiente", bloqueada: false };
    // Lo decidido antes del último cuadre ya está dentro de la plata que declaraste: no se puede cambiar
    const bloqueada = dec.estado === "cuadre" || (tCuadre != null && Date.parse(dec.updated_at) <= tCuadre);
    return { estado: dec.estado, bloqueada, cuadreId: dec.cuadre_id };
  };
  const cuentaEnFondos = (v) => {
    const e = estadoDe(v);
    return e.estado === "aplicada" && !e.bloqueada;
  };

  const saldo = {}, asignadoMes = {}, usadoMes = {};
  fs.forEach((f) => { saldo[f.id] = 0; asignadoMes[f.id] = 0; usadoMes[f.id] = 0; });
  if (tCuadre != null && fs.length) repartir(cuadre.monto, fs).forEach((m, i) => { saldo[fs[i].id] += m; });
  for (const v of ventas) {
    const e = estadoDe(v);
    if (e.estado !== "aplicada") continue;
    const enMes = v.fecha.slice(0, 7) === mes;
    repartoDe(v).forEach(({ fondo, monto }) => {
      if (!e.bloqueada) saldo[fondo.id] += monto;
      if (enMes) asignadoMes[fondo.id] += monto;
    });
  }
  // Usos (gastos del negocio) y sueldo: los dos bajan el fondo; el sueldo pasa a tu plata libre
  const sueldoPorMes = {};
  let sueldoSinCuadre = 0;
  for (const x of movimientos) {
    if (!(x.fondo_id in saldo)) continue;
    if (despues(x.created_at)) saldo[x.fondo_id] -= x.monto;
    if (x.tipo === "sueldo") {
      const k = x.fecha.slice(0, 7);
      sueldoPorMes[k] = (sueldoPorMes[k] || 0) + x.monto;
      if (tCuadre == null) sueldoSinCuadre += x.monto;
    } else if (x.fecha.slice(0, 7) === mes) usadoMes[x.fondo_id] += x.monto;
  }
  // Sin cuadre, el sueldo que sacas se suma a tus fondos personales
  if (tCuadre == null && sueldoSinCuadre && personales.length) {
    repartirEntre(sueldoSinCuadre, personales).forEach((m, i) => { saldo[personales[i].id] += m; });
  }

  // Plata real estimada desde el último cuadre
  let plataHoy = null, movimientoDesdeCuadre = null;
  if (tCuadre != null) {
    const ventaNueva = (v) => { const e = estadoDe(v); return e.estado === "pendiente" || !e.bloqueada; };
    const f = flujos;
    const prest = Object.fromEntries(f.prestamos.map((p) => [p.id, p]));
    const entradas =
      sum(ventas.filter(ventaNueva).map((v) => v.dinero)) +
      sum(f.ingresos.filter((i) => despues(i.created_at)).map((i) => i.monto)) +
      sum(f.prestamos.filter((p) => p.tipo === "debo" && despues(p.created_at)).map((p) => p.monto)) +
      sum(f.abonos.filter((a) => prest[a.prestamo_id]?.tipo !== "debo" && despues(a.created_at)).map((a) => a.monto));
    const salidas =
      sum(f.gastos.filter((g) => despues(g.created_at)).map((g) => g.monto)) +
      sum(f.pagos.filter((p) => despues(p.pagado_en)).map((p) => p.monto)) +
      sum(movimientos.filter((x) => x.tipo !== "sueldo" && despues(x.created_at)).map((x) => x.monto)) +
      sum(f.prestamos.filter((p) => p.tipo !== "debo" && despues(p.created_at)).map((p) => p.monto)) +
      sum(f.abonos.filter((a) => prest[a.prestamo_id]?.tipo === "debo" && despues(a.created_at)).map((a) => a.monto));
    plataHoy = cuadre.monto + entradas - salidas;
    movimientoDesdeCuadre = { entradas, salidas };
    // Lo que no está apartado para el negocio es tu plata libre: se reparte entre los fondos personales
    if (personales.length) {
      const libre = plataHoy - sum(negocio.map((x) => saldo[x.id]));
      repartirEntre(libre, personales).forEach((m, i) => { saldo[personales[i].id] = m; });
    }
  }

  const filas = fs.map((f) => ({ ...f, saldo: saldo[f.id], asignadoMes: asignadoMes[f.id], usadoMes: usadoMes[f.id] }));
  const pendientes = ventas.filter((v) => estadoDe(v).estado === "pendiente").sort((a, b) => b.fecha.localeCompare(a.fecha));
  return {
    fondos: filas,
    usables: filas.filter((f) => !f.personal),
    repartoDe, estadoDe, cuentaEnFondos, pendientes,
    cuadre, plataHoy, movimientoDesdeCuadre,
    sinAsignar: tCuadre != null && !personales.length ? plataHoy - sum(negocio.map((x) => saldo[x.id])) : null,
    personalDe: (key) => sum(ventas.filter((v) => v.fecha.slice(0, 7) === key && estadoDe(v).estado === "aplicada")
      .flatMap((v) => repartoDe(v).filter((x) => x.fondo.personal).map((x) => x.monto))),
    pctTotal: sum(fs.map((f) => f.porcentaje)),
    pctPersonal: sum(personales.map((f) => f.porcentaje)),
    sueldoDe: (key) => sueldoPorMes[key] || 0,
    saldoDe: (id) => filas.find((f) => f.id === id)?.saldo ?? 0,
    nombreDe: (id) => filas.find((f) => f.id === id)?.nombre || "—",
    fondoCosto: base === "costo_ganancia" && fs.length ? fs[iCosto] : null,
  };
}

// ───────────────────────── PWA (instalar como app) ─────────────────────────
// sw.js y manifest.webmanifest van en la carpeta public/ del proyecto.
let promptInstalar = null;
if (typeof window !== "undefined") {
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
  // Chrome/Android avisa que la app se puede instalar; guardamos el aviso para el botón "Instalar app"
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    promptInstalar = e;
    window.dispatchEvent(new Event("pwa-instalable"));
  });
}

// ───────────────────────── Utilidades ─────────────────────────
const fmt = (n) =>
  new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(n || 0);
const fmtShort = (n) => {
  if (Math.abs(n) >= 1000000) return "$" + (n / 1000000).toFixed(1) + "M";
  if (Math.abs(n) >= 1000) return "$" + Math.round(n / 1000) + "k";
  return "$" + n;
};
const MESES_ABBR = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

// Fechas en hora LOCAL (con UTC, después de las 21:00 en Chile marcaba el día siguiente)
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const todayISO = () => isoLocal(new Date());
const mesKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const esMes = (k) => /^\d{4}-\d{2}$/.test(k || "");
const addMes = (key, delta) => {
  const [y, m] = key.split("-").map(Number);
  return mesKey(new Date(y, m - 1 + delta, 1));
};
const mesesEntre = (a, b) => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
const diasDelMes = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};
const mesLabel = (key) => {
  if (!esMes(key)) return "—";
  const [y, m] = key.split("-").map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString("es-CL", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const fechaCL = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "—");
const sum = (arr) => arr.reduce((s, n) => s + (Number(n) || 0), 0);
// Para buscar sin importar tildes ni mayúsculas
const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const traducirError = (m = "") =>
  /schema cache|does not exist/i.test(m) ? "Falta correr migracion_v3.sql en Supabase."
  : /duplicate key/i.test(m) ? "Ya existe uno con ese nombre."
  : /check constraint/i.test(m) ? "Algún valor no es válido."
  : /failed to fetch|networkerror/i.test(m) ? "Sin conexión. Revisa internet."
  : m;

// ───────────────────────── Gastos fijos: cuándo toca pagar ─────────────────────────
const FRECUENCIAS = ["Semanal", "Quincenal", "Mensual", "Bimestral", "Trimestral", "Semestral", "Anual", "Única vez"];
// Cuánto pesa cada frecuencia en un mes (Semanal = 52 semanas / 12 meses)
const FACTOR = { Semanal: 52 / 12, Quincenal: 2, Mensual: 1, Bimestral: 1 / 2, Trimestral: 1 / 3, Semestral: 1 / 6, Anual: 1 / 12, "Única vez": 1 };
// Cada cuántos meses se paga (Semanal y Quincenal se pagan todos los meses)
const PERIODO = { Mensual: 1, Bimestral: 2, Trimestral: 3, Semestral: 6, Anual: 12 };
const mensual = (g) => Math.round((Number(g.monto) || 0) * (FACTOR[g.frecuencia] ?? 1));

// ¿Toca pagar el gasto g en el mes "key"?
const tocaEnMes = (g, key) => {
  const dif = mesesEntre(g.mes_inicio || key, key);
  if (dif < 0) return false;
  if (g.frecuencia === "Única vez") return dif === 0;
  const p = PERIODO[g.frecuencia];
  return p ? dif % p === 0 : true;
};
// Cuánto se paga ese mes: Semanal/Quincenal se suman; el resto es el monto completo, solo cuando toca
const montoMes = (g, key) => {
  if (!tocaEnMes(g, key)) return 0;
  return PERIODO[g.frecuencia] || g.frecuencia === "Única vez" ? Number(g.monto) || 0 : mensual(g);
};
// Primer mes (desde "key" en adelante) en que toca pagar
const proximoMes = (g, key) => {
  const ini = g.mes_inicio || key;
  const dif = mesesEntre(ini, key);
  if (dif <= 0) return ini;
  if (g.frecuencia === "Única vez") return null;
  const p = PERIODO[g.frecuencia] || 1;
  return addMes(ini, Math.ceil(dif / p) * p);
};
// pagado | atrasado | pendiente | no-toca
const estadoGasto = (g, key, pagosMes) => {
  if (pagosMes.has(g.id)) return "pagado";
  if (!tocaEnMes(g, key)) return "no-toca";
  const hoy = mesKey(new Date());
  if (key < hoy) return "atrasado";
  if (key === hoy && g.dia_pago && new Date().getDate() > Math.min(g.dia_pago, diasDelMes(key))) return "atrasado";
  return "pendiente";
};
const ESTADO_TXT = { pagado: "Pagado", atrasado: "Atrasado", pendiente: "Pendiente", "no-toca": "No toca" };
const ordenGastos = (mes, pagosMes) => (a, b) => {
  const r = { atrasado: 0, pendiente: 1, pagado: 2, "no-toca": 3 };
  return r[estadoGasto(a, mes, pagosMes)] - r[estadoGasto(b, mes, pagosMes)] || (a.dia_pago || 99) - (b.dia_pago || 99);
};
const ayudaFrecuencia = (v) => {
  const desde = esMes(v.mes_inicio) ? mesLabel(v.mes_inicio).toLowerCase() : "el mes que elijas";
  if (v.frecuencia === "Única vez") return `Se cuenta solo en ${desde}.`;
  if (PERIODO[v.frecuencia] > 1) return `Se cuenta completo cada ${PERIODO[v.frecuencia]} meses, partiendo en ${desde}.`;
  return `Se cuenta todos los meses desde ${desde}: ${fmt(mensual(v))} al mes.`;
};

// Mismo día del mes, pero en otro mes (para repetir ingresos recurrentes)
const mismaFecha = (fecha, key) => key + "-" + String(Math.min(Number(fecha.slice(8, 10)) || 1, diasDelMes(key))).padStart(2, "0");

const SUGERIDAS = ["Comida", "Transporte", "Salidas", "Compras", "Salud", "Otros"];

// ───────────────────────── Formularios (crear / editar) ─────────────────────────
// Tipos de campo: text, number, date, month, select, check, cat (categoría)
const FORMS = {
  variable: {
    tabla: "gastos",
    campos: [
      { k: "monto", l: "Monto", t: "number", req: true },
      { k: "categoria_id", l: "Categoría", t: "ref", src: "categorias", vacio: "Sin categoría", ayuda: "Crea categorías en la pestaña Gastos → Categorías." },
      { k: "descripcion", l: "Detalle", t: "text", ph: "Ej. almuerzo, bencina, Uber" },
      { k: "fecha", l: "Fecha", t: "date", def: todayISO },
    ],
  },
  gasto: {
    tabla: "gastos_fijos",
    campos: [
      { k: "nombre", l: "Nombre", t: "text", req: true, ph: "Ej. Arriendo" },
      { k: "monto", l: "Monto por pago", t: "number", req: true },
      { k: "frecuencia", l: "Frecuencia", t: "select", op: FRECUENCIAS, def: "Mensual" },
      { k: "mes_inicio", l: "Mes del primer pago", t: "month", def: (x) => x?.mes || mesKey(new Date()) },
      { k: "dia_pago", l: "Día de vencimiento (opcional)", t: "number", opc: true, min: 1, max: 31, ph: "Ej. 5" },
    ],
  },
  ingreso: {
    tabla: "ingresos",
    campos: [
      { k: "monto", l: "Monto", t: "number", req: true },
      { k: "descripcion", l: "Origen", t: "text", ph: "Ej. pega, negocio, mesada" },
      { k: "fecha", l: "Fecha", t: "date", def: todayISO },
      { k: "recurrente", l: "Se repite todos los meses", t: "check", def: false },
    ],
  },
  prestamo: {
    tabla: "prestamos",
    campos: [
      { k: "tipo", l: "Tipo", t: "select", def: "preste", op: [{ v: "preste", l: "Yo presté (me deben)" }, { v: "debo", l: "Me prestaron (yo debo)" }] },
      { k: "a_quien", l: "Persona", t: "text", req: true, ph: "Ej. Benja" },
      { k: "monto", l: "Monto", t: "number", req: true },
      { k: "fecha", l: "Fecha", t: "date", def: todayISO },
    ],
  },
  negocioMov: {
    tabla: "negocio_movimientos",
    campos: [
      { k: "fondo_id", l: "Sale del fondo", t: "ref", src: "fondosUsables", req: true, def: (x) => x?.fondosUsables?.[0]?.id, ayuda: "Primero arma el reparto en la pestaña Negocio." },
      { k: "monto", l: "Monto", t: "number", req: true },
      { k: "descripcion", l: "En qué", t: "text", ph: "Ej. compra de RAM, pago de deuda, pasta térmica" },
      { k: "fecha", l: "Fecha", t: "date", def: todayISO },
    ],
  },
  negocioMeta: {
    tabla: "negocio_metas",
    campos: [
      { k: "nombre", l: "Nombre", t: "text", req: true, ph: "Ej. Estación de soldadura" },
      { k: "monto_objetivo", l: "Monto objetivo", t: "number", req: true },
      { k: "fondo_id", l: "Se llena con el fondo", t: "ref", src: "fondosUsables", vacio: "Ninguno" },
    ],
  },
  meta: {
    tabla: "metas",
    campos: [
      { k: "nombre", l: "Nombre", t: "text", req: true, ph: "Ej. Vacaciones" },
      { k: "monto_objetivo", l: "Monto objetivo", t: "number", req: true },
      { k: "fecha_objetivo", l: "¿Para cuándo? (opcional)", t: "date", opc: true },
      { k: "monto_actual", l: "Ahorrado (ajuste manual)", t: "number", soloEditar: true, def: 0 },
    ],
  },
  negocioSueldo: {
    tabla: "negocio_movimientos",
    campos: [
      { k: "tipo", t: "fijo", valor: "sueldo" },
      { k: "descripcion", t: "fijo", valor: "Sueldo" },
      { k: "monto", l: "Monto", t: "number", req: true, def: (x) => x?.sueldoPendiente || x?.sueldo || "" },
      { k: "fondo_id", l: "Sale del fondo", t: "ref", src: "fondosUsables", req: true, def: (x) => x?.fondoSueldo, ayuda: "Primero arma el reparto en la pestaña Negocio." },
      { k: "fecha", l: "Fecha", t: "date", def: todayISO },
    ],
  },
};
const ETIQUETA = { negocioSueldo: "Sueldo", negocioMov: "Movimiento del negocio", negocioMeta: "Meta del negocio", venta: "Venta Revive Lab", variable: "Gasto", gasto: "Gasto fijo", ingreso: "Ingreso", prestamo: "Préstamo", meta: "Meta de ahorro" };
const TITULO_MODAL = { negocioSueldo: "Sacar tu sueldo", negocioMov: "Usar plata de un fondo", negocioMeta: "Nueva meta del negocio", variable: "Nuevo gasto", gasto: "Nuevo gasto fijo", ingreso: "Nuevo ingreso", prestamo: "Nuevo préstamo", meta: "Nueva meta" };
const TITULO = {
  negocioMov: (x) => x.descripcion || "Uso de fondo",
  negocioMeta: (x) => x.nombre,
  venta: (x) => x.detalle,
  variable: (x, ctx) => x.descripcion || ctx.nomCat(x.categoria_id),
  gasto: (x) => x.nombre,
  ingreso: (x) => x.descripcion || "Ingreso",
  prestamo: (x) => x.a_quien,
  meta: (x) => x.nombre,
};
// Cuánto apartar al mes para llegar a la meta en su fecha (null si no tiene fecha)
const cuotaMeta = (m) => {
  if (!m.fecha_objetivo) return null;
  const falta = Math.max(0, m.monto_objetivo - m.monto_actual);
  const meses = Math.max(1, mesesEntre(mesKey(new Date()), m.fecha_objetivo.slice(0, 7)) + 1);
  return Math.ceil(falta / meses);
};
const DETALLE = {
  negocioMov: (m, ctx) => [
    ["Tipo", m.tipo === "sueldo" ? "Tu sueldo (pasa a tu plata libre)" : "Gasto del negocio"],
    ["Monto", (m.tipo === "sueldo" ? "" : "−") + fmt(m.monto)],
    ["Fondo", ctx.neg.nombreDe(m.fondo_id)],
    ["Fecha", fechaCL(m.fecha)],
    ["Detalle", m.descripcion || "—"],
  ],
  negocioMeta: (m, ctx) => {
    const juntado = m.fondo_id ? Math.max(0, Math.min(m.monto_objetivo, ctx.neg.saldoDe(m.fondo_id))) : 0;
    return [
      ["Objetivo", fmt(m.monto_objetivo)],
      ["Fondo", m.fondo_id ? ctx.neg.nombreDe(m.fondo_id) : "Ninguno"],
      ["Juntado", fmt(juntado)],
      ["Falta", fmt(m.monto_objetivo - juntado)],
      ["Avance", Math.round((juntado / m.monto_objetivo) * 100) + "%"],
    ];
  },
  venta: (v) => [
    ["Fecha", fechaCL(v.fecha)],
    ["Total venta", fmt(v.total)],
    ["Invertido (costo)", fmt(v.costo)],
    ["Ganancia", fmt(v.ganancia) + " (" + margenDe(v.ganancia, v.total) + "%)"],
    [v.dinero < 0 ? "Dinero que pagaste" : "Dinero recibido", fmt(Math.abs(v.dinero))],
    ["Medio de pago", v.medioPago || "—"],
    ["Cliente", v.cliente || "—"],
    ["Tipo", v.intercambio ? "Con parte de pago" : "Venta"],
  ],
  variable: (g, ctx) => [
    ["Monto", "−" + fmt(g.monto)],
    ["Fecha", fechaCL(g.fecha)],
    ["Categoría", ctx.nomCat(g.categoria_id)],
    ["Detalle", g.descripcion || "—"],
  ],
  gasto: (g, ctx) => {
    const prox = proximoMes(g, ctx.mes);
    return [
      ["Monto por pago", fmt(g.monto)],
      ["Frecuencia", g.frecuencia],
      ["Vence", g.dia_pago ? "El día " + g.dia_pago : "—"],
      ["Primer pago", mesLabel(g.mes_inicio)],
      ["Estado " + ctx.mesCorto, ESTADO_TXT[estadoGasto(g, ctx.mes, ctx.pagosMes)]],
      ["Próximo pago", tocaEnMes(g, ctx.mes) ? "Este mes" : prox ? mesLabel(prox) : "Ya pasó"],
      ["Equiv. mensual", g.frecuencia === "Única vez" ? "—" : fmt(mensual(g))],
      ["Creado", fechaCL(g.created_at)],
    ];
  },
  ingreso: (i) => [
    ["Monto", "+" + fmt(i.monto)],
    ["Fecha", fechaCL(i.fecha)],
    ["Origen", i.descripcion || "—"],
    ["Recurrente", i.recurrente ? "Sí, cada mes" : "No"],
  ],
  prestamo: (p, ctx) => {
    const debo = p.tipo === "debo";
    return [
      ["Tipo", debo ? "Me prestaron" : "Yo presté"],
      [debo ? "Me prestó" : "Le presté a", p.a_quien],
      ["Monto", fmt(p.monto)],
      ["Abonado", fmt(ctx.abonado[p.id] || 0)],
      ["Saldo", fmt(ctx.saldo(p))],
      ["Fecha", fechaCL(p.fecha)],
      ["Estado", p.devuelto ? (debo ? "Pagado" : "Devuelto") : "Pendiente"],
      ["Cerrado el", p.fecha_devolucion ? fechaCL(p.fecha_devolucion) : "—"],
    ];
  },
  meta: (m) => [
    ...(m.principal ? [["Meta", "Principal" + (m.emergencia ? " · emergencia" : "")]] : m.emergencia ? [["Meta", "Fondo de emergencia"]] : []),
    ...(m.fecha_objetivo ? [["Para", fechaCL(m.fecha_objetivo)], ["Apartar al mes", fmt(cuotaMeta(m) || 0)]] : []),
    ["Objetivo", fmt(m.monto_objetivo)],
    ["Ahorrado", fmt(m.monto_actual)],
    ["Falta", fmt(Math.max(0, m.monto_objetivo - m.monto_actual))],
    ["Avance", Math.min(100, Math.round((m.monto_actual / m.monto_objetivo) * 100)) + "%"],
  ],
};

// ───────────────────────── Exportar a Excel (CSV) ─────────────────────────
function exportarCSV(d, ventas = [], neg = null) {
  const cat = Object.fromEntries(d.categorias.map((k) => [k.id, k.nombre]));
  const fijo = Object.fromEntries(d.gastos.map((g) => [g.id, g.nombre]));
  const meta = Object.fromEntries(d.metas.map((m) => [m.id, m.nombre]));
  const prest = Object.fromEntries(d.prestamos.map((p) => [p.id, p]));
  const filas = [
    ...d.ingresos.map((i) => [i.fecha, "Ingreso", i.descripcion || "Ingreso", i.recurrente ? "Recurrente" : "", i.monto]),
    ...d.variables.map((g) => [g.fecha, "Gasto", g.descripcion, cat[g.categoria_id] || "Sin categoría", -g.monto]),
    ...d.pagos.map((p) => [isoLocal(new Date(p.pagado_en)), "Gasto fijo", fijo[p.gasto_id] || "Gasto fijo", "Mes " + p.mes, -p.monto]),
    ...d.aportes.map((a) => [a.fecha, a.monto > 0 ? "Aporte a meta" : "Retiro de meta", meta[a.meta_id] || "Meta", "", -a.monto]),
    ...d.prestamos.map((p) => [p.fecha, p.tipo === "debo" ? "Me prestaron" : "Presté", p.a_quien, p.devuelto ? "Cerrado" : "Pendiente", p.tipo === "debo" ? p.monto : -p.monto]),
    ...d.abonos.map((a) => {
      const p = prest[a.prestamo_id];
      const debo = p?.tipo === "debo";
      return [a.fecha, debo ? "Abono que pagué" : "Abono que me pagaron", p?.a_quien || "", "", debo ? -a.monto : a.monto];
    }),
    ...ventas.map((v) => [v.fecha, "Venta Revive Lab", v.detalle, `Total ${v.total} · invertido ${v.costo} · ganancia ${v.ganancia}`, v.dinero]),
    ...d.negMov.map((m) => m.tipo === "sueldo"
      ? [m.fecha, "Negocio: tu sueldo", "Sueldo", neg ? neg.nombreDe(m.fondo_id) : "", 0]
      : [m.fecha, "Negocio: uso de fondo", m.descripcion, neg ? neg.nombreDe(m.fondo_id) : "", -m.monto]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  const esc = (v) => {
    const s = String(v ?? "");
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // Separador ";" y BOM para que Excel en español lo abra bien con tildes
  const csv = "﻿" + [["Fecha", "Tipo", "Detalle", "Categoría / nota", "Monto"], ...filas.map((f) => [fechaCL(f[0]), ...f.slice(1)])]
    .map((f) => f.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `finanzas-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ───────────────────────── Tema ─────────────────────────
function tema(dark) {
  return dark
    ? {
        bg: "#11676A", side: "#0C4F52", card: "#0A3537", card2: "#114446", ink: "#EAF4F3", muted: "#9FC2C0",
        line: "#1A4F51", input: "#082C2E", fill: "#8ED6CF", accent: "#8ED6CF", accent2: "#A9E2DC", onAccent: "#062B2C",
        accentSoft: "rgba(142,214,207,.16)", shadow: "0 8px 22px rgba(2,32,34,.38), 0 1px 0 rgba(255,255,255,.04) inset",
        green: "#A6D98A", greenSoft: "rgba(166,217,138,.14)", red: "#F29A88", redSoft: "rgba(242,154,136,.15)",
        amber: "#EBC172", amberSoft: "rgba(235,193,114,.15)",
      }
    : {
        bg: "#F2F4F3", side: "#FBFCFB", card: "#FFFFFF", card2: "#EEF2F1", ink: "#1E2B2F", muted: "#66767A",
        line: "#DDE4E2", input: "#F8FAF9", fill: "#2E5E8C", accent: "#2E5E8C", accent2: "#3A6D9E", onAccent: "#FFFFFF",
        accentSoft: "#E5EDF5", shadow: "0 1px 2px rgba(20,40,40,.05)",
        green: "#2E8655", greenSoft: "#E3F1E8", red: "#BF4637", redSoft: "#F8E7E3",
        amber: "#A8731A", amberSoft: "#F6EDDA",
      };
}

const css = (c) => `
@import url('https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap');
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;color-scheme:${c.bg === "#F2F4F3" ? "light" : "dark"}}
body{margin:0;background:${c.bg};overscroll-behavior-y:none;font-variant-numeric:tabular-nums}
:focus-visible{outline:2px solid ${c.accent};outline-offset:2px}
button,a,input,select,textarea,label{touch-action:manipulation}
button{-webkit-tap-highlight-color:transparent}
input,select,textarea{font-family:inherit;border:1px solid ${c.line};background:${c.input};border-radius:10px;padding:10px 12px;font-size:16px;color:${c.ink};width:100%;min-width:0}
input:focus,select:focus,textarea:focus{outline:none;border-color:${c.accent};box-shadow:0 0 0 3px ${c.accentSoft}}
input[type=checkbox]{width:18px;height:18px;padding:0;margin:0;accent-color:${c.accent};flex-shrink:0}
button{font-family:inherit}
.card{background:${c.card};border:1px solid ${c.line};border-radius:14px;padding:20px;box-shadow:${c.shadow}}
.lbl{display:flex;flex-direction:column;gap:6px;font-size:12px;color:${c.muted};font-weight:500}
.chk{display:flex;align-items:center;gap:10px;font-size:14px;color:${c.ink};cursor:pointer;padding:4px 0}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:${c.fill};color:${c.onAccent};border:1px solid ${c.fill};padding:9px 15px;border-radius:10px;font-size:14px;cursor:pointer;font-weight:600;white-space:nowrap}
.btn:hover{filter:brightness(1.06)}
.btn:disabled{opacity:.6;cursor:default}
.btn.ghost{background:transparent;color:${c.ink};border:1px solid ${c.line}}
.btn.ghost:hover{background:${c.card2};filter:none}
.btn.danger{background:transparent;color:${c.red};border-color:${c.line}}
.icon-btn{background:none;border:none;cursor:pointer;color:${c.muted};padding:7px;border-radius:8px;display:inline-flex;align-items:center}
.icon-btn:hover{background:${c.card2};color:${c.ink}}
.icon-btn:disabled{opacity:.4;cursor:default}
.titulo{font-size:15px;font-weight:600;color:${c.ink}}
.sub{font-size:13px;color:${c.muted}}
.nav{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:9px;cursor:pointer;font-size:14px;color:${c.muted};font-weight:500;border:none;background:none;width:100%;text-align:left}
.nav.on{color:${c.accent};background:${c.accentSoft};font-weight:600}
.nav:hover:not(.on){color:${c.ink}}
.badge{margin-left:auto;font-size:12px;font-weight:600;padding:0 7px;border-radius:6px;line-height:20px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 20px;border-top:1px solid ${c.line};cursor:pointer;transition:background .15s}
.row:hover{background:${c.card2}}
.row.sel{background:${c.accentSoft}}
.stat{background:none;border:none;text-align:left;font-family:inherit;padding:0;color:inherit;display:flex;flex-direction:column;gap:4px;min-width:0}
button.stat{cursor:pointer}
button.stat:hover .stat-v{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.stat-v{font-size:20px;font-weight:600;letter-spacing:-.01em}
.stat-l{font-size:13px;color:${c.muted}}
.cifras{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:1px;background:${c.line};padding:0;overflow:hidden}
.cifras>*{background:${c.card};padding:16px 18px}
.cifras.n2{--n:2}.cifras.n3{--n:3}.cifras.n4{--n:4}
.pill{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600}
.seg{display:inline-flex;background:${c.card2};border-radius:10px;padding:3px;gap:2px}
.seg button{border:none;background:none;color:${c.muted};font-size:13px;font-weight:500;padding:6px 11px;border-radius:8px;cursor:pointer;white-space:nowrap}
.seg button.on{background:${c.card};color:${c.ink};font-weight:600}
.filtros{display:flex;gap:8px;flex-wrap:wrap;padding:0 20px 14px}
.buscar{position:relative;flex:1 1 180px;min-width:0}
.buscar svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:${c.muted};pointer-events:none}
.buscar input{padding-left:34px}
.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.shell{display:grid;grid-template-columns:232px minmax(0,1fr) 340px;min-height:100vh}
.sidebar{display:flex}
.topbar{display:none}
.solo-angosto{display:none}
@media (max-width:1199px){.shell{grid-template-columns:232px minmax(0,1fr)}.rightpanel{display:none}.solo-angosto{display:inline-flex}}
@media (max-width:899px){.shell{grid-template-columns:minmax(0,1fr)}.sidebar{display:none}.topbar{display:flex}.main{padding:16px 16px calc(96px + env(safe-area-inset-bottom)) !important}.two-col{grid-template-columns:1fr !important}}
@media (max-width:560px){.cifras.n4{--n:2}}
@media (max-width:420px){.cifras>*{padding:14px 12px}.stat-v{font-size:17px}}
@media (min-width:1200px){.drawer{display:none !important}}
@media (prefers-reduced-motion:reduce){*{transition:none !important}}
::-webkit-scrollbar{width:8px}::-webkit-scrollbar-thumb{background:${c.line};border-radius:4px}
`;

// ───────────────────────── App raíz (sesión) ─────────────────────────
export default function App() {
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <PantallaCarga />;
  if (!session) return <Auth />;
  return <Finanzas key={session.user.id} user={session.user} />;
}

function PantallaCarga({ texto = "Cargando…" }) {
  const c = tema(true);
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: c.bg, color: c.muted, fontFamily: "'Figtree', system-ui, sans-serif" }}>
      <style>{css(c)}</style>
      <Loader2 size={18} className="spin" /> {texto}
    </div>
  );
}

// ───────────────────────── Login / Registro ─────────────────────────
function Auth() {
  const c = tema(true);
  const [modo, setModo] = useState("entrar");
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState(null);
  const [cargando, setCargando] = useState(false);

  const traducir = (m) =>
    m.includes("Invalid login credentials") ? "Correo o contraseña incorrectos."
    : m.includes("Email not confirmed") ? "Falta confirmar el correo. Revisa tu bandeja de entrada."
    : m.includes("already registered") ? "Ese correo ya tiene cuenta. Inicia sesión."
    : m.includes("at least 6") ? "La contraseña debe tener al menos 6 caracteres."
    : m;

  const enviar = async (e) => {
    e.preventDefault();
    setCargando(true);
    setMsg(null);
    if (modo === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
      if (error) setMsg({ err: true, t: traducir(error.message) });
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password: pass, options: { data: { nombre: nombre.trim() } } });
      if (error) setMsg({ err: true, t: traducir(error.message) });
      else if (!data.session) setMsg({ err: false, t: "Listo. Te llegó un correo para confirmar la cuenta; después inicia sesión." });
    }
    setCargando(false);
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: c.bg, color: c.ink, fontFamily: "'Figtree', system-ui, sans-serif" }}>
      <style>{css(c)}</style>
      <form onSubmit={enviar} className="card" style={{ width: "100%", maxWidth: 380, padding: 28, display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <Logo c={c} />
        </div>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{modo === "entrar" ? "Inicia sesión" : "Crea tu cuenta"}</div>
        <div style={{ fontSize: 13, color: c.muted, marginTop: -8 }}>Cada cuenta tiene sus propias finanzas.</div>
        {modo === "registro" && (
          <label className="lbl">Nombre<input required value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Cómo quieres que te salude" /></label>
        )}
        <label className="lbl">Correo<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="lbl">Contraseña<input type="password" required minLength={6} autoComplete={modo === "entrar" ? "current-password" : "new-password"} value={pass} onChange={(e) => setPass(e.target.value)} /></label>
        {msg && <div style={{ fontSize: 13, padding: "10px 12px", borderRadius: 10, background: msg.err ? c.redSoft : c.greenSoft, color: msg.err ? c.red : c.green }}>{msg.t}</div>}
        <button className="btn" disabled={cargando} style={{ padding: "12px 16px", marginTop: 4 }}>
          {cargando ? <Loader2 size={15} className="spin" /> : modo === "entrar" ? "Entrar" : "Registrarme"}
        </button>
        <button type="button" className="icon-btn" style={{ justifyContent: "center", fontSize: 13 }} onClick={() => { setModo(modo === "entrar" ? "registro" : "entrar"); setMsg(null); }}>
          {modo === "entrar" ? "¿No tienes cuenta? Regístrate" : "¿Ya tienes cuenta? Inicia sesión"}
        </button>
      </form>
    </div>
  );
}

function Logo({ c }) {
  return (
    <>
      <div style={{ width: 32, height: 32, borderRadius: 8, background: c.fill, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Wallet size={17} color={c.onAccent} />
      </div>
      <div style={{ fontWeight: 700, fontSize: 17, color: c.ink }}>Finanzas</div>
    </>
  );
}

// ───────────────────────── App principal ─────────────────────────
const NAV = [
  { key: "resumen", label: "Panel", corto: "Panel", icon: LayoutDashboard },
  { key: "gastos", label: "Gastos", corto: "Gastos", icon: ShoppingBag },
  { key: "fijos", label: "Gastos fijos", corto: "Fijos", icon: Receipt },
  { key: "ingresos", label: "Ingresos", corto: "Ingresos", icon: TrendingUp },
  { key: "prestamos", label: "Préstamos", corto: "Préstamos", icon: ArrowLeftRight },
  { key: "fondos", label: "Fondos", corto: "Fondos", icon: PiggyBank },
  { key: "metas", label: "Metas", corto: "Metas", icon: Target },
];
const NAV_NEGOCIO = { key: "negocio", label: "Revive Lab", corto: "Negocio", icon: Briefcase };
const TABLAS_RT = ["profiles", "gastos_fijos", "pagos", "ingresos", "prestamos", "metas", "gastos", "categorias", "aportes", "abonos", "negocio_fondos", "negocio_movimientos", "negocio_metas", "negocio_cuadres", "negocio_ventas"];
const VACIO = { gastos: [], pagos: [], ingresos: [], prestamos: [], metas: [], variables: [], categorias: [], aportes: [], abonos: [], fondos: [], negMov: [], negMetas: [], cuadres: [], decisiones: [] };

function Finanzas({ user }) {
  const [perfil, setPerfil] = useState(null);
  const [d, setD] = useState(VACIO);
  const [cargando, setCargando] = useState(true);
  const [sync, setSync] = useState("ok"); // ok | guardando | error
  const [errMsg, setErrMsg] = useState("");
  const [tab, setTab] = useState("resumen");
  const [mes, setMes] = useState(mesKey(new Date()));
  const [sel, setSel] = useState(null); // { tipo, id }
  const [modal, setModal] = useState(null); // tipo de FORMS | "importar" | "categorias"
  const [drawer, setDrawer] = useState(false);
  const [instalable, setInstalable] = useState(!!promptInstalar);
  // Revive Lab: desconectado | codigo (falta 2FA) | ok | error
  const revive = useMemo(() => reviveDe(user.id), [user.id]);
  const [rl, setRl] = useState({ estado: "desconectado", ventas: [], email: "", error: "" });

  const dark = (perfil?.tema ?? "dark") === "dark";
  const c = tema(dark);

  // Color de la barra del celular según el tema
  useEffect(() => { document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c.side); }, [c.side]);
  useEffect(() => {
    const h = () => setInstalable(true);
    window.addEventListener("pwa-instalable", h);
    return () => window.removeEventListener("pwa-instalable", h);
  }, []);

  // ---- Carga ----
  const fetchAll = useCallback(async () => {
    // Supabase entrega como máximo 1000 filas por consulta: se piden por páginas hasta traer todo.
    // "desempate" ordena filas con la misma fecha para que ninguna se repita ni se salte entre páginas.
    const q = async (t, col, asc, desempate = "id") => {
      const filas = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await supabase.from(t).select("*").order(col, { ascending: asc }).order(desempate, { ascending: true }).range(desde, desde + 999);
        if (error) return { data: null, error };
        filas.push(...data);
        if (data.length < 1000) return { data: filas, error: null };
      }
    };
    const res = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      q("gastos_fijos", "created_at", true),
      q("pagos", "mes", false, "gasto_id"),
      q("ingresos", "fecha", false),
      q("prestamos", "fecha", false),
      q("metas", "created_at", true),
      q("gastos", "fecha", false),
      q("categorias", "nombre", true),
      q("aportes", "fecha", false),
      q("abonos", "fecha", false),
      q("negocio_fondos", "orden", true),
      q("negocio_movimientos", "fecha", false),
      q("negocio_metas", "created_at", true),
      q("negocio_cuadres", "created_at", false),
      q("negocio_ventas", "updated_at", true, "venta_id"),
    ]);
    const conError = res.find((r) => r.error);
    if (conError) { setSync("error"); setErrMsg(conError.error.message); return false; }
    const [p, g, pa, i, pr, m, v, ca, ap, ab, nf, nm, nme, cu, dv] = res.map((r) => r.data);
    setPerfil(p || { id: user.id, nombre: user.email.split("@")[0], tema: "dark" });
    setD({ gastos: g, pagos: pa, ingresos: i, prestamos: pr, metas: m, variables: v, categorias: ca, aportes: ap, abonos: ab, fondos: nf, negMov: nm, negMetas: nme, cuadres: cu, decisiones: dv });
    return true;
  }, [user.id, user.email]);

  useEffect(() => { fetchAll().finally(() => setCargando(false)); }, [fetchAll]);

  const cargarRevive = useCallback(async () => {
    try {
      const { data: { session } } = await revive.auth.getSession();
      if (!session) { setRl({ estado: "desconectado", ventas: [], email: "", error: "" }); return; }
      const email = session.user.email;
      const { data: aal } = await revive.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") { setRl({ estado: "codigo", ventas: [], email, error: "" }); return; }
      const { data, error } = await revive.from("app_data").select("key,value").eq("user_id", session.user.id).in("key", ["ventas", "piezas", "pcs", "notebooks"]);
      if (error) throw error;
      const leer = (k) => {
        try { const a = JSON.parse((data || []).find((r) => r.key === k)?.value || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
      };
      const inv = { piezas: leer("piezas"), pcs: leer("pcs"), notebooks: leer("notebooks") };
      inv.pz = Object.fromEntries(inv.piezas.map((x) => [x.id, x]));
      setRl({ estado: "ok", email, error: "", ventas: leer("ventas").map((v) => normVenta(v, inv)).filter(Boolean), inventario: resumenInventario(inv) });
    } catch (e) {
      setRl((r) => ({ ...r, estado: "error", error: traducirRevive(e?.message || String(e)) }));
    }
  }, [revive]);

  useEffect(() => {
    cargarRevive();
    const t = setInterval(() => { if (document.visibilityState === "visible") cargarRevive(); }, 120000);
    return () => clearInterval(t);
  }, [cargarRevive]);

  // ---- Sincronización en vivo (PC <-> celular) ----
  useEffect(() => {
    let t;
    const refetch = () => { clearTimeout(t); t = setTimeout(fetchAll, 400); };
    const ch = supabase.channel("finanzas-" + user.id);
    TABLAS_RT.forEach((tb) => ch.on("postgres_changes", { event: "*", schema: "public", table: tb }, refetch));
    ch.subscribe();
    const onVis = () => { if (document.visibilityState === "visible") { refetch(); cargarRevive(); } };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      clearTimeout(t);
      supabase.removeChannel(ch);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [fetchAll, cargarRevive, user.id]);

  // ---- Escritura: fn devuelve la consulta de Supabase (o un objeto con error) ----
  const run = async (fn) => {
    setSync("guardando");
    try {
      const r = await fn();
      if (r?.error) throw r.error;
      if (!(await fetchAll())) return false;
      setSync("ok");
      return true;
    } catch (e) {
      setSync("error");
      setErrMsg(e?.message || String(e));
      return false;
    }
  };

  // ---- Derivados ----
  const pagosMes = useMemo(() => new Set(d.pagos.filter((p) => p.mes === mes).map((p) => p.gasto_id)), [d.pagos, mes]);
  const catMap = useMemo(() => Object.fromEntries(d.categorias.map((k) => [k.id, k.nombre])), [d.categorias]);
  const nomCat = (id) => catMap[id] || "Sin categoría";
  const abonado = useMemo(() => {
    const m = {};
    d.abonos.forEach((a) => { m[a.prestamo_id] = (m[a.prestamo_id] || 0) + a.monto; });
    return m;
  }, [d.abonos]);
  const saldo = (p) => (p.devuelto ? 0 : Math.max(0, p.monto - (abonado[p.id] || 0)));
  const enMes = (f) => (f || "").slice(0, 7) === mes;

  const pagado = sum(d.pagos.filter((p) => p.mes === mes).map((p) => p.monto));
  const pendientes = d.gastos.filter((g) => tocaEnMes(g, mes) && !pagosMes.has(g.id)).sort(ordenGastos(mes, pagosMes));
  const pendiente = sum(pendientes.map((g) => montoMes(g, mes)));
  const totalFijos = pagado + pendiente;
  const variablesMes = d.variables.filter((g) => enMes(g.fecha));
  const gastadoVar = sum(variablesMes.map((g) => g.monto));
  const aportesMes = sum(d.aportes.filter((a) => enMes(a.fecha)).map((a) => a.monto));
  // Negocio: las ventas se reparten en fondos; a tus finanzas personales solo entra la parte "para ti"
  const decisiones = useMemo(() => Object.fromEntries(d.decisiones.map((x) => [x.venta_id, x])), [d.decisiones]);
  const neg = useMemo(() => calcularNegocio({
    ventas: rl.ventas, fondos: d.fondos, movimientos: d.negMov, decisiones, cuadre: d.cuadres[0] || null, mes,
    flujos: { ingresos: d.ingresos, gastos: d.variables, pagos: d.pagos, prestamos: d.prestamos, abonos: d.abonos },
    base: perfil?.negocio_base || "total",
  }), [rl.ventas, d.fondos, d.negMov, decisiones, d.cuadres, d.ingresos, d.variables, d.pagos, d.prestamos, d.abonos, mes, perfil?.negocio_base]);
  // Revive Lab: la plata es tuya, así que cada venta entra completa (lo que recibiste de verdad)
  // y lo que gastas desde los fondos del negocio (stock, deudas...) sale de tu bolsillo.
  const ventasMes = rl.ventas.filter((v) => enMes(v.fecha));
  const reviveMes = sum(ventasMes.map((v) => v.dinero));
  const gananciaReviveMes = sum(ventasMes.map((v) => v.ganancia));
  // El sueldo no es gasto: es plata que pasa del negocio a ti
  const gastoNegocioMes = sum(d.negMov.filter((m) => m.tipo !== "sueldo" && enMes(m.fecha)).map((m) => m.monto));
  const ingresosMes = sum(d.ingresos.filter((i) => enMes(i.fecha)).map((i) => i.monto)) + reviveMes;
  const disponible = ingresosMes - totalFijos - gastadoVar - aportesMes - gastoNegocioMes;
  const porCobrar = sum(d.prestamos.filter((p) => p.tipo !== "debo").map(saldo));
  const deudas = sum(d.prestamos.filter((p) => p.tipo === "debo").map(saldo));
  const ahorro = sum(d.metas.map((m) => m.monto_actual));
  const prestamosPend = d.prestamos.filter((p) => saldo(p) > 0).length;
  const atrasados = pendientes.filter((g) => estadoGasto(g, mes, pagosMes) === "atrasado").length;

  // Ingresos recurrentes que todavía no se registran en el mes que estás viendo
  const recurrentesPend = useMemo(() => {
    const ultimo = {};
    for (const i of d.ingresos) {
      if (i.fecha.slice(0, 7) >= mes) continue;
      const k = norm(i.descripcion);
      if (!ultimo[k] || i.fecha > ultimo[k].fecha) ultimo[k] = i;
    }
    const yaEste = new Set(d.ingresos.filter((i) => i.fecha.slice(0, 7) === mes).map((i) => norm(i.descripcion)));
    return Object.values(ultimo).filter((i) => i.recurrente && !yaEste.has(norm(i.descripcion)));
  }, [d.ingresos, mes]);

  const serie = useMemo(() => {
    const out = [];
    for (let k = 5; k >= 0; k--) {
      const key = addMes(mes, -k);
      out.push({
        mes: MESES_ABBR[Number(key.slice(5)) - 1],
        ingresos: sum(d.ingresos.filter((i) => i.fecha.slice(0, 7) === key).map((i) => i.monto)) + sum(rl.ventas.filter((v) => v.fecha.slice(0, 7) === key).map((v) => v.dinero)),
        gastos: sum(d.pagos.filter((p) => p.mes === key).map((p) => p.monto)) + sum(d.variables.filter((g) => g.fecha.slice(0, 7) === key).map((g) => g.monto))
          + sum(d.negMov.filter((m) => m.tipo !== "sueldo" && m.fecha.slice(0, 7) === key).map((m) => m.monto)),
      });
    }
    return out;
  }, [d.ingresos, d.pagos, d.variables, d.negMov, rl.ventas, mes]);

  // Gastos de un mes normal: fijos (equivalente mensual) + promedio de gastos del día a día de los últimos 3 meses
  const gastoMensual = useMemo(() => {
    const hoy = mesKey(new Date());
    const fijos = sum(d.gastos.filter((g) => g.frecuencia !== "Única vez").map(mensual));
    const meses = [1, 2, 3].map((k) => addMes(hoy, -k)).map((m) => sum(d.variables.filter((g) => g.fecha.slice(0, 7) === m).map((g) => g.monto))).filter((x) => x > 0);
    const varProm = meses.length ? sum(meses) / meses.length : sum(d.variables.filter((g) => g.fecha.slice(0, 7) === hoy).map((g) => g.monto));
    return Math.round(fijos + varProm);
  }, [d.gastos, d.variables]);
  // Gastos grandes que vienen (anuales, semestrales...) para ir apartando de a poco
  const seViene = useMemo(() => {
    const hoy = mesKey(new Date());
    return d.gastos
      .filter((g) => PERIODO[g.frecuencia] > 1 || g.frecuencia === "Única vez")
      .map((g) => ({ g, prox: proximoMes(g, addMes(hoy, 1)) }))
      .filter(({ prox }) => prox && mesesEntre(hoy, prox) >= 1 && mesesEntre(hoy, prox) <= 4)
      .map(({ g, prox }) => ({ g, prox, meses: mesesEntre(hoy, prox), porMes: Math.ceil(Number(g.monto) / mesesEntre(hoy, prox)) }))
      .sort((a, b) => a.meses - b.meses);
  }, [d.gastos]);

  const recientes = useMemo(() => {
    const metaN = Object.fromEntries(d.metas.map((m) => [m.id, m.nombre]));
    const prest = Object.fromEntries(d.prestamos.map((p) => [p.id, p]));
    return [
      ...rl.ventas.map((v) => ({ k: "rl" + v.id, tipo: "venta", id: v.id, fecha: v.fecha, orden: "", titulo: "Revive Lab · " + v.detalle, monto: v.dinero, color: v.dinero < 0 ? "red" : "green" })),
      ...d.negMov.map((m) => m.tipo === "sueldo"
        ? { k: "nm" + m.id, tipo: "negocioMov", id: m.id, fecha: m.fecha, orden: m.created_at, titulo: "Sueldo de Revive Lab", monto: m.monto, color: "accent" }
        : { k: "nm" + m.id, tipo: "negocioMov", id: m.id, fecha: m.fecha, orden: m.created_at, titulo: "Negocio · " + (m.descripcion || "uso de fondo"), monto: -m.monto, color: "red" }),
      ...d.ingresos.map((i) => ({ k: "i" + i.id, tipo: "ingreso", id: i.id, fecha: i.fecha, orden: i.created_at, titulo: i.descripcion || "Ingreso", monto: i.monto, color: "green" })),
      ...d.variables.map((g) => ({ k: "v" + g.id, tipo: "variable", id: g.id, fecha: g.fecha, orden: g.created_at, titulo: g.descripcion || catMap[g.categoria_id] || "Gasto", monto: -g.monto, color: "red" })),
      ...d.prestamos.map((p) => ({ k: "p" + p.id, tipo: "prestamo", id: p.id, fecha: p.fecha, orden: p.created_at, titulo: (p.tipo === "debo" ? "Me prestó " : "Préstamo a ") + p.a_quien, monto: p.tipo === "debo" ? p.monto : -p.monto, color: p.devuelto ? "muted" : "amber" })),
      ...d.abonos.map((a) => {
        const p = prest[a.prestamo_id];
        const debo = p?.tipo === "debo";
        return { k: "b" + a.id, tipo: "prestamo", id: a.prestamo_id, fecha: a.fecha, orden: a.created_at, titulo: (debo ? "Abono a " : "Abono de ") + (p?.a_quien || "—"), monto: debo ? -a.monto : a.monto, color: "amber" };
      }),
      ...d.aportes.map((a) => ({ k: "a" + a.id, tipo: "meta", id: a.meta_id, fecha: a.fecha, orden: a.created_at, titulo: (a.monto > 0 ? "Aporte a " : "Retiro de ") + (metaN[a.meta_id] || "meta"), monto: -a.monto, color: "accent" })),
    ].sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.orden || "").localeCompare(a.orden || "")).slice(0, 10);
  }, [d, catMap, rl.ventas]);

  // ---- Acciones ----
  const acciones = {
    crear: (tipo, payload) => run(() => supabase.from(FORMS[tipo].tabla).insert(payload)),
    editar: (tipo, id, payload) => run(() => supabase.from(FORMS[tipo].tabla).update(payload).eq("id", id)),
    borrar: (tipo, id) => run(() => supabase.from(FORMS[tipo].tabla).delete().eq("id", id)),
    borrarDe: (tabla, id) => run(() => supabase.from(tabla).delete().eq("id", id)),
    togglePago: (g) =>
      pagosMes.has(g.id)
        ? run(() => supabase.from("pagos").delete().eq("gasto_id", g.id).eq("mes", mes))
        : run(() => supabase.from("pagos").upsert({ gasto_id: g.id, mes, monto: montoMes(g, mes) || Number(g.monto) }, { onConflict: "gasto_id,mes" })),
    toggleDevuelto: (p) =>
      run(() => supabase.from("prestamos").update({ devuelto: !p.devuelto, fecha_devolucion: !p.devuelto ? todayISO() : null }).eq("id", p.id)),
    // Abono parcial; si con eso se completa el monto, el préstamo queda cerrado
    abonar: (p, monto) => run(async () => {
      const { error } = await supabase.from("abonos").insert({ prestamo_id: p.id, monto, fecha: todayISO() });
      if (error) return { error };
      if (!p.devuelto && (abonado[p.id] || 0) + monto >= p.monto) {
        return supabase.from("prestamos").update({ devuelto: true, fecha_devolucion: todayISO() }).eq("id", p.id);
      }
      return null;
    }),
    // Positivo = aporte, negativo = retiro. El "ahorrado" de la meta lo actualiza el trigger en Supabase.
    aportar: (m, v) => {
      const n = v < 0 ? -Math.min(-v, m.monto_actual) : v;
      if (!n) return Promise.resolve(false);
      return run(() => supabase.from("aportes").insert({ meta_id: m.id, monto: n, fecha: todayISO() }));
    },
    guardarCategoria: (k) =>
      k.id
        ? run(() => supabase.from("categorias").update({ nombre: k.nombre, presupuesto: k.presupuesto }).eq("id", k.id))
        : run(() => supabase.from("categorias").insert({ nombre: k.nombre, presupuesto: k.presupuesto })),
    crearSugeridas: () => run(() => supabase.from("categorias").insert(SUGERIDAS.filter((n) => !d.categorias.some((k) => k.nombre === n)).map((nombre) => ({ nombre })))),
    registrarRecurrentes: (lista) =>
      run(() => supabase.from("ingresos").insert(lista.map((i) => ({ monto: i.monto, descripcion: i.descripcion, recurrente: true, fecha: mismaFecha(i.fecha, mes) })))),
    editarNombre: (nombre) => {
      setPerfil((p) => ({ ...p, nombre }));
      return run(() => supabase.from("profiles").update({ nombre }).eq("id", user.id));
    },
    toggleTema: () => {
      const t = dark ? "light" : "dark";
      setPerfil((p) => ({ ...p, tema: t }));
      return run(() => supabase.from("profiles").update({ tema: t }).eq("id", user.id));
    },
    categorias: () => setModal("categorias"),
    importar: () => setModal("importar"),
    exportar: () => exportarCSV(d, rl.ventas, neg),
    repartoSugerido: () => run(() => supabase.from("negocio_fondos").insert((rl.estado === "ok" ? FONDOS_SUGERIDOS : FONDOS_PERSONALES).map((f, i) => ({ ...f, orden: i })))),
    // filas: [{ id?, nombre, porcentaje, personal }] en orden; borrados: ids que ya no están
    // Decidir qué hacer con una o varias ventas (aplicada | omitida); null = volver a "por decidir"
    guardarSueldo: (n) => run(() => supabase.from("profiles").update({ negocio_sueldo: n }).eq("id", user.id)),
    crearEmergencia: () => run(() => supabase.from("metas").insert({
      nombre: "Fondo de emergencia", monto_objetivo: Math.max(1000, Math.ceil(gastoMensual / 1000) * 1000), emergencia: true,
      principal: !d.metas.some((m) => m.principal),
    })),
    subirEmergencia: (m, meses) => run(() => supabase.from("metas").update({ monto_objetivo: Math.ceil((gastoMensual * meses) / 1000) * 1000 }).eq("id", m.id)),
    // Solo puede haber una principal: primero se quita la actual
    hacerPrincipal: (m) => run(async () => {
      const { error } = await supabase.from("metas").update({ principal: false }).eq("principal", true);
      if (error) return { error };
      return supabase.from("metas").update({ principal: true }).eq("id", m.id);
    }),
    decidirVentas: (ids, estado) => run(() =>
      estado
        ? supabase.from("negocio_ventas").upsert(ids.map((venta_id) => ({ venta_id, estado, cuadre_id: null })), { onConflict: "user_id,venta_id" })
        : supabase.from("negocio_ventas").delete().in("venta_id", ids)),
    // Cuadre: guarda la plata real y marca las ventas que faltaban por decidir como "ya incluidas"
    cuadrar: (monto) => run(async () => {
      const { data, error } = await supabase.from("negocio_cuadres").insert({ monto }).select("id").single();
      if (error) return { error };
      const ids = neg.pendientes.map((v) => v.id);
      if (!ids.length) return null;
      return supabase.from("negocio_ventas").upsert(ids.map((venta_id) => ({ venta_id, estado: "cuadre", cuadre_id: data.id })), { onConflict: "user_id,venta_id" });
    }),
    deshacerCuadre: () => {
      const k = d.cuadres[0];
      if (!k || !window.confirm(`¿Borrar el cuadre del ${fechaCL(isoLocal(new Date(k.created_at)))} por ${fmt(k.monto)}? Las ventas que quedaron incluidas en él vuelven a "por decidir".`)) return;
      return run(() => supabase.from("negocio_cuadres").delete().eq("id", k.id));
    },
    guardarReparto: ({ filas, borrados, base, desde }) => run(async () => {
      for (const id of borrados) {
        const { error } = await supabase.from("negocio_fondos").delete().eq("id", id);
        if (error) return { error };
      }
      for (const [i, f] of filas.entries()) {
        const fila = { nombre: f.nombre, porcentaje: f.porcentaje, personal: f.personal, recibe_costo: !!f.recibe_costo, orden: i };
        const { error } = f.id
          ? await supabase.from("negocio_fondos").update(fila).eq("id", f.id)
          : await supabase.from("negocio_fondos").insert(fila);
        if (error) return { error };
      }
      return supabase.from("profiles").update({ negocio_base: base, negocio_desde: desde || null }).eq("id", user.id);
    }),
    revive: () => setModal("revive"),
    desconectarRevive: async () => {
      if (!window.confirm("¿Desconectar Revive Lab? Las ventas dejan de aparecer aquí (no se borra nada en Revive Lab).")) return;
      await revive.auth.signOut({ scope: "local" }); // "local": no cierra tu sesión en la app de Revive Lab
      cargarRevive();
    },
    instalar: async () => {
      if (!promptInstalar) return;
      promptInstalar.prompt();
      await promptInstalar.userChoice;
      promptInstalar = null;
      setInstalable(false);
    },
    salir: () => supabase.auth.signOut(),
  };

  // ---- Importar datos de la versión anterior (localStorage) ----
  const importarPersona = async (p) => {
    setSync("guardando");
    const cuenta = { gastos: 0, pagos: 0, ingresos: 0, prestamos: 0, metas: 0 };
    try {
      const mapa = {};
      for (const g of p.gastosFijos) {
        const mesesPagados = Object.entries(p.estadoPagos || {}).filter(([m, ids]) => esMes(m) && ids?.[g.id]).map(([m]) => m).sort();
        const fila = {
          nombre: String(g.nombre || "Gasto"), monto: Math.max(0, Math.round(Number(g.monto) || 0)),
          frecuencia: FRECUENCIAS.includes(g.frecuencia) ? g.frecuencia : "Mensual",
          mes_inicio: mesesPagados[0] || mesKey(new Date()),
        };
        const { data, error } = await supabase.from("gastos_fijos").insert(fila).select("id").single();
        if (error) throw error;
        mapa[g.id] = { id: data.id, fila };
        cuenta.gastos++;
      }
      const pagos = [];
      Object.entries(p.estadoPagos || {}).forEach(([m, ids]) => {
        if (!/^\d{4}-\d{2}$/.test(m)) return;
        Object.entries(ids || {}).forEach(([oldId, ok]) => {
          if (ok && mapa[oldId]) pagos.push({ gasto_id: mapa[oldId].id, mes: m, monto: mensual(mapa[oldId].fila) });
        });
      });
      if (pagos.length) { const { error } = await supabase.from("pagos").insert(pagos); if (error) throw error; cuenta.pagos = pagos.length; }

      const ingresos = p.ingresos.filter((i) => Number(i.monto) > 0).map((i) => ({ monto: Math.round(Number(i.monto)), descripcion: i.descripcion || "", fecha: i.fecha || todayISO() }));
      if (ingresos.length) { const { error } = await supabase.from("ingresos").insert(ingresos); if (error) throw error; cuenta.ingresos = ingresos.length; }

      const prestamos = p.prestamos.filter((x) => Number(x.monto) > 0 && x.aQuien).map((x) => ({ a_quien: x.aQuien, monto: Math.round(Number(x.monto)), fecha: x.fecha || todayISO(), devuelto: !!x.devuelto, fecha_devolucion: x.fechaDevolucion || null }));
      if (prestamos.length) { const { error } = await supabase.from("prestamos").insert(prestamos); if (error) throw error; cuenta.prestamos = prestamos.length; }

      const metas = p.metas.filter((m) => Number(m.montoObjetivo) > 0).map((m) => ({ nombre: m.nombre || "Meta", monto_objetivo: Math.round(Number(m.montoObjetivo)), monto_actual: Math.max(0, Math.round(Number(m.montoActual) || 0)) }));
      if (metas.length) { const { error } = await supabase.from("metas").insert(metas); if (error) throw error; cuenta.metas = metas.length; }

      await fetchAll();
      setSync("ok");
      return cuenta;
    } catch (e) {
      await fetchAll();
      setSync("error");
      setErrMsg(e.message);
      throw e;
    }
  };

  const coleccion = { negocioMov: d.negMov, negocioMeta: d.negMetas, venta: rl.ventas, variable: d.variables, gasto: d.gastos, ingreso: d.ingresos, prestamo: d.prestamos, meta: d.metas };
  const item = sel ? coleccion[sel.tipo]?.find((x) => x.id === sel.id) : null;
  const seleccionar = (tipo, id) => {
    if (!tipo) { setSel(null); return; }
    setSel({ tipo, id });
    setDrawer(true);
  };

  if (cargando) return <PantallaCarga texto="Cargando tus datos…" />;

  const mesTxt = mesLabel(mes).split(" ")[0];
  const ctx = {
    mes, pagosMes, nomCat, abonado, saldo, neg,
    mesCorto: MESES_ABBR[Number(mes.slice(5)) - 1],
    abonosDe: (id) => d.abonos.filter((a) => a.prestamo_id === id),
    aportesDe: (id) => d.aportes.filter((a) => a.meta_id === id),
  };
  const sueldo = perfil?.negocio_sueldo || 0;
  const fondoSueldo = (neg.usables.find((f) => /gasto/i.test(f.nombre)) || neg.usables[0])?.id;
  const extras = { categorias: d.categorias, fondosUsables: neg.usables, mes, sueldo, sueldoPendiente: Math.max(0, sueldo - neg.sueldoDe(mesKey(new Date()))), fondoSueldo };
  const navItems = rl.estado === "ok" ? [...NAV, NAV_NEGOCIO] : NAV;
  const panelProps = { c, perfil, user, sel, item, ctx, extras, acciones, instalable, rl, onSel: seleccionar, recientes };
  const tituloTab = navItems.find((n) => n.key === tab)?.label;
  const iniciales = iniDe(perfil?.nombre || user.email);
  const x = {
    mes, mesTxt, ingresosMes, disponible, totalFijos, gastadoVar, aportesMes, pendiente, porCobrar, deudas, ahorro,
    pagado, serie, metas: d.metas, pendientes, pagosMes, categorias: d.categorias, variablesMes, recurrentesPend, reviveMes, gananciaReviveMes, gastoNegocioMes, plataHoy: neg.plataHoy,
    gastoMensual, seViene, metaPrincipal: d.metas.find((m) => m.principal) || null, emergencia: d.metas.find((m) => m.emergencia) || null,
  };

  return (
    <div style={{ minHeight: "100vh", background: c.bg, color: c.ink, fontFamily: "'Figtree', system-ui, sans-serif" }}>
      <style>{css(c)}</style>

      {/* ── Barra superior móvil ── */}
      <nav className="topbar" style={{ position: "sticky", top: 0, zIndex: 30, background: c.side, borderBottom: `1px solid ${c.line}`, padding: "calc(6px + env(safe-area-inset-top)) 4px 6px", justifyContent: "space-around" }}>
        {navItems.map(({ key, corto, icon: Icon }) => {
          const on = tab === key;
          return (
            <button key={key} onClick={() => { setTab(key); window.scrollTo({ top: 0 }); }} aria-current={on ? "page" : undefined}
              style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, background: on ? c.accentSoft : "none", border: "none", borderRadius: 10, color: on ? c.accent : c.muted, fontSize: navItems.length > 6 ? 10 : 11, cursor: "pointer", padding: "7px 1px", fontWeight: on ? 600 : 500, minWidth: 0 }}>
              <Icon size={19} />
              {corto}
            </button>
          );
        })}
      </nav>

      <div className="shell">
        {/* ── Sidebar ── */}
        <aside className="sidebar" style={{ flexDirection: "column", background: c.side, padding: "26px 16px", position: "sticky", top: 0, height: "100vh", borderRight: `1px solid ${c.line}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 8px 30px" }}><Logo c={c} /></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {navItems.map(({ key, label, icon: Icon }) => (
              <button key={key} className={`nav ${tab === key ? "on" : ""}`} onClick={() => setTab(key)}>
                <Icon size={17} /> {label}
                {key === "fijos" && pendientes.length > 0 && <span className="badge" style={{ background: c.redSoft, color: c.red }}>{pendientes.length}</span>}
                {key === "ingresos" && recurrentesPend.length > 0 && <span className="badge" style={{ background: c.greenSoft, color: c.green }}>{recurrentesPend.length}</span>}
                {key === "prestamos" && prestamosPend > 0 && <span className="badge" style={{ background: c.amberSoft, color: c.amber }}>{prestamosPend}</span>}
                {key === "metas" && d.metas.length > 0 && <span className="badge" style={{ background: c.card2, color: c.muted }}>{d.metas.length}</span>}
                {key === "negocio" && neg.fondos.length > 0 && neg.pendientes.length > 0 && <span className="badge" style={{ background: c.amberSoft, color: c.amber }}>{neg.pendientes.length}</span>}
              </button>
            ))}
          </div>
          <div style={{ marginTop: "auto", padding: "0 8px" }}>
            <EstadoSync c={c} sync={sync} errMsg={errMsg} />
          </div>
        </aside>

        {/* ── Contenido ── */}
        <main className="main" style={{ padding: "26px 30px 96px", minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 22 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, letterSpacing: "-.01em" }}>{tab === "resumen" ? "Hola, " + ((perfil?.nombre || "").split(" ")[0] || "tú") : tituloTab}</h1>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", background: c.card, border: `1px solid ${c.line}`, borderRadius: 10 }}>
                <button className="icon-btn" onClick={() => setMes(addMes(mes, -1))} aria-label="Mes anterior"><ChevronLeft size={16} /></button>
                <span style={{ fontSize: 14, fontWeight: 600, minWidth: 132, textAlign: "center" }}>{mesLabel(mes)}</span>
                <button className="icon-btn" onClick={() => setMes(addMes(mes, 1))} aria-label="Mes siguiente"><ChevronRight size={16} /></button>
              </div>
              <button className="solo-angosto" onClick={() => { setSel(null); setDrawer(true); }} aria-label="Perfil y movimientos" style={{ width: 38, height: 38, borderRadius: "50%", border: "none", cursor: "pointer", background: c.accentSoft, color: c.accent, fontWeight: 700, fontSize: 13, alignItems: "center", justifyContent: "center" }}>
                {iniciales}
              </button>
            </div>
          </div>

          {/* Error visible también en el celular (ahí no hay sidebar) */}
          {sync === "error" && (
            <div role="alert" style={{ display: "flex", alignItems: "center", gap: 10, background: c.redSoft, color: c.red, borderRadius: 12, padding: "10px 12px 10px 14px", marginBottom: 16, fontSize: 14 }}>
              <CloudOff size={16} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>{traducirError(errMsg)}</span>
              <button className="icon-btn" style={{ color: c.red }} onClick={() => setSync("ok")} aria-label="Cerrar aviso"><X size={15} /></button>
            </div>
          )}

          {tab === "resumen" && (
            <Resumen c={c} x={x} setModal={setModal} setTab={setTab} seleccionar={seleccionar} onToggle={acciones.togglePago} onCategorias={acciones.categorias} acciones={acciones} hayMetas={d.metas.length > 0} />
          )}
          {tab === "gastos" && (
            <GastosVarTab c={c} variables={d.variables} categorias={d.categorias} variablesMes={variablesMes} mes={mes} nomCat={nomCat}
              onSel={seleccionar} sel={sel} onAdd={() => setModal("variable")} onCategorias={acciones.categorias} />
          )}
          {tab === "fijos" && (
            <GastosTab c={c} gastos={d.gastos} pagosMes={pagosMes} mes={mes} pagado={pagado} pendiente={pendiente} totalFijos={totalFijos} atrasados={atrasados}
              onToggle={acciones.togglePago} onSel={seleccionar} sel={sel} onAdd={() => setModal("gasto")} />
          )}
          {tab === "ingresos" && (
            <IngresosTab c={c} ingresos={d.ingresos} ventas={rl.estado === "ok" ? rl.ventas : null} mes={mes} pendientes={recurrentesPend} onRegistrar={acciones.registrarRecurrentes}
              onSel={seleccionar} sel={sel} onAdd={() => setModal("ingreso")} />
          )}
          {tab === "prestamos" && (
            <PrestamosTab c={c} prestamos={d.prestamos} abonado={abonado} saldo={saldo} porCobrar={porCobrar} deudas={deudas}
              onToggle={acciones.toggleDevuelto} onSel={seleccionar} sel={sel} onAdd={() => setModal("prestamo")} />
          )}
          {tab === "fondos" && (
            <FondosTab c={c} neg={neg} movimientos={d.negMov} mes={mes} base={perfil?.negocio_base || "total"} conNegocio={rl.estado === "ok"}
              onSel={seleccionar} sel={sel} setModal={setModal} acciones={acciones} />
          )}
          {tab === "negocio" && (
            rl.estado === "ok" ? (
              <NegocioTab c={c} neg={neg} ventas={rl.ventas} inventario={rl.inventario} metas={d.negMetas} mes={mes} sueldo={perfil?.negocio_sueldo || 0}
                onSel={seleccionar} sel={sel} setModal={setModal} acciones={acciones} irFondos={() => setTab("fondos")} />
            ) : (
              <div className="card sub">Conecta Revive Lab desde el menú ⋮ del perfil para ver esta sección.</div>
            )
          )}
          {tab === "metas" && (
            <MetasTab c={c} metas={d.metas} onAportar={acciones.aportar} onSel={seleccionar} sel={sel} onAdd={() => setModal("meta")} />
          )}
        </main>

        {/* ── Panel derecho (pantallas anchas) ── */}
        <aside className="rightpanel" style={{ background: c.side, padding: "22px 18px", position: "sticky", top: 0, height: "100vh", overflowY: "auto", borderLeft: `1px solid ${c.line}` }}>
          <Panel {...panelProps} />
        </aside>
      </div>

      {/* ── Panel como cajón (pantallas angostas) ── */}
      {drawer && (
        <div className="drawer" onClick={() => setDrawer(false)} style={{ position: "fixed", inset: 0, background: "rgba(8,12,28,.55)", zIndex: 40 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "min(380px, 100%)", background: c.side, padding: "calc(20px + env(safe-area-inset-top)) 16px 20px", overflowY: "auto" }}>
            <Panel {...panelProps} onClose={() => setDrawer(false)} />
          </div>
        </div>
      )}

      {/* ── Modales ── */}
      {modal && FORMS[modal] && (
        <Modal c={c} titulo={TITULO_MODAL[modal]} onClose={() => setModal(null)}>
          <FormRegistro c={c} tipo={modal} extras={extras} onCancel={() => setModal(null)}
            onSubmit={async (payload) => { if (await acciones.crear(modal, payload)) setModal(null); }} />
        </Modal>
      )}
      {modal === "categorias" && (
        <Modal c={c} titulo="Categorías y presupuestos" onClose={() => setModal(null)}>
          <CategoriasModal c={c} categorias={d.categorias} acciones={acciones} />
        </Modal>
      )}
      {modal === "reparto" && (
        <Modal c={c} titulo="Reparto de cada venta" onClose={() => setModal(null)}>
          <RepartoModal c={c} fondos={neg.fondos} sugeridos={rl.estado === "ok" ? FONDOS_SUGERIDOS : FONDOS_PERSONALES} conNegocio={rl.estado === "ok"} base={perfil?.negocio_base || "total"} desde={perfil?.negocio_desde || ""}
            onGuardar={async (r) => { if (await acciones.guardarReparto(r)) setModal(null); }} />
        </Modal>
      )}
      {modal === "revive" && (
        <Modal c={c} titulo="Conectar Revive Lab" onClose={() => setModal(null)}>
          <ConectarRevive c={c} revive={revive} rl={rl} onListo={async () => { await cargarRevive(); setModal(null); }} />
        </Modal>
      )}
      {modal === "importar" && (
        <Modal c={c} titulo="Importar datos de la versión anterior" onClose={() => setModal(null)}>
          <ImportarModal c={c} tieneDatos={d.gastos.length + d.ingresos.length + d.prestamos.length + d.metas.length > 0}
            onImport={importarPersona} onClose={() => setModal(null)} />
        </Modal>
      )}
    </div>
  );
}

const iniDe = (s) => (s || "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

function EstadoSync({ c, sync, errMsg }) {
  if (sync === "guardando") return <div style={{ fontSize: 12, color: c.muted, display: "flex", alignItems: "center", gap: 6 }}><Loader2 size={13} className="spin" /> Guardando…</div>;
  if (sync === "error") return <div title={errMsg} style={{ fontSize: 12, color: c.red, display: "flex", alignItems: "center", gap: 6 }}><CloudOff size={13} /> Error al sincronizar</div>;
  return <div style={{ fontSize: 12, color: c.muted, display: "flex", alignItems: "center", gap: 6 }}><Cloud size={13} /> Sincronizado</div>;
}

// ───────────────────────── Componentes visuales ─────────────────────────
function Cifras({ c, items }) {
  return (
    <section className={`card cifras n${items.length}`}>
      {items.map((x) => {
        const Tag = x.onClick ? "button" : "div";
        return (
          <Tag key={x.l} className="stat" onClick={x.onClick}>
            <span className="stat-l">{x.l}</span>
            <span className="stat-v" style={{ color: x.col || c.ink }}>{x.v}</span>
          </Tag>
        );
      })}
    </section>
  );
}

function Ring({ c, pct, size = 96, stroke = 7, color, children }) {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct || 0));
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c.card2} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - p / 100)} style={{ transition: "stroke-dashoffset .6s" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>{children}</div>
    </div>
  );
}

function Barra({ c, pct, color }) {
  return (
    <span style={{ display: "block", height: 6, background: c.card2, borderRadius: 3, overflow: "hidden" }}>
      <span style={{ display: "block", width: Math.max(0, Math.min(100, pct)) + "%", height: "100%", background: color, borderRadius: 3, transition: "width .4s" }} />
    </span>
  );
}

function Leyenda({ c, color, texto }) {
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: c.muted }}><span style={{ width: 10, height: 3, borderRadius: 2, background: color }} />{texto}</span>;
}

function Vacio({ c, texto }) {
  return <div style={{ padding: "18px 20px 22px", color: c.muted, fontSize: 14, borderTop: `1px solid ${c.line}` }}>{texto}</div>;
}

function Buscador({ value, onChange, ph = "Buscar" }) {
  return (
    <div className="buscar">
      <Search size={15} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={ph} aria-label={ph} />
    </div>
  );
}

function Segmentos({ value, onChange, opciones }) {
  return (
    <div className="seg" role="group">
      {opciones.map(([v, l]) => (
        <button key={v} type="button" className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

function Modal({ c, titulo, onClose, children }) {
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(8,12,28,.6)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ width: "100%", maxWidth: 460, maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{titulo}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={17} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormRegistro({ c, tipo, inicial, editar, extras, onSubmit, onCancel }) {
  const campos = FORMS[tipo].campos.filter((f) => editar || !f.soloEditar);
  const [v, setV] = useState(() =>
    Object.fromEntries(campos.map((f) => {
      const def = typeof f.def === "function" ? f.def(extras) : f.def;
      const val = inicial?.[f.k] ?? def;
      if (f.t === "check") return [f.k, !!val];
      return [f.k, val === null || val === undefined ? "" : String(val)];
    }))
  );
  const [enviando, setEnviando] = useState(false);
  const set = (k, val) => setV((o) => ({ ...o, [k]: val }));

  const submit = async (e) => {
    e.preventDefault();
    const payload = {};
    for (const f of campos) {
      const x = v[f.k];
      let out;
      if (f.t === "number") {
        const n = Math.round(Number(x));
        out = x === "" || !Number.isFinite(n) ? (f.opc ? null : 0) : Math.max(f.min ?? 0, Math.min(f.max ?? Number.MAX_SAFE_INTEGER, n));
      } else if (f.t === "date") out = x || (f.opc ? null : todayISO());
      else if (f.t === "fijo") out = f.valor;
      else if (f.t === "month") out = esMes(x) ? x : mesKey(new Date());
      else if (f.t === "check") out = !!x;
      else if (f.t === "ref") out = x === "" || x == null ? null : Number(x);
      else out = typeof x === "string" ? x.trim() : x;
      if (f.req && !out) return;
      payload[f.k] = out;
    }
    setEnviando(true);
    await onSubmit(payload);
    setEnviando(false);
  };


  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {campos.map((f) => {
        if (f.t === "fijo") return null;
        if (f.t === "check") {
          return (
            <label key={f.k} className="chk">
              <input type="checkbox" checked={v[f.k]} onChange={(e) => set(f.k, e.target.checked)} /> {f.l}
            </label>
          );
        }
        return (
          <label key={f.k} className="lbl">
            {f.l}
            {f.t === "select" ? (
              <select value={v[f.k]} onChange={(e) => set(f.k, e.target.value)}>
                {f.op.map((o) => (typeof o === "string" ? { v: o, l: o } : o)).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            ) : f.t === "ref" ? (
              <>
                <select value={v[f.k]} required={f.req} onChange={(e) => set(f.k, e.target.value)}>
                  {(!f.req || v[f.k] === "") && <option value="">{f.vacio || "Elige uno"}</option>}
                  {(extras?.[f.src] || []).map((k) => <option key={k.id} value={k.id}>{k.nombre}</option>)}
                </select>
                {(extras?.[f.src] || []).length === 0 && f.ayuda && <span style={{ fontSize: 11 }}>{f.ayuda}</span>}
              </>
            ) : (
              <input type={f.t} inputMode={f.t === "number" ? "numeric" : undefined}
                min={f.t === "number" ? (f.min ?? (f.req ? 1 : 0)) : undefined} max={f.t === "number" ? f.max : undefined}
                required={f.req} placeholder={f.ph || (f.t === "month" ? "AAAA-MM" : undefined)} value={v[f.k]} onChange={(e) => set(f.k, e.target.value)} />
            )}
          </label>
        );
      })}
      {tipo === "gasto" && v.monto !== "" && <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.5 }}>{ayudaFrecuencia(v)}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancelar</button>
        <button className="btn" disabled={enviando}>{enviando ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Guardar</button>
      </div>
    </form>
  );
}

// Lista corta de abonos o aportes, con opción de borrar uno mal ingresado
function Historial({ c, titulo, filas, signo, onBorrar }) {
  if (!filas.length) return null;
  return (
    <div style={{ marginTop: 22 }}>
      <div style={{ fontSize: 12, color: c.muted, marginBottom: 6 }}>{titulo}</div>
      {filas.slice(0, 10).map((a) => (
        <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderTop: `1px solid ${c.line}`, fontSize: 13 }}>
          <span style={{ color: c.muted, flex: 1 }}>{fechaCL(a.fecha)}</span>
          <span style={{ fontWeight: 600 }}>{(a.monto * signo >= 0 ? "+" : "−") + fmt(Math.abs(a.monto))}</span>
          <button className="icon-btn" style={{ padding: 4 }} aria-label="Borrar"
            onClick={() => { if (window.confirm("¿Borrar este movimiento?")) onBorrar(a.id); }}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── Panel derecho (perfil + detalle) ─────────────────────────
function Panel({ c, perfil, user, sel, item, ctx, extras, acciones, instalable, rl, onSel, onClose, recientes }) {
  const [menu, setMenu] = useState(false);
  const [editNombre, setEditNombre] = useState(false);
  const [nombre, setNombre] = useState(perfil?.nombre || "");
  const [editando, setEditando] = useState(false);
  const [monto, setMonto] = useState("");
  const dark = (perfil?.tema ?? "dark") === "dark";

  useEffect(() => { setEditando(false); setMonto(""); }, [sel?.tipo, sel?.id]);
  useEffect(() => { setNombre(perfil?.nombre || ""); }, [perfil?.nombre]);

  const borrar = async () => {
    if (!window.confirm(`¿Eliminar "${TITULO[sel.tipo](item, ctx)}"? No se puede deshacer.`)) return;
    if (await acciones.borrar(sel.tipo, item.id)) onSel(null);
  };
  const montoN = Math.abs(Math.round(Number(monto)) || 0);
  const moverMeta = async (signo) => {
    if (!montoN) return;
    if (await acciones.aportar(item, signo * montoN)) setMonto("");
  };

  const opciones = [
    { icon: Pencil, t: "Editar nombre", f: () => setEditNombre(true) },
    { icon: dark ? Sun : Moon, t: dark ? "Tema claro" : "Tema oscuro", f: acciones.toggleTema },
    { icon: Tags, t: "Categorías y presupuestos", f: acciones.categorias },
    { icon: Download, t: "Exportar a Excel (CSV)", f: acciones.exportar },
    rl.estado === "ok"
      ? { icon: Store, t: "Desconectar Revive Lab", f: acciones.desconectarRevive }
      : { icon: Link2, t: rl.estado === "codigo" ? "Revive Lab: falta el código" : rl.estado === "error" ? "Reconectar Revive Lab" : "Conectar Revive Lab", f: acciones.revive },
    instalable && { icon: Smartphone, t: "Instalar app", f: acciones.instalar },
    { icon: Upload, t: "Importar datos anteriores", f: acciones.importar },
    { icon: LogOut, t: "Cerrar sesión", f: acciones.salir, rojo: true },
  ].filter(Boolean);

  const estado = sel?.tipo === "gasto" && item ? estadoGasto(item, ctx.mes, ctx.pagosMes) : null;
  const saldo = sel?.tipo === "prestamo" && item ? ctx.saldo(item) : 0;
  const debo = item?.tipo === "debo";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Perfil */}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 42, height: 42, borderRadius: "50%", background: c.accentSoft, color: c.accent, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          {iniDe(perfil?.nombre || user.email)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{perfil?.nombre}</div>
          <div style={{ fontSize: 11, color: c.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.email}</div>
        </div>
        <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Opciones"><MoreVertical size={17} /></button>
        {onClose && <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={17} /></button>}
      </div>

      {menu && (
        <div className="card" style={{ padding: 6 }}>
          {opciones.map(({ icon: Icon, t, f, rojo }) => (
            <button key={t} className="nav" style={{ color: rojo ? c.red : c.ink }} onClick={() => { setMenu(false); f(); }}>
              <Icon size={15} /> {t}
            </button>
          ))}
          <div style={{ fontSize: 11, color: c.muted, padding: "8px 12px 4px" }}>Versión: {APP_VERSION}</div>
        </div>
      )}

      {editNombre && (
        <form className="card" style={{ padding: 14, display: "flex", gap: 8 }}
          onSubmit={async (e) => { e.preventDefault(); if (!nombre.trim()) return; await acciones.editarNombre(nombre.trim()); setEditNombre(false); }}>
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus />
          <button className="btn" style={{ padding: 10 }}><Check size={14} /></button>
          <button type="button" className="icon-btn" onClick={() => setEditNombre(false)}><X size={15} /></button>
        </form>
      )}

      {/* Detalle o actividad */}
      {item ? (
        <div className="card" style={{ padding: 22 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div className="sub">{ETIQUETA[sel.tipo]}</div>
              <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4, wordBreak: "break-word" }}>{TITULO[sel.tipo](item, ctx)}</div>
            </div>
            <div style={{ display: "flex" }}>
              {sel.tipo !== "venta" && <button className="icon-btn" onClick={() => setEditando(!editando)} aria-label="Editar"><Pencil size={15} /></button>}
              <button className="icon-btn" onClick={() => onSel(null)} aria-label="Cerrar detalle"><X size={15} /></button>
            </div>
          </div>

          {editando ? (
            <div style={{ marginTop: 18 }}>
              <FormRegistro key={sel.tipo + sel.id} c={c} tipo={sel.tipo} inicial={item} editar extras={extras} onCancel={() => setEditando(false)}
                onSubmit={async (p) => { if (await acciones.editar(sel.tipo, item.id, p)) setEditando(false); }} />
            </div>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px 12px", marginTop: 22 }}>
                {DETALLE[sel.tipo](item, ctx).map(([l, val]) => (
                  <div key={l} style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: c.muted }}>{l}</div>
                    <div style={{ fontSize: 15, color: l.startsWith("Estado") && val === "Atrasado" ? c.red : c.ink, marginTop: 4, fontWeight: 600, wordBreak: "break-word" }}>{val}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 24 }}>
                {sel.tipo === "gasto" && (estado === "no-toca" ? (
                  <div className="sub">Este mes no toca pagarlo.</div>
                ) : (
                  <button className="btn" onClick={() => acciones.togglePago(item)}>
                    {estado === "pagado" ? <><Circle size={14} /> Marcar pendiente</> : <><CheckCircle2 size={14} /> Marcar pagado ({ctx.mesCorto})</>}
                  </button>
                ))}
                {sel.tipo === "prestamo" && (
                  <>
                    {saldo > 0 && (
                      <form style={{ display: "flex", gap: 8 }} onSubmit={async (e) => {
                        e.preventDefault();
                        if (!montoN) return;
                        if (await acciones.abonar(item, Math.min(montoN, saldo))) setMonto("");
                      }}>
                        <input type="number" inputMode="numeric" min={1} placeholder={"Abono (saldo " + fmt(saldo) + ")"} value={monto} onChange={(e) => setMonto(e.target.value)} />
                        <button className="btn ghost">Abonar</button>
                      </form>
                    )}
                    <button className="btn" onClick={() => acciones.toggleDevuelto(item)}>
                      {item.devuelto ? "Marcar como pendiente" : <><CheckCircle2 size={14} /> {debo ? "Marcar pagado completo" : "Marcar devuelto completo"}</>}
                    </button>
                  </>
                )}
                {sel.tipo === "meta" && !item.principal && (
                  <button className="btn ghost" onClick={() => acciones.hacerPrincipal(item)}><Star size={14} /> Hacer meta principal</button>
                )}
                {sel.tipo === "meta" && (
                  <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); moverMeta(1); }}>
                    <input type="number" inputMode="numeric" min={1} placeholder="Monto" value={monto} onChange={(e) => setMonto(e.target.value)} />
                    <button className="btn"><Plus size={14} /> Aportar</button>
                    {item.monto_actual > 0 && (
                      <button type="button" className="btn ghost" onClick={() => moverMeta(-1)} aria-label="Retirar" title="Retirar"><Minus size={14} /></button>
                    )}
                  </form>
                )}
                {sel.tipo === "venta"
                  ? <div className="sub" style={{ lineHeight: 1.5 }}>Viene de Revive Lab. Para cambiarla o borrarla, hazlo en la app de Revive Lab y aquí se actualiza sola.</div>
                  : <button className="btn danger" onClick={borrar}><Trash2 size={14} /> Eliminar</button>}
              </div>

              {sel.tipo === "venta" && <DetalleVenta c={c} v={item} neg={ctx.neg} onDecidir={acciones.decidirVentas} />}
              {sel.tipo === "prestamo" && (
                <Historial c={c} titulo="Abonos" filas={ctx.abonosDe(item.id)} signo={debo ? -1 : 1} onBorrar={(id) => acciones.borrarDe("abonos", id)} />
              )}
              {sel.tipo === "meta" && (
                <Historial c={c} titulo="Aportes y retiros" filas={ctx.aportesDe(item.id)} signo={1} onBorrar={(id) => acciones.borrarDe("aportes", id)} />
              )}
            </>
          )}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div className="titulo" style={{ padding: "18px 20px 12px" }}>Últimos movimientos</div>
          {recientes.length === 0 ? <Vacio c={c} texto="Todavía no hay movimientos." /> : recientes.map((r) => (
            <div key={r.k} className="row" style={{ padding: "12px 20px" }} onClick={() => onSel(r.tipo, r.id)}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.titulo}</div>
                <div style={{ fontSize: 11, color: c.muted }}>{fechaCL(r.fecha)}</div>
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: c[r.color], whiteSpace: "nowrap" }}>
                {(r.monto >= 0 ? "+" : "−") + fmt(Math.abs(r.monto))}
              </div>
            </div>
          ))}
          <div style={{ padding: "12px 20px 16px", fontSize: 11, color: c.muted, borderTop: `1px solid ${c.line}` }}>
            Toca un registro para ver el detalle, editarlo o borrarlo.
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Presupuestos por categoría ─────────────────────────
function Presupuestos({ c, categorias, variablesMes, onEditar }) {
  const ids = new Set(categorias.map((k) => k.id));
  const filas = categorias.map((k) => ({
    id: k.id, nombre: k.nombre, tope: k.presupuesto,
    gastado: sum(variablesMes.filter((g) => g.categoria_id === k.id).map((g) => g.monto)),
  }));
  const sinCat = sum(variablesMes.filter((g) => !ids.has(g.categoria_id)).map((g) => g.monto));
  if (sinCat) filas.push({ id: "sin", nombre: "Sin categoría", tope: 0, gastado: sinCat });
  const visibles = filas.filter((f) => f.tope > 0 || f.gastado > 0).sort((a, b) => b.gastado - a.gastado);

  return (
    <section className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, gap: 8 }}>
        <div className="titulo">Presupuesto del mes</div>
        <button className="icon-btn" style={{ fontSize: 13, gap: 6 }} onClick={onEditar}><Tags size={14} /> Categorías</button>
      </div>
      {categorias.length === 0 ? (
        <div style={{ color: c.muted, fontSize: 14 }}>Crea categorías (comida, transporte…) y ponles un tope mensual.</div>
      ) : visibles.length === 0 ? (
        <div style={{ color: c.muted, fontSize: 14 }}>Sin gastos este mes. Ponle presupuesto a tus categorías para ver cuánto te queda.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {visibles.map((f) => {
            const pct = f.tope ? (f.gastado / f.tope) * 100 : 0;
            const col = pct > 100 ? c.red : pct >= 80 ? c.amber : c.green;
            return (
              <div key={f.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                  <span style={{ fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.nombre}</span>
                  <span style={{ whiteSpace: "nowrap" }}>{fmt(f.gastado)}{f.tope ? <span style={{ color: c.muted }}> / {fmt(f.tope)}</span> : null}</span>
                </div>
                {f.tope > 0 && (
                  <>
                    <Barra c={c} pct={pct} color={col} />
                    <span className="sub" style={{ fontSize: 12, color: pct > 100 ? c.red : c.muted }}>
                      {pct > 100 ? `Te pasaste por ${fmt(f.gastado - f.tope)}` : `Quedan ${fmt(f.tope - f.gastado)}`}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CategoriasModal({ c, categorias, acciones }) {
  const [nuevo, setNuevo] = useState({ nombre: "", presupuesto: "" });
  const agregar = async (e) => {
    e.preventDefault();
    const nombre = nuevo.nombre.trim();
    if (!nombre) return;
    if (await acciones.guardarCategoria({ nombre, presupuesto: Math.max(0, Math.round(Number(nuevo.presupuesto)) || 0) })) setNuevo({ nombre: "", presupuesto: "" });
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="sub" style={{ lineHeight: 1.5 }}>Presupuesto mensual por categoría (vacío = sin tope). Si borras una, sus gastos quedan como "Sin categoría".</div>
      {categorias.length === 0 && (
        <button className="btn ghost" onClick={acciones.crearSugeridas}><Plus size={14} /> Crear sugeridas ({SUGERIDAS.join(", ")})</button>
      )}
      {categorias.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr) 64px", gap: 8, fontSize: 12, color: c.muted }}>
          <span>Nombre</span><span>Presupuesto</span><span />
        </div>
      )}
      {categorias.map((k) => <FilaCategoria key={k.id} c={c} cat={k} acciones={acciones} />)}
      <form onSubmit={agregar} style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr) 64px", gap: 8, alignItems: "center", marginTop: 6 }}>
        <input placeholder="Nueva categoría" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
        <input type="number" inputMode="numeric" min={0} placeholder="$ al mes" value={nuevo.presupuesto} onChange={(e) => setNuevo({ ...nuevo, presupuesto: e.target.value })} />
        <button className="btn" style={{ padding: "10px 0" }} aria-label="Agregar categoría"><Plus size={15} /></button>
      </form>
    </div>
  );
}

function FilaCategoria({ c, cat, acciones }) {
  const [v, setV] = useState({ nombre: cat.nombre, presupuesto: cat.presupuesto ? String(cat.presupuesto) : "" });
  useEffect(() => { setV({ nombre: cat.nombre, presupuesto: cat.presupuesto ? String(cat.presupuesto) : "" }); }, [cat.nombre, cat.presupuesto]);
  const pres = Math.max(0, Math.round(Number(v.presupuesto)) || 0);
  const cambiado = v.nombre.trim() !== cat.nombre || pres !== cat.presupuesto;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.nombre.trim() && cambiado) acciones.guardarCategoria({ id: cat.id, nombre: v.nombre.trim(), presupuesto: pres }); }}
      style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr) 64px", gap: 8, alignItems: "center" }}>
      <input value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} aria-label="Nombre" />
      <input type="number" inputMode="numeric" min={0} placeholder="Sin tope" value={v.presupuesto} onChange={(e) => setV({ ...v, presupuesto: e.target.value })} aria-label="Presupuesto" />
      <div style={{ display: "flex" }}>
        <button className="icon-btn" disabled={!cambiado} aria-label="Guardar" style={{ color: cambiado ? c.accent : c.muted }}><Check size={16} /></button>
        <button type="button" className="icon-btn" aria-label="Borrar"
          onClick={() => { if (window.confirm(`¿Borrar la categoría "${cat.nombre}"?`)) acciones.borrarDe("categorias", cat.id); }}>
          <Trash2 size={15} />
        </button>
      </div>
    </form>
  );
}

// ───────────────────────── Pestañas ─────────────────────────
function PillGasto({ c, g, estado }) {
  return (
    <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap", alignItems: "center" }}>
      {estado === "atrasado" && <span className="pill" style={{ background: c.redSoft, color: c.red }}>Atrasado</span>}
      <span className="pill" style={{ background: c.card2, color: c.muted }}>{g.frecuencia}</span>
      {g.dia_pago ? <span style={{ fontSize: 11, color: c.muted }}>vence el {g.dia_pago}</span> : null}
    </div>
  );
}

function Resumen({ c, x, setModal, setTab, seleccionar, onToggle, onCategorias, acciones, hayMetas }) {
  const pctPagado = x.totalFijos > 0 ? Math.round((x.pagado / x.totalFijos) * 100) : 0;
  const metasTop = x.metas.slice(0, 3);
  const negativo = x.disponible < 0;
  const partes = [`gastos fijos ${fmt(x.totalFijos)}`, `otros gastos ${fmt(x.gastadoVar)}`];
  if (x.gastoNegocioMes) partes.push(`gastos desde tus fondos ${fmt(x.gastoNegocioMes)}`);
  if (x.aportesMes) partes.push(`${x.aportesMes > 0 ? "apartaste" : "sacaste"} ${fmt(Math.abs(x.aportesMes))} ${x.aportesMes > 0 ? "para" : "de"} metas`);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Lo principal: cuánto queda */}
      <section className="card" style={{ padding: "22px 22px 20px" }}>
        <div style={{ fontSize: 15, color: c.muted }}>{negativo ? "Te faltan" : "Te quedan"} en {x.mesTxt.toLowerCase()}</div>
        <div style={{ fontSize: "clamp(38px, 9vw, 52px)", fontWeight: 700, letterSpacing: "-.025em", lineHeight: 1.05, margin: "6px 0 10px", color: negativo ? c.red : c.ink }}>
          {fmt(Math.abs(x.disponible))}
        </div>
        <div style={{ fontSize: 14, color: c.muted, lineHeight: 1.5 }}>
          Entraron <b style={{ color: c.green, fontWeight: 600 }}>{fmt(x.ingresosMes)}</b>
          {x.reviveMes ? <> (de ventas de Revive Lab {fmt(x.reviveMes)}, con {fmt(x.gananciaReviveMes)} de ganancia)</> : null}; {partes.slice(0, -1).join(", ")}{partes.length > 1 ? " y " : ""}{partes[partes.length - 1]}.
        </div>
        {x.plataHoy != null && (
          <button className="stat" onClick={() => setTab("fondos")} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, fontSize: 14, color: c.muted }}>
            <Scale size={15} /> Tu plata hoy (según tu último cuadre): <b className="stat-v" style={{ fontSize: 15, color: c.ink }}>{fmt(x.plataHoy)}</b>
          </button>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
          <button className="btn" onClick={() => setModal("variable")}><Plus size={15} /> Gasto</button>
          <button className="btn" onClick={() => setModal("ingreso")}><Plus size={15} /> Ingreso</button>
          <button className="btn ghost" onClick={() => setModal("gasto")}><Plus size={15} /> Gasto fijo</button>
          <button className="btn ghost" onClick={() => setModal("prestamo")}><Plus size={15} /> Préstamo</button>
          <button className="btn ghost" onClick={() => setModal("meta")}><Plus size={15} /> Meta</button>
        </div>
      </section>

      <MetaPrincipal c={c} m={x.metaPrincipal} gastoMensual={x.gastoMensual} hayMetas={hayMetas} onAportar={(m) => seleccionar("meta", m.id)} onIrMetas={() => setTab("metas")} acciones={acciones} />
      {!x.emergencia && x.gastoMensual > 0 && <SugerenciaEmergencia c={c} gastoMensual={x.gastoMensual} onCrear={acciones.crearEmergencia} />}
      {x.seViene.length > 0 && <SeViene c={c} lista={x.seViene} />}

      {x.recurrentesPend.length > 0 && (
        <button className="card" onClick={() => setTab("ingresos")} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", textAlign: "left", color: c.ink, fontFamily: "inherit", fontSize: 14 }}>
          <Repeat size={18} color={c.green} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>
            {x.recurrentesPend.length === 1 ? "Tienes 1 ingreso recurrente" : `Tienes ${x.recurrentesPend.length} ingresos recurrentes`} por registrar en {x.mesTxt.toLowerCase()}.
          </span>
          <ChevronRight size={16} color={c.muted} />
        </button>
      )}

      <Cifras c={c} items={[
        { l: "Fijos por pagar", v: fmt(x.pendiente), col: x.pendiente > 0 ? c.red : c.ink, onClick: () => setTab("fijos") },
        { l: "Te deben", v: fmt(x.porCobrar), col: c.amber, onClick: () => setTab("prestamos") },
        { l: "Debes", v: fmt(x.deudas), col: x.deudas > 0 ? c.red : c.ink, onClick: () => setTab("prestamos") },
        { l: "Ahorrado", v: fmt(x.ahorro), onClick: () => setTab("metas") },
      ]} />

      <div className="two-col" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Gastos fijos por pagar */}
        <section className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "18px 20px 12px" }}>
            <div className="titulo">Fijos por pagar este mes</div>
            <div style={{ margin: "12px 0 6px" }}><Barra c={c} pct={pctPagado} color={c.green} /></div>
            <div className="sub">Llevas pagado {fmt(x.pagado)} de {fmt(x.totalFijos)} ({pctPagado}%)</div>
          </div>
          {x.pendientes.length === 0 ? (
            <div style={{ padding: "14px 20px 20px", borderTop: `1px solid ${c.line}`, fontSize: 14, color: x.totalFijos ? c.green : c.muted }}>
              {x.totalFijos ? "Todo pagado este mes." : "No hay gastos fijos que toquen este mes."}
            </div>
          ) : x.pendientes.slice(0, 5).map((g) => {
            const atrasado = estadoGasto(g, x.mes, x.pagosMes) === "atrasado";
            return (
              <div key={g.id} className="row" onClick={() => seleccionar("gasto", g.id)} style={{ padding: "11px 20px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <button className="icon-btn" style={{ padding: 2 }} onClick={(e) => { e.stopPropagation(); onToggle(g); }} aria-label={"Marcar " + g.nombre + " como pagado"}>
                    <Circle size={20} color={atrasado ? c.red : undefined} />
                  </button>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.nombre}</div>
                    {(atrasado || g.dia_pago) && (
                      <div style={{ fontSize: 11, color: atrasado ? c.red : c.muted }}>{atrasado ? "Atrasado" : "Vence el " + g.dia_pago}</div>
                    )}
                  </div>
                </div>
                <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap" }}>{fmt(montoMes(g, x.mes))}</span>
              </div>
            );
          })}
          {x.pendientes.length > 5 && (
            <button className="icon-btn" style={{ margin: "4px 12px 12px", fontSize: 13 }} onClick={() => setTab("fijos")}>Ver los {x.pendientes.length}</button>
          )}
        </section>

        {/* Metas */}
        <section className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div className="titulo">Metas de ahorro</div>
            <button className="icon-btn" style={{ fontSize: 13 }} onClick={() => setTab("metas")}>Ver todas</button>
          </div>
          {metasTop.length === 0 ? (
            <div style={{ color: c.muted, fontSize: 14 }}>Crea una meta para ver cuánto te falta.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {metasTop.map((m) => {
                const pct = Math.min(100, Math.round((m.monto_actual / m.monto_objetivo) * 100));
                const ok = pct >= 100;
                return (
                  <button key={m.id} onClick={() => seleccionar("meta", m.id)} className="stat" style={{ gap: 6 }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                      <span style={{ fontWeight: 600 }}>{m.nombre}</span>
                      <span style={{ color: ok ? c.green : c.muted }}>{ok ? "Cumplida" : pct + "%"}</span>
                    </span>
                    <Barra c={c} pct={pct} color={ok ? c.green : c.accent} />
                    <span className="sub">{fmt(m.monto_actual)} de {fmt(m.monto_objetivo)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <Presupuestos c={c} categorias={x.categorias} variablesMes={x.variablesMes} onEditar={onCategorias} />

      {/* Historial */}
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div>
            <div className="titulo">Ingresos y gastos</div>
            <div className="sub" style={{ marginTop: 2 }}>Últimos 6 meses (gastos = fijos pagados + día a día)</div>
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            <Leyenda c={c} color={c.green} texto="Ingresos" />
            <Leyenda c={c} color={c.red} texto="Gastos" />
          </div>
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={x.serie} margin={{ left: -10, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} stroke={c.line} />
            <XAxis dataKey="mes" tick={{ fontSize: 12, fill: c.muted }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={fmtShort} tick={{ fontSize: 12, fill: c.muted }} axisLine={false} tickLine={false} width={56} />
            <Tooltip formatter={(v, n) => [fmt(v), n === "ingresos" ? "Ingresos" : "Gastos"]}
              contentStyle={{ fontFamily: "Figtree", fontSize: 13, borderRadius: 10, border: `1px solid ${c.line}`, background: c.card, color: c.ink }}
              labelStyle={{ color: c.muted }} cursor={{ stroke: c.line }} />
            <Area type="monotone" dataKey="ingresos" stroke={c.green} strokeWidth={2} fill={c.green} fillOpacity={0.08} dot={false} activeDot={{ r: 4, fill: c.card, stroke: c.green, strokeWidth: 2 }} />
            <Area type="monotone" dataKey="gastos" stroke={c.red} strokeWidth={2} fill={c.red} fillOpacity={0.06} dot={false} activeDot={{ r: 4, fill: c.card, stroke: c.red, strokeWidth: 2 }} />
          </AreaChart>
        </ResponsiveContainer>
      </section>
    </div>
  );
}

function CabeceraLista({ c, titulo, onAdd, extra }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "18px 20px 14px", gap: 10, flexWrap: "wrap" }}>
      <div className="titulo">{titulo}</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {extra}
        <button className="btn" onClick={onAdd} style={{ padding: "8px 14px" }}><Plus size={14} /> Agregar</button>
      </div>
    </div>
  );
}

// Gastos del día a día
function GastosVarTab({ c, variables, categorias, variablesMes, mes, nomCat, onSel, sel, onAdd, onCategorias }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [todos, setTodos] = useState(false);
  const nq = norm(q);
  const ids = new Set(categorias.map((k) => k.id));
  const lista = (nq || todos ? variables : variablesMes)
    .filter((g) => cat === "" || (cat === "sin" ? !ids.has(g.categoria_id) : g.categoria_id === Number(cat)))
    .filter((g) => !nq || norm(g.descripcion + " " + nomCat(g.categoria_id)).includes(nq));
  const gastado = sum(variablesMes.map((g) => g.monto));
  const presupuesto = sum(categorias.map((k) => k.presupuesto));
  const conTope = new Set(categorias.filter((k) => k.presupuesto > 0).map((k) => k.id));
  const queda = presupuesto - sum(variablesMes.filter((g) => conTope.has(g.categoria_id)).map((g) => g.monto));
  const mesTxt = mesLabel(mes).split(" ")[0].toLowerCase();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Cifras c={c} items={[
        { l: "Gastado en " + mesTxt, v: fmt(gastado), col: c.red },
        { l: "Presupuesto", v: presupuesto ? fmt(presupuesto) : "—" },
        { l: queda < 0 ? "Te pasaste" : "Queda", v: presupuesto ? fmt(Math.abs(queda)) : "—", col: presupuesto ? (queda < 0 ? c.red : c.green) : c.ink },
      ]} />
      <Presupuestos c={c} categorias={categorias} variablesMes={variablesMes} onEditar={onCategorias} />
      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <CabeceraLista c={c} titulo={nq ? "Resultados en todo el historial" : todos ? "Todos los gastos" : "Gastos de " + mesTxt} onAdd={onAdd} extra={
          !nq && <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => setTodos(!todos)}>{todos ? "Solo este mes" : "Ver todos"}</button>
        } />
        <div className="filtros">
          <Buscador value={q} onChange={setQ} ph="Buscar gasto" />
          <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ flex: "1 1 160px" }} aria-label="Filtrar por categoría">
            <option value="">Todas las categorías</option>
            {categorias.map((k) => <option key={k.id} value={k.id}>{k.nombre}</option>)}
            <option value="sin">Sin categoría</option>
          </select>
        </div>
        {lista.length === 0 ? <Vacio c={c} texto={nq || cat ? "Nada coincide con el filtro." : "Sin gastos registrados este mes."} /> : lista.map((g) => (
          <div key={g.id} className={`row ${sel?.tipo === "variable" && sel.id === g.id ? "sel" : ""}`} onClick={() => onSel("variable", g.id)}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: c.redSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <ShoppingBag size={16} color={c.red} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.descripcion || nomCat(g.categoria_id)}</div>
                <div style={{ fontSize: 12, color: c.muted }}>{fechaCL(g.fecha)} · {nomCat(g.categoria_id)}</div>
              </div>
            </div>
            <div style={{ fontWeight: 700, color: c.red, whiteSpace: "nowrap" }}>−{fmt(g.monto)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function GastosTab({ c, gastos, pagosMes, mes, pagado, pendiente, totalFijos, atrasados, onToggle, onSel, sel, onAdd }) {
  const delMes = gastos.filter((g) => tocaEnMes(g, mes) || pagosMes.has(g.id)).sort(ordenGastos(mes, pagosMes));
  const otros = gastos.filter((g) => !tocaEnMes(g, mes) && !pagosMes.has(g.id));
  const mesTxt = mesLabel(mes).toLowerCase();

  const fila = (g, enEste) => {
    const estado = estadoGasto(g, mes, pagosMes);
    const ok = estado === "pagado";
    const prox = proximoMes(g, mes);
    return (
      <div key={g.id} className={`row ${sel?.tipo === "gasto" && sel.id === g.id ? "sel" : ""}`} onClick={() => onSel("gasto", g.id)}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
          {enEste ? (
            <button className="icon-btn" style={{ padding: 2 }} onClick={(e) => { e.stopPropagation(); onToggle(g); }} aria-label={ok ? "Marcar pendiente" : "Marcar pagado"}>
              {ok ? <CheckCircle2 size={22} color={c.green} /> : <Circle size={22} color={estado === "atrasado" ? c.red : c.muted} />}
            </button>
          ) : (
            <span style={{ width: 26 }} />
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 500, textDecoration: ok ? "line-through" : "none", color: ok || !enEste ? c.muted : c.ink }}>{g.nombre}</div>
            {enEste ? <PillGasto c={c} g={g} estado={estado} /> : (
              <div style={{ fontSize: 12, color: c.muted, marginTop: 2 }}>{g.frecuencia} · {prox ? "Próximo: " + mesLabel(prox) : "Ya pasó"}</div>
            )}
          </div>
        </div>
        <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", color: enEste ? c.ink : c.muted }}>{fmt(enEste ? montoMes(g, mes) || g.monto : g.monto)}</div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Cifras c={c} items={[
        { l: "Total del mes", v: fmt(totalFijos) },
        { l: "Pagado", v: fmt(pagado), col: c.green },
        { l: atrasados ? `Por pagar (${atrasados} atrasado${atrasados > 1 ? "s" : ""})` : "Por pagar", v: fmt(pendiente), col: pendiente > 0 ? c.red : c.ink },
      ]} />
      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <CabeceraLista c={c} titulo={"Toca pagar en " + mesTxt} onAdd={onAdd} />
        {delMes.length === 0 ? <Vacio c={c} texto={gastos.length ? "Este mes no toca pagar ninguno." : "Sin gastos fijos todavía."} /> : delMes.map((g) => fila(g, true))}
      </div>
      {otros.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div className="titulo" style={{ padding: "18px 20px 14px" }}>No tocan este mes</div>
          {otros.map((g) => fila(g, false))}
        </div>
      )}
    </div>
  );
}

function IngresosTab({ c, ingresos, ventas, mes, pendientes, onRegistrar, onSel, sel, onAdd }) {
  const [todos, setTodos] = useState(false);
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState("todo");
  const nq = norm(q);
  // Ingresos propios + ventas de Revive Lab (si está conectado), en una sola lista
  const filas = [
    ...ingresos.map((i) => ({ k: "i" + i.id, tipo: "ingreso", id: i.id, fecha: i.fecha, titulo: i.descripcion || "Ingreso", monto: i.monto, recurrente: i.recurrente })),
    ...(ventas || []).map((v) => ({ k: "v" + v.id, tipo: "venta", id: v.id, fecha: v.fecha, titulo: v.detalle, monto: v.dinero, ganancia: v.ganancia, costo: v.costo, revive: true })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const lista = filas
    .filter((f) => nq || todos || f.fecha.slice(0, 7) === mes)
    .filter((f) => filtro === "todo" || (filtro === "revive" ? f.revive : !f.revive))
    .filter((f) => !nq || norm(f.titulo + (f.revive ? " revive lab venta" : "")).includes(nq));
  const deRevive = lista.filter((f) => f.revive);
  const total = sum(lista.map((f) => f.monto));
  const mesTxt = mesLabel(mes).split(" ")[0].toLowerCase();
  const etiquetaTotal = nq ? "Total encontrado" : todos ? "Total histórico" : "Total del mes";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Cifras c={c} items={ventas ? [
        { l: etiquetaTotal, v: fmt(total), col: c.green },
        { l: "Ventas Revive Lab", v: fmt(sum(deRevive.map((f) => f.monto))) },
        { l: "Ganancia de las ventas", v: fmt(sum(deRevive.map((f) => f.ganancia))), col: c.green },
      ] : [{ l: etiquetaTotal, v: fmt(total), col: c.green }, { l: "Registros", v: String(lista.length) }]} />

      {pendientes.length > 0 && (
        <section className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "18px 20px 14px", flexWrap: "wrap" }}>
            <div>
              <div className="titulo">Recurrentes por registrar</div>
              <div className="sub" style={{ marginTop: 2 }}>Se repiten cada mes y faltan en {mesTxt}.</div>
            </div>
            {pendientes.length > 1 && <button className="btn" onClick={() => onRegistrar(pendientes)}><Check size={14} /> Registrar todos</button>}
          </div>
          {pendientes.map((i) => (
            <div key={i.id} className="row" style={{ cursor: "default" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <Repeat size={16} color={c.green} style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>{i.descripcion || "Ingreso"}</div>
                  <div style={{ fontSize: 12, color: c.muted }}>{fmt(i.monto)} · el día {Number(i.fecha.slice(8, 10))}</div>
                </div>
              </div>
              <button className="btn ghost" style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => onRegistrar([i])}>Registrar</button>
            </div>
          ))}
        </section>
      )}

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <CabeceraLista c={c} titulo="Ingresos" onAdd={onAdd} extra={
          !nq && <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => setTodos(!todos)}>{todos ? "Solo este mes" : "Ver todos"}</button>
        } />
        <div className="filtros">
          {ventas && <Segmentos value={filtro} onChange={setFiltro} opciones={[["todo", "Todo"], ["revive", "Revive Lab"], ["otros", "Otros"]]} />}
          <Buscador value={q} onChange={setQ} ph="Buscar ingreso o venta" />
        </div>
        {lista.length === 0 ? <Vacio c={c} texto={nq || filtro !== "todo" ? "Nada coincide con el filtro." : todos ? "Sin ingresos registrados." : "Sin ingresos este mes."} /> : lista.map((f) => {
          const neg = f.monto < 0;
          return (
            <div key={f.k} className={`row ${sel?.tipo === f.tipo && sel.id === f.id ? "sel" : ""}`} onClick={() => onSel(f.tipo, f.id)}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: f.revive ? c.accentSoft : c.greenSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {f.revive ? <Store size={16} color={c.accent} /> : <ArrowUpRight size={17} color={c.green} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 500, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.titulo}</span>
                    {f.recurrente && <Repeat size={12} color={c.muted} aria-label="Recurrente" style={{ flexShrink: 0 }} />}
                  </div>
                  <div style={{ fontSize: 12, color: c.muted }}>
                    {fechaCL(f.fecha)}{f.revive ? ` · Revive Lab · invertiste ${fmt(f.costo)} · ganaste ${fmt(f.ganancia)}` : ""}
                  </div>
                </div>
              </div>
              <div style={{ fontWeight: 700, color: neg ? c.red : c.green, whiteSpace: "nowrap" }}>{neg ? "−" : "+"}{fmt(Math.abs(f.monto))}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ───────────────────────── Negocio (Revive Lab) ─────────────────────────
// Fondos: tu plata real y cómo se reparte (para todos; las ventas de Revive Lab se suman si está conectado)
function FondosTab({ c, neg, movimientos, mes, base, conNegocio, onSel, sel, setModal, acciones }) {
  const mesTxt = mesLabel(mes).split(" ")[0].toLowerCase();
  const movMes = movimientos.filter((m) => m.fecha.slice(0, 7) === mes);
  const sinFondos = neg.fondos.length === 0;
  const fila = (activa) => `row ${activa ? "sel" : ""}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <CuadreCard c={c} neg={neg} acciones={acciones} />

      {conNegocio && !sinFondos && neg.pendientes.length > 0 && <VentasPorDecidir c={c} neg={neg} onDecidir={acciones.decidirVentas} onSel={onSel} />}

      {sinFondos ? (
        <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="titulo">Arma tus fondos</div>
          <div className="sub" style={{ lineHeight: 1.6 }}>
            {conNegocio
              ? "Tu plata se divide en fondos con un porcentaje. Sugerencia: Reinversión 50%, Gastos del negocio 10%, Deudas 10%, Ahorro 20% y 10% libre para ti. Después lo cambias como quieras."
              : "Tu plata se divide en fondos con un porcentaje. Sugerencia: Para gastar 60%, Ahorro 20%, Emergencia 10% y Deudas 10%. Después lo cambias como quieras."}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn" onClick={acciones.repartoSugerido}><Check size={14} /> Usar el sugerido</button>
            <button className="btn ghost" onClick={() => setModal("reparto")}><Pencil size={14} /> Armar el mío</button>
          </div>
        </section>
      ) : (
        <section className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, padding: "18px 20px 14px", flexWrap: "wrap" }}>
            <div>
              <div className="titulo">Fondos</div>
              <div className="sub" style={{ marginTop: 2 }}>
                {neg.cuadre ? "Saldo según tu plata real" : conNegocio ? "Saldo de las ventas que agregaste" : "Declara tu plata real arriba para ver cuánto hay en cada uno"}
                {conNegocio && (base === "costo_ganancia" ? ` · en ventas: lo invertido vuelve a ${neg.fondoCosto?.nombre || "reinversión"}` : ` · en ventas: % de ${base === "ganancia" ? "la ganancia" : "la venta completa"}`)}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => setModal("reparto")}><Pencil size={14} /> Reparto</button>
              <button className="btn" style={{ padding: "8px 12px" }} onClick={() => setModal("negocioMov")}><Minus size={14} /> Usar</button>
            </div>
          </div>
          {neg.pctTotal !== 100 && (
            <div style={{ margin: "0 20px 12px", padding: "10px 12px", borderRadius: 10, background: c.amberSoft, color: c.amber, fontSize: 13 }}>
              Los porcentajes suman {neg.pctTotal}%, no 100%. Corrige el reparto para que cuadre.
            </div>
          )}
          {neg.fondos.map((f) => (
            <div key={f.id} className="row" style={{ cursor: "default", alignItems: "flex-start" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: f.personal ? c.greenSoft : c.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {f.personal ? <Wallet size={16} color={c.green} /> : <PiggyBank size={16} color={c.accent} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {f.nombre} <span className="pill" style={{ background: c.card2, color: c.muted }}>{f.porcentaje}%{neg.fondoCosto?.id === f.id ? " + costo" : ""}</span>
                  </div>
                  <div style={{ fontSize: 12, color: c.muted, marginTop: 2 }}>
                    {f.personal
                      ? neg.cuadre ? "Tu plata libre: lo que no está apartado en otros fondos" : `Libre para gastar · +${fmt(f.asignadoMes)} en ${mesTxt}`
                      : `+${fmt(f.asignadoMes)} en ${mesTxt}${f.usadoMes ? ` · usaste ${fmt(f.usadoMes)}` : ""}`}
                  </div>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: "nowrap", color: f.saldo < 0 ? c.red : f.personal ? c.green : c.ink }}>{f.saldo < 0 ? "−" : ""}{fmt(Math.abs(f.saldo))}</div>
                <div style={{ fontSize: 11, color: c.muted }}>disponible</div>
              </div>
            </div>
          ))}
          {neg.sinAsignar != null && (
            <div className="row" style={{ cursor: "default" }}>
              <div className="sub">Plata sin fondo asignado (no tienes un fondo marcado como libre para ti)</div>
              <div style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{fmt(neg.sinAsignar)}</div>
            </div>
          )}
        </section>
      )}

      {/* Usos de los fondos */}
      <section className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "18px 20px 14px", gap: 8 }}>
          <div className="titulo">Usos de los fondos en {mesTxt}</div>
          {!sinFondos && <button className="icon-btn" style={{ fontSize: 13, gap: 6 }} onClick={() => setModal("negocioMov")}><Plus size={14} /> Registrar</button>}
        </div>
        {movMes.length === 0 ? <Vacio c={c} texto="Cuando uses plata de un fondo (compra de stock, pagar una deuda, sacar de tu ahorro…), regístralo aquí: baja del fondo y de lo que te queda en el mes." /> : movMes.map((m) => (
          <div key={m.id} className={fila(sel?.tipo === "negocioMov" && sel.id === m.id)} onClick={() => onSel("negocioMov", m.id)}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{m.tipo === "sueldo" ? "Tu sueldo" : m.descripcion || "Uso de fondo"}</div>
              <div style={{ fontSize: 12, color: c.muted }}>{fechaCL(m.fecha)} · {neg.nombreDe(m.fondo_id)}{m.tipo === "sueldo" ? " → tu plata libre" : ""}</div>
            </div>
            <div style={{ fontWeight: 700, color: m.tipo === "sueldo" ? c.accent : c.red, whiteSpace: "nowrap" }}>{m.tipo === "sueldo" ? "" : "−"}{fmt(m.monto)}</div>
          </div>
        ))}
      </section>
    </div>
  );
}

function NegocioTab({ c, neg, ventas, inventario, metas, mes, sueldo, onSel, sel, setModal, acciones, irFondos }) {
  const mesTxt = mesLabel(mes).split(" ")[0].toLowerCase();
  const ventasMes = ventas.filter((v) => v.fecha.slice(0, 7) === mes);
  const sinFondos = neg.fondos.length === 0;
  const fila = (activa) => `row ${activa ? "sel" : ""}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Cifras c={c} items={[
        { l: "Vendiste en " + mesTxt, v: fmt(sum(ventasMes.map((v) => v.total))) },
        { l: "Invertido en lo vendido", v: fmt(sum(ventasMes.map((v) => v.costo))) },
        { l: `Ganancia (${margenDe(sum(ventasMes.map((v) => v.ganancia)), sum(ventasMes.map((v) => v.total)))}%)`, v: fmt(sum(ventasMes.map((v) => v.ganancia))), col: c.green },
        { l: "Libre para ti", v: fmt(neg.personalDe(mes)), col: c.accent },
      ]} />

      {!sinFondos && <SueldoCard c={c} neg={neg} sueldo={sueldo} acciones={acciones} setModal={setModal} />}

      {!sinFondos && neg.pendientes.length > 0 && (
        <button className="card" onClick={irFondos} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", textAlign: "left", color: c.ink, fontFamily: "inherit", fontSize: 14 }}>
          <PiggyBank size={18} color={c.amber} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>Tienes {neg.pendientes.length} venta{neg.pendientes.length > 1 ? "s" : ""} por repartir en tus fondos.</span>
          <ChevronRight size={16} color={c.muted} />
        </button>
      )}
      {sinFondos && (
        <button className="card" onClick={irFondos} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", textAlign: "left", color: c.ink, fontFamily: "inherit", fontSize: 14 }}>
          <PiggyBank size={18} color={c.accent} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>Arma tus fondos para repartir cada venta (pestaña Fondos).</span>
          <ChevronRight size={16} color={c.muted} />
        </button>
      )}

      <Rentabilidad c={c} ventas={ventas} />

      {inventario && <Inventario c={c} inv={inventario} />}

      {/* Metas del negocio */}
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 8 }}>
          <div className="titulo">Metas del negocio</div>
          <button className="icon-btn" style={{ fontSize: 13, gap: 6 }} onClick={() => setModal("negocioMeta")}><Plus size={14} /> Nueva</button>
        </div>
        {metas.length === 0 ? (
          <div className="sub">Ej. "Estación de soldadura $150.000" llenándose con el fondo de Ahorro.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {metas.map((m) => {
              const juntado = m.fondo_id ? Math.max(0, Math.min(m.monto_objetivo, neg.saldoDe(m.fondo_id))) : 0;
              const pct = Math.round((juntado / m.monto_objetivo) * 100);
              const ok = pct >= 100;
              return (
                <button key={m.id} className="stat" style={{ gap: 6, outline: sel?.tipo === "negocioMeta" && sel.id === m.id ? `2px solid ${c.accent}` : "none", borderRadius: 8 }} onClick={() => onSel("negocioMeta", m.id)}>
                  <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                    <span style={{ fontWeight: 600 }}>{m.nombre}</span>
                    <span style={{ color: ok ? c.green : c.muted }}>{ok ? "Alcanzada" : pct + "%"}</span>
                  </span>
                  <Barra c={c} pct={pct} color={ok ? c.green : c.accent} />
                  <span className="sub">{fmt(juntado)} de {fmt(m.monto_objetivo)} · {m.fondo_id ? "fondo " + neg.nombreDe(m.fondo_id) : "sin fondo asignado"}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Ventas del mes */}
      <section className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div className="titulo" style={{ padding: "18px 20px 14px" }}>Ventas de {mesTxt}</div>
        {ventasMes.length === 0 ? <Vacio c={c} texto="Sin ventas este mes en Revive Lab." /> : ventasMes.map((v) => (
          <div key={v.id} className={fila(sel?.tipo === "venta" && sel.id === v.id)} onClick={() => onSel("venta", v.id)}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <div style={{ width: 36, height: 36, borderRadius: 10, background: c.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <Store size={16} color={c.accent} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.detalle}</div>
                <div style={{ fontSize: 12, color: c.muted }}>
                  {fechaCL(v.fecha)} · invertiste {fmt(v.costo)} · ganaste {fmt(v.ganancia)} ({margenDe(v.ganancia, v.total)}%)
                  {!sinFondos && <> · <EstadoVentaTxt c={c} e={neg.estadoDe(v)} /></>}
                </div>
              </div>
            </div>
            <div style={{ fontWeight: 700, color: v.dinero < 0 ? c.red : c.green, whiteSpace: "nowrap" }}>{v.dinero < 0 ? "−" : "+"}{fmt(Math.abs(v.dinero))}</div>
          </div>
        ))}
      </section>

    </div>
  );
}

// Detalle completo de una venta: cada producto con lo invertido, piezas del PC o datos de compra del notebook
function DetalleVenta({ c, v, neg, onDecidir }) {
  const hayFondos = neg.fondos.length > 0;
  const reparto = hayFondos ? neg.repartoDe(v) : null;
  const e = neg.estadoDe(v);
  const sub = { fontSize: 12, color: c.muted, lineHeight: 1.5 };
  const linea = { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: c.muted, padding: "2px 0" };
  return (
    <div style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div style={{ fontSize: 12, color: c.muted, marginBottom: 8 }}>Productos</div>
        {v.items.map((it, k) => (
          <div key={k} style={{ padding: "10px 0", borderTop: `1px solid ${c.line}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, fontWeight: 600 }}>
              <span style={{ minWidth: 0 }}>{it.cantidad > 1 ? it.cantidad + "× " : ""}{it.nombre}</span>
              <span style={{ whiteSpace: "nowrap" }}>{fmt(it.venta)}</span>
            </div>
            <div style={sub}>
              {[it.tipo === "pc" ? "PC armado" : it.tipo === "notebook" ? "Notebook" : it.categoria || "Pieza",
                "invertiste " + fmt(it.costo), "ganaste " + fmt(it.ganancia) + " (" + margenDe(it.ganancia, it.venta) + "%)"].join(" · ")}
            </div>
            {it.componentes?.length > 0 && (
              <div style={{ marginTop: 6, paddingLeft: 10, borderLeft: `2px solid ${c.line}` }}>
                {it.componentes.map((p, j) => (
                  <div key={j} style={linea}><span>{p.cantidad > 1 ? p.cantidad + "× " : ""}{p.nombre}{p.categoria ? ` (${p.categoria})` : ""}</span><span style={{ whiteSpace: "nowrap" }}>{fmt(p.costo)}</span></div>
                ))}
                {sum(it.componentes.map((p) => p.costo)) !== it.costo && (
                  <div style={{ fontSize: 11, color: c.muted, marginTop: 4 }}>Costo de cada pieza según tu inventario hoy; el costo de la venta quedó fijado el día que vendiste.</div>
                )}
              </div>
            )}
            {it.compra && (
              <div style={{ marginTop: 6, paddingLeft: 10, borderLeft: `2px solid ${c.line}` }}>
                <div style={linea}><span>Lo compraste{it.compra.compradoEn ? " en " + it.compra.compradoEn : ""}{it.compra.fechaCompra ? " el " + fechaCL(it.compra.fechaCompra) : ""}</span><span>{fmt(it.compra.pagado)}</span></div>
                {it.compra.otros > 0 && <div style={linea}><span>Otros gastos</span><span>{fmt(it.compra.otros)}</span></div>}
                {it.compra.repuestos.map((p, j) => (
                  <div key={j} style={linea}><span>Repuesto: {p.nombre}</span><span>{fmt(p.costo)}</span></div>
                ))}
                {it.compra.retirado > 0 && <div style={linea}><span>Piezas que le sacaste al inventario</span><span>−{fmt(it.compra.retirado)}</span></div>}
              </div>
            )}
          </div>
        ))}
        {v.ajuste !== 0 && (
          <div style={{ ...linea, fontSize: 13, borderTop: `1px solid ${c.line}`, paddingTop: 8 }}>
            <span>{v.ajuste < 0 ? "Descuento" : "Recargo"} (precio lista {fmt(v.subtotal)})</span><span>{v.ajuste < 0 ? "−" : "+"}{fmt(Math.abs(v.ajuste))}</span>
          </div>
        )}
      </div>

      {v.partePago.length > 0 && (
        <div>
          <div style={{ fontSize: 12, color: c.muted, marginBottom: 6 }}>Recibiste como parte de pago</div>
          {v.partePago.map((r, j) => (
            <div key={j} style={{ ...linea, fontSize: 13 }}><span>{r.cantidad > 1 ? r.cantidad + "× " : ""}{r.nombre}</span><span>{fmt(r.valor)}</span></div>
          ))}
        </div>
      )}

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 12, color: c.muted }}>{e.estado === "aplicada" ? "Agregado a tus fondos" : "Cuánto iría a cada fondo"}</span>
          {hayFondos && <EstadoVentaTxt c={c} e={e} />}
        </div>
        {reparto ? reparto.map((x) => (
          <div key={x.fondo.id} style={{ ...linea, fontSize: 13, color: c.ink }}><span>{x.fondo.nombre} ({x.fondo.porcentaje}%)</span><span style={{ fontWeight: 600 }}>{fmt(x.monto)}</span></div>
        )) : <div style={sub}>Todavía no armas el reparto (pestaña Negocio).</div>}
        {hayFondos && (e.bloqueada ? (
          <div style={{ ...sub, marginTop: 8 }}>{e.estado === "cuadre" ? "Esta venta ya estaba incluida en la plata que declaraste en tu cuadre." : "Se decidió antes de tu último cuadre, así que ya no se cambia."}</div>
        ) : (
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            {e.estado !== "aplicada" && <button className="btn" style={{ padding: "8px 12px" }} onClick={() => onDecidir([v.id], "aplicada")}><Check size={14} /> Agregar a los fondos</button>}
            {e.estado === "pendiente" && <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => onDecidir([v.id], "omitida")}><X size={14} /> No agregar</button>}
            {e.estado !== "pendiente" && <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => onDecidir([v.id], null)}><Undo2 size={14} /> Deshacer</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Regla simple con respaldo (Drexler, Fischer y Schoar, 2014): sueldo fijo y no mezclar la plata del negocio con la personal
function SueldoCard({ c, neg, sueldo, acciones, setModal }) {
  const [editar, setEditar] = useState(false);
  const [v, setV] = useState(sueldo ? String(sueldo) : "");
  const hoy = mesKey(new Date());
  const sacado = neg.sueldoDe(hoy);
  const guardar = async (e) => {
    e.preventDefault();
    const n = Math.max(0, Math.round(Number(v)) || 0);
    if (await acciones.guardarSueldo(n)) setEditar(false);
  };
  const form = (
    <form onSubmit={guardar} style={{ display: "flex", gap: 8, marginTop: 12 }}>
      <input type="number" inputMode="numeric" min={0} placeholder="Tu sueldo al mes" value={v} onChange={(e) => setV(e.target.value)} aria-label="Sueldo mensual" />
      <button className="btn"><Check size={14} /> Guardar</button>
      {sueldo > 0 && <button type="button" className="btn ghost" onClick={() => setEditar(false)}>Cancelar</button>}
    </form>
  );
  return (
    <section className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <BadgeDollarSign size={17} color={c.accent} />
        <div className="titulo">Tu sueldo de Revive Lab</div>
      </div>
      {!sueldo || editar ? (
        <>
          <div className="sub" style={{ marginTop: 6, lineHeight: 1.5 }}>
            Págate un monto fijo al mes y no saques plata del negocio para otras cosas. En un estudio con microemprendedores, esta regla simple mejoró sus registros y sus ingresos más que un curso de contabilidad tradicional.
          </div>
          {form}
        </>
      ) : (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginTop: 10 }}>
            <span style={{ fontSize: 22, fontWeight: 700 }}>{fmt(sueldo)}<span className="sub"> al mes</span></span>
            <span className="sub">sacaste {fmt(sacado)} este mes</span>
          </div>
          <div style={{ margin: "10px 0 6px" }}><Barra c={c} pct={(sacado / sueldo) * 100} color={sacado > sueldo ? c.amber : c.green} /></div>
          {sacado > sueldo && <div style={{ fontSize: 13, color: c.amber }}>Sacaste {fmt(sacado - sueldo)} más que tu sueldo. Trata de que el negocio no pague gastos personales.</div>}
          {neg.pctPersonal > 0 && (
            <div className="sub" style={{ fontSize: 12, lineHeight: 1.5, marginTop: 6 }}>
              Ojo: tu reparto también manda {neg.pctPersonal}% de cada venta a ti. Con sueldo fijo, conviene dejar esa parte en 0% para no pagarte dos veces.
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button className="btn" style={{ padding: "8px 12px" }} disabled={!neg.usables.length} onClick={() => setModal("negocioSueldo")}><Wallet size={14} /> Sacar sueldo</button>
            <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => { setV(String(sueldo)); setEditar(true); }}><Pencil size={14} /> Cambiar</button>
          </div>
        </>
      )}
    </section>
  );
}

function Rentabilidad({ c, ventas }) {
  const [periodo, setPeriodo] = useState("3m");
  const desde = addMes(mesKey(new Date()), -2);
  const filas = rentabilidad(periodo === "3m" ? ventas.filter((v) => v.fecha.slice(0, 7) >= desde) : ventas);
  const max = Math.max(1, ...filas.map((f) => f.ganancia));
  return (
    <section className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Trophy size={17} color={c.accent} />
          <div className="titulo">Qué te deja más plata</div>
        </div>
        <Segmentos value={periodo} onChange={setPeriodo} opciones={[["3m", "3 meses"], ["todo", "Todo"]]} />
      </div>
      {filas.length === 0 ? <div className="sub">Sin ventas en este periodo.</div> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {filas.map((f, i) => (
            <div key={f.k} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
                <span style={{ fontWeight: 600 }}>{i === 0 ? "🏆 " : ""}{f.k} <span className="sub">({f.unidades})</span></span>
                <span style={{ fontWeight: 700, color: f.ganancia < 0 ? c.red : c.green, whiteSpace: "nowrap" }}>{fmt(f.ganancia)}</span>
              </div>
              <Barra c={c} pct={(Math.max(0, f.ganancia) / max) * 100} color={i === 0 ? c.green : c.accent} />
              <span className="sub" style={{ fontSize: 12 }}>Vendiste {fmt(f.venta)} · invertiste {fmt(f.costo)} · margen {margenDe(f.ganancia, f.venta)}%</span>
            </div>
          ))}
          <div className="sub" style={{ fontSize: 12, lineHeight: 1.5 }}>Lo que más ganancia te deja es lo que más conviene comprar y tener en stock. Un margen alto con pocas unidades puede ser una oportunidad para vender más de eso.</div>
        </div>
      )}
    </section>
  );
}

// Meta principal: enfocarse en una sola meta ayuda a ahorrar más (Soman y Zhao, 2011)
function MetaPrincipal({ c, m, gastoMensual, hayMetas, onAportar, onIrMetas, acciones }) {
  if (!m) {
    if (!hayMetas) return null;
    return (
      <button className="card" onClick={onIrMetas} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 18px", cursor: "pointer", textAlign: "left", color: c.ink, fontFamily: "inherit", fontSize: 14 }}>
        <Star size={18} color={c.amber} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1 }}>Elige una meta principal: enfocarse en una sola ayuda a ahorrar más.</span>
        <ChevronRight size={16} color={c.muted} />
      </button>
    );
  }
  const falta = Math.max(0, m.monto_objetivo - m.monto_actual);
  const pct = Math.min(100, Math.round((m.monto_actual / m.monto_objetivo) * 100));
  const cuota = cuotaMeta(m);
  const semanal = gastoMensual > 0 ? gastoMensual / (52 / 12) : 0;
  const semanas = m.emergencia && semanal ? Math.floor(m.monto_actual / semanal) : null;
  const unMesListo = m.emergencia && gastoMensual > 0 && m.monto_actual >= gastoMensual && m.monto_objetivo < gastoMensual * 3;
  return (
    <section className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {m.emergencia ? <ShieldCheck size={17} color={c.green} /> : <Star size={17} color={c.amber} />}
          <div className="titulo">{m.nombre}</div>
        </div>
        <span className="sub">{pct}%</span>
      </div>
      <div style={{ margin: "12px 0 8px" }}><Barra c={c} pct={pct} color={pct >= 100 ? c.green : c.accent} /></div>
      <div className="sub" style={{ lineHeight: 1.6 }}>
        {pct >= 100 ? "¡Meta cumplida!" : <>Llevas {fmt(m.monto_actual)} de {fmt(m.monto_objetivo)}; te faltan <b style={{ color: c.ink }}>{fmt(falta)}</b>.</>}
        {semanas != null && <> Hoy cubre <b style={{ color: c.ink }}>{semanas} semana{semanas === 1 ? "" : "s"}</b> de tus gastos.</>}
      </div>
      {pct < 100 && (
        <div style={{ fontSize: 14, marginTop: 8 }}>
          {cuota != null
            ? <>Para llegar el {fechaCL(m.fecha_objetivo)}, aparta <b>{fmt(cuota)}</b> este mes.</>
            : <span className="sub">Ponle fecha (lápiz en el detalle) y te digo cuánto apartar al mes.</span>}
        </div>
      )}
      {unMesListo && (
        <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, background: c.greenSoft, fontSize: 13, color: c.ink, lineHeight: 1.5 }}>
          Ya juntaste un mes de gastos. El siguiente paso recomendado es llegar a 3 meses.
          <div><button className="btn ghost" style={{ marginTop: 8, padding: "6px 12px", fontSize: 13 }} onClick={() => acciones.subirEmergencia(m, 3)}>Subir meta a 3 meses ({fmt(Math.ceil((gastoMensual * 3) / 1000) * 1000)})</button></div>
        </div>
      )}
      <div style={{ marginTop: 12 }}><button className="btn" style={{ padding: "8px 14px" }} onClick={() => onAportar(m)}><Plus size={14} /> Aportar</button></div>
    </section>
  );
}

function SugerenciaEmergencia({ c, gastoMensual, onCrear }) {
  return (
    <section className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ShieldCheck size={17} color={c.green} />
        <div className="titulo">Arma tu fondo de emergencia</div>
      </div>
      <div className="sub" style={{ marginTop: 8, lineHeight: 1.6 }}>
        Un mes de tus gastos es aprox. <b style={{ color: c.ink }}>{fmt(gastoMensual)}</b>. Los estudios muestran que tener cerca de un mes de ingresos ahorrado baja bastante el riesgo de pasar apuros cuando aparece un imprevisto.
      </div>
      <button className="btn" style={{ marginTop: 12, padding: "8px 14px" }} onClick={onCrear}><Plus size={14} /> Crear meta de {fmt(Math.ceil(gastoMensual / 1000) * 1000)}</button>
    </section>
  );
}

// Recordatorio de gastos grandes que vienen (Karlan et al.: recordar un gasto puntual aumenta el ahorro)
function SeViene({ c, lista }) {
  return (
    <section className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "18px 20px 12px" }}>
        <CalendarClock size={17} color={c.amber} />
        <div className="titulo">Se viene</div>
      </div>
      {lista.map(({ g, prox, meses, porMes }) => (
        <div key={g.id} className="row" style={{ cursor: "default" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{g.nombre}</div>
            <div style={{ fontSize: 12, color: c.muted }}>{mesLabel(prox)} · en {meses} mes{meses > 1 ? "es" : ""}{meses > 1 ? ` · aparta ${fmt(porMes)} al mes` : " · aparta todo este mes"}</div>
          </div>
          <div style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{fmt(g.monto)}</div>
        </div>
      ))}
    </section>
  );
}

function EstadoVentaTxt({ c, e }) {
  const m = {
    pendiente: ["Por decidir", c.amber],
    aplicada: ["En fondos", c.green],
    omitida: ["No agregada", c.muted],
    cuadre: ["Incluida en cuadre", c.muted],
  }[e.estado];
  return <span style={{ color: m[1], fontWeight: 600, fontSize: 12 }}>{m[0]}</span>;
}

// Tu plata real: la declaras y la app la reparte en los fondos
function CuadreCard({ c, neg, acciones }) {
  const [abierto, setAbierto] = useState(false);
  const [monto, setMonto] = useState("");
  const guardar = async (e) => {
    e.preventDefault();
    const n = Math.round(Number(monto));
    if (!Number.isFinite(n) || monto === "") return;
    if (await acciones.cuadrar(n)) { setMonto(""); setAbierto(false); }
  };
  const k = neg.cuadre;
  const form = (
    <form onSubmit={guardar} style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
      <label className="lbl">¿Cuánta plata tienes ahora en total? (efectivo + cuentas)
        <input type="number" inputMode="numeric" required autoFocus placeholder="Ej. 350000" value={monto} onChange={(e) => setMonto(e.target.value)} />
      </label>
      <div className="sub" style={{ fontSize: 12, lineHeight: 1.5 }}>
        Se reparte por los % de tus fondos. Las ventas que tengas por decidir quedan como "incluidas", porque esa plata ya está en lo que declaras.
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn"><Check size={14} /> Guardar cuadre</button>
        {k && <button type="button" className="btn ghost" onClick={() => setAbierto(false)}>Cancelar</button>}
      </div>
    </form>
  );
  return (
    <section className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Scale size={17} color={c.accent} />
        <div className="titulo">Tu plata real</div>
      </div>
      {!k ? (
        <>
          <div className="sub" style={{ marginTop: 6, lineHeight: 1.5 }}>
            Si lo registrado no calza con lo que tienes (pagos que no anotaste, etc.), declara tu plata de hoy y la app la reparte en tus fondos.
          </div>
          {form}
        </>
      ) : (
        <>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-.02em", marginTop: 10, color: neg.plataHoy < 0 ? c.red : c.ink }}>{fmt(neg.plataHoy)}</div>
          <div className="sub" style={{ lineHeight: 1.6 }}>
            Cuadraste {fmt(k.monto)} el {fechaCL(isoLocal(new Date(k.created_at)))}. Desde entonces: +{fmt(neg.movimientoDesdeCuadre.entradas)} entró, −{fmt(neg.movimientoDesdeCuadre.salidas)} salió.
          </div>
          {abierto ? form : (
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => setAbierto(true)}><Scale size={14} /> Cuadrar de nuevo</button>
              <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={acciones.deshacerCuadre}><Undo2 size={14} /> Deshacer cuadre</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Ventas que todavía no decides si agregar a los fondos
function VentasPorDecidir({ c, neg, onDecidir, onSel }) {
  const lista = neg.pendientes;
  return (
    <section className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "18px 20px 14px", flexWrap: "wrap" }}>
        <div>
          <div className="titulo">Ventas por repartir ({lista.length})</div>
          <div className="sub" style={{ marginTop: 2 }}>Mira cuánto iría a cada fondo y decide si lo agregas.</div>
        </div>
        {lista.length > 1 && (
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => onDecidir(lista.map((v) => v.id), "omitida")}>Ninguna</button>
            <button className="btn" style={{ padding: "8px 12px" }} onClick={() => onDecidir(lista.map((v) => v.id), "aplicada")}><Check size={14} /> Agregar todas</button>
          </div>
        )}
      </div>
      {lista.map((v) => (
        <div key={v.id} style={{ padding: "14px 20px", borderTop: `1px solid ${c.line}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, cursor: "pointer" }} onClick={() => onSel("venta", v.id)}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.detalle}</div>
              <div style={{ fontSize: 12, color: c.muted }}>{fechaCL(v.fecha)} · ganaste {fmt(v.ganancia)}</div>
            </div>
            <div style={{ fontWeight: 700, color: v.dinero < 0 ? c.red : c.green, whiteSpace: "nowrap" }}>{v.dinero < 0 ? "−" : "+"}{fmt(Math.abs(v.dinero))}</div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 6px", margin: "10px 0" }}>
            {neg.repartoDe(v).map((x) => (
              <span key={x.fondo.id} className="pill" style={{ background: x.fondo.personal ? c.greenSoft : c.card2, color: x.fondo.personal ? c.green : c.ink, fontWeight: 500 }}>
                {x.fondo.nombre}: {fmt(x.monto)}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" style={{ padding: "7px 12px", fontSize: 13 }} onClick={() => onDecidir([v.id], "aplicada")}><Check size={14} /> Agregar</button>
            <button className="btn ghost" style={{ padding: "7px 12px", fontSize: 13 }} onClick={() => onDecidir([v.id], "omitida")}><X size={14} /> No agregar</button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Inventario({ c, inv }) {
  const ganancia = inv.venta - inv.costo;
  return (
    <section className="card">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <Package size={17} color={c.accent} />
        <div className="titulo">Plata invertida en inventario</div>
      </div>
      <div className="sub" style={{ marginBottom: 14 }}>Lo que te costó todo lo que todavía no vendes.</div>
      <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-.02em" }}>{fmt(inv.costo)}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
        {inv.grupos.map((g) => (
          <div key={g.k} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
            <span>{g.l} <span style={{ color: c.muted }}>({g.n})</span></span>
            <span style={{ fontWeight: 600 }}>{fmt(g.costo)}</span>
          </div>
        ))}
      </div>
      <div className="sub" style={{ marginTop: 14, lineHeight: 1.5, paddingTop: 12, borderTop: `1px solid ${c.line}` }}>
        Si vendes todo a tus precios: {fmt(inv.venta)}, o sea {fmt(ganancia)} de ganancia.
        {inv.sinPrecio > 0 && ` Ojo: ${inv.sinPrecio} producto${inv.sinPrecio > 1 ? "s" : ""} sin precio de venta, no están en esa cuenta.`}
      </div>
    </section>
  );
}

function RepartoModal({ c, fondos, sugeridos, conNegocio, base: base0, desde: desde0, onGuardar }) {
  const [filas, setFilas] = useState(() =>
    fondos.length
      ? fondos.map((f) => ({ id: f.id, nombre: f.nombre, porcentaje: String(f.porcentaje), personal: f.personal, recibe_costo: f.recibe_costo, usado: f.usado }))
      : sugeridos.map((f) => ({ ...f, porcentaje: String(f.porcentaje) }))
  );
  const [base, setBase] = useState(base0);
  const desde = desde0 || "";
  const [guardando, setGuardando] = useState(false);
  const pct = (f) => Math.max(0, Math.min(100, Math.round(Number(f.porcentaje)) || 0));
  const total = sum(filas.map(pct));
  const valido = total === 100 && filas.length > 0 && filas.every((f) => f.nombre.trim());
  // Fondo que recupera lo invertido (modo costo_ganancia): el marcado, o el primero que no sea personal
  const iCosto = Math.max(0, filas.findIndex((f) => f.recibe_costo) >= 0 ? filas.findIndex((f) => f.recibe_costo) : filas.findIndex((f) => !f.personal));
  const cambiar = (i, cambios) => setFilas((fs) => fs.map((f, k) => (k === i ? { ...f, ...cambios } : f)));
  const quitar = (i) => {
    const f = filas[i];
    if (f.id && f.usado > 0 && !window.confirm(`"${f.nombre}" tiene usos registrados. Si lo quitas, esos usos también se borran. ¿Seguir?`)) return;
    setFilas((fs) => fs.filter((_, k) => k !== i));
  };
  const guardar = async (e) => {
    e.preventDefault();
    if (!valido) return;
    setGuardando(true);
    const ids = new Set(filas.filter((f) => f.id).map((f) => f.id));
    await onGuardar({
      filas: filas.map((f, i) => ({ id: f.id, nombre: f.nombre.trim(), porcentaje: pct(f), personal: !!f.personal, recibe_costo: base === "costo_ganancia" ? i === iCosto : !!f.recibe_costo })),
      borrados: fondos.filter((f) => !ids.has(f.id)).map((f) => f.id),
      base, desde,
    });
    setGuardando(false);
  };

  return (
    <form onSubmit={guardar} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {conNegocio && (
      <label className="lbl">En cada venta de Revive Lab, los % se sacan de
        <select value={base} onChange={(e) => setBase(e.target.value)}>
          <option value="total">La venta completa</option>
          <option value="costo_ganancia">Recuperar lo invertido + repartir la ganancia</option>
          <option value="ganancia">Solo la ganancia</option>
        </select>
        <span style={{ fontSize: 11 }}>{
          base === "total" ? "Se reparte toda la plata que entra por cada venta."
          : base === "costo_ganancia" ? "Lo que te costó el producto vuelve entero al fondo que marques; los % se aplican a la ganancia."
          : "Se reparte solo lo que ganas; lo que costó el producto queda fuera del reparto."}</span>
      </label>
      )}

      {filas.map((f, i) => (
        <div key={f.id || "n" + i} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 12, borderTop: `1px solid ${c.line}` }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 76px 36px", gap: 8, alignItems: "center" }}>
            <input value={f.nombre} placeholder="Nombre del fondo" onChange={(e) => cambiar(i, { nombre: e.target.value })} aria-label="Nombre del fondo" />
            <div style={{ position: "relative" }}>
              <input type="number" inputMode="numeric" min={0} max={100} value={f.porcentaje} onChange={(e) => cambiar(i, { porcentaje: e.target.value })} style={{ paddingRight: 24 }} aria-label="Porcentaje" />
              <span style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: c.muted, fontSize: 14, pointerEvents: "none" }}>%</span>
            </div>
            <button type="button" className="icon-btn" onClick={() => quitar(i)} aria-label="Quitar fondo"><Trash2 size={15} /></button>
          </div>
          <label className="chk" style={{ fontSize: 13, color: c.muted }}>
            <input type="checkbox" checked={!!f.personal} onChange={(e) => cambiar(i, { personal: e.target.checked })} /> Es plata libre para mí (no se aparta para el negocio)
          </label>
          {base === "costo_ganancia" && (
            <label className="chk" style={{ fontSize: 13, color: c.muted }}>
              <input type="radio" name="recibe_costo" checked={i === iCosto} onChange={() => setFilas((fs) => fs.map((x, k) => ({ ...x, recibe_costo: k === i })))}
                style={{ width: 18, height: 18, margin: 0, accentColor: c.accent }} /> Aquí vuelve lo invertido
            </label>
          )}
        </div>
      ))}

      <button type="button" className="btn ghost" onClick={() => setFilas((fs) => [...fs, { nombre: "", porcentaje: "0", personal: false }])}><Plus size={14} /> Agregar fondo</button>

      <div style={{ fontSize: 14, fontWeight: 600, color: total === 100 ? c.green : c.red }}>
        Suma: {total}% {total === 100 ? "✓" : total < 100 ? `(faltan ${100 - total}%)` : `(sobran ${total - 100}%)`}
      </div>

      <div className="sub" style={{ fontSize: 12, lineHeight: 1.5 }}>Si cambias los porcentajes, se recalcula lo que ya agregaste. Para partir de cero con tu plata real, usa "Cuadrar" en la pestaña Negocio.</div>

      <button className="btn" disabled={!valido || guardando}>{guardando ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Guardar reparto</button>
    </form>
  );
}

// Iniciar sesión con la cuenta de Revive Lab (y el código de 2 pasos si la cuenta lo tiene)
function ConectarRevive({ c, revive, rl, onListo }) {
  const [paso, setPaso] = useState(rl.estado === "codigo" ? "codigo" : "login");
  const [email, setEmail] = useState(rl.email || "");
  const [pass, setPass] = useState("");
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  const necesitaCodigo = async () => {
    const { data } = await revive.auth.mfa.getAuthenticatorAssuranceLevel();
    return data?.nextLevel === "aal2" && data.currentLevel !== "aal2";
  };
  const entrar = async (e) => {
    e.preventDefault();
    setCargando(true); setError("");
    try {
      const { error: err } = await revive.auth.signInWithPassword({ email: email.trim(), password: pass });
      if (err) throw err;
      if (await necesitaCodigo()) setPaso("codigo");
      else await onListo();
    } catch (er) {
      setError(traducirRevive(er?.message || String(er)));
    }
    setCargando(false);
  };
  const verificar = async (e) => {
    e.preventDefault();
    setCargando(true); setError("");
    try {
      const { data, error: err } = await revive.auth.mfa.listFactors();
      if (err) throw err;
      const f = (data?.totp || []).find((x) => x.status === "verified");
      if (!f) throw new Error("La cuenta no tiene verificación en dos pasos activa.");
      const { error: err2 } = await revive.auth.mfa.challengeAndVerify({ factorId: f.id, code: codigo.trim() });
      if (err2) throw err2;
      await onListo();
    } catch (er) {
      setError(traducirRevive(er?.message || String(er)));
    }
    setCargando(false);
  };

  return paso === "login" ? (
    <form onSubmit={entrar} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="sub" style={{ lineHeight: 1.5 }}>
        Entra con tu cuenta de <b>Revive Lab</b>. Tus ventas van a aparecer como ingresos, solo en tu perfil. Se leen directo de Revive Lab: no se copian ni se pueden editar desde aquí.
      </div>
      <label className="lbl">Correo de Revive Lab<input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="lbl">Contraseña de Revive Lab<input type="password" required autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {error && <div style={{ fontSize: 13, padding: "10px 12px", borderRadius: 10, background: c.redSoft, color: c.red }}>{error}</div>}
      <button className="btn" disabled={cargando}>{cargando ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} Conectar</button>
    </form>
  ) : (
    <form onSubmit={verificar} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="sub" style={{ lineHeight: 1.5 }}>Tu cuenta de Revive Lab tiene verificación en dos pasos. Escribe el código de 6 dígitos de tu app de códigos.</div>
      <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} autoFocus
        style={{ fontSize: 22, letterSpacing: ".3em", textAlign: "center" }} />
      {error && <div style={{ fontSize: 13, padding: "10px 12px", borderRadius: 10, background: c.redSoft, color: c.red }}>{error}</div>}
      <button className="btn" disabled={cargando || codigo.length !== 6}>{cargando ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Verificar</button>
    </form>
  );
}

function PrestamosTab({ c, prestamos, abonado, saldo, porCobrar, deudas, onToggle, onSel, sel, onAdd }) {
  const [filtro, setFiltro] = useState("todos");
  const [q, setQ] = useState("");
  const nq = norm(q);
  const lista = prestamos
    .filter((p) => filtro === "todos" || (filtro === "debo" ? p.tipo === "debo" : p.tipo !== "debo"))
    .filter((p) => !nq || norm(p.a_quien).includes(nq))
    .sort((a, b) => (a.devuelto === b.devuelto ? b.fecha.localeCompare(a.fecha) : a.devuelto ? 1 : -1));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Cifras c={c} items={[{ l: "Te deben", v: fmt(porCobrar), col: c.amber }, { l: "Debes", v: fmt(deudas), col: deudas > 0 ? c.red : c.ink }]} />
      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <CabeceraLista c={c} titulo="Préstamos" onAdd={onAdd} />
        <div className="filtros">
          <Segmentos value={filtro} onChange={setFiltro} opciones={[["todos", "Todos"], ["preste", "Me deben"], ["debo", "Debo"]]} />
          <Buscador value={q} onChange={setQ} ph="Buscar persona" />
        </div>
        {lista.length === 0 ? <Vacio c={c} texto={prestamos.length ? "Nada coincide con el filtro." : "Sin préstamos registrados."} /> : lista.map((p) => {
          const debo = p.tipo === "debo";
          const ab = abonado[p.id] || 0;
          const s = saldo(p);
          const col = p.devuelto ? c.green : debo ? c.red : c.amber;
          return (
            <div key={p.id} className={`row ${sel?.tipo === "prestamo" && sel.id === p.id ? "sel" : ""}`} onClick={() => onSel("prestamo", p.id)} style={{ flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: p.devuelto ? c.greenSoft : debo ? c.redSoft : c.amberSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {p.devuelto ? <CheckCircle2 size={17} color={col} /> : debo ? <ArrowDownLeft size={17} color={col} /> : <ArrowUpRight size={17} color={col} />}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{p.a_quien}</div>
                  <div style={{ fontSize: 12, color: c.muted }}>
                    {debo ? "Te prestó" : "Le prestaste"} el {fechaCL(p.fecha)}
                    {p.devuelto && p.fecha_devolucion ? ` · cerrado el ${fechaCL(p.fecha_devolucion)}` : ab > 0 ? ` · abonado ${fmt(ab)}` : ""}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: p.devuelto ? c.muted : c.ink, textDecoration: p.devuelto ? "line-through" : "none", whiteSpace: "nowrap" }}>{fmt(p.devuelto ? p.monto : s)}</div>
                  {!p.devuelto && ab > 0 && <div style={{ fontSize: 11, color: c.muted }}>de {fmt(p.monto)}</div>}
                </div>
                <button className="btn ghost" style={{ padding: "6px 12px", fontSize: 12, color: p.devuelto ? c.green : c.muted, borderColor: p.devuelto ? c.green : c.line }}
                  onClick={(e) => { e.stopPropagation(); onToggle(p); }}>
                  {p.devuelto ? <><CheckCircle2 size={13} /> {debo ? "Pagado" : "Devuelto"}</> : debo ? "Marcar pagado" : "Marcar devuelto"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MetasTab({ c, metas, onAportar, onSel, sel, onAdd }) {
  const [aporte, setAporte] = useState({});
  const aportar = async (m) => {
    const v = Math.round(Number(aporte[m.id]));
    if (!v) return;
    if (await onAportar(m, v)) setAporte((a) => ({ ...a, [m.id]: "" }));
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div className="sub" style={{ lineHeight: 1.5 }}>Lo que aportas se descuenta de "Te quedan" en el mes del aporte. Marca una como principal: enfocarse en una sola meta ayuda a ahorrar más.</div>
        <button className="btn" onClick={onAdd}><Plus size={14} /> Nueva meta</button>
      </div>
      {metas.length === 0 ? (
        <div className="card" style={{ color: c.muted, fontSize: 14 }}>Sin metas todavía. Crea la primera.</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
          {metas.map((m) => {
            const pct = (m.monto_actual / m.monto_objetivo) * 100;
            const ok = pct >= 100;
            const activa = sel?.tipo === "meta" && sel.id === m.id;
            return (
              <div key={m.id} className="card" onClick={() => onSel("meta", m.id)} style={{ cursor: "pointer", outline: activa ? `2px solid ${c.accent}` : "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
                <div style={{ alignSelf: "flex-start", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{m.nombre}</div>
                  {(m.principal || m.emergencia || m.fecha_objetivo) && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {m.principal && <span className="pill" style={{ background: c.amberSoft, color: c.amber }}><Star size={11} /> Principal</span>}
                      {m.emergencia && <span className="pill" style={{ background: c.greenSoft, color: c.green }}><ShieldCheck size={11} /> Emergencia</span>}
                      {m.fecha_objetivo && !ok && <span className="pill" style={{ background: c.card2, color: c.muted }}>{fmt(cuotaMeta(m))}/mes</span>}
                    </div>
                  )}
                </div>
                <Ring c={c} pct={pct} size={108} stroke={8} color={ok ? c.green : c.accent2}>
                  <span style={{ fontSize: 22, fontWeight: 700 }}>{Math.min(100, Math.round(pct))}%</span>
                  <span style={{ fontSize: 10, color: c.muted }}>{ok ? "cumplida" : "avance"}</span>
                </Ring>
                <div style={{ fontSize: 13, color: c.muted }}>{fmt(m.monto_actual)} de {fmt(m.monto_objetivo)}</div>
                {!ok ? (
                  <form style={{ display: "flex", gap: 8, width: "100%" }} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); aportar(m); }}>
                    <input type="number" inputMode="numeric" min={1} placeholder="Aportar" value={aporte[m.id] || ""} onChange={(e) => setAporte({ ...aporte, [m.id]: e.target.value })} />
                    <button className="btn ghost">Aportar</button>
                  </form>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: c.green, fontSize: 13, fontWeight: 600 }}><CheckCircle2 size={16} /> Meta cumplida</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Importador (datos de la v1 en localStorage) ─────────────────────────
const LS_PREFIX = "finanzasU:";
const SNIPPET = `copy(JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith("finanzasU:")).map(k=>[k,JSON.parse(localStorage.getItem(k))]))))`;

function leerLocal() {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(LS_PREFIX));
    if (!keys.length) return null;
    const obj = {};
    keys.forEach((k) => { try { obj[k] = JSON.parse(localStorage.getItem(k)); } catch { /* ignorar */ } });
    return obj;
  } catch {
    return null;
  }
}

function leerPersona(obj, i) {
  const g = (k) => obj[LS_PREFIX + k] ?? null;
  let r = { gastosFijos: g(`gastosFijos:${i}`), estadoPagos: g(`estadoPagos:${i}`), ingresos: g(`ingresos:${i}`), metas: g(`metas:${i}`), prestamos: g(`prestamos:${i}`) };
  if (i === 0 && !r.gastosFijos && !r.estadoPagos && !r.ingresos && !r.metas) {
    r = { gastosFijos: g("gastosFijos"), estadoPagos: g("estadoPagos"), ingresos: g("ingresos"), metas: g("metas"), prestamos: null };
  }
  return {
    gastosFijos: Array.isArray(r.gastosFijos) ? r.gastosFijos : [],
    estadoPagos: r.estadoPagos && typeof r.estadoPagos === "object" ? r.estadoPagos : {},
    ingresos: Array.isArray(r.ingresos) ? r.ingresos : [],
    metas: Array.isArray(r.metas) ? r.metas : [],
    prestamos: Array.isArray(r.prestamos) ? r.prestamos : [],
  };
}

function ImportarModal({ c, tieneDatos, onImport, onClose }) {
  const local = useMemo(leerLocal, []);
  const [obj, setObj] = useState(local);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [estado, setEstado] = useState(null);
  const [copiado, setCopiado] = useState(false);

  const cargarTexto = () => {
    try {
      const o = JSON.parse(texto.trim());
      if (!o || typeof o !== "object" || !Object.keys(o).some((k) => k.startsWith(LS_PREFIX))) throw new Error();
      setObj(o);
      setError("");
    } catch {
      setError("Eso no parece la exportación de la app anterior. Revisa que copiaste todo.");
    }
  };

  const importar = async (i) => {
    if (tieneDatos && !window.confirm("Tu cuenta ya tiene datos. Lo importado se SUMA a lo que hay (puede duplicar registros). ¿Seguir?")) return;
    setEstado("importando");
    setError("");
    try {
      const r = await onImport(leerPersona(obj, i));
      setEstado(r);
    } catch (e) {
      setEstado(null);
      setError("Falló la importación: " + e.message);
    }
  };

  if (estado && estado !== "importando") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, color: c.green, fontWeight: 600 }}><CheckCircle2 size={18} /> Importación lista</div>
        <div style={{ fontSize: 14, color: c.muted, lineHeight: 1.7 }}>
          {estado.gastos} gastos · {estado.pagos} pagos marcados · {estado.ingresos} ingresos · {estado.prestamos} préstamos · {estado.metas} metas
        </div>
        <button className="btn" onClick={onClose}>Cerrar</button>
      </div>
    );
  }

  const personas = obj?.[LS_PREFIX + "config"]?.personas || ["Persona 1", "Persona 2"];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 14 }}>
      {obj ? (
        <>
          <div style={{ color: c.muted }}>{local === obj ? "Encontré datos de la versión anterior en este navegador." : "Datos cargados."} ¿Cuál perfil es el tuyo?</div>
          {personas.map((nombre, i) => {
            const p = leerPersona(obj, i);
            const n = p.gastosFijos.length + p.ingresos.length + p.prestamos.length + p.metas.length;
            return (
              <button key={i} className="btn ghost" disabled={estado === "importando" || n === 0} onClick={() => importar(i)}
                style={{ justifyContent: "space-between", borderRadius: 12, padding: "14px 16px", color: c.ink }}>
                <span style={{ fontWeight: 600 }}>{nombre}</span>
                <span style={{ fontSize: 12, color: c.muted }}>{n === 0 ? "sin datos" : `${p.gastosFijos.length} gastos · ${p.ingresos.length} ingresos · ${p.prestamos.length} préstamos · ${p.metas.length} metas`}</span>
              </button>
            );
          })}
          {estado === "importando" && <div style={{ display: "flex", alignItems: "center", gap: 8, color: c.muted }}><Loader2 size={15} className="spin" /> Subiendo a Supabase…</div>}
        </>
      ) : (
        <>
          <div style={{ color: c.muted, lineHeight: 1.6 }}>
            No encontré datos anteriores en este navegador. Abre la app vieja en el PC, presiona <b>F12 → Consola</b>, pega esta línea y presiona Enter (queda copiado):
          </div>
          <div style={{ position: "relative" }}>
            <code style={{ display: "block", fontSize: 11, background: c.input, border: `1px solid ${c.line}`, borderRadius: 10, padding: "12px 40px 12px 12px", wordBreak: "break-all", color: c.ink }}>{SNIPPET}</code>
            <button className="icon-btn" style={{ position: "absolute", top: 6, right: 6 }} onClick={() => { navigator.clipboard?.writeText(SNIPPET); setCopiado(true); }}>
              {copiado ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div style={{ color: c.muted }}>Después pega aquí el resultado:</div>
          <textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder='{"finanzasU:config": …}' />
          <button className="btn" disabled={!texto.trim()} onClick={cargarTexto}>Cargar datos</button>
        </>
      )}
      {error && <div style={{ fontSize: 13, padding: "10px 12px", borderRadius: 10, background: c.redSoft, color: c.red }}>{error}</div>}
    </div>
  );
}
