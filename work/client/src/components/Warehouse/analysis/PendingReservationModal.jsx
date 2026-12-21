import { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Alert, Badge, Button, Modal, Spinner, Table } from 'react-bootstrap';
import { errorToText } from '#components/Utils/errorToText.js';
import { getOrders } from '#components/redux/actions/ordersAction.js';
import {
  getAllWarehouse,
  getListOfOrderedProduction,
  getListOfReservedProducts,
} from '#components/redux/actions/warehouseAction.js';
import {
  getPendingWarehouseReservations,
  reservePendingWarehouseStock,
} from './warehouseAnalysisApi.js';
import './warehouseAnalysis.css';

const STATUS = {
  reserved: { label: 'Will be reserved', variant: 'success' },
  already_reserved: { label: 'Fully reserved', variant: 'success' },
  partial: { label: 'Partial', variant: 'warning' },
  unavailable: { label: 'No free stock', variant: 'danger' },
};

const COMPLETED_STATUS = {
  ...STATUS,
  reserved: { label: 'Reserved', variant: 'success' },
};

const formatNumber = (value) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

function PendingReservationModal({ isOpen, toggle }) {
  const dispatch = useDispatch();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getPendingWarehouseReservations();
      setResult(data);
    } catch (requestError) {
      setError(errorToText(requestError, 'Failed to check pending reservations'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) loadPreview();
  }, [isOpen, loadPreview]);

  const reserveStock = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await reservePendingWarehouseStock();
      setResult(data);
      dispatch(getAllWarehouse());
      dispatch(getListOfReservedProducts());
      dispatch(getListOfOrderedProduction());
      dispatch(getOrders());
    } catch (requestError) {
      setError(errorToText(requestError, 'Failed to reserve available stock'));
    } finally {
      setLoading(false);
    }
  };

  const statusLabels = result?.completed ? COMPLETED_STATUS : STATUS;
  const skipped =
    Number(result?.skipped?.oemLines || 0) +
    Number(result?.skipped?.missingProducts || 0);

  return (
    <Modal show={isOpen} onHide={toggle} size="xl" centered>
      <Modal.Header closeButton>
        <Modal.Title>Stock reservation for approved orders</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p className="warehouse-analysis-muted">
          Orders allowed for production are processed by shipping date. Only OK
          stock with the exact product article is reserved.
        </p>

        {loading && (
          <div className="text-center py-5">
            <Spinner animation="border" role="status" />
            <div className="mt-2">
              {result?.completed
                ? 'Refreshing stock…'
                : 'Checking orders and warehouse stock…'}
            </div>
          </div>
        )}

        {!loading && error && (
          <Alert
            variant="danger"
            className="d-flex justify-content-between gap-3"
          >
            <span>{error}</span>
            <Button size="sm" variant="outline-danger" onClick={loadPreview}>
              Try again
            </Button>
          </Alert>
        )}

        {!loading && !error && result && (
          <>
            {result.completed && (
              <Alert variant="success">
                Reserved {formatNumber(result.summary.availableToReserve)} pallets.
                Warehouse stock and production backorders have been updated.
              </Alert>
            )}

            <div className="warehouse-analysis-summary">
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value">
                  {result.summary.orders}
                </span>
                <span>orders checked</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-success">
                  {formatNumber(result.summary.availableToReserve)}
                </span>
                <span>pallets {result.completed ? 'reserved' : 'to reserve'}</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-warning">
                  {result.summary.partial}
                </span>
                <span>partial lines</span>
              </div>
              <div className="warehouse-analysis-summary__item">
                <span className="warehouse-analysis-summary__value text-danger">
                  {result.summary.unavailable}
                </span>
                <span>without stock</span>
              </div>
              {result.summary.warehouseStockCorrections > 0 && (
                <div className="warehouse-analysis-summary__item">
                  <span className="warehouse-analysis-summary__value text-info">
                    {result.summary.warehouseStockCorrections}
                  </span>
                  <span>stock corrections</span>
                </div>
              )}
            </div>

            {skipped > 0 && (
              <Alert variant="secondary" className="py-2">
                Skipped {result.skipped.oemLines} OEM lines and{' '}
                {result.skipped.missingProducts} lines with a missing product card.
              </Alert>
            )}

            {result.rows.length === 0 ? (
              <Alert variant="success" className="mb-0">
                No local block lines are waiting for reservation.
              </Alert>
            ) : (
              <div className="warehouse-analysis-table-wrap">
                <Table size="sm" hover className="warehouse-analysis-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Product</th>
                      <th className="warehouse-analysis-number">Ordered</th>
                      <th className="warehouse-analysis-number">Reserved before</th>
                      <th className="warehouse-analysis-number">Free stock</th>
                      <th className="warehouse-analysis-number">
                        {result.completed ? 'Reserved now' : 'Reserve now'}
                      </th>
                      <th className="warehouse-analysis-number">Still missing</th>
                      <th>Status</th>
                      <th>Warehouse batches</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => {
                      const status =
                        statusLabels[row.coverageStatus] || STATUS.unavailable;
                      return (
                        <tr key={row.orderProductId}>
                          <td>
                            <div>{row.orderArticle}</div>
                            <div className="warehouse-analysis-muted">
                              {row.shippingDate || 'No shipping date'}
                            </div>
                          </td>
                          <td>{row.productArticle}</td>
                          <td className="warehouse-analysis-number">
                            {formatNumber(row.orderedPallets)} pal
                          </td>
                          <td className="warehouse-analysis-number">
                            {formatNumber(row.reservedBefore)} pal
                          </td>
                          <td className="warehouse-analysis-number">
                            {formatNumber(row.availablePallets)} pal
                          </td>
                          <td className="warehouse-analysis-number">
                            <strong>{formatNumber(row.allocatedPallets)} pal</strong>
                          </td>
                          <td className="warehouse-analysis-number">
                            {formatNumber(row.remainingPallets)} pal
                          </td>
                          <td>
                            <Badge bg={status.variant}>{status.label}</Badge>
                          </td>
                          <td>
                            {row.allocations.length === 0
                              ? '—'
                              : row.allocations.map((allocation) => (
                                  <div key={allocation.warehouseId}>
                                    {allocation.warehouseArticle}:{' '}
                                    {formatNumber(allocation.quantity)} pal
                                  </div>
                                ))}
                          </td>
                        </tr>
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
        {result?.completed ? (
          <Button variant="primary" onClick={loadPreview} disabled={loading}>
            Check again
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={reserveStock}
            disabled={loading || !result || result.rows.length === 0}
          >
            {result?.summary?.availableToReserve
              ? 'Reserve available stock'
              : 'Synchronize reserved quantities'}
          </Button>
        )}
        <Button variant="secondary" onClick={toggle}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

export default PendingReservationModal;
