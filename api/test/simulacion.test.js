// CP-47: datos de simulación para la presentación. Se cargan marcados, no tocan los equipos reales,
// no envían correos, dejan los KPI cerca del post-test y se retiran dejando la base como estaba.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://tice:tice@localhost:5432/tice_test';
process.env.SOLO_GOOGLE = 'false';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { crearApp } = require('../src/app');
const { pool, query } = require('../src/db');
const { migrar } = require('../src/scripts/migrate');
const { seed } = require('../src/scripts/seed');

const app = crearApp();
let A;

const foto = async () => (await query(
  `SELECT (SELECT md5(string_agg(row_to_json(e)::text, '' ORDER BY id)) FROM equipos e) AS equipos,
          (SELECT count(*) FROM incidencias)::int AS incidencias, (SELECT count(*) FROM correos_entrantes)::int AS correos,
          (SELECT count(*) FROM notificaciones)::int AS notificaciones, (SELECT count(*) FROM mantenimientos)::int AS mantenimientos,
          (SELECT count(*) FROM auditorias_inventario)::int AS auditorias`)).rows[0];

before(async () => {
  await migrar({ forzar: true });
  await seed({ silencioso: true });
  const r = await request(app).post('/api/auth/login').send({ correo: 'tice.cen.usuario@colegio.edu.pe', password: 'Tice2026!' });
  A = { Authorization: `Bearer ${r.body.token}` };
});
after(async () => { await pool.end(); });

test('CP-47 carga y retiro de la simulación', async () => {
  const antes = await foto();
  assert.equal((await request(app).post('/api/simulacion/cargar').set(A).send({})).status, 400);
  const carga = await request(app).post('/api/simulacion/cargar').set(A).send({ confirmacion: 'CARGAR' });
  assert.equal(carga.status, 201, JSON.stringify(carga.body));
  assert.ok(carga.body.incidencias > 100);
  assert.equal((await request(app).post('/api/simulacion/cargar').set(A).send({ confirmacion: 'CARGAR' })).status, 409);

  const { rows: [n] } = await query(
    `SELECT count(*) FILTER (WHERE estado = 'PENDIENTE')::int AS pendientes FROM notificaciones WHERE simulacion`);
  assert.equal(n.pendientes, 0, 'los avisos simulados no se envían');
  const { rows: [m] } = await query(
    `SELECT md5(string_agg(row_to_json(e)::text, '' ORDER BY id)) AS h FROM equipos e WHERE NOT simulacion`);
  assert.equal(m.h, antes.equipos, 'los equipos reales no cambian');
  const tai = (await request(app).get('/api/dashboard').set(A)).body.indicadores.find((k) => k.sigla === 'TAI');
  assert.ok(tai.valor < 3);

  const retiro = await request(app).post('/api/simulacion/retirar').set(A).send({ confirmacion: 'RETIRAR' });
  assert.equal(retiro.status, 200);
  assert.deepEqual(await foto(), antes);
  assert.equal((await request(app).get('/api/simulacion').set(A)).body.cargada, false);
});
