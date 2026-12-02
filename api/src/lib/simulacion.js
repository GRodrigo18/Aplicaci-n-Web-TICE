// Datos de simulación para presentar el sistema con todos sus módulos llenos.
// - Todo lo que se crea lleva simulacion = TRUE (y códigos SIM-…), así que se retira sin tocar los datos reales.
// - Los equipos reales NO se modifican: los tickets, mantenimientos y auditorías simulados solo los referencian.
// - Los avisos de los tickets simulados quedan como SIMULADO (no se envían) y el escalamiento automático los ignora.
// - Las cifras se ajustan a los datos reales que ya hay para quedar cerca del post-test del informe:
//   TRI ≈ 1 h, TAI < 3 días, ICI ≈ 90 %, PIR ≥ 95 %, DT ≥ 98 %.
// - La carga y el retiro son una sola transacción con su registro en la bitácora.
const crypto = require('crypto');
const { tx, query } = require('../db');
const { registrar } = require('./bitacora');
const { prioridadItil, diasHabiles } = require('./util');
const { HttpError } = require('./errores');

const META = { TRI: 58, ICI: 90, DT: 98.3 }; // TRI en minutos sobre los últimos 30 días
const SEMANAS = 10;
const MIN = 60000;
const DIA = 24 * 60 * MIN;
const DOMINIO = 'simulacion.local';

const SOLICITANTES = ['Prof. Martín Castro', 'Prof. Rosa Medina', 'Prof. Julio Vargas', 'Prof. Elena Ríos', 'Prof. Andrés Paz',
  'Prof. Lucía Torres', 'Prof. Carlos Huamán', 'Prof. Patricia Salas', 'Biblioteca', 'Secretaría académica',
  'Coordinación de secundaria', 'Coordinación de primaria', 'Dirección', 'Tesorería'];
const correoDe = (nombre) => `${nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^prof\. /, '')
  .replace(/[^a-z ]/g, '').trim().replace(/ +/g, '.')}@${DOMINIO}`;

