'use strict';

const sql = require('mssql');

const DAILY_CONSUMPTION_QUERY = `
DECLARE @von char(8) = CONVERT(char(8), @date, 112);
DECLARE @bis char(8) = CONVERT(char(8), DATEADD(day, 1, @date), 112);

;WITH Verbrauch AS (
    SELECT
        CAST(c.CastingTime AS date) AS Tag,
        SUM(CASE WHEN v.RohstoffNr = 1 THEN v.Menge ELSE 0 END) AS Kalk1,
        SUM(CASE WHEN v.RohstoffNr = 2 THEN v.Menge ELSE 0 END) AS Kalk2,
        SUM(CASE WHEN v.RohstoffNr = 3 THEN v.Menge ELSE 0 END) AS Zement1,
        SUM(CASE WHEN v.RohstoffNr = 4 THEN v.Menge ELSE 0 END) AS Zement2,
        SUM(CASE WHEN v.RohstoffNr = 5 THEN v.Menge ELSE 0 END) AS Gips,
        SUM(CASE WHEN v.RohstoffNr = 6 THEN v.Menge ELSE 0 END) AS Additive,
        MAX(TRY_CONVERT(decimal(18,2), c.ColdWater_Actual)) AS Kaltwasser,
        MAX(TRY_CONVERT(decimal(18,2), c.WarmWater_Actual)) AS Warmwasser,
        MAX(TRY_CONVERT(decimal(18,4), c.SandSlurry_Actual)
            * TRY_CONVERT(decimal(18,4), e.SandSlurry_Solid) / 100.0) AS Sand,
        MAX(TRY_CONVERT(decimal(18,4), c.ReturnSlurry_Actual)
            * TRY_CONVERT(decimal(18,4), e.BackSlurry_Solid) / 100.0) AS Retur_Feststoff,
        MAX(CAST(ROUND(TRY_CONVERT(decimal(18,4), c.Alu1_Actual)
            / NULLIF(TRY_CONVERT(decimal(18,4), e.Calc_WaterAlu1) + 1, 0), 2)
            AS decimal(18,2))) AS Aluminium1,
        MAX(CAST(ROUND(TRY_CONVERT(decimal(18,4), c.Alu2_Actual)
            / NULLIF(TRY_CONVERT(decimal(18,4), e.Calc_WaterAlu2) + 1, 0), 2)
            AS decimal(18,2))) AS Aluminium2,
        MAX(TRY_CONVERT(decimal(18,2), c.AluRW_Actual)) AS AluminiumRW
    FROM dbo.CRGN AS c
    LEFT JOIN dbo.Edit AS e ON c.CAST_ID = e.CAST_ID
    CROSS APPLY (VALUES
        (c.K1_1, TRY_CONVERT(decimal(18,2), c.K1_1_Actual)),
        (c.K1_2, TRY_CONVERT(decimal(18,2), c.K1_2_Actual)),
        (c.K2_1, TRY_CONVERT(decimal(18,2), c.K2_1_Actual)),
        (c.K2_2, TRY_CONVERT(decimal(18,2), c.K2_2_Actual)),
        (c.K3_1, TRY_CONVERT(decimal(18,2), c.K3_1_Actual)),
        (c.K3_2, TRY_CONVERT(decimal(18,2), c.K3_2_Actual))
    ) AS v(RohstoffNr, Menge)
    WHERE c.CastingTime >= @von AND c.CastingTime < @bis
    GROUP BY c.CAST_ID, CAST(c.CastingTime AS date)
)
SELECT
    CASE WHEN GROUPING(Tag) = 1 THEN 'GESAMT'
         ELSE CONVERT(varchar(10), Tag, 104) END AS Tag,
    COUNT(*) AS Mischungen,
    SUM(Kalk1) AS Kalk1_kg,
    SUM(Kalk2) AS Kalk2_kg,
    SUM(Zement1) AS Zement1_kg,
    SUM(Zement2) AS Zement2_kg,
    SUM(Gips) AS Gips_kg,
    SUM(Additive) AS Additive_kg,
    SUM(Kaltwasser) AS Kaltwasser_kg,
    SUM(Warmwasser) AS Warmwasser_kg,
    SUM(Sand) AS Sand_kg,
    SUM(Retur_Feststoff) AS Retur_Feststoff_kg,
    SUM(Aluminium1) AS Aluminium1_kg,
    SUM(Aluminium2) AS Aluminium2_kg,
    SUM(AluminiumRW) AS AluminiumRW_kg
FROM Verbrauch
GROUP BY ROLLUP(Tag)
ORDER BY GROUPING(Tag), Tag;
`;

