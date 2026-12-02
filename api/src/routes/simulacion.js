// Datos de simulación para presentar el sistema: ver, cargar y retirar.
// Lo puede usar el Jefe de TI o el TICE (la presentación la hace el practicante con su cuenta TICE).
const express = require('express');
const { h, invalido } = require('../lib/errores');
const simulacion = require('../lib/simulacion');

const router = express.Router();

router.get('/', h(async (_req, res) => res.json(await simulacion.conteos())));

router.post('/cargar', h(async (req, res) => {
  if (req.body?.confirmacion !== 'CARGAR') throw invalido('Confirme la carga de la simulación');
  res.status(201).json(await simulacion.cargar(req.usuario));
}));

router.post('/retirar', h(async (req, res) => {
  if (req.body?.confirmacion !== 'RETIRAR') throw invalido('Confirme el retiro de la simulación');
  res.json(await simulacion.retirar(req.usuario));
}));

module.exports = router;
