const pool = require('../config/db');
const CotizacionModel = require('../models/cotizacionModel');
const CotizacionItem = require('../models/cotizacionItemModel');
const CotizacionImagenModel = require('../models/cotizacionImagenModel');
const CotizacionInventarioService = require('../services/cotizacionInventarioService');
const logger = require('../config/logger');
const ImageStorage = require('../services/imageStorageService');
const fs = require('fs');
const path = require('path');
const { generateQuotationPDF, PLANTILLAS_PDF } = require('./pdfGenerator');
const { obtenerImagenesParaPdf } = require('./pdfComun');
const { obtenerPlantillaPdf } = require('./configuracionController');

// Borra un archivo local antiguo (imágenes guardadas antes de usar Cloudinary)
const borrarArchivoLocal = (imagenUrl) => {
    if (!imagenUrl || /^https?:\/\//i.test(imagenUrl)) return;
    const filePath = path.join(__dirname, '..', 'public', imagenUrl);
    fs.unlink(filePath, (err) => {
        if (err && err.code !== 'ENOENT') {
            logger.logWarn('No se pudo borrar imagen local', { filePath, error: err.message });
        }
    });
};

const cotizacionController = {
    /**
     * Obtener todas las cotizaciones con paginación y filtros
     */
    async getAll(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 50;

            // Validar parámetros
            if (page < 1 || limit < 1 || limit > 100) {
                return res.status(400).json({
                    error: 'Parámetros inválidos. Page debe ser >= 1 y limit entre 1 y 100'
                });
            }

            // Obtener filtros opcionales
            const filters = {
                nombre_cliente: req.query.nombre_cliente,
                placa: req.query.placa,
                estatus: req.query.estatus,
                fecha: req.query.fecha
            };

            const result = await CotizacionModel.findAll(page, limit, filters);
            res.json(result);
        } catch (err) {
            logger.logError('Error al obtener cotizaciones', err);
            res.status(500).json({ error: 'Error al obtener cotizaciones', details: err.message });
        }
    },

    /**
     * Obtener cotización por ID con items e imágenes
     */
    async getById(req, res) {
        try {
            const { id } = req.params;
            const cotizacion = await CotizacionModel.findById(id);

            if (!cotizacion) {
                return res.status(404).json({ error: 'Cotización no encontrada' });
            }

            // URLs públicas para el frontend (Cloudinary tal cual; rutas antiguas vía este servidor)
            if (cotizacion.imagenes && cotizacion.imagenes.length > 0) {
                cotizacion.imagenes = cotizacion.imagenes.map(url => ({
                    url: ImageStorage.toPublicUrl(url, req)
                }));
            }

            res.json(cotizacion);
        } catch (err) {
            logger.logError('Error al obtener cotización', err);
            res.status(500).json({ error: 'Error al obtener cotización', details: err.message });
        }
    },

    /**
     * Sugerir datos del formulario a partir de la placa
     * GET /api/cotizaciones/sugerencia/:placa
     * Responde 200 con { encontrado: false } si no hay datos (no es un error).
     */
    async getSugerenciaPorPlaca(req, res) {
        try {
            const placa = String(req.params.placa || '').replace(/\s+/g, '').toUpperCase();
            if (!/^[A-Z0-9]{5,7}$/.test(placa)) {
                return res.status(400).json({ error: 'Placa inválida' });
            }

            const sugerencia = await CotizacionModel.findSugerenciaPorPlaca(placa);
            if (!sugerencia) {
                return res.json({ encontrado: false, placa });
            }
            res.json({ encontrado: true, ...sugerencia });
        } catch (err) {
            logger.logError('Error obteniendo sugerencia por placa', err);
            res.status(500).json({ error: 'Error al buscar datos de la placa', details: err.message });
        }
    },

    /**
     * Crear nueva cotización con items e imágenes
     */
    async create(req, res) {
        let urlsSubidas = [];
        let client;

        try {
            const {
                fecha,
                nombre_cliente,
                nit_cc,
                telefono,
                vehiculo,
                placa,
                kilometraje,
                nombre_mecanico,
                segundo_mecanico,
                observaciones,
                estatus,
                porcentaje_descuento,
                subtotal,
                descuento,
                total,
                items,
                tiempo_trabajo,
                validez_cotizacion,
                garantia
            } = req.body;

            const imagenes = req.files || [];

            // 🔹 Parsear items de forma segura
            let parsedItems = items;
            if (typeof items === 'string') {
                try {
                    parsedItems = JSON.parse(items);
                } catch (err) {
                    logger.logError('Error parseando items de cotización', err);
                    parsedItems = [];
                }
            } else if (!Array.isArray(items)) {
                logger.logWarn('Items no es un array ni string, usando array vacío');
                parsedItems = [];
            }

            // 🔹 Validar disponibilidad de stock antes de guardar
            const validacion = await CotizacionInventarioService.validarDisponibilidad(parsedItems);
            if (!validacion.valid) {
                return res.status(400).json({
                    error: 'Stock insuficiente',
                    detalles: validacion.errors
                });
            }

            // 🔹 Subir imágenes a Cloudinary antes de abrir la transacción
            //    (no retener una conexión del pool durante la subida)
            urlsSubidas = await ImageStorage.uploadImages(imagenes);

            client = await pool.connect();
            await client.query('BEGIN');

            // 🔹 Vincular items con repuestos del inventario
            const itemsVinculados = await CotizacionInventarioService.vincularRepuestos(parsedItems);

            // 1️⃣ Crear cotización
            const cotizacionData = {
                fecha,
                nombre_cliente,
                nit_cc,
                telefono,
                vehiculo,
                placa,
                kilometraje,
                nombre_mecanico,
                segundo_mecanico,
                observaciones,
                estatus,
                porcentaje_descuento,
                descuento,
                subtotal,
                total,
                tiempo_trabajo,
                validez_cotizacion,
                garantia
            };

            const nuevaCotizacion = await CotizacionModel.create(cotizacionData, client);
            const idCotizacion = nuevaCotizacion.id_cotizacion;

            // 2️⃣ Insertar items (usando client para estar dentro de la transacción)
            for (const item of itemsVinculados) {
                await CotizacionItem.create({
                    id_cotizacion: idCotizacion,
                    descripcion: item.descripcion,
                    cantidad: item.cantidad,
                    precio_unitario: item.precio_unitario,
                    total: item.sub_total || (item.cantidad * item.precio_unitario),
                    repuesto_id: item.repuesto_id || null,
                    referencia: item.referencia || null,
                    stock_afectado: false
                }, client);
            }

            // 3️⃣ Insertar imágenes (usando client para estar dentro de la transacción)
            for (const imageUrl of urlsSubidas) {
                await CotizacionImagenModel.create({
                    id_cotizacion: idCotizacion,
                    imagen_url: imageUrl
                }, client);
            }

            await client.query('COMMIT');

            res.status(201).json({
                message: 'Cotización creada con éxito',
                id: idCotizacion
            });

        } catch (error) {
            if (client) await client.query('ROLLBACK');
            // La cotización no se guardó: no dejar imágenes huérfanas en Cloudinary
            await ImageStorage.deleteImages(urlsSubidas);
            logger.logError('Error creando cotización', error);
            res.status(error.status || 500).json({
                error: 'Error al crear cotización',
                details: error.message
            });
        } finally {
            if (client) client.release();
        }
    },

    /**
     * Actualizar cotización existente
     */
    async update(req, res) {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            const { id } = req.params;
            const {
                fecha,
                nombre_cliente,
                nit_cc,
                telefono,
                vehiculo,
                placa,
                kilometraje,
                nombre_mecanico,
                segundo_mecanico,
                observaciones,
                estatus,
                porcentaje_descuento,
                descuento,
                subtotal,
                total,
                items,
                tiempo_trabajo,
                validez_cotizacion,
                garantia
            } = req.body;

            // 🔹 Obtener estatus anterior
            const cotizacionAnterior = await CotizacionModel.findById(id);
            if (!cotizacionAnterior) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Cotización no encontrada' });
            }

            const estatusAnterior = cotizacionAnterior.estatus;
            const inventarioProcesado = cotizacionAnterior.inventario_procesado;

            // 🔹 Validar transiciones de estado permitidas
            if (estatus && estatus !== estatusAnterior) {
                const transicionesPermitidas = {
                    'Pendiente': ['Aprobada', 'Rechazada'],
                    'Aprobada': ['Rechazada'],
                    'Rechazada': []
                };

                const permitidas = transicionesPermitidas[estatusAnterior] || [];
                if (!permitidas.includes(estatus)) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        error: `No se puede cambiar el estado de "${estatusAnterior}" a "${estatus}"`
                    });
                }
            }

            // 🔹 Bloquear edición de cotizaciones aprobadas (solo permitir cambio de estado)
            if (estatusAnterior === 'Aprobada' && estatus !== 'Rechazada') {
                await client.query('ROLLBACK');
                return res.status(400).json({
                    error: 'No se puede editar una cotización aprobada. Solo se permite rechazarla.'
                });
            }

            // 🔹 Validar disponibilidad de stock si hay items
            if (items && items.length > 0) {
                const validacion = await CotizacionInventarioService.validarDisponibilidad(items);
                if (!validacion.valid) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                        error: 'Stock insuficiente',
                        detalles: validacion.errors
                    });
                }
            }

            // 1️⃣ Actualizar cotización
            const cotizacionData = {
                fecha,
                nombre_cliente,
                nit_cc,
                telefono,
                vehiculo,
                placa,
                kilometraje,
                nombre_mecanico,
                segundo_mecanico,
                observaciones,
                estatus,
                porcentaje_descuento,
                descuento,
                subtotal,
                total,
                tiempo_trabajo,
                validez_cotizacion,
                garantia
            };

            await CotizacionModel.update(id, cotizacionData, client);

            // 2️⃣ Manejar items si se enviaron
            if (items && items.length > 0) {
                // Obtener IDs actuales de la DB
                const existingItems = await CotizacionItem.getByCotizacionId(id, client);
                const existingIds = existingItems.map(i => i.id_cotizacion_item);

                // Separar items a actualizar vs insertar
                const itemsToUpdate = items.filter(i => i.id_cotizacion_item);
                const itemsToInsert = items.filter(i => !i.id_cotizacion_item);

                // Vincular items nuevos con repuestos
                const itemsToInsertVinculados = await CotizacionInventarioService.vincularRepuestos(itemsToInsert);

                // Actualizar items existentes
                for (const item of itemsToUpdate) {
                    await CotizacionItem.update(item.id_cotizacion_item, {
                        id_cotizacion: id,
                        descripcion: item.descripcion,
                        cantidad: item.cantidad,
                        precio_unitario: item.precio_unitario,
                        total: item.total || (item.cantidad * item.precio_unitario),
                        repuesto_id: item.repuesto_id,
                        referencia: item.referencia,
                        stock_afectado: item.stock_afectado || false
                    }, client);
                }

                // Insertar nuevos items
                for (const item of itemsToInsertVinculados) {
                    await CotizacionItem.create({
                        id_cotizacion: id,
                        descripcion: item.descripcion,
                        cantidad: item.cantidad,
                        precio_unitario: item.precio_unitario,
                        total: item.sub_total || (item.cantidad * item.precio_unitario),
                        repuesto_id: item.repuesto_id || null,
                        referencia: item.referencia || null,
                        stock_afectado: false
                    }, client);
                }

                // Eliminar items que fueron removidos
                const updatedIds = itemsToUpdate.map(i => i.id_cotizacion_item);
                const idsToDelete = existingIds.filter(id => !updatedIds.includes(id));

                for (const itemId of idsToDelete) {
                    await CotizacionItem.delete(itemId, client);
                }
            }

            // 🔹 Procesar inventario si se aprueba la cotización
            if (estatus === 'Aprobada' && estatusAnterior !== 'Aprobada') {
                const resultado = await CotizacionInventarioService.procesarSalidaInventario(
                    id,
                    req.user?.id_usuario,
                    client
                );
                logger.logInfo(`Inventario procesado para cotización ${id}`, resultado);
            }

            // 🔹 Revertir inventario si se rechaza una cotización aprobada
            if (estatus === 'Rechazada' && estatusAnterior === 'Aprobada' && inventarioProcesado) {
                const resultado = await CotizacionInventarioService.revertirSalidaInventario(id, client);
                logger.logInfo(`Inventario revertido para cotización ${id}`, resultado);
            }

            await client.query('COMMIT');

            res.json({
                message: 'Cotización actualizada exitosamente',
                id
            });

        } catch (error) {
            await client.query('ROLLBACK');
            logger.logError('Error actualizando cotización', error);
            res.status(500).json({
                error: 'Error al actualizar cotización',
                details: error.message
            });
        } finally {
            client.release();
        }
    },

    /**
     * Eliminar cotización con sus items e imágenes
     */
    async delete(req, res) {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');

            const { id } = req.params;

            // 1️⃣ Obtener rutas de las imágenes antes de borrarlas
            const imagenesRes = await client.query(
                'SELECT imagen_url FROM cotizacion_imagenes WHERE id_cotizacion = $1',
                [id]
            );

            const imagenes = imagenesRes.rows;

            // Verificar que la cotización existe
            const cotizacionRes = await client.query(
                'SELECT id_cotizacion FROM cotizaciones WHERE id_cotizacion = $1',
                [id]
            );

            if (cotizacionRes.rows.length === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ error: 'Cotización no encontrada' });
            }

            // 2️⃣ Eliminar registros de imágenes (los archivos se borran tras el COMMIT)
            await client.query(
                'DELETE FROM cotizacion_imagenes WHERE id_cotizacion = $1',
                [id]
            );

            // 3️⃣ Eliminar items
            await client.query(
                'DELETE FROM cotizacion_items WHERE id_cotizacion = $1',
                [id]
            );

            // 4️⃣ Eliminar la cotización
            await client.query(
                'DELETE FROM cotizaciones WHERE id_cotizacion = $1',
                [id]
            );

            await client.query('COMMIT');

            // 5️⃣ Borrar los archivos solo si la eliminación en BD se confirmó
            const urls = imagenes.map(img => img.imagen_url);
            await ImageStorage.deleteImages(urls);
            urls.forEach(borrarArchivoLocal);

            logger.logInfo('Cotización eliminada exitosamente', { id });
            res.json({ message: 'Cotización eliminada correctamente' });

        } catch (error) {
            await client.query('ROLLBACK');
            logger.logError('Error eliminando cotización', error);
            res.status(500).json({
                error: 'Error al eliminar cotización',
                details: error.message
            });
        } finally {
            client.release();
        }
    },

    /**
     * Contar cotizaciones aprobadas
     */
    async countApproved(req, res) {
        try {
            const count = await CotizacionModel.countByEstatus('Aprobada');
            res.json({ count });
        } catch (err) {
            logger.logError('Error contando cotizaciones aprobadas', err);
            res.status(500).json({ error: 'Error al contar cotizaciones', details: err.message });
        }
    },

    /**
     * Obtener distribución de órdenes por mecánico (para gráficos)
     */
    async distributionByMechanic(req, res) {
        try {
            const distribution = await CotizacionModel.getDistribucionPorMecanico();
            res.json(distribution);
        } catch (err) {
            logger.logError('Error obteniendo distribución por mecánico', err);
            res.status(500).json({ error: 'Error al obtener distribución', details: err.message });
        }
    },

    /**
     * Obtener cotizaciones por semana (para gráficos)
     */
    async countByMonth(req, res) {
        try {
            const counts = await CotizacionModel.getCotizacionesPorSemana();
            res.json(counts);
        } catch (err) {
            logger.logError('Error obteniendo cotizaciones por semana', err);
            res.status(500).json({ error: 'Error al obtener estadísticas', details: err.message });
        }
    }
