import { withDateValidation } from '../utils/dateKey.js'
import { Router } from 'express'
import {
  createWaterLog,
  deleteWaterLog,
  getWaterLogs,
  updateWaterLog
} from '../controllers/waterLogController.js'

const router = withDateValidation(Router())

router.get('/:dateKey', getWaterLogs)
router.post('/', createWaterLog)
router.put('/:clientId', updateWaterLog)
router.delete('/:clientId', deleteWaterLog)

export default router
