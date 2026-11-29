/**
 * Plantilla navideña del PDF de cotización.
 * Diseño de referencia: Figma "Cotizacion #2732 · Navidad" (frame de 794 x 1123 px = A4).
 * Todas las medidas se expresan en px del diseño y se convierten a puntos con p().
 */
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');
const fs = require('fs');
const path = require('path');
const { formatCurrency, formatDate, dibujarCuadriculaImagenes } = require('./pdfComun');

const ASSETS = path.join(__dirname, '../public/pdf/navidad');
const leer = (archivo) => fs.readFileSync(path.join(ASSETS, archivo));
const leerTexto = (archivo) => fs.readFileSync(path.join(ASSETS, archivo), 'utf8');

// Recursos cargados una sola vez al iniciar
const RECURSOS = {
    logo: leer('logotipo.png'),
    marcaAgua: leer('marca-agua.jpg'),
    esferaGrande: leerTexto('esfera-grande.svg'),
    esferaPequena: leerTexto('esfera-pequena.svg'),
    destello18: leerTexto('destello-18.svg'),
    destello14: leerTexto('destello-14.svg'),
    destello10: leerTexto('destello-10.svg'),
    fuentes: {
        DM_REG: leer('fonts/DMSans-Regular.ttf'),
        DM_MED: leer('fonts/DMSans-Medium.ttf'),
        DM_BOLD: leer('fonts/DMSans-Bold.ttf'),
        CORM: leer('fonts/CormorantGaramond-Medium.ttf'),
    },
};

const C = {
    verde: '#123d32',
    crema: '#fbf8f0',
    dorado: '#d6b979',
    vino: '#772e3d',
    linea: '#dadacd',
    gris: '#5d6c63',
    texto: '#18392f',
    fila: '#f0f0e7',
    verdeEsfera: '#245547',
};

const COLOR_ESTADO = {
    pendiente: C.vino,
    aprobada: C.verdeEsfera,
    rechazada: C.gris,
};

const DISENO_ANCHO = 794;
const PIE_TOP = 1005; // Inicio del pie legal: límite inferior del contenido
const MARGEN_SUPERIOR_CONTINUACION = 44;

