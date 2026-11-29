const pool = require('../config/db');

/**
 * Modelo para la tabla configuracion (ajustes generales clave/valor)
 */
const ConfiguracionModel = {
    /**
     * @param {string} clave
     * @param {string} [valorPorDefecto] - Se devuelve si la clave no existe
     */
    async get(clave, valorPorDefecto = null) {
        const { rows } = await pool.query('SELECT valor FROM configuracion WHERE clave = $1', [clave]);
        return rows.length > 0 ? rows[0].valor : valorPorDefecto;
    },

    async set(clave, valor, idUsuario = null) {
        const { rows } = await pool.query(
            `INSERT INTO configuracion (clave, valor, actualizado_en, actualizado_por)
             VALUES ($1, $2, CURRENT_TIMESTAMP, $3)
             ON CONFLICT (clave) DO UPDATE
                SET valor = EXCLUDED.valor,
                    actualizado_en = CURRENT_TIMESTAMP,
                    actualizado_por = EXCLUDED.actualizado_por
             RETURNING clave, valor, actualizado_en`,
            [clave, valor, idUsuario]
        );
        return rows[0];
    },
};

module.exports = ConfiguracionModel;
