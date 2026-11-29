-- =====================================================
-- Migración: índice para sugerir datos por placa en el formulario de cotizaciones
-- Fecha: 2026-11-29  (CR-2026-002)
-- Idempotente. Uso: psql "$DATABASE_URL" -f database/2026-11-29_indice_placa_cotizaciones.sql
-- =====================================================
CREATE INDEX IF NOT EXISTS idx_cotizaciones_placa_fecha
    ON cotizaciones (UPPER(TRIM(placa)), fecha DESC, id_cotizacion DESC);

CREATE INDEX IF NOT EXISTS idx_vehiculos_placa_upper
    ON vehiculos (UPPER(TRIM(placa)));
