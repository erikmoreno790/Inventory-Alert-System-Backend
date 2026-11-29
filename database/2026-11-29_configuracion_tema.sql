-- =====================================================
-- Migración: configuración general del sistema (tema visual de la app y del PDF de cotizaciones)
-- Fecha: 2026-11-29  (CR-2026-003, CR-2026-004)
-- Idempotente. Uso: psql "$DATABASE_URL" -f database/2026-11-29_configuracion_tema.sql
-- =====================================================
CREATE TABLE IF NOT EXISTS configuracion (
    clave varchar(100) PRIMARY KEY,
    valor text NOT NULL,
    actualizado_en timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_por integer REFERENCES usuarios (id_usuario) ON DELETE SET NULL
);

COMMENT ON TABLE configuracion IS 'Ajustes generales clave/valor (p. ej. tema: clasico | navidad)';

-- Tema navideño activo por defecto (app + PDF de cotizaciones)
INSERT INTO configuracion (clave, valor)
VALUES ('tema', 'navidad')
ON CONFLICT (clave) DO NOTHING;
