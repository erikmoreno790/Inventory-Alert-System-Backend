const express = require('express');
const router = express.Router();
const cotizacionController = require('../controllers/cotizacionController');
const cotizacionInventarioController = require('../controllers/cotizacionInventarioController');
const { authenticate, authorize } = require('../middleware/authMiddleware');
const multer = require("multer");

// Las imágenes se mantienen en memoria y el controlador las sube a Cloudinary
// (el disco de Render es efímero, no se guarda nada localmente).
const storage = multer.memoryStorage();

// Filtro para validar tipos de archivo
const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp'];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Tipo de archivo no permitido. Solo se permiten imágenes JPEG, PNG y WebP.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB por archivo
    files: 5 // Máximo 5 archivos
  }
});

// Todas requieren autenticación
router.use(authenticate);

// 🔹 Rutas específicas PRIMERO (antes de /:id para evitar conflictos)
router.get('/approved/count', authorize("admin", "user"), cotizacionController.countApproved);
router.get('/sugerencia/:placa', authorize("admin", "user"), cotizacionController.getSugerenciaPorPlaca);
router.post('/validar-stock', authorize("admin", "user"), cotizacionInventarioController.validarStock);

// 🔹 Rutas de inventario con ID
router.post('/:id/aprobar', authorize("admin", "user"), cotizacionInventarioController.aprobarCotizacion);
router.get('/:id/movimientos', authorize("admin", "user"), cotizacionInventarioController.verMovimientos);
// Generación de PDF con Puppeteer
router.get('/:id/pdf', authorize("admin", "user"), cotizacionController.generatePdf);

// 🔹 Rutas de imágenes
router.post('/:id/imagenes', authorize("admin", "user"), upload.array("imagenes", 5), cotizacionController.uploadImages);
router.delete('/:id/imagenes', authorize("admin", "user"), cotizacionController.deleteImage);

// 🔹 Rutas CRUD principales
router.post('/', authorize("admin", "user"), upload.array("imagenes", 5), cotizacionController.create);
router.get('/', authorize("admin", "user"), cotizacionController.getAll);
router.get('/:id', authorize("admin", "user"), cotizacionController.getById);
router.put('/:id', authorize("admin", "user"), cotizacionController.update);
router.delete('/:id', authorize("admin"), cotizacionController.delete);


module.exports = router;