const generateQuotationPDFNavidad = (cotizacion, { imagenes = [] } = {}) => {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                margins: { top: 0, bottom: 0, left: 0, right: 0 },
                info: {
                    Title: `Cotizacion #${cotizacion.id_cotizacion}`,
                    Author: 'Frenos y Servicios del Valle',
                },
            });

            const buffers = [];
            doc.on('data', (chunk) => buffers.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(buffers)));
            doc.on('error', reject);

            Object.entries(RECURSOS.fuentes).forEach(([nombre, buffer]) => doc.registerFont(nombre, buffer));

            const S = doc.page.width / DISENO_ANCHO;
            const p = (v) => v * S;

            // ---------- Primitivas en px del diseño ----------
            const rect = (x, y, w, h, color) => {
                doc.save();
                doc.rect(p(x), p(y), p(w), p(h)).fill(color);
                doc.restore();
            };
            const rectRedondo = (x, y, w, h, r, color) => {
                doc.save();
                doc.roundedRect(p(x), p(y), p(w), p(h), p(r)).fill(color);
                doc.restore();
            };
            const svg = (contenido, x, y, size) => {
                SVGtoPDF(doc, contenido, p(x), p(y), { width: p(size), height: p(size), preserveAspectRatio: 'none' });
            };

            // Alinea el texto como en CSS: line-height `lh` con el glifo centrado en la línea
            const prepararFuente = (fuente, size, lh) => {
                doc.font(fuente).fontSize(p(size));
                const alto = (doc._font.ascender - doc._font.descender) / 1000 * p(size);
                const caja = lh * p(size);
                return { offset: (caja - alto) / 2, lineGap: caja - doc.currentLineHeight(true) };
            };
            const texto = (fuente, size, color, valor, x, y, opts = {}) => {
                const { width, align = 'left', lh = 1.3, unaLinea = false } = opts;
                const { offset, lineGap } = prepararFuente(fuente, size, lh);
                doc.fillColor(color).text(String(valor), p(x), p(y) + offset, {
                    width: width ? p(width) : undefined,
                    align,
                    lineGap,
                    ...(unaLinea ? { height: lh * p(size), ellipsis: true } : {}),
                });
            };
            const altoTexto = (fuente, size, valor, width, lh = 1.3) => {
                const { lineGap } = prepararFuente(fuente, size, lh);
                return doc.heightOfString(String(valor), { width: p(width), lineGap }) / S;
            };

            // ---------- Estructura de página ----------
            const anioActual = new Date().getFullYear();

            const dibujarFondo = () => rect(0, 0, DISENO_ANCHO, 1123, C.crema);

            const dibujarMarcaAgua = () => {
                doc.save();
                doc.opacity(0.07);
                doc.image(RECURSOS.marcaAgua, p(44), p(274), { width: p(706), height: p(706) });
                doc.restore();
            };

            const dibujarPie = () => {
                rect(0, PIE_TOP, DISENO_ANCHO, 1123 - PIE_TOP, C.verde);
                rect(44, PIE_TOP + 26, 706, 1, C.dorado);
                texto('DM_MED', 12, C.crema, `(c) ${anioActual} Frenos y Servicios del Valle`, 44, PIE_TOP + 46, { width: 706, align: 'center' });
                texto('DM_REG', 10.5, C.crema, 'Desarrollado por Erik Moreno | erikmoreno790@gmail.com | WhatsApp: 302 751 5585', 44, PIE_TOP + 73, { width: 706, align: 'center' });
            };

            let esPrimeraPagina = true;
            const nuevaPagina = ({ marcaAgua = true } = {}) => {
                if (!esPrimeraPagina) doc.addPage();
                esPrimeraPagina = false;
                dibujarFondo();
                if (marcaAgua) dibujarMarcaAgua();
                dibujarPie();
            };

            let y = 0;
            const asegurarEspacio = (alto) => {
                if (y + alto > PIE_TOP) {
                    nuevaPagina();
                    y = MARGEN_SUPERIOR_CONTINUACION;
                }
            };

            const dibujarAdornoPequeno = () => {
                rect(737, 0, 0.8, 17, C.dorado);
                rectRedondo(732, 17, 10, 7, 2, C.dorado);
                svg(RECURSOS.esferaPequena, 716, 22, 42);
                svg(RECURSOS.destello18, 728 - 1.8419, 34 - 1.8419, 21.6838);
            };

            // ============================================================
            // ENCABEZADO
            // ============================================================
            nuevaPagina();

            rect(0, 0, DISENO_ANCHO, 240, C.verde);
            doc.image(RECURSOS.logo, p(42), p(28), { fit: [p(66), p(66)], align: 'center', valign: 'center' });
            texto('DM_BOLD', 21, C.crema, 'Frenos y Servicios del Valle', 124, 31, { width: 430 });
            texto('DM_REG', 11.5, C.crema, 'Cra. 16 No. 23-35 Av Pastrana, Valledupar', 124, 62, { width: 430 });
            texto('DM_REG', 11.5, C.crema, '+57 315 886 8625 | frenosyserviciosdelvalle@hotmail.com', 44, 110, { width: 550 });
            rect(44, 143, 518, 1, C.dorado);
            texto('CORM', 45, C.crema, `Cotizacion #${cotizacion.id_cotizacion}`, 42, 160, { width: 500, unaLinea: true });

            const estatus = cotizacion.estatus || 'Pendiente';
            rectRedondo(619, 183, 131, 29, 14.5, COLOR_ESTADO[estatus.toLowerCase()] || C.vino);
            texto('DM_MED', 12, C.crema, estatus, 619, 189, { width: 131, align: 'center' });

            // Adornos: esfera grande, esfera pequeña y destellos
            rect(668, 0, 0.8, 51, C.dorado);
            rectRedondo(663, 51, 10, 7, 2, C.dorado);
            svg(RECURSOS.esferaGrande, 634, 56, 68);
            svg(RECURSOS.destello18, 659 - 1.8419, 81 - 1.8419, 21.6838);
            dibujarAdornoPequeno();
            svg(RECURSOS.destello14, 725 - 1.8419, 111 - 1.8419, 17.6838);
            svg(RECURSOS.destello10, 604 - 1.8419, 32 - 1.8419, 13.6838);
            rect(0, 237, DISENO_ANCHO, 3, C.dorado);

            y = 240;

            // ============================================================
            // CLIENTE Y VEHÍCULO
            // ============================================================
            const kilometraje = cotizacion.kilometraje
                ? `${Number(cotizacion.kilometraje).toLocaleString('es-CO')} km`
                : 'N/A';
            const columna1 = [
                ['Cliente', cotizacion.nombre_cliente, 'DM_BOLD'],
                ['NIT/CC', cotizacion.nit_cc],
                ['Telefono', cotizacion.telefono],
                ['Placa', cotizacion.placa],
            ];
            const columna2 = [
                ['Vehiculo', cotizacion.vehiculo],
                ['Kilometraje', kilometraje],
                ['Mecanico', cotizacion.nombre_mecanico],
                ['Fecha', formatDate(cotizacion.fecha)],
            ];
            if (cotizacion.segundo_mecanico) columna2.push(['2do Mecanico', cotizacion.segundo_mecanico]);

            const filasExtra = Math.max(columna1.length, columna2.length) - 4;
            texto('CORM', 23, C.verde, 'Informacion del Cliente y Vehiculo', 44, y + 28, { width: 706 });
            rect(44, y + 65, 706, 1, C.linea);

            const dibujarDato = (fila, i, xLabel, wLabel, xValor, wValor) => {
                const [etiqueta, valor, fuente = 'DM_MED'] = fila;
                const filaY = y + 81 + 27 * i;
                texto('DM_REG', 12, C.gris, `${etiqueta}:`, xLabel, filaY, { width: wLabel });
                texto(fuente, 13, C.texto, valor || 'N/A', xValor, filaY - 1, { width: wValor, unaLinea: true });
            };
            columna1.forEach((fila, i) => dibujarDato(fila, i, 44, 100, 155, 205));
            columna2.forEach((fila, i) => dibujarDato(fila, i, 420, 99, 531, 219));

            y += 210 + 27 * filasExtra;

            // ============================================================
            // PRODUCTOS Y SERVICIOS
            // ============================================================
            const items = cotizacion.items || [];
            const altoMinimoFila = items.length <= 3 ? 65 : 44;

            const dibujarCabeceraTabla = () => {
                rect(44, y, 706, 35, C.verde);
                texto('DM_MED', 11.5, C.crema, 'Descripcion', 56, y + 9, { width: 350 });
                texto('DM_MED', 11.5, C.crema, 'Cant.', 420, y + 9, { width: 54, align: 'center' });
                texto('DM_MED', 11.5, C.crema, 'Precio Unit.', 498, y + 9, { width: 115, align: 'right' });
                texto('DM_MED', 11.5, C.crema, 'Total', 634, y + 9, { width: 104, align: 'right' });
                y += 35;
            };

            asegurarEspacio(51 + 35 + altoMinimoFila);
            texto('CORM', 25, C.verde, 'Productos y Servicios', 44, y + 7, { width: 706 });
            y += 51;
            dibujarCabeceraTabla();

            if (items.length === 0) {
                rect(44, y, 706, 49, C.fila);
                texto('DM_REG', 12.5, C.gris, 'No hay productos o servicios registrados', 44, y + 16, { width: 706, align: 'center' });
                y += 49;
            }

            items.forEach((item, idx) => {
                const descripcion = String(item.descripcion || '');
                const altoFila = Math.max(altoMinimoFila, altoTexto('DM_REG', 12.5, descripcion, 348) + 32);

                if (y + altoFila > PIE_TOP) {
                    nuevaPagina();
                    y = MARGEN_SUPERIOR_CONTINUACION;
                    dibujarCabeceraTabla();
                }

                if (idx % 2 === 0) rect(44, y, 706, altoFila, C.fila);
                texto('DM_REG', 12.5, C.texto, descripcion, 56, y + 16, { width: 348 });
                texto('DM_REG', 13, C.texto, item.cantidad || 0, 420, y + 16, { width: 54, align: 'center' });
                texto('DM_REG', 13, C.texto, formatCurrency(item.precio_unitario), 498, y + 16, { width: 115, align: 'right' });
                texto('DM_BOLD', 13, C.texto, formatCurrency(item.total), 634, y + 16, { width: 104, align: 'right' });
                y += altoFila;
            });

            rect(44, y - 1, 706, 1, C.linea);
            y += 9;

            // ============================================================
            // IMPORTES Y SALUDO
            // ============================================================
            const tieneDescuento = Number(cotizacion.descuento) > 0;
            const altoImportes = 100 + (tieneDescuento ? 27 : 0);
            asegurarEspacio(altoImportes);

            texto('DM_REG', 12, C.gris, 'Subtotal:', 432, y + 11, { width: 130 });
            texto('DM_MED', 13, C.texto, formatCurrency(cotizacion.subtotal), 604, y + 10, { width: 134, align: 'right' });

            let barraY = y + 40;
            if (tieneDescuento) {
                texto('DM_REG', 12, C.gris, 'Descuento:', 432, y + 38, { width: 130 });
                texto('DM_MED', 13, C.vino, `-${formatCurrency(cotizacion.descuento)}`, 604, y + 37, { width: 134, align: 'right' });
                barraY += 27;
            }
            rect(420, barraY, 330, 51, C.vino);
            texto('DM_BOLD', 15, C.crema, 'TOTAL:', 436, barraY + 14, { width: 110 });
            texto('DM_BOLD', 23, C.crema, formatCurrency(cotizacion.total), 558, barraY + 10, { width: 176, align: 'right' });

            // En noviembre y diciembre se desea un próspero año siguiente
            const hoy = new Date();
            const anioSaludo = hoy.getMonth() >= 10 ? hoy.getFullYear() + 1 : hoy.getFullYear();
            rect(44, y + 15, 52, 1, C.dorado);
            texto('CORM', 21, C.vino, `Feliz navidad y prospero año ${anioSaludo} les desea Frenos y Servicios del Valle`, 44, y + 26, { width: 338, lh: 1.15 });

            y += altoImportes;

            // ============================================================
            // OBSERVACIONES (no aparece en el diseño; mismo estilo que Condiciones)
            // ============================================================
            if (cotizacion.observaciones) {
                const obs = String(cotizacion.observaciones);
                const altoObs = 64 + altoTexto('DM_REG', 12, obs, 706, 1.5) + 14;
                asegurarEspacio(altoObs);
                texto('CORM', 25, C.verde, 'Observaciones', 44, y + 11, { width: 706 });
                rect(44, y + 50, 706, 1, C.dorado);
                texto('DM_REG', 12, C.texto, obs, 44, y + 64, { width: 706, lh: 1.5 });
                y += altoObs;
            }

            // ============================================================
            // CONDICIONES
            // ============================================================
            asegurarEspacio(125);
            texto('CORM', 25, C.verde, 'Condiciones', 44, y + 11, { width: 706 });
            rect(44, y + 50, 706, 1, C.dorado);
            const condiciones = [
                ['Tiempo de Trabajo:', cotizacion.tiempo_trabajo || '1 día', 44],
                ['Cotización Válida:', cotizacion.validez_cotizacion || '5 días hábiles', 290],
                ['Garantía:', cotizacion.garantia || '90 días', 536],
            ];
            condiciones.forEach(([etiqueta, valor, x]) => {
                texto('DM_REG', 11.5, C.gris, etiqueta, x, y + 64, { width: 214 });
                texto('DM_MED', 17, C.verde, valor, x, y + 84, { width: 214, unaLinea: true });
            });
            rect(267, y + 68, 1, 37, C.linea);
            rect(513, y + 68, 1, 37, C.linea);
            y += 125;

            // ============================================================
            // FIRMAS
            // ============================================================
            asegurarEspacio(170);
            rect(44, y + 18, 706, 1, C.linea);
            texto('DM_MED', 12, C.gris, 'Firma del Cliente:', 44, y + 43, { width: 310 });
            texto('DM_MED', 12, C.gris, 'Firma Autorizada:', 440, y + 43, { width: 310 });
            rect(44, y + 111, 310, 1, C.verde);
            rect(440, y + 111, 310, 1, C.verde);
            texto('DM_REG', 12, C.texto, cotizacion.nombre_cliente || '', 44, y + 122, { width: 310, unaLinea: true });
            texto('DM_REG', 12, C.texto, 'Frenos y Servicios del Valle', 440, y + 122, { width: 310 });
            y += 170;

            // ============================================================
            // HOJA DE IMÁGENES
            // ============================================================
            if (imagenes.length > 0) {
                nuevaPagina({ marcaAgua: false });
                rect(0, 0, DISENO_ANCHO, 130, C.verde);
                texto('CORM', 38, C.crema, `Imágenes de la Cotización #${cotizacion.id_cotizacion}`, 44, 34, { width: 600, unaLinea: true });
                texto('DM_REG', 11.5, C.crema, `${cotizacion.placa || ''}  ·  ${cotizacion.nombre_cliente || ''}`, 44, 88, { width: 600, unaLinea: true });
                dibujarAdornoPequeno();
                svg(RECURSOS.destello10, 604 - 1.8419, 32 - 1.8419, 13.6838);
                svg(RECURSOS.destello14, 725 - 1.8419, 90 - 1.8419, 17.6838);
                rect(0, 127, DISENO_ANCHO, 3, C.dorado);

                dibujarCuadriculaImagenes(doc, imagenes, {
                    x: p(44),
                    y: p(160),
                    width: p(706),
                    height: p(PIE_TOP - 24 - 160),
                }, {
                    gap: p(16),
                    padding: p(8),
                    bordeAncho: p(1),
                    fondoCelda: C.fila,
                    borde: C.linea,
                    fuenteTexto: 'DM_REG',
                    textoMuted: C.gris,
                });
            }

            doc.end();
        } catch (error) {
            reject(error);
        }
    });
};

module.exports = { generateQuotationPDFNavidad };
