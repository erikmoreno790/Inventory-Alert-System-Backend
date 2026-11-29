/**
 * Utilidades compartidas por las plantillas PDF de cotización
 * (formatos, descarga de imágenes y cuadrícula de la hoja de imágenes).
 */
const fs = require('fs');
const path = require('path');
const ImageStorage = require('../services/imageStorageService');
const logger = require('../config/logger');

const UPLOADS_DIR = path.join(__dirname, '../public/uploads');

// Cloudinary entrega la imagen ya convertida a JPEG (pdfkit solo admite JPEG/PNG) y
// limitada a 1200 px. La versión derivada se genera una sola vez y queda en caché.
const TRANSFORMACION_PDF = 'f_jpg,q_auto:good,c_limit,w_1200,h_1200';
const TIMEOUT_DESCARGA_MS = 10000;
const MAX_BYTES_IMAGEN = 15 * 1024 * 1024;

const formatCurrency = (value) => {
    value = Number(value) || 0;
    return `$ ${value.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
};

const formatDate = (dateStr) => {
    if (!dateStr) return '';
    try {
        const date = new Date(dateStr);
        return date.toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) {
        return String(dateStr);
    }
};

const esFormatoSoportado = (buffer) => {
    if (!buffer || buffer.length < 4) return false;
    const esJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const esPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    return esJpeg || esPng;
};

const urlParaPdf = (url) =>
    url.replace('/upload/', `/upload/${TRANSFORMACION_PDF}/`);

const descargarImagen = async (storedUrl) => {
    if (ImageStorage.isCloudinaryUrl(storedUrl)) {
        const res = await fetch(urlParaPdf(storedUrl), { signal: AbortSignal.timeout(TIMEOUT_DESCARGA_MS) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const length = Number(res.headers.get('content-length') || 0);
        if (length > MAX_BYTES_IMAGEN) throw new Error('Imagen demasiado grande');
        return Buffer.from(await res.arrayBuffer());
    }

    if (/^https?:\/\//i.test(storedUrl)) {
        throw new Error('Origen de imagen no admitido');
    }

    // Imágenes antiguas guardadas en disco (uploads/...). Se impide salir de la carpeta.
    const relativa = storedUrl.replace(/^\/?uploads\//, '');
    const ruta = path.resolve(UPLOADS_DIR, relativa);
    if (!ruta.startsWith(UPLOADS_DIR + path.sep)) throw new Error('Ruta de imagen inválida');
    return fs.promises.readFile(ruta);
};

/**
 * Descarga las imágenes de una cotización para insertarlas en el PDF.
 * Nunca lanza: las imágenes que no se pueden obtener se omiten y se registran.
 * @param {string[]} urls - URLs almacenadas (Cloudinary o rutas locales antiguas)
 * @returns {Promise<{imagenes: Buffer[], omitidas: number}>}
 */
const obtenerImagenesParaPdf = async (urls = []) => {
    const resultados = await Promise.allSettled(urls.map(descargarImagen));
    const imagenes = [];
    resultados.forEach((r, idx) => {
        if (r.status === 'fulfilled' && esFormatoSoportado(r.value)) {
            imagenes.push(r.value);
        } else {
            logger.logWarn('Imagen omitida en el PDF de cotización', {
                imagen_url: urls[idx],
                motivo: r.status === 'rejected' ? r.reason?.message : 'Formato no soportado (solo JPEG/PNG)',
            });
        }
    });
    return { imagenes, omitidas: urls.length - imagenes.length };
};

/**
 * Dibuja hasta 5 imágenes en una cuadrícula dentro de la caja indicada.
 * 1 imagen: ocupa toda la caja. 2: una sobre otra. 3 o más: 2 columnas.
 */
const dibujarCuadriculaImagenes = (doc, imagenes, caja, estilo) => {
    const n = imagenes.length;
    if (n === 0) return;

    const gap = estilo.gap;
    const columnas = n <= 2 ? 1 : 2;
    const filas = Math.ceil(n / columnas);
    const celdaW = (caja.width - gap * (columnas - 1)) / columnas;
    const celdaH = (caja.height - gap * (filas - 1)) / filas;
    const pad = estilo.padding;

    imagenes.forEach((buffer, idx) => {
        const col = idx % columnas;
        const fila = Math.floor(idx / columnas);
        // Si la última fila queda con una sola imagen, se centra
        const esUltimaSola = columnas === 2 && idx === n - 1 && n % 2 === 1;
        const x = caja.x + (esUltimaSola ? (caja.width - celdaW) / 2 : col * (celdaW + gap));
        const y = caja.y + fila * (celdaH + gap);

        doc.save();
        doc.rect(x, y, celdaW, celdaH).lineWidth(estilo.bordeAncho)
           .fillAndStroke(estilo.fondoCelda, estilo.borde);
        doc.restore();

        try {
            doc.image(buffer, x + pad, y + pad, {
                fit: [celdaW - pad * 2, celdaH - pad * 2],
                align: 'center',
                valign: 'center',
            });
        } catch (e) {
            doc.font(estilo.fuenteTexto).fontSize(10).fillColor(estilo.textoMuted)
               .text('Imagen no disponible', x, y + celdaH / 2 - 6, { width: celdaW, align: 'center' });
        }
    });
};

module.exports = {
    formatCurrency,
    formatDate,
    obtenerImagenesParaPdf,
    dibujarCuadriculaImagenes,
};
