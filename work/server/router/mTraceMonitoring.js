'use strict';

const { Router } = require('express');
const MTraceMonitoringController = require('../controllers/MTraceMonitoring.js');

const router = Router();

router.get(
  '/daily',
  MTraceMonitoringController.requireReadAccess,
  MTraceMonitoringController.getDaily,
);

module.exports = router;
