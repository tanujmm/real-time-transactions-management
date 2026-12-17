const express = require('express')
const router = express.Router()

const idempotencyMiddleware = require('../middlewares/idempotency.middleware.js')
const transferController = require('../controllers/transfer.controller.js')


router.get('/', transferController.listTransfers)
router.get('/:id', transferController.getTransfer)
router.post('/', idempotencyMiddleware, transferController.handleTransfer)
module.exports = router