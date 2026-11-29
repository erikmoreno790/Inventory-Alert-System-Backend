const ConfiguracionModel = require('../models/configuracionModel');
const logger = require('../config/logger');

const CLAVE_TEMA = 'tema';
const TEMAS = ['clasico', 'navidad'];
const TEMA_POR_DEFECTO = 'navidad';

/**
 * Tema visual activo (app + PDF de cotizaciones). Si la tabla aún no existe
 * (migración pendiente) se usa el tema por defecto para no romper nada.
 */
const obtenerTema = async () => {
    try {
        const valor = await ConfiguracionModel.get(CLAVE_TEMA, TEMA_POR_DEFECTO);
        return TEMAS.includes(valor) ? valor : TEMA_POR_DEFECTO;
    } catch (error) {
        logger.logWarn('No se pudo leer el tema; se usa el predeterminado', { error: error.message, tema: TEMA_POR_DEFECTO });
        return TEMA_POR_DEFECTO;
    }
};

/** Plantilla del PDF de cotizaciones que corresponde al tema activo */
const obtenerPlantillaPdf = async () => ((await obtenerTema()) === 'navidad' ? 'navidad' : 'clasica');

const configuracionController = {
    async getTema(req, res) {
        res.json({ tema: await obtenerTema(), disponibles: TEMAS });
    },

    async setTema(req, res) {
        const { tema } = req.body || {};
        if (!TEMAS.includes(tema)) {
            return res.status(400).json({ message: `Tema inválido. Valores permitidos: ${TEMAS.join(', ')}` });
        }
        try {
            await ConfiguracionModel.set(CLAVE_TEMA, tema, req.user.id_usuario || null);
            logger.logInfo('Tema de la aplicación actualizado', { tema, id_usuario: req.user.id_usuario });
            res.json({ tema, disponibles: TEMAS });
        } catch (error) {
            logger.logError('Error al actualizar el tema', error);
            res.status(500).json({ message: 'Error al actualizar el tema' });
        }
    },
};

module.exports = { configuracionController, obtenerTema, obtenerPlantillaPdf };
