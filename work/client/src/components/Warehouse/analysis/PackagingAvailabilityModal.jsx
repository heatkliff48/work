import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Form,
  Modal,
  Spinner,
  Table,
} from 'react-bootstrap';
import { errorToText } from '#components/Utils/errorToText.js';
import { getPackagingAvailability } from './warehouseAnalysisApi.js';
import './warehouseAnalysis.css';

const STATUS = {
  exact: { label: 'Exact packaging', variant: 'success' },
  alternative: { label: 'Covered by alternative', variant: 'info' },
  partial: { label: 'Partially covered', variant: 'warning' },
  unavailable: { label: 'No coverage', variant: 'danger' },
};

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

const formatNumber = (value) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

const formatPalletSize = (value) => String(value || '—').replace('x', '×');

function PackagingAvailabilityModal({ isOpen, toggle }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [onlyShortages, setOnlyShortages] = useState(true);
  const [coverageFilter, setCoverageFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [expandedRows, setExpandedRows] = useState(new Set());

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getPackagingAvailability();
      setResult(data);
      setExpandedRows(new Set());
    } catch (requestError) {
      setError(
        errorToText(requestError, 'Failed to calculate packaging availability'),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) loadAvailability();
  }, [isOpen, loadAvailability]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (result?.rows || []).filter((row) => {
      if (onlyShortages && row.exactShortageArea <= 0) return false;
      if (coverageFilter !== 'all' && row.coverageStatus !== coverageFilter) {
        return false;
      }
      if (!query) return true;
      return [row.orderArticle, row.productName, row.orderedArticle].some(
        (value) =>
          String(value || '')
            .toLowerCase()
            .includes(query),
      );
    });
  }, [result, onlyShortages, coverageFilter, search]);

  const toggleDetails = (row) => {
    const key = `${row.orderProductId}`;
    setExpandedRows((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const skipped =
    Number(result?.skipped?.orderLines || 0) +
    Number(result?.skipped?.warehouseEntries || 0);

  return (
    <Modal show={isOpen} onHide={toggle} size="xl" centered>
      <Modal.Header closeButton>
        <Modal.Title>Packaging availability</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {loading && (
          <div className="text-center py-5">
            <Spinner animation="border" role="status" />
            <div className="mt-2">Matching orders with compatible stock…</div>
          </div>
        )}

        {!loading && error && (
          <Alert
            variant="danger"
            className="d-flex justify-content-between gap-3"
          >
            <span>{error}</span>
            <Button
              size="sm"
              variant="outline-danger"
              onClick={loadAvailability}
            >
              Try again
            </Button>
          </Alert>
        )}

        {!loading && !error && result && (
          <>
            <div className="warehouse-analysis-summary">
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value">
                  {result.summary.shortages}
                </span>
                <span>packaging shortages</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-info">
                  {result.summary.alternative}
                </span>
                <span>covered by alternatives</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-warning">
                  {result.summary.partial}
                </span>
                <span>partial</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-danger">
                  {result.summary.unavailable}
                </span>
                <span>uncovered</span>
              </div>
              <span className="warehouse-analysis-muted ms-auto">
                {formatDate(result.checkedAt)}
              </span>
            </div>

            {skipped > 0 && (
              <Alert variant="secondary" className="py-2">
                {skipped} order lines or warehouse entries were skipped because
                their product card is missing.
              </Alert>
            )}

            <div className="warehouse-analysis-filters">
              <Form.Control
                size="sm"
                style={{ maxWidth: 260 }}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Order, product or article"
                aria-label="Search packaging availability"
              />
              <Form.Select
                size="sm"
                style={{ maxWidth: 220 }}
                value={coverageFilter}
                onChange={(event) => setCoverageFilter(event.target.value)}
                aria-label="Filter by coverage"
              >
                <option value="all">All coverage statuses</option>
                <option value="alternative">Covered by alternative</option>
                <option value="partial">Partially covered</option>
                <option value="unavailable">No coverage</option>
                <option value="exact">Exact packaging</option>
              </Form.Select>
              <Form.Check
                type="switch"
                id="packaging-only-shortages"
                label="Only shortages"
                checked={onlyShortages}
                onChange={(event) => setOnlyShortages(event.target.checked)}
              />
              <span className="warehouse-analysis-muted ms-auto">
                {rows.length} rows shown
              </span>
            </div>

            {rows.length === 0 ? (
              <Alert variant="success" className="mb-0">
                No packaging shortages match the selected filters.
              </Alert>
            ) : (
              <div className="warehouse-analysis-table-wrap">
                <Table size="sm" hover className="warehouse-analysis-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Product</th>
                      <th>Ordered packaging</th>
                      <th className="warehouse-analysis-number">Required</th>
                      <th className="warehouse-analysis-number">Exact stock</th>
                      <th className="warehouse-analysis-number">Shortage</th>
                      <th>Alternative allocation</th>
                      <th className="warehouse-analysis-number">
                        Still missing
                      </th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const key = `${row.orderProductId}`;
                      const expanded = expandedRows.has(key);
                      const status =
                        STATUS[row.coverageStatus] || STATUS.unavailable;
                      const unit = row.orderedPackaging.unit;
                      return (
                        <Fragment key={key}>
                          <tr>
                            <td>
                              <div>{row.orderArticle}</div>
                              <div className="warehouse-analysis-muted">
                                {row.shippingDate || 'No shipping date'}
                              </div>
                            </td>
                            <td>
                              <div>{row.productName}</div>
                              <div className="warehouse-analysis-muted">
                                {row.orderedArticle}
                              </div>
                            </td>
                            <td>
                              <div>
                                {formatPalletSize(
                                  row.orderedPackaging.palletSize,
                                )}
                              </div>
                              <div className="warehouse-analysis-muted">
                                {row.orderedPackaging.typeOfPackaging ||
                                  'Packaging'}
                                {' · '}
                                {formatNumber(
                                  row.orderedPackaging.areaPerPallet,
                                )}{' '}
                                {unit}
                                /pal
                              </div>
                            </td>
                            <td className="warehouse-analysis-number">
                              {formatNumber(row.requiredPallets)} pal
                              <div className="warehouse-analysis-muted">
                                {formatNumber(row.requiredArea)} {unit}
                              </div>
                            </td>
                            <td className="warehouse-analysis-number">
                              {formatNumber(row.exactAllocatedPallets)} pal
                            </td>
                            <td className="warehouse-analysis-number">
                              <span
                                className={
                                  row.exactShortagePallets > 0
                                    ? 'text-danger'
                                    : ''
                                }
                              >
                                {formatNumber(row.exactShortagePallets)} pal
                              </span>
                              <div className="warehouse-analysis-muted">
                                {formatNumber(row.exactShortageArea)} {unit}
                              </div>
                            </td>
                            <td>
                              {row.alternatives.length === 0 ? (
                                <span className="warehouse-analysis-muted">
                                  None
                                </span>
                              ) : (
                                row.alternatives.map((alternative) => (
                                  <div
                                    key={alternative.article}
                                    className="mb-1"
                                  >
                                    {formatPalletSize(alternative.palletSize)}:{' '}
                                    <strong>
                                      {alternative.allocatedPallets} pal
                                    </strong>
                                    <div className="warehouse-analysis-muted">
                                      {alternative.article}
                                    </div>
                                  </div>
                                ))
                              )}
                            </td>
                            <td className="warehouse-analysis-number">
                              {formatNumber(row.remainingPallets)} pal
                              <div className="warehouse-analysis-muted">
                                {formatNumber(row.remainingArea)} {unit}
                              </div>
                            </td>
                            <td>
                              <Badge bg={status.variant}>{status.label}</Badge>
                            </td>
                            <td>
                              <Button
                                size="sm"
                                variant="outline-secondary"
                                onClick={() => toggleDetails(row)}
                                aria-expanded={expanded}
                              >
                                {expanded ? 'Hide' : 'Details'}
                              </Button>
                            </td>
                          </tr>
                          {expanded && (
                            <tr>
                              <td colSpan="10">
                                <div className="warehouse-analysis-details">
                                  {row.exactBatches.length > 0 && (
                                    <div className="warehouse-analysis-details__section">
                                      <strong>Exact packaging batches</strong>
                                      <div>
                                        {row.exactBatches.map((batch) => (
                                          <span
                                            key={batch.warehouseId}
                                            className="me-3"
                                          >
                                            {batch.warehouseArticle}:{' '}
                                            {batch.allocatedPallets} pal
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {row.alternatives.length > 0 ? (
                                    row.alternatives.map((alternative) => (
                                      <div
                                        key={alternative.article}
                                        className="warehouse-analysis-details__section"
                                      >
                                        <strong>
                                          {alternative.article} ·{' '}
                                          {formatPalletSize(
                                            alternative.palletSize,
                                          )}
                                          {alternative.typeOfPackaging
                                            ? ` · ${alternative.typeOfPackaging}`
                                            : ''}
                                        </strong>
                                        <div>
                                          {formatNumber(
                                            alternative.areaPerPallet,
                                          )}{' '}
                                          {unit}/pal
                                          {' · '}required{' '}
                                          {alternative.requiredPallets} pal
                                          {' · '}available{' '}
                                          {alternative.availablePallets} pal
                                          {' · '}allocated{' '}
                                          {alternative.allocatedPallets} pal
                                        </div>
                                        <div className="warehouse-analysis-muted">
                                          {alternative.batches
                                            .map(
                                              (batch) =>
                                                `${batch.warehouseArticle}: ${batch.allocatedPallets} pal`,
                                            )
                                            .join(' | ')}
                                        </div>
                                      </div>
                                    ))
                                  ) : (
                                    <div className="warehouse-analysis-muted">
                                      No compatible free stock remains after
                                      exact packaging demand is allocated.
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            )}
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="primary" onClick={loadAvailability} disabled={loading}>
          Recalculate
        </Button>
        <Button variant="secondary" onClick={toggle}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

export default PackagingAvailabilityModal;
