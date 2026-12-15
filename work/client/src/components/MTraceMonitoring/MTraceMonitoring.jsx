import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FiAlertTriangle,
  FiChevronDown,
  FiChevronRight,
  FiRefreshCw,
} from 'react-icons/fi';
import api from '../../api/axiosConfig';
import './MTraceMonitoring.css';

const MATERIAL_LABELS = {
  lime1: 'Lime 1',
  lime2: 'Lime 2',
  cement1: 'Cement 1',
  cement2: 'Cement 2',
  gypsum: 'Gypsum',
  additive: 'Additive',
  coldWater: 'Cold water',
  warmWater: 'Warm water',
  sand: 'Sand, dry substance',
  returnSolid: 'Return slurry, dry substance',
  aluminium1: 'Aluminium 1',
  aluminium2: 'Aluminium 2',
  aluminiumRW: 'Aluminium RW',
};

const ACTUAL_LABELS = {
  coldWaterKg: 'Cold water',
  warmWaterKg: 'Warm water',
  sandSlurryKg: 'Sand slurry',
  returnSlurryKg: 'Return slurry',
  aluminium1Kg: 'Aluminium 1',
  aluminium2Kg: 'Aluminium 2',
  aluminiumRwKg: 'Aluminium RW',
};

const PARAMETER_LABELS = {
  sandSlurrySolidPercent: 'Sand slurry solid',
  returnSlurrySolidPercent: 'Return slurry solid',
  waterAluminium1: 'Water / aluminium 1',
  waterAluminium2: 'Water / aluminium 2',
};

function getLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatNumber(value, maximumFractionDigits = 2) {
  if (value === null || value === undefined) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits,
  });
}

