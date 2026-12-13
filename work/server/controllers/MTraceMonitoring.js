'use strict';

const MTraceMonitoringService = require('../services/MTraceMonitoring.js');
const { Pages, PageAndRoles } = require('../db/models');

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

class MTraceMonitoringController {
  static async requireReadAccess(req, res, next) {
    try {
      const user = req.session?.user;
      if (!user?.id) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (Number(user.role) === 3) return next();

      const page = await Pages.findOne({
        where: { page_name: 'mtrace_monitoring' },
      });
      const permission = page
        ? await PageAndRoles.findOne({
            where: { page_id: page.id, role_id: user.role },
          })
        : null;

      if (!permission?.read) {
        return res.status(403).json({ error: 'Access denied' });
      }
      return next();
    } catch (error) {
      console.error('mTrace access check failed:', error.message);
      return res.status(500).json({ error: 'Access check failed' });
    }
  }

  static async getDaily(req, res) {
    const { date } = req.query;
    if (!isValidDate(date)) {
      return res.status(400).json({ error: 'Invalid date. Use YYYY-MM-DD' });
    }

    try {
      const report = await MTraceMonitoringService.getDailyReport(date);
      return res.status(200).json(report);
    } catch (error) {
      console.error(
        'mTrace daily report failed:',
        error.code || error.name,
        error.message,
      );
      return res.status(503).json({
        error: 'mTrace is unavailable. Check the connection and try again.',
      });
    }
  }
}

module.exports = MTraceMonitoringController;