// Fallas por tipo de equipo: [asunto, categoría, impacto, urgencia, diagnóstico, solución]
const FALLAS = {
  pc: [
    ['La computadora no enciende', 'Hardware', 'MEDIO', 'ALTA', 'Fuente de poder sin salida de voltaje.', 'Se reemplazó la fuente de poder y se probó el encendido.'],
    ['La PC está muy lenta y aparecen ventanas emergentes', 'Software', 'BAJO', 'MEDIA', 'Programas no deseados al inicio y disco al 100 %.', 'Se eliminó el software no deseado, se pasó el antivirus y se limpiaron los programas de inicio.'],
    ['La computadora se reinicia sola', 'Hardware', 'BAJO', 'MEDIA', 'Sobrecalentamiento del procesador por polvo.', 'Limpieza interna y cambio de pasta térmica.'],
    ['No abre el programa de ofimática', 'Software', 'BAJO', 'BAJA', 'Licencia de ofimática desactivada.', 'Se reactivó la licencia institucional y se reparó la instalación.'],
    ['Sin internet en la PC del aula', 'Red e internet', 'MEDIO', 'ALTA', 'Cable de red dañado en el conector.', 'Se reponchó el cable de red y se verificó la conexión.'],
  ],
  laptop: [
    ['La laptop se apaga sola a los pocos minutos', 'Hardware', 'BAJO', 'MEDIA', 'Batería con celdas agotadas.', 'Se cambió la batería y se calibró.'],
    ['Docente bloqueado en la plataforma educativa', 'Cuentas y accesos', 'BAJO', 'ALTA', 'Cuenta bloqueada por intentos fallidos.', 'Se desbloqueó la cuenta y se restableció la contraseña.'],
    ['Instalar el programa de la evaluación en la laptop', 'Software', 'BAJO', 'BAJA', 'Solicitud de instalación.', 'Se instaló y configuró el programa.'],
    ['La laptop no conecta al wifi', 'Red e internet', 'BAJO', 'ALTA', 'Controlador de red desactualizado.', 'Se actualizó el controlador y se volvió a registrar la red.'],
  ],
  proyector: [
    ['El proyector no proyecta imagen, solo pantalla azul', 'Proyección y audio', 'MEDIO', 'ALTA', 'Cable HDMI dañado.', 'Se reemplazó el cable HDMI y se probó con la laptop del aula.'],
    ['El proyector muestra la imagen con manchas', 'Proyección y audio', 'BAJO', 'MEDIA', 'Filtro de aire saturado.', 'Se limpió el filtro y la lente.'],
    ['El proyector se apaga por temperatura', 'Proyección y audio', 'MEDIO', 'MEDIA', 'Ventilador obstruido.', 'Limpieza del ventilador y del filtro.'],
  ],
  impresora: [
    ['La impresora atasca el papel en cada hoja', 'Impresión', 'MEDIO', 'MEDIA', 'Rodillo de arrastre gastado.', 'Se limpió y ajustó el rodillo de arrastre.'],
    ['La impresora no aparece en la red', 'Impresión', 'BAJO', 'MEDIA', 'Cambio de IP por DHCP.', 'Se fijó la IP de la impresora y se reinstaló en las PC.'],
    ['Imprime con rayas', 'Impresión', 'BAJO', 'BAJA', 'Cabezal obstruido.', 'Limpieza de cabezales y alineación.'],
  ],
  red: [
    ['Sin internet en el laboratorio de cómputo', 'Red e internet', 'ALTO', 'ALTA', 'Switch del laboratorio colgado.', 'Se reinició el switch y se revisaron los puertos.'],
    ['El access point del aula no da señal', 'Red e internet', 'MEDIO', 'ALTA', 'Access point sin energía (PoE).', 'Se cambió el inyector PoE.'],
  ],
  monitor: [
    ['El monitor parpadea y se apaga', 'Hardware', 'BAJO', 'MEDIA', 'Cable de video flojo.', 'Se cambió el cable de video.'],
  ],
  otro: [
    ['El equipo no responde', 'Hardware', 'BAJO', 'MEDIA', 'Equipo bloqueado.', 'Se reinició y actualizó el equipo.'],
    ['La pizarra digital no responde al tacto', 'Proyección y audio', 'MEDIO', 'MEDIA', 'Calibración perdida.', 'Se recalibró la pantalla táctil.'],
    ['El parlante del aula no suena', 'Proyección y audio', 'BAJO', 'MEDIA', 'Cable de audio desconectado.', 'Se reconectó y se probó el audio.'],
  ],
};
function grupo(tipo = '') {
  const t = tipo.toLowerCase();
  if (/laptop|port[aá]til|tablet/.test(t)) return 'laptop';
  if (/proyector/.test(t)) return 'proyector';
  if (/impresora|multifuncional/.test(t)) return 'impresora';
  if (/switch|access|router|red/.test(t)) return 'red';
  if (/monitor/.test(t)) return 'monitor';
  if (/computadora|pc|all in one|cpu|servidor/.test(t)) return 'pc';
  return 'otro';
}

// Equipos que se agregan (código SIM-…) solo si hacen falta para la DT y el ICI: [tipo, prefijo, marca, modelo, ambiente]
const EQUIPOS_SIM = [
  ['Laptop', 'LAP', 'Lenovo', 'IdeaPad 3', 'Sala de Profesores'],
  ['Computadora de escritorio', 'PC', 'HP', 'ProDesk 400 G7', 'Laboratorio de Cómputo 1'],
  ['Proyector', 'PRY', 'Epson', 'PowerLite X49', 'Aula 201'],
  ['Tablet', 'TAB', 'Samsung', 'Galaxy Tab A8', 'Biblioteca'],
  ['Monitor', 'MON', 'LG', '22MK430H', 'Laboratorio de Cómputo 2'],
  ['Access point', 'AP', 'TP-Link', 'EAP245', 'Aula 302'],
];