function MTraceMonitoring() {
  const [selectedDate, setSelectedDate] = useState(getLocalDate);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(null);
  const [expandedCastings, setExpandedCastings] = useState(new Set());
  const requestId = useRef(0);

  const loadReport = useCallback(async (date) => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError('');
    setReport(null);
    setLoadedAt(null);
    setExpandedCastings(new Set());

    if (!date) {
      setError('Select a production date.');
      setLoading(false);
      return;
    }

    try {
      const response = await api.get('/mtraceMonitoring/daily', {
        params: { date },
        withCredentials: true,
      });
      if (requestId.current !== currentRequest) return;
      setReport(response.data);
      setLoadedAt(new Date());
    } catch (requestError) {
      if (requestId.current !== currentRequest) return;
      setError(
        requestError.response?.data?.error ||
          'Unable to load the mTrace report. Try again.',
      );
    } finally {
      if (requestId.current === currentRequest) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport(selectedDate);
    return () => {
      requestId.current += 1;
    };
  }, [selectedDate, loadReport]);

  const toggleCasting = (castId) => {
    setExpandedCastings((current) => {
      const next = new Set(current);
      if (next.has(castId)) next.delete(castId);
      else next.add(castId);
      return next;
    });
  };

  const recipeNumbers = report
    ? report.castings.reduce((result, casting) => {
        casting.recipes.forEach(({ recipeNumber }) => {
          if (recipeNumber) result.add(recipeNumber);
        });
        return result;
      }, new Set()).size
    : 0;

  return (
    <div className="mtr-page">
      <div className="mtr-heading">
        <div>
          <h1>Daily production report</h1>
          <p>Material consumption and casting records from mTrace.</p>
        </div>
        <div className="mtr-controls">
          <label htmlFor="mtrace-date">Production date</label>
          <input
            id="mtrace-date"
            type="date"
            value={selectedDate}
            onChange={(event) => setSelectedDate(event.target.value)}
            disabled={loading}
          />
          <button
            className="mtr-refresh"
            type="button"
            onClick={() => loadReport(selectedDate)}
            disabled={loading || !selectedDate}
          >
            <FiRefreshCw className={loading ? 'mtr-spinning' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="mtr-error" role="alert">
          <FiAlertTriangle aria-hidden="true" />
          <div>
            <strong>Report unavailable</strong>
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => loadReport(selectedDate)}>
            Try again
          </button>
        </div>
      )}

      {loading && (
        <div className="mtr-loading" role="status">
          <span className="mtr-loader" aria-hidden="true" />
          Loading data from mTrace…
        </div>
      )}

      {!loading && !error && report && (
        <>
          <section className="mtr-summary" aria-label="Daily summary">
            <div className="mtr-summary-primary">
              <span>Castings recorded</span>
              <strong>{report.consumption.mixCount}</strong>
            </div>
            <dl className="mtr-summary-meta">
              <div>
                <dt>Report date</dt>
                <dd>{report.date}</dd>
              </div>
              <div>
                <dt>Journal rows</dt>
                <dd>{report.castings.length}</dd>
              </div>
              <div>
                <dt>Recipes used</dt>
                <dd>{recipeNumbers}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{loadedAt?.toLocaleTimeString('en-GB')}</dd>
              </div>
            </dl>
          </section>

          {report.castings.length === 0 && (
            <div className="mtr-empty" role="status">
              No castings were recorded for this date. Choose another date or refresh the report.
            </div>
          )}

          <div className="mtr-report-grid">
            <section className="mtr-panel mtr-consumption">
              <div className="mtr-panel-heading">
                <div>
                  <h2>Material consumption</h2>
                  <p>Calculated daily totals</p>
                </div>
                <span>kg</span>
              </div>
              <div className="mtr-table-scroll">
                <table className="mtr-table">
                  <thead>
                    <tr>
                      <th scope="col">Material</th>
                      <th scope="col" className="mtr-numeric">Consumption</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.consumption.materials.map((material) => (
                      <tr key={material.key}>
                        <td>{MATERIAL_LABELS[material.key] || material.key}</td>
                        <td className="mtr-numeric">
                          {formatNumber(material.quantityKg)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mtr-panel mtr-journal">
              <div className="mtr-panel-heading">
                <div>
                  <h2>Casting journal</h2>
                  <p>Expand a row to view recipes and actual dosages</p>
                </div>
                <span>{report.castings.length} rows</span>
              </div>
              <div className="mtr-table-scroll">
                <table className="mtr-table mtr-casting-table">
                  <thead>
                    <tr>
                      <th scope="col">Casting</th>
                      <th scope="col">Time</th>
                      <th scope="col">Recipes</th>
                      <th scope="col"><span className="mtr-sr-only">Details</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.castings.map((casting) => {
                      const isExpanded = expandedCastings.has(casting.castId);
                      const detailsId = `casting-${casting.castId}`;
                      const recipes = casting.recipes
                        .map(({ recipeNumber }) => recipeNumber)
                        .filter(Boolean)
                        .join(', ');

                      return (
                        <CastingRows
                          key={casting.castId}
                          casting={casting}
                          recipes={recipes}
                          isExpanded={isExpanded}
                          detailsId={detailsId}
                          onToggle={() => toggleCasting(casting.castId)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function CastingRows({ casting, recipes, isExpanded, detailsId, onToggle }) {
  return (
    <>
      <tr className={isExpanded ? 'mtr-row-expanded' : ''}>
        <td className="mtr-cast-id">#{casting.castId}</td>
        <td title={casting.castingTime}>{casting.castingTime?.slice(11, 19) || '—'}</td>
        <td className="mtr-recipe-list">{recipes || '—'}</td>
        <td className="mtr-expand-cell">
          <button
            className="mtr-expand"
            type="button"
            aria-expanded={isExpanded}
            aria-controls={detailsId}
            aria-label={`${isExpanded ? 'Hide' : 'Show'} casting ${casting.castId} details`}
            onClick={onToggle}
          >
            {isExpanded ? <FiChevronDown /> : <FiChevronRight />}
          </button>
        </td>
      </tr>
      {isExpanded && (
        <tr className="mtr-details-row">
          <td colSpan="4" id={detailsId}>
            <div className="mtr-details">
              <DetailSection title="Recipes and actual dosages">
                <div className="mtr-recipe-grid">
                  {casting.recipes.map((recipe) => (
                    <div className="mtr-recipe" key={recipe.slot}>
                      <span>{recipe.slot}</span>
                      <strong>Recipe {recipe.recipeNumber || '—'}</strong>
                      <span>{formatNumber(recipe.actualKg)} kg actual</span>
                    </div>
                  ))}
                </div>
              </DetailSection>
              <div className="mtr-detail-columns">
                <DetailSection title="Other actual values">
                  <dl className="mtr-definition-list">
                    {Object.entries(casting.actuals).map(([key, value]) => (
                      <div key={key}>
                        <dt>{ACTUAL_LABELS[key]}</dt>
                        <dd>{formatNumber(value)} kg</dd>
                      </div>
                    ))}
                  </dl>
                </DetailSection>
                <DetailSection title="Recipe parameters">
                  <dl className="mtr-definition-list">
                    {Object.entries(casting.recipeParameters).map(([key, value]) => (
                      <div key={key}>
                        <dt>{PARAMETER_LABELS[key]}</dt>
                        <dd>
                          {formatNumber(value, 4)}
                          {key.endsWith('Percent') ? ' %' : ''}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </DetailSection>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function DetailSection({ title, children }) {
  return (
    <section className="mtr-detail-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export default MTraceMonitoring;
