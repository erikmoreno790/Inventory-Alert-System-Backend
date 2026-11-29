-- =====================================================
-- Migración: sincronizar el esquema con el código y unificar roles
-- Fecha: 2026-11-29
-- Idempotente: se puede ejecutar varias veces sin efectos secundarios.
-- Uso: psql "$DATABASE_URL" -f database/2026-11-29_sincronizar_esquema_y_roles.sql
-- =====================================================
BEGIN;

-- 1. Alertas: prioridad y seguimiento de WhatsApp
ALTER TABLE alertas ADD COLUMN IF NOT EXISTS prioridad VARCHAR(20);
ALTER TABLE alertas ADD COLUMN IF NOT EXISTS whatsapp_enviado BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Repuestos: stock mínimo configurable
ALTER TABLE repuestos ADD COLUMN IF NOT EXISTS stock_minimo INTEGER NOT NULL DEFAULT 5;

-- 3. Cotizaciones: condiciones comerciales
ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS tiempo_trabajo VARCHAR(100) DEFAULT '1 día';
ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS validez_cotizacion VARCHAR(100) DEFAULT '5 días hábiles';
ALTER TABLE cotizaciones ADD COLUMN IF NOT EXISTS garantia VARCHAR(100) DEFAULT '90 días';

-- 4. Recordatorios SMS
CREATE TABLE IF NOT EXISTS recordatorios (
    recordatorio_id SERIAL PRIMARY KEY,
    cliente_id INTEGER NOT NULL REFERENCES clientes(cliente_id),
    vehiculo_id INTEGER NOT NULL REFERENCES vehiculos(vehiculo_id),
    tipo VARCHAR(50) DEFAULT 'mantenimiento',
    fecha_programada DATE NOT NULL,
    mensaje TEXT NOT NULL,
    telefono VARCHAR(20),
    enviado BOOLEAN DEFAULT FALSE,
    fecha_envio TIMESTAMP,
    estado VARCHAR(20) DEFAULT 'pendiente',
    notas TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recordatorios_cliente ON recordatorios(cliente_id);
CREATE INDEX IF NOT EXISTS idx_recordatorios_vehiculo ON recordatorios(vehiculo_id);
CREATE INDEX IF NOT EXISTS idx_recordatorios_estado_fecha ON recordatorios(estado, fecha_programada);

-- 5. Roles: solo existen 'admin' y 'user'.
--    Los usuarios con roles obsoletos ('inventario', 'compras', etc.) pasan a 'user'.
UPDATE usuarios SET rol = 'user' WHERE rol IS NULL OR rol NOT IN ('admin', 'user');

COMMIT;

-- Verificación:
-- SELECT rol, COUNT(*) FROM usuarios GROUP BY rol;
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name IN ('alertas','cotizaciones','repuestos')
--    AND column_name IN ('prioridad','whatsapp_enviado','stock_minimo','tiempo_trabajo','validez_cotizacion','garantia');
