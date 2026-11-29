const cloudinary = require('cloudinary').v2;
const logger = require('../config/logger');

/**
 * Almacenamiento de imágenes de cotizaciones en Cloudinary.
 *
 * Variable de entorno requerida:
 * - CLOUDINARY_URL: cloudinary://<api_key>:<api_secret>@<cloud_name>
 * Opcional:
 * - CLOUDINARY_FOLDER: carpeta destino (por defecto "frenos-del-valle/cotizaciones")
 *
 * Para ahorrar créditos, la imagen se optimiza UNA sola vez al subirla
 * (máx. 1600 px por lado, calidad automática) y se entrega tal cual se guardó,
 * sin transformaciones en cada visualización.
 */

const MAX_LADO_PX = 1600;

const isConfigured = () => Boolean(process.env.CLOUDINARY_URL);

const getFolder = () => process.env.CLOUDINARY_FOLDER || 'frenos-del-valle/cotizaciones';

const ensureConfigured = () => {
    if (!isConfigured()) {
        const error = new Error('El almacenamiento de imágenes no está configurado (falta CLOUDINARY_URL)');
        error.status = 503;
        throw error;
    }
    // El SDK lee CLOUDINARY_URL del entorno; solo forzamos URLs https.
    cloudinary.config({ secure: true });
};

/**
 * Indica si una URL guardada en BD pertenece a Cloudinary.
 */
const isCloudinaryUrl = (url) => typeof url === 'string' && /^https?:\/\/res\.cloudinary\.com\//.test(url);

/**
 * Extrae el public_id de una URL de entrega de Cloudinary.
 * Ej: https://res.cloudinary.com/demo/image/upload/v1712345/frenos-del-valle/cotizaciones/abc.jpg
 *  → frenos-del-valle/cotizaciones/abc
 */
const getPublicIdFromUrl = (url) => {
    if (!isCloudinaryUrl(url)) return null;
    const tras = url.split(/[?#]/)[0].split('/upload/')[1];
    if (!tras) return null;
    const partes = tras.split('/');
    // Lo que sigue al segmento de versión (v123...) es el public_id; sin versión, todo tras /upload/
    const idxVersion = partes.findIndex((p) => /^v\d+$/.test(p));
    const idPartes = idxVersion >= 0 ? partes.slice(idxVersion + 1) : partes;
    const publicId = decodeURIComponent(idPartes.join('/')).replace(/\.[a-z0-9]+$/i, '');
    return publicId || null;
};

/**
 * Sube una imagen (buffer de multer) a Cloudinary.
 * @param {{ buffer: Buffer, originalname?: string }} file
 * @param {number|string} idCotizacion
 * @returns {Promise<{ url: string, publicId: string, bytes: number }>}
 */
const uploadImage = (file, idCotizacion) => {
    ensureConfigured();

    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: getFolder(),
                resource_type: 'image',
                tags: [`cotizacion_${idCotizacion}`],
                transformation: [
                    { width: MAX_LADO_PX, height: MAX_LADO_PX, crop: 'limit', quality: 'auto' }
                ],
            },
            (error, result) => {
                if (error) return reject(error);
                resolve({ url: result.secure_url, publicId: result.public_id, bytes: result.bytes });
            }
        );
        stream.end(file.buffer);
    });
};

/**
 * Sube varias imágenes. Si alguna falla, elimina las ya subidas y relanza el error.
 * @returns {Promise<string[]>} URLs seguras de las imágenes subidas
 */
const uploadImages = async (files, idCotizacion) => {
    const subidas = [];
    try {
        for (const file of files) {
            subidas.push(await uploadImage(file, idCotizacion));
        }
        return subidas.map((s) => s.url);
    } catch (error) {
        await deleteImages(subidas.map((s) => s.url));
        throw error;
    }
};

/**
 * Elimina imágenes de Cloudinary a partir de sus URLs.
 * Nunca lanza: los fallos se registran en el log para no bloquear la operación principal.
 */
const deleteImages = async (urls = []) => {
    const publicIds = urls.map(getPublicIdFromUrl).filter(Boolean);
    if (publicIds.length === 0 || !isConfigured()) return;

    try {
        ensureConfigured();
        await cloudinary.api.delete_resources(publicIds, { resource_type: 'image' });
        logger.logInfo('Imágenes eliminadas de Cloudinary', { cantidad: publicIds.length });
    } catch (error) {
        logger.logWarn('No se pudieron eliminar imágenes de Cloudinary', { publicIds, error: error.message });
    }
};

/**
 * Convierte el valor guardado en BD en una URL pública.
 * - URLs de Cloudinary: se devuelven tal cual.
 * - Rutas antiguas ("uploads/archivo.jpg"): se sirven desde este servidor (legado).
 */
const toPublicUrl = (storedUrl, req) => {
    if (/^https?:\/\//i.test(storedUrl)) return storedUrl;
    return `${req.protocol}://${req.get('host')}/${storedUrl}`;
};

module.exports = {
    isConfigured,
    isCloudinaryUrl,
    getPublicIdFromUrl,
    uploadImage,
    uploadImages,
    deleteImages,
    toPublicUrl,
};
