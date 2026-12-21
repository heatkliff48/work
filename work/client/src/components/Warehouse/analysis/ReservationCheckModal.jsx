import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  ButtonGroup,
  Modal,
  Spinner,
  Table,
} from 'react-bootstrap';
import { errorToText } from '#components/Utils/errorToText.js';
import { checkWarehouseReservations } from './warehouseAnalysisApi.js';
import './warehouseAnalysis.css';

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
};

const formatValue = (value) => {
  if (value == null || value === '') return '—';
  if (typeof value === 'number') {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(value);
};

function ReservationCheckModal({ isOpen, toggle }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await checkWarehouseReservations();
      setResult(data);
    } catch (requestError) {
      setError(errorToText(requestError, 'Failed to check reservations'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) runCheck();
  }, [isOpen, runCheck]);

  const issues = (result?.issues || []).filter((issue) => {
    if (filter === 'errors') return issue.severity === 'error';
    if (filter === 'warnings') return issue.severity === 'warning';
    return true;
  });

  return (
    <Modal show={isOpen} onHide={toggle} size="xl" centered>
      <Modal.Header closeButton>
        <Modal.Title>Reservation check</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {loading && (
          <div className="text-center py-5">
            <Spinner animation="border" role="status" />
            <div className="mt-2">Checking current database records…</div>
          </div>
        )}

        {!loading && error && (
          <Alert
            variant="danger"
            className="d-flex justify-content-between gap-3"
          >
            <span>{error}</span>
            <Button size="sm" variant="outline-danger" onClick={runCheck}>
              Try again
            </Button>
          </Alert>
        )}

        {!loading && !error && result && (
          <>
            <div className="warehouse-analysis-summary">
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value">
                  {result.summary.reservations}
                </span>
                <span>reservations checked</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-danger">
                  {result.summary.errors}
                </span>
                <span>errors</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-warning">
                  {result.summary.warnings}
                </span>
                <span>warnings</span>
              </div>
              <span className="warehouse-analysis-muted ms-auto">
                {formatDate(result.checkedAt)}
              </span>
            </div>

            <div className="warehouse-analysis-filters">
              <ButtonGroup size="sm" aria-label="Filter reservation issues">
                {['all', 'errors', 'warnings'].map((value) => (
                  <Button
                    key={value}
                    variant={filter === value ? 'primary' : 'outline-primary'}
                    onClick={() => setFilter(value)}
                  >
                    {value === 'all'
                      ? 'All issues'
                      : value === 'errors'
                        ? 'Errors'
                        : 'Warnings'}
                  </Button>
                ))}
              </ButtonGroup>
              <span className="warehouse-analysis-muted">
                {issues.length} rows shown
              </span>
            </div>

            {result.issues.length === 0 ? (
              <Alert variant="success" className="mb-0">
                All reservations are consistent.
              </Alert>
            ) : issues.length === 0 ? (
              <Alert variant="secondary" className="mb-0">
                No issues match this filter.
              </Alert>
            ) : (
              <div className="warehouse-analysis-table-wrap">
                <Table size="sm" hover className="warehouse-analysis-table">
                  <thead>
                    <tr>
                      <th>Severity</th>
                      <th>Order</th>
                      <th>Product</th>
                      <th>Warehouse / dispatch</th>
                      <th>Problem</th>
                      <th className="warehouse-analysis-number">Actual</th>
                      <th className="warehouse-analysis-number">Expected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issues.map((issue, index) => (
                      <tr
                        key={`${issue.code}-${issue.reservationIds?.join('-')}-${index}`}
                      >
                        <td>
                          <Badge
                            bg={
                              issue.severity === 'error' ? 'danger' : 'warning'
                            }
                          >
                            {issue.severity}
                          </Badge>
                        </td>
                        <td>
                          <div>{issue.orderArticle || 'Unknown order'}</div>
                          <div className="warehouse-analysis-muted">
                            Order ID: {issue.orderId || '—'}
                          </div>
                        </td>
                        <td>
                          <div>
                            {issue.productArticle || issue.productTypeLabel}
                          </div>
                          <div className="warehouse-analysis-muted">
                            {issue.productTypeLabel}
                          </div>
                        </td>
                        <td>
                          <div>
                            {issue.warehouseArticle ||
                              `Type: ${issue.productType}`}
                          </div>
                          <div className="warehouse-analysis-muted">
                            {issue.dispatchId
                              ? `Dispatch ${issue.dispatchId}, trailer ${issue.trailer || '—'}`
                              : 'Active reservation'}
                          </div>
                        </td>
                        <td>
                          <div>{issue.message}</div>
                          <div className="warehouse-analysis-muted">
                            {issue.code} · reservation IDs:{' '}
                            {issue.reservationIds?.join(', ') || '—'}
                          </div>
                        </td>
                        <td className="warehouse-analysis-number">
                          {formatValue(issue.actual)}
                        </td>
                        <td className="warehouse-analysis-number">
                          {formatValue(issue.expected)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="primary" onClick={runCheck} disabled={loading}>
          Run check again
        </Button>
        <Button variant="secondary" onClick={toggle}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

export default ReservationCheckModal;