,

        /**
         * Generar PDF de una cotización usando Puppeteer
         */
    /**
     * Subir imágenes a una cotización existente
     */
    async uploadImages(req, res) {
        try {
            const { id } = req.params;
            const imagenes = req.files || [];

            if (imagenes.length === 0) {
                return res.status(400).json({ error: 'No se enviaron imágenes' });
            }

            // Verificar que la cotización existe
            const cotizacion = await CotizacionModel.findById(id);
            if (!cotizacion) {
                return res.status(404).json({ error: 'Cotización no encontrada' });
            }

            // Verificar límite de 5 imágenes totales (antes de subir nada a Cloudinary)
            const existingCount = await CotizacionImagenModel.countByCotizacionId(id);
            if (existingCount + imagenes.length > 5) {
                return res.status(400).json({
                    error: `Solo se permiten 5 imágenes por cotización. Ya tiene ${existingCount}.`
                });
            }

            const urlsSubidas = await ImageStorage.uploadImages(imagenes, id);

            const imagenesCreadas = [];
            try {
                for (const imageUrl of urlsSubidas) {
                    const imagen = await CotizacionImagenModel.create({
                        id_cotizacion: id,
                        imagen_url: imageUrl
                    });
                    imagenesCreadas.push({ ...imagen, url: imageUrl });
                }
            } catch (dbError) {
                // Revertir: quitar de Cloudinary las imágenes que no quedaron registradas
                const registradas = imagenesCreadas.map(img => img.imagen_url);
                await ImageStorage.deleteImages(urlsSubidas.filter(url => !registradas.includes(url)));
                throw dbError;
            }

            logger.logInfo('Imágenes subidas a cotización', { id, cantidad: imagenes.length });
            res.status(201).json({ imagenes: imagenesCreadas });
        } catch (error) {
            logger.logError('Error al subir imágenes', error);
            res.status(error.status || 500).json({ error: 'Error al subir imágenes', details: error.message });
        }
    },

    /**
     * Eliminar una imagen de una cotización
     */
    async deleteImage(req, res) {
        try {
            const { id } = req.params;
            const { imagen_url } = req.body;

            if (!imagen_url) {
                return res.status(400).json({ error: 'Se requiere imagen_url' });
            }

            // Verificar que la cotización existe
            const cotizacion = await CotizacionModel.findById(id);
            if (!cotizacion) {
                return res.status(404).json({ error: 'Cotización no encontrada' });
            }

            // Valor tal como se guarda en BD: URL de Cloudinary completa,
            // o ruta relativa "uploads/..." para imágenes antiguas en disco local
            let storedUrl = imagen_url;
            if (!ImageStorage.isCloudinaryUrl(imagen_url) && imagen_url.includes('/uploads/')) {
                storedUrl = 'uploads/' + imagen_url.split('/uploads/').pop();
            }

            // Buscar la imagen en la BD
            const imagenes = await CotizacionImagenModel.findByCotizacionId(id);
            const imagen = imagenes.find(img => img.imagen_url === storedUrl);

            if (!imagen) {
                return res.status(404).json({ error: 'Imagen no encontrada en esta cotización' });
            }

            // Eliminar registro de BD y luego el archivo
            await CotizacionImagenModel.delete(imagen.id_imagen);
            await ImageStorage.deleteImages([storedUrl]);
            borrarArchivoLocal(storedUrl);

            logger.logInfo('Imagen eliminada de cotización', { id, imagen_url: storedUrl });
            res.json({ message: 'Imagen eliminada correctamente' });
        } catch (error) {
            logger.logError('Error al eliminar imagen', error);
            res.status(500).json({ error: 'Error al eliminar imagen', details: error.message });
        }
    },

        async generatePdf(req, res) {
                try {
                        const { id } = req.params;
                        const cotizacion = await CotizacionModel.findById(id);

                        if (!cotizacion) {
                                return res.status(404).json({ error: 'Cotización no encontrada' });
                        }

                        logger.logInfo(`Generando PDF para cotización ${id}`, { nombre_cliente: cotizacion.nombre_cliente });

                        // ?plantilla=clasica|navidad permite previsualizar sin cambiar la configuración general
                        const plantilla = PLANTILLAS_PDF.includes(req.query.plantilla)
                                ? req.query.plantilla
                                : await obtenerPlantillaPdf();
                        const { imagenes, omitidas } = await obtenerImagenesParaPdf(cotizacion.imagenes || []);

                        const pdfBuffer = await generateQuotationPDF(cotizacion, { plantilla, imagenes });

                        if (!pdfBuffer || pdfBuffer.length === 0) {
                                throw new Error('El PDF generado está vacío');
                        }

                        logger.logInfo(`PDF generado exitosamente para cotización ${id}`, {
                                size: pdfBuffer.length, plantilla, imagenes: imagenes.length, imagenes_omitidas: omitidas,
                        });

                        res.set({
                                'Content-Type': 'application/pdf',
                                'Content-Disposition': `attachment; filename="Cotizacion-${(cotizacion.nombre_cliente || 'cliente').replace(/[^a-z0-9\-]/gi, '_')}.pdf"`,
                                'Content-Length': pdfBuffer.length,
                                'Cache-Control': 'no-cache'
                        });

                        return res.send(pdfBuffer);

                } catch (error) {
                        logger.logError('Error generando PDF de cotización', error);
                        return res.status(500).json({ error: 'Error generando PDF', details: error.message });
                }
        }
};

module.exports = cotizacionController;