// Generador con semilla: la simulación sale igual cada vez
function azar(semilla) {
  let s = semilla;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

// Fecha en horario escolar de Lima (lunes a viernes, 7:30 a 14:30, UTC-5) `dias` días antes de `ahora`
function horarioEscolar(ahora, dias, r) {
  const d = new Date(ahora.getTime() - dias * DIA);
  while ([0, 6].includes(new Date(d.getTime() - 5 * 60 * MIN).getUTCDay())) d.setTime(d.getTime() - DIA);
  d.setUTCHours(12, 30 + Math.floor(r() * 420), 0, 0);
  return d;
}

async function conteos(c = { query }) {
  const { rows: [n] } = await c.query(
    `SELECT (SELECT count(*) FROM equipos WHERE simulacion)::int AS equipos,
            (SELECT count(*) FROM incidencias WHERE simulacion)::int AS incidencias,
            (SELECT count(*) FROM correos_entrantes WHERE simulacion)::int AS correos,
            (SELECT count(*) FROM notificaciones WHERE simulacion)::int AS notificaciones,
            (SELECT count(*) FROM mantenimientos WHERE simulacion)::int AS mantenimientos,
            (SELECT count(*) FROM auditorias_inventario WHERE simulacion)::int AS auditorias`);
  return { cargada: Object.values(n).some((v) => v > 0), ...n };
}

// Sede donde se simula: la del TICE que la pide, o la sede con más equipos reales
async function sedeObjetivo(c, usuario) {
  if (usuario?.rol === 'TICE' && usuario.sede_id) return usuario.sede_id;
  const { rows: [s] } = await c.query(
    `SELECT s.id FROM sedes s LEFT JOIN equipos e ON e.sede_id = s.id AND NOT e.simulacion
      WHERE s.activa GROUP BY s.id ORDER BY count(e.id) DESC, s.id LIMIT 1`);
  if (!s) throw new HttpError(409, 'No hay sedes registradas');
  return s.id;
}

async function cargar(usuario) {
  return tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(727275)');
    if ((await conteos(c)).cargada) throw new HttpError(409, 'La simulación ya está cargada. Retírela antes de volver a cargarla.');
    const r = azar(2026);
    const ahora = new Date();
    const sedeId = await sedeObjetivo(c, usuario);
    const { rows: [tice] } = await c.query(
      `SELECT * FROM usuarios WHERE activo AND ((rol = 'TICE' AND sede_id = $1) OR rol = 'DIRECTOR')
        ORDER BY (rol = 'TICE') DESC, id LIMIT 1`, [sedeId]);
    if (!tice) throw new HttpError(409, 'La sede no tiene un usuario activo para asignar los tickets');

    // ---------- 1) Equipos: los reales se usan tal cual; se agregan equipos SIM solo para llegar a la DT y el ICI
    const { rows: [eq] } = await c.query(
      `SELECT count(*) FILTER (WHERE e.estado <> 'BAJA')::int AS activos,
              count(*) FILTER (WHERE e.estado <> 'BAJA' AND ee.operativo)::int AS operativos,
              count(*) FILTER (WHERE e.estado <> 'BAJA' AND e.codigo ~ '[0-9]'
                AND coalesce(trim(e.marca), '') <> '' AND coalesce(trim(e.modelo), '') <> ''
                AND coalesce(trim(e.serie), '') <> '' AND coalesce(trim(e.ubicacion), '') <> '')::int AS completos
         FROM equipos e JOIN estados_equipo ee ON ee.codigo = e.estado WHERE e.sede_id = $1`, [sedeId]);
    const faltanDt = Math.max(0, Math.ceil((META.DT / 100 * eq.activos - eq.operativos) / (1 - META.DT / 100)));
    const faltanIci = Math.max(0, Math.ceil((META.ICI / 100 * eq.activos - eq.completos) / (1 - META.ICI / 100)));
    const nuevos = Math.min(Math.max(faltanDt, faltanIci, 12), 180);
    // sin serie (incompletos) los que sobren para que el ICI quede cerca de la meta y no en 100 %
    const incompletos = Math.max(0, Math.min(nuevos, Math.floor(eq.completos + nuevos - (META.ICI / 100) * (eq.activos + nuevos))));
    const { rows: tipos } = await c.query('SELECT id, nombre FROM tipos_equipo');
    const idTipo = (n) => (tipos.find((t) => t.nombre === n) || tipos.find((t) => t.nombre === 'Otro') || tipos[0]).id;
    const ultimaAuditoria = horarioEscolar(ahora, 9, r);
    for (let i = 0; i < nuevos; i++) {
      const [tipo, pref, marca, modelo, ambiente] = EQUIPOS_SIM[i % EQUIPOS_SIM.length];
      const codigo = `SIM-${pref}-${String(Math.floor(i / EQUIPOS_SIM.length) + 1).padStart(3, '0')}`;
      await c.query(
        `INSERT INTO equipos (sede_id, codigo, tipo_id, marca, modelo, serie, fecha_adquisicion, estado, ubicacion, observaciones,
                              propiedad, qr_token, ultima_verificacion, simulacion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'OPERATIVO',$8,'Equipo de simulación (se retira con la simulación)','PROPIO',$9,$10,TRUE)`,
        [sedeId, codigo, idTipo(tipo), marca, modelo, i < incompletos ? null : `SIM${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          `202${4 + (i % 3)}-0${1 + (i % 9)}-15`, ambiente, crypto.randomBytes(12).toString('hex'), ultimaAuditoria]);
    }
    const { rows: equipos } = await c.query(
      `SELECT e.id, e.codigo, e.ubicacion, e.simulacion, t.nombre AS tipo FROM equipos e JOIN tipos_equipo t ON t.id = e.tipo_id
        WHERE e.sede_id = $1 AND e.estado <> 'BAJA' ORDER BY e.id`, [sedeId]);
    const porGrupo = {};
    for (const e of equipos) (porGrupo[grupo(e.tipo)] ||= []).push(e);
    const grupos = Object.keys(porGrupo);

    // ---------- 2) Tickets: 10 semanas, cada vez más reportes por el sistema y menos tiempo de resolución
    const tickets = [];
    for (let s = SEMANAS - 1; s >= 0; s--) {
      const porSemana = 9 + Math.round((SEMANAS - 1 - s) * 0.9) + Math.floor(r() * 3);
      for (let k = 0; k < porSemana; k++) {
        const g = grupos[Math.floor(r() * grupos.length)];
        const e = porGrupo[g][Math.floor(r() * porGrupo[g].length)];
        const f = FALLAS[g][Math.floor(r() * FALLAS[g].length)];
        const registro = horarioEscolar(ahora, s * 7 + Math.floor(r() * 7), r);
        if (registro > new Date(ahora.getTime() - 3 * 60 * MIN)) continue; // los abiertos se crean aparte
        const prioridad = prioridadItil(f[2], f[3]);
        const base = { CRITICA: 18, ALTA: 38, MEDIA: 80, BAJA: 160 }[prioridad];
        const tendencia = 0.7 + (s / (SEMANAS - 1)) * 0.9; // más lento al inicio, más rápido al final
        tickets.push({ e, f, prioridad, registro, bruto: base * (0.55 + r() * 0.9) * tendencia });
      }
    }
    // escala los tiempos para que el TRI de los últimos 30 días quede en la meta (contando los resueltos reales)
    const hace30 = new Date(ahora.getTime() - 30 * DIA);
    const { rows: [reales] } = await c.query(
      `SELECT count(*)::int AS n, coalesce(sum(extract(epoch FROM (fecha_resolucion - fecha_registro)) / 60), 0) AS total
         FROM incidencias WHERE sede_id = $1 AND fecha_resolucion >= $2`, [sedeId, hace30]);
    // algunos tickets críticos o altos se pasan de su SLA, como en la operación real
    const SLA = { CRITICA: 20, ALTA: 45, MEDIA: 120, BAJA: 480 };
    tickets.sort((a, b) => a.registro - b.registro);
    tickets.forEach((t, i) => { if (i % 9 === 3 && ['CRITICA', 'ALTA'].includes(t.prioridad)) t.fijo = Math.round(SLA[t.prioridad] * 1.3); });
    const recientes = tickets.filter((t) => t.registro >= hace30);
    const fijos = recientes.filter((t) => t.fijo).reduce((a, t) => a + t.fijo, 0);
    const brutoRecientes = recientes.filter((t) => !t.fijo).reduce((a, t) => a + t.bruto, 0);
    const factor = brutoRecientes ? Math.max(0.3, (META.TRI * (reales.n + recientes.length) - reales.total - fijos) / brutoRecientes) : 1;

    const PROVEEDORES = ['Movistar Empresas (internet)', 'Epson Perú (garantía)', 'HP Servicio técnico autorizado'];
    let correlativo = 0;
    const numero = (d) => `SIM-${d.getUTCFullYear()}-${String(++correlativo).padStart(5, '0')}`;
    const creados = [];
    const insertarTicket = async ({ e, f, prioridad, registro, minutos, estado, nivel = 1, proveedor = null, solicitante }) => {
      const resolucion = minutos !== null ? new Date(registro.getTime() + minutos * MIN) : null;
      const cierre = estado === 'CERRADO' ? new Date(resolucion.getTime() + (2 + Math.floor(r() * 20)) * 60 * MIN) : null;
      const inicio = new Date(registro.getTime() + (2 + Math.floor(r() * 6)) * MIN);
      const escalado = nivel > 1 ? new Date(registro.getTime() + Math.max(5, (minutos ?? 30) * 0.4) * MIN) : null;
      const { rows: [t] } = await c.query(
        `INSERT INTO incidencias (numero, sede_id, solicitante_correo, solicitante_nombre, asunto, descripcion, categoria, impacto, urgencia,
                                  prioridad, estado, asignado_a, diagnostico, solucion, fecha_registro, fecha_inicio, fecha_resolucion,
                                  fecha_cierre, actualizado_en, nivel_escalamiento, escalado_en, proveedor_externo, caso_proveedor,
                                  alerta_sla_en, simulacion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,TRUE) RETURNING *`,
        [numero(registro), sedeId, correoDe(solicitante), solicitante, f[0], `${f[0]} (${e.codigo}, ${e.ubicacion}). Reportado por ${solicitante}.`,
          f[1], f[2], f[3], prioridad, estado, tice.id, estado === 'PENDIENTE' ? null : f[4], resolucion ? f[5] : null,
          registro, estado === 'PENDIENTE' ? null : inicio, resolucion, cierre, cierre || resolucion || inicio,
          nivel, escalado, proveedor, proveedor ? `CASO-${1000 + correlativo}` : null, nivel > 1 ? escalado : null]);
      await c.query('INSERT INTO incidencia_equipos (incidencia_id, equipo_id) VALUES ($1,$2)', [t.id, e.id]);
      creados.push(t);
      return t;
    };

    for (const [i, t] of tickets.entries()) {
      const minutos = t.fijo || Math.max(6, Math.round(t.bruto * factor));
      const recien = ahora - t.registro < 2 * DIA;
      const nivel = i % 23 === 7 ? 3 : i % 11 === 4 ? 2 : 1;
      await insertarTicket({
        ...t, minutos, estado: recien ? 'RESUELTO' : 'CERRADO', nivel, proveedor: nivel === 3 ? PROVEEDORES[i % 3] : null,
        solicitante: SOLICITANTES[Math.floor(r() * SOLICITANTES.length)],
      });
    }
    // tickets abiertos de hoy: dentro de su SLA
    const abiertos = [
      ['impresora', 0, 'PENDIENTE', 1, 25, 'Secretaría académica'],
      ['pc', 1, 'EN_PROCESO', 1, 40, 'Prof. Rosa Medina'],
      ['laptop', 2, 'PENDIENTE', 1, 12, 'Prof. Lucía Torres'],
      ['proyector', 0, 'EN_PROCESO', 3, 95, 'Coordinación de secundaria'],
    ];
    const deHoy = [];
    for (const [g0, fi, estado, nivel, hace, solicitante] of abiertos) {
      const g = porGrupo[g0] ? g0 : grupos[0];
      const f = FALLAS[g][fi % FALLAS[g].length];
      const fBaja = [f[0], f[1], 'BAJO', 'MEDIA', f[4], f[5]];
      deHoy.push(await insertarTicket({
        e: porGrupo[g][Math.floor(r() * porGrupo[g].length)], f: fBaja, prioridad: prioridadItil('BAJO', 'MEDIA'),
        registro: new Date(ahora.getTime() - hace * MIN), minutos: null, estado, nivel,
        proveedor: nivel === 3 ? 'Epson Perú (garantía)' : null, solicitante,
      }));
    }

    // ---------- 3) Correos del buzón: casi todos los reportes llegan por correo y quedan como ticket (PIR)
    let nCorreos = 0;
    const insertarCorreo = async (t, estado, extra = {}) => {
      nCorreos++;
      const { rows: [m] } = await c.query(
        `INSERT INTO correos_entrantes (sede_id, remitente, remitente_nombre, asunto, cuerpo, recibido_en, estado, motivo_descarte,
                                        atendido_en, simulacion)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE) RETURNING id`,
        [sedeId, extra.remitente || t.solicitante_correo, extra.nombre || t.solicitante_nombre, extra.asunto || t.asunto,
          extra.cuerpo || `Buenos días,\n${t.descripcion}\nGracias.`, extra.recibido || new Date(t.fecha_registro.getTime() - (1 + Math.floor(r() * 6)) * MIN),
          estado, extra.motivo || null, estado === 'POR_ATENDER' ? null : extra.atendido || t.fecha_registro]);
      if (t?.id) await c.query('UPDATE incidencias SET correo_id = $2 WHERE id = $1', [t.id, m.id]);
    };
    for (const [i, t] of creados.entries()) {
      // 1 de cada 8 llega por el QR del equipo (sin correo); los de hoy en proceso no tienen correo salvo uno
      const porQr = i % 8 === 5 || (deHoy.includes(t) && t.estado === 'PENDIENTE');
      if (!porQr) await insertarCorreo(t, 'CONVERTIDO');
    }
    await insertarCorreo({}, 'POR_ATENDER', {
      remitente: correoDe('Prof. Carlos Huamán'), nombre: 'Prof. Carlos Huamán', asunto: 'El televisor del aula 203 no tiene señal',
      cuerpo: 'Buenos días,\nEl televisor del aula 203 no muestra señal desde la PC. Tengo clase a la 1 p. m.\nGracias.',
      recibido: new Date(ahora.getTime() - 18 * MIN),
    });
    for (const [s, asunto, motivo] of [[3, 'Boletín institucional de noviembre', 'Comunicado informativo, no es una falla'],
      [6, 'Oferta de tóner compatible', 'Publicidad de proveedor'], [8, 'Consulta sobre horario de laboratorio', 'Consulta administrativa: se derivó a coordinación']]) {
      const d = horarioEscolar(ahora, s * 5, r);
      await insertarCorreo({}, 'DESCARTADO', { remitente: `informes@${DOMINIO}`, nombre: 'Remitente externo', asunto, cuerpo: asunto, recibido: d, motivo, atendido: new Date(d.getTime() + 30 * MIN) });
    }

    // ---------- 4) Avisos al solicitante (acuse y resolución), como SIMULADO: no se envían
    const avisos = [];
    for (const t of creados) {
      avisos.push([t.id, t.solicitante_correo, `[${t.numero}] Recibimos su reporte: ${t.asunto}`, 'Acuse de recibo del ticket (simulación).', t.fecha_registro]);
      if (t.fecha_resolucion) avisos.push([t.id, t.solicitante_correo, `[${t.numero}] Su ticket pasó a Resuelto`, `Solución aplicada:\n${t.solucion}`, t.fecha_resolucion]);
    }
    await c.query(
      `INSERT INTO notificaciones (incidencia_id, destinatario, asunto, cuerpo, estado, creado_en, enviado_en, simulacion)
       SELECT a, b, d, e, 'SIMULADO', f, f, TRUE FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::timestamptz[]) AS x(a, b, d, e, f)`,
      [avisos.map((a) => a[0]), avisos.map((a) => a[1]), avisos.map((a) => a[2]), avisos.map((a) => a[3]), avisos.map((a) => a[4])]);

    // ---------- 5) Mantenimientos: correctivos de los tickets de hardware y preventivos con su próxima fecha
    const mant = [];
    for (const t of creados.filter((x) => x.categoria === 'Hardware' && x.fecha_resolucion).slice(-25)) {
      const { rows: [ie] } = await c.query('SELECT equipo_id FROM incidencia_equipos WHERE incidencia_id = $1', [t.id]);
      mant.push([ie.equipo_id, 'CORRECTIVO', t.fecha_resolucion, t.solucion, t.id, null]);
    }
    const preventivos = equipos.filter((e) => ['pc', 'proyector', 'impresora'].includes(grupo(e.tipo))).slice(0, 30);
    for (const [i, e] of preventivos.entries()) {
      const fecha = horarioEscolar(ahora, 20 + (i % 50), r);
      const proximo = new Date(fecha.getTime() + (i % 4 === 0 ? 60 : 180) * DIA);
      mant.push([e.id, 'PREVENTIVO', fecha, 'Limpieza interna, revisión de cables y actualización del sistema.', null, proximo]);
    }
    await c.query(
      `INSERT INTO mantenimientos (equipo_id, sede_id, tipo, fecha, descripcion, realizado_por, usuario_id, incidencia_id, proximo, simulacion)
       SELECT a, $7, b, (f AT TIME ZONE 'America/Lima')::date, d, $8, $9, i, (p AT TIME ZONE 'America/Lima')::date, TRUE
         FROM unnest($1::int[], $2::text[], $3::timestamptz[], $4::text[], $5::int[], $6::timestamptz[]) AS x(a, b, f, d, i, p)`,
      [mant.map((m) => m[0]), mant.map((m) => m[1]), mant.map((m) => m[2]), mant.map((m) => m[3]), mant.map((m) => m[4]), mant.map((m) => m[5]),
        sedeId, tice.nombre, tice.id]);

    // ---------- 6) Auditorías del inventario con QR: cada vez más rápidas (TAI 5 → 3 → 2 días hábiles)
    const audits = [[63, 5], [35, 3], [9, 2]];
    for (const [hace, duracion] of audits) {
      const inicio = horarioEscolar(ahora, hace, r);
      let fin = new Date(inicio);
      while (diasHabiles(inicio, fin) < duracion) fin = new Date(fin.getTime() + DIA);
      fin.setUTCHours(20, 0, 0, 0);
      const faltantes = hace === 9 ? 0 : Math.max(1, Math.round(equipos.length * 0.02));
      const leidos = equipos.slice(0, equipos.length - faltantes);
      const reubicados = leidos.filter((_, i) => i % 29 === 3);
      const { rows: [a] } = await c.query(
        `INSERT INTO auditorias_inventario (sede_id, usuario_id, estado, fecha_inicio, fecha_fin, equipos_esperados, equipos_encontrados,
                                            equipos_reubicados, equipos_faltantes, tai_dias, simulacion)
         VALUES ($1,$2,'FINALIZADA',$3,$4,$5,$6,$7,$8,$9,TRUE) RETURNING id`,
        [sedeId, tice.id, inicio, fin, equipos.length, leidos.length, reubicados.length, faltantes, diasHabiles(inicio, fin)]);
      const span = fin - inicio;
      await c.query(
        `INSERT INTO auditoria_items (auditoria_id, equipo_id, ambiente, ubicacion_anterior, resultado, leido_en)
         SELECT $1, e, amb, amb, res, $2::timestamptz + (k * $3::double precision) * interval '1 millisecond'
           FROM unnest($4::int[], $5::text[], $6::text[]) WITH ORDINALITY AS x(e, amb, res, k)`,
        [a.id, inicio, span / (leidos.length + 1), leidos.map((e) => e.id), leidos.map((e) => e.ubicacion),
          leidos.map((e) => (reubicados.includes(e) ? 'REUBICADO' : 'ENCONTRADO'))]);
    }

    const resultado = {
      sede_id: sedeId, equipos: nuevos, incidencias: creados.length, correos: nCorreos, notificaciones: avisos.length,
      mantenimientos: mant.length, auditorias: audits.length,
    };
    await registrar(c, usuario, { entidad: 'sistema', accion: 'CARGA_SIMULACION', sedeId, detalle: resultado });
    return resultado;
  });
}

// Retira todo lo marcado como simulación (y lo que el sistema creó encima de esos registros durante la presentación)
async function retirar(usuario) {
  return tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(727275)');
    const antes = await conteos(c);
    if (!antes.cargada) throw new HttpError(409, 'No hay datos de simulación cargados');
    const simInc = 'SELECT id FROM incidencias WHERE simulacion';
    const simEq = 'SELECT id FROM equipos WHERE simulacion';
    await c.query(`DELETE FROM notificaciones WHERE simulacion OR incidencia_id IN (${simInc})`);
    await c.query(`DELETE FROM mantenimientos WHERE simulacion OR incidencia_id IN (${simInc}) OR equipo_id IN (${simEq})`);
    await c.query(`DELETE FROM auditoria_items WHERE auditoria_id IN (SELECT id FROM auditorias_inventario WHERE simulacion) OR equipo_id IN (${simEq})`);
    await c.query('DELETE FROM auditorias_inventario WHERE simulacion');
    await c.query(`DELETE FROM incidencia_equipos WHERE incidencia_id IN (${simInc}) OR equipo_id IN (${simEq})`);
    await c.query(`UPDATE correos_entrantes SET incidencia_id = NULL WHERE incidencia_id IN (${simInc})`);
    await c.query('DELETE FROM incidencias WHERE simulacion');
    await c.query('DELETE FROM correos_entrantes WHERE simulacion');
    await c.query('DELETE FROM equipos WHERE simulacion');
    await registrar(c, usuario, { entidad: 'sistema', accion: 'RETIRO_SIMULACION', detalle: antes });
    return antes;
  });
}

module.exports = { cargar, retirar, conteos };
