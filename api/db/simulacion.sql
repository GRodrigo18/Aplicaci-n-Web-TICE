-- Datos de simulación para presentar el sistema (diciembre 2026).
-- Cada registro simulado lleva simulacion = TRUE para poder retirarlo sin tocar los datos reales.
-- Idempotente: se ejecuta en cada arranque.
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE incidencias ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE correos_entrantes ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE auditorias_inventario ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mantenimientos ADD COLUMN IF NOT EXISTS simulacion BOOLEAN NOT NULL DEFAULT FALSE;
