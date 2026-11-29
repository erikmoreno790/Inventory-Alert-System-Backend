const express = require('express');
const router = express.Router();
const alertController = require('../controllers/alertController');
const { authenticate, authorize } = require('../middleware/authMiddleware');

// Todas requieren autenticación
router.use(authenticate);

// Rutas de alertas (acceso según roles)
router.get('/', authorize('admin', 'user'), alertController.getAll);
router.get('/estadisticas', authorize('admin', 'user'), alertController.getEstadisticas);
router.get('/:id', authorize('admin', 'user'), alertController.getById);
router.put('/:id/read', authorize('admin', 'user'), alertController.markAsRead);
router.delete('/:id', authorize('admin', 'user'), alertController.delete);
router.post('/generar', authorize('admin', 'user'), alertController.generarAlertas);

module.exports = router;
