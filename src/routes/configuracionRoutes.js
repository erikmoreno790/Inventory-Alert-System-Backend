const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/authMiddleware');
const { configuracionController } = require('../controllers/configuracionController');

router.use(authenticate);

// Tema visual (app + PDF de cotizaciones): todos lo consultan, solo admin lo cambia
router.get('/tema', authorize('admin', 'user'), configuracionController.getTema);
router.put('/tema', authorize('admin'), configuracionController.setTema);

module.exports = router;