const CASTINGS_QUERY = `
SELECT
    c.CAST_ID,
    CONVERT(varchar(19), c.CastingTime, 120) AS CastingTime,
    c.K1_1,
    c.K1_1_Actual,
    c.K1_2,
    c.K1_2_Actual,
    c.K2_1,
    c.K2_1_Actual,
    c.K2_2,
    c.K2_2_Actual,
    c.K3_1,
    c.K3_1_Actual,
    c.K3_2,
    c.K3_2_Actual,
    c.ColdWater_Actual,
    c.WarmWater_Actual,
    c.SandSlurry_Actual,
    c.ReturnSlurry_Actual,
    c.Alu1_Actual,
    c.Alu2_Actual,
    c.AluRW_Actual,
    e.SandSlurry_Solid,
    e.BackSlurry_Solid,
    e.Calc_WaterAlu1,
    e.Calc_WaterAlu2
FROM dbo.CRGN AS c
LEFT JOIN dbo.Edit AS e ON c.CAST_ID = e.CAST_ID
WHERE c.CastingTime >= CONVERT(char(8), @date, 112)
  AND c.CastingTime < CONVERT(char(8), DATEADD(day, 1, @date), 112)
ORDER BY c.CastingTime DESC, c.CAST_ID DESC;
`;

let pool;
let poolPromise;

function getConfig() {
  const required = [
    'MTRACE_DB_SERVER',
    'MTRACE_DB_PORT',
    'MTRACE_DB_DATABASE',
    'MTRACE_DB_USER',
    'MTRACE_DB_PASSWORD',
  ];
  const missing = required.filter((name) => !process.env[name]);

  if (missing.length) {
    const error = new Error(`Missing mTrace configuration: ${missing.join(', ')}`);
    error.code = 'MTRACE_CONFIG';
    throw error;
  }

  return {
    server: process.env.MTRACE_DB_SERVER,
    port: Number(process.env.MTRACE_DB_PORT),
    database: process.env.MTRACE_DB_DATABASE,
    user: process.env.MTRACE_DB_USER,
    password: process.env.MTRACE_DB_PASSWORD,
    connectionTimeout: Number(process.env.MTRACE_DB_CONNECTION_TIMEOUT_MS) || 10000,
    requestTimeout: Number(process.env.MTRACE_DB_REQUEST_TIMEOUT_MS) || 15000,
    pool: {
      max: 5,
      min: 0,
      idleTimeoutMillis: 30000,
    },
    options: {
      encrypt: process.env.MTRACE_DB_ENCRYPT === 'true',
      trustServerCertificate:
        process.env.MTRACE_DB_TRUST_SERVER_CERTIFICATE !== 'false',
    },
  };
}

async function getPool() {
  if (pool?.connected) return pool;
  if (poolPromise) return poolPromise;

  const nextPool = new sql.ConnectionPool(getConfig());
  poolPromise = nextPool
    .connect()
    .then(() => {
      pool = nextPool;
      return pool;
    })
    .catch(async (error) => {
      pool = undefined;
      try {
        await nextPool.close();
      } catch {}
      throw error;
    })
    .finally(() => {
      poolPromise = undefined;
    });

  return poolPromise;
}

async function execute(query, date) {
  const connection = await getPool();
  const request = connection.request();
  request.input('date', sql.Date, new Date(`${date}T00:00:00.000Z`));
  const result = await request.query(query);
  return result.recordset;
}

class MTraceMonitoringRepository {
  static getDailyConsumption(date) {
    return execute(DAILY_CONSUMPTION_QUERY, date);
  }

  static getCastings(date) {
    return execute(CASTINGS_QUERY, date);
  }
}

module.exports = MTraceMonitoringRepository;
