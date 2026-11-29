/**
 * Migra a Cloudinary las imágenes de cotizaciones guardadas antes en disco local
 * (filas de cotizacion_imagenes cuyo imagen_url empieza por "uploads/").
 *
 * Uso (desde la raíz del backend, con DATABASE_URL y CLOUDINARY_URL en el .env correspondiente):
 *   node scripts/migrar-imagenes-cloudinary.js                       → solo informa (no cambia nada)
 *   node scripts/migrar-imagenes-cloudinary.js --aplicar             → sube los archivos que existan y actualiza la BD
 *   node scripts/migrar-imagenes-cloudinary.js --aplicar --eliminar-faltantes
 *                                                                    → además borra las filas cuyo archivo ya no existe
 *
 * Debe ejecutarse en una máquina que tenga los archivos en src/public/uploads.
 */
require('dotenv').config({
    path: process.env.NODE_ENV === 'production' ? '.env' : '.env.local'
});
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const ImageStorage = require('../src/services/imageStorageService');

const aplicar = process.argv.includes('--aplicar');
const eliminarFaltantes = process.argv.includes('--eliminar-faltantes');

(async () => {
    const { rows } = await pool.query(
        `SELECT id_imagen, id_cotizacion, imagen_url FROM cotizacion_imagenes
         WHERE imagen_url NOT LIKE 'http%' ORDER BY id_imagen`
    );

    console.log(`Imágenes locales registradas: ${rows.length}${aplicar ? '' : ' (modo informe, use --aplicar para migrar)'}`);
    const resumen = { migradas: 0, faltantes: 0, eliminadas: 0, errores: 0 };

    for (const row of rows) {
        const filePath = path.join(__dirname, '..', 'src', 'public', row.imagen_url);

        if (!fs.existsSync(filePath)) {
            resumen.faltantes++;
            console.log(`  ✗ falta archivo  #${row.id_imagen} (cotización ${row.id_cotizacion}): ${row.imagen_url}`);
            if (aplicar && eliminarFaltantes) {
                await pool.query('DELETE FROM cotizacion_imagenes WHERE id_imagen = $1', [row.id_imagen]);
                resumen.eliminadas++;
            }
            continue;
        }

        if (!aplicar) {
            console.log(`  → por migrar     #${row.id_imagen} (cotización ${row.id_cotizacion}): ${row.imagen_url}`);
            continue;
        }

        try {
            const { url } = await ImageStorage.uploadImage({ buffer: fs.readFileSync(filePath) }, row.id_cotizacion);
            await pool.query('UPDATE cotizacion_imagenes SET imagen_url = $1 WHERE id_imagen = $2', [url, row.id_imagen]);
            resumen.migradas++;
            console.log(`  ✓ migrada        #${row.id_imagen} → ${url}`);
        } catch (error) {
            resumen.errores++;
            console.error(`  ! error          #${row.id_imagen}: ${error.message}`);
        }
    }

    console.log('Resumen:', resumen);
    await pool.end();
})().catch(async (error) => {
    console.error('Error en la migración:', error.message);
    await pool.end();
    process.exit(1);
});
