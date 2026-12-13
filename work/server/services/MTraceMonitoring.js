'use strict';

const MTraceMonitoringRepository = require('../repositories/MTraceMonitoring.js');

const MATERIALS = [
  ['lime1', 'Kalk1_kg'],
  ['lime2', 'Kalk2_kg'],
  ['cement1', 'Zement1_kg'],
  ['cement2', 'Zement2_kg'],
  ['gypsum', 'Gips_kg'],
  ['additive', 'Additive_kg'],
  ['coldWater', 'Kaltwasser_kg'],
  ['warmWater', 'Warmwasser_kg'],
  ['sand', 'Sand_kg'],
  ['returnSolid', 'Retur_Feststoff_kg'],
  ['aluminium1', 'Aluminium1_kg'],
  ['aluminium2', 'Aluminium2_kg'],
  ['aluminiumRW', 'AluminiumRW_kg'],
];

const RECIPE_SLOTS = [
  ['K1_1', 'K1_1_Actual'],
  ['K1_2', 'K1_2_Actual'],
  ['K2_1', 'K2_1_Actual'],
  ['K2_2', 'K2_2_Actual'],
  ['K3_1', 'K3_1_Actual'],
  ['K3_2', 'K3_2_Actual'],
];

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function mapConsumption(rows) {
  const total = rows.find((row) => row.Tag === 'GESAMT') || {};

  return {
    mixCount: toNumber(total.Mischungen) || 0,
    materials: MATERIALS.map(([key, column]) => ({
      key,
      quantityKg: toNumber(total[column]),
    })),
  };
}

function mapCasting(row) {
  return {
    castId: String(row.CAST_ID),
    castingTime: row.CastingTime,
    recipes: RECIPE_SLOTS.map(([slot, actualColumn]) => ({
      slot,
      recipeNumber: row[slot] === null || row[slot] === undefined
        ? null
        : String(row[slot]),
      actualKg: toNumber(row[actualColumn]),
    })),
    actuals: {
      coldWaterKg: toNumber(row.ColdWater_Actual),
      warmWaterKg: toNumber(row.WarmWater_Actual),
      sandSlurryKg: toNumber(row.SandSlurry_Actual),
      returnSlurryKg: toNumber(row.ReturnSlurry_Actual),
      aluminium1Kg: toNumber(row.Alu1_Actual),
      aluminium2Kg: toNumber(row.Alu2_Actual),
      aluminiumRwKg: toNumber(row.AluRW_Actual),
    },
    recipeParameters: {
      sandSlurrySolidPercent: toNumber(row.SandSlurry_Solid),
      returnSlurrySolidPercent: toNumber(row.BackSlurry_Solid),
      waterAluminium1: toNumber(row.Calc_WaterAlu1),
      waterAluminium2: toNumber(row.Calc_WaterAlu2),
    },
  };
}

class MTraceMonitoringService {
  static async getDailyReport(date) {
    const [consumptionRows, castingRows] = await Promise.all([
      MTraceMonitoringRepository.getDailyConsumption(date),
      MTraceMonitoringRepository.getCastings(date),
    ]);

    return {
      date,
      consumption: mapConsumption(consumptionRows),
      castings: castingRows.map(mapCasting),
    };
  }
}

module.exports = MTraceMonitoringService;
