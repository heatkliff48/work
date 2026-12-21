import { useProjectContext } from '#components/contexts/Context.js';
import { useModalContext } from '#components/contexts/ModalContext.js';
import { useOrderContext } from '#components/contexts/OrderContext.js';
import { useWarehouseContext } from '#components/contexts/WarehouseContext.js';
import {
  addNewWarehouseManagerTrailer,
  deleteWarehouseManagerTrailer,
} from '#components/redux/actions/warehouseAction.js';
import { useCallback, useEffect, useState } from 'react';
import DatePicker from 'react-datepicker';
import { FaTimes } from 'react-icons/fa';
import { useDispatch } from 'react-redux';
import { Button, Modal, ModalBody, ModalFooter, ModalHeader } from 'reactstrap';
import '../warehouseManagerView.css';

function WMModalTrailerModal({ trailer_order }) {
  const { orderCartData, filterKeysOrder } = useOrderContext();
  const {
    wmmodalTrailerModal,
    setwmmodalTrailerModal,
    setwmmodalTrailer,
    wmmodalTrailer,
  } = useModalContext();
  const { displayNames } = useProjectContext();
  const { order_dispatch_data, normalizeProductType } = useWarehouseContext();

  const dispatch = useDispatch();

  const [trailers, setTrailers] = useState([]);

  const getProductKey = (product) =>
    `${normalizeProductType(product.type)}_${Number(product.orderProductId)}`;

  const getQuantityUnit = (product) =>
    normalizeProductType(product.type) === 'tool' ? 'pcs' : 'pallet';

  useEffect(() => {
    if (!wmmodalTrailerModal) return;

    const existingItems = order_dispatch_data.filter(
      (item) => Number(item.orderId) === Number(orderCartData?.id),
    );

    if (existingItems.length === 0) {
      setTrailers([
        {
          trailer: 1,
          fecha: '',
          products: Object.fromEntries(
            trailer_order.map((product) => [getProductKey(product), '']),
          ),
          product_table: '',
          orderId: orderCartData?.id || null,
          isExisting: false,
        },
      ]);
      return;
    }

    const grouped = existingItems.reduce((acc, dispatchItem) => {
      const trailer = Number(dispatchItem.trailer);
      const quantity = Number(dispatchItem.quantity || 0);

      if (!acc[trailer]) {
        acc[trailer] = {
          trailer,
          fecha: dispatchItem.fecha || '',
          products: {},
          isExisting: true,
          orderId: Number(dispatchItem.orderId),
          trailer_stage: Number(dispatchItem.trailer_stage || 0),
        };
      }

      const productKey = `${normalizeProductType(
        dispatchItem.product_table,
      )}_${Number(dispatchItem.orderProductId)}`;

      acc[trailer].products[productKey] =
        Number(acc[trailer].products[productKey] || 0) + quantity;

      return acc;
    }, {});

    const existingTrailers = Object.values(grouped).map((trailerObj) => {
      const fullProducts = {};

      trailer_order.forEach((product) => {
        const key = getProductKey(product);

        fullProducts[key] = trailerObj.products[key] ?? '';
      });
      return {
        ...trailerObj,
        products: fullProducts,
      };
    });

    existingTrailers.sort((a, b) => a.trailer - b.trailer);

    const maxTrailer = existingTrailers.reduce(
      (max, t) => Math.max(max, t.trailer),
      0,
    );

    const newRow = {
      trailer: maxTrailer + 1,
      fecha: '',
      products: Object.fromEntries(
        trailer_order.map((product) => [getProductKey(product), '']),
      ),
      product_table: '',
      orderId: orderCartData?.id || null,
      isExisting: false,
    };

    setTrailers([...existingTrailers, newRow]);
  }, [wmmodalTrailerModal, order_dispatch_data, orderCartData?.id, trailer_order]);

  const toggle = () => {
    setwmmodalTrailerModal(!wmmodalTrailerModal);
  };

  const filterAndMapData = useCallback(
    (data, filterKeysOrder) =>
      Object.entries(data || {})
        .filter(([key]) => !filterKeysOrder.includes(key))
        .map(([key, value]) => {
          if (!key || key === 'warehouse_id') return null;

          let displayValue = value;
          if (displayValue && typeof displayValue === 'object') {
            displayValue = JSON.stringify(displayValue);
          }

          return (
            <div className="data-text" key={key}>
              <p>
                {displayNames[key] || key}: {displayValue}
              </p>
            </div>
          );
        }),
    [orderCartData],
  );

  const parseDate = (dateStr) => {
    if (!dateStr) return null;
    const parts = dateStr.split('.');
    if (parts.length !== 3) return null;
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    return new Date(year, month, day);
  };

  const formatDate = (date) => {
    if (!date || isNaN(date.getTime())) return '';
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  };

  const handleDateChange = (index, date) => {
    const formatted = formatDate(date);
    setTrailers((prev) =>
      prev.map((row, i) =>
        i === index
          ? {
              ...row,
              fecha: formatted,
            }
          : row,
      ),
    );
  };

  const addTrailerRow = () => {
    const maxTrailer = trailers.reduce((max, t) => Math.max(max, t.trailer), 0);
    const newRow = {
      trailer: maxTrailer + 1,
      fecha: '',
      products: Object.fromEntries(
        trailer_order.map((product) => [getProductKey(product), '']),
      ),
      product_table: '',
      orderId: orderCartData?.id || null,
      isExisting: false,
    };
    setTrailers((prev) => [...prev, newRow]);
  };

  const removeTrailerRow = (rowIndex) => {
    setTrailers((prev) => {
      if (prev[rowIndex]?.isExisting) return prev;

      const rest = prev.filter((_, i) => i !== rowIndex);
      const maxExisting = rest
        .filter((row) => row.isExisting)
        .reduce((max, row) => Math.max(max, row.trailer), 0);

      // keep new trailer numbers contiguous after the saved ones
      let next = maxExisting;
      return rest.map((row) =>
        row.isExisting ? row : { ...row, trailer: ++next },
      );
    });
  };

  const deleteSavedTrailer = (row) => {
    const confirmed = window.confirm(
      `Delete trailer ${row.trailer}? Its reserved products will be returned to the warehouse.`,
    );

    if (!confirmed) return;

    dispatch(
      deleteWarehouseManagerTrailer({
        orderId: row.orderId,
        trailer: row.trailer,
      }),
    );
  };

  const getProductTotal = (productKey) => {
    const product = trailer_order.find((p) => getProductKey(p) === productKey);

    return product?.quantity ?? 0;
  };

  const getPlannedQuantity = (productKey) => {
    const product = trailer_order.find((item) => getProductKey(item) === productKey);

    if (!product) return 0;

    return order_dispatch_data
      .filter(
        (item) =>
          Number(item.orderId) === Number(orderCartData?.id) &&
          Number(item.orderProductId) === Number(product.orderProductId) &&
          normalizeProductType(item.product_table) ===
            normalizeProductType(product.type),
      )
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  };

  const getAvailableRemaining = (productKey, excludeRowIndex = -1) => {
    const total = getProductTotal(productKey);
    const shipped = getPlannedQuantity(productKey);
    let remaining = total - shipped;

    trailers.forEach((row, idx) => {
      if (idx === excludeRowIndex || row.isExisting) return;
      const val = Number(row.products[productKey]) || 0;
      remaining -= val;
    });

    return Math.max(remaining, 0);
  };

  const handleProductChange = (rowIndex, productName, value) => {
    if (value === '') {
      setTrailers((prev) =>
        prev.map((row, i) =>
          i === rowIndex
            ? { ...row, products: { ...row.products, [productName]: '' } }
            : row,
        ),
      );
      return;
    }

    const numValue = Number(value);
    if (isNaN(numValue)) return;

    const available = getAvailableRemaining(productName, rowIndex);
    const clampedValue = Math.min(numValue, available);
    const newValue = clampedValue.toString();

    setTrailers((prev) =>
      prev.map((row, i) =>
        i === rowIndex
          ? { ...row, products: { ...row.products, [productName]: newValue } }
          : row,
      ),
    );
  };

  const handleTrailerSave = () => {
    const newTrailers = trailers.filter((row) => !row.isExisting);

    if (newTrailers.some((el) => el.fecha == '')) {
      alert('Fecha is empty! Please, write fecha');
      return;
    }

    const result = newTrailers.flatMap((trailerRow) =>
      Object.entries(trailerRow.products)
        .filter(([_, quantity]) => quantity !== '' && Number(quantity) > 0)
        .map(([orderProductKey, quantity]) => {
          const product = trailer_order?.find(
            (p) => getProductKey(p) === orderProductKey,
          );

          if (!product) return null;

          return {
            trailer: Number(trailerRow.trailer),
            fecha: trailerRow.fecha,
            orderProductId: Number(product.orderProductId),
            quantity: Number(quantity),
            product_table: normalizeProductType(product.type),
            orderId: Number(trailerRow.orderId),
            title: product.title,
            article: product.article,
            trailer_stage: Number(orderCartData?.status) === 8 ? 1 : 0,
          };
        }),
    );

    if (result.length > 0) {
      dispatch(addNewWarehouseManagerTrailer(result));
    }
    toggle();
    setwmmodalTrailer(!wmmodalTrailer);
  };

  return (
    <Modal
      isOpen={wmmodalTrailerModal}
      toggle={toggle}
      size="lg"
      centered
      className="modal-auto-size wm-modal-dialog--trailer"
      contentClassName="wm-modal-card wm-modal-card--trailer"
      backdropClassName="wm-modal-backdrop"
    >
      <ModalHeader toggle={toggle}>Plan nuevo trailer</ModalHeader>

      <ModalBody>
        <h4 className="wm-mono">
          Order number: {orderCartData?.article}
          {orderCartData?.description && (
            <span
              style={{
                fontWeight: 500,
                fontSize: '0.9em',
                marginLeft: 10,
                color: 'var(--wm-text-2)',
              }}
            >
              ({orderCartData.description})
            </span>
          )}
        </h4>

        <div className="wm-tiles">
          <div className="wm-tile">
            <h4>Client Information</h4>
            {filterAndMapData(orderCartData?.owner, filterKeysOrder)}
          </div>
          <div className="wm-tile">
            <div className="contact-text">
              <h4>Contact Person</h4>
              {filterAndMapData(orderCartData?.contactInfo, filterKeysOrder)}
            </div>
          </div>
          <div className="wm-tile">
            <h4>Delivery Address</h4>
            {filterAndMapData(orderCartData?.deliveryAddress, filterKeysOrder)}
          </div>
        </div>

        <div className="wm-builder-table-wrap">
          <table className="wm-builder-table">
            <thead>
              <tr>
                <th>Trailer</th>
                <th>Fecha</th>
                {trailer_order.map((product) => (
                  <th key={getProductKey(product)}>
                    {product.title}, {getQuantityUnit(product)}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {trailers.map((row, rowIndex) => (
                <tr key={row.trailer}>
                  <td>{row.trailer}</td>
                  <td>
                    <DatePicker
                      selected={parseDate(row.fecha)}
                      onChange={(date) => handleDateChange(rowIndex, date)}
                      disabled={row.isExisting}
                      dateFormat="dd.MM.yyyy"
                      placeholderText="DD.MM.YYYY"
                      className="form-control"
                      style={{ width: '100%' }}
                    />
                  </td>
                  {trailer_order.map((product) => (
                    <td key={getProductKey(product)}>
                      <input
                        type="number"
                        value={row.products[getProductKey(product)] || ''}
                        disabled={row.isExisting}
                        onChange={(e) =>
                          handleProductChange(
                            rowIndex,
                            getProductKey(product),
                            e.target.value,
                          )
                        }
                        min="0"
                        max={getAvailableRemaining(getProductKey(product), rowIndex)}
                        style={{ width: '64px' }}
                      />
                      {!row.isExisting && (
                        <div className="wm-builder-table__hint">
                          (rem.:{' '}
                          {getAvailableRemaining(getProductKey(product), rowIndex)})
                        </div>
                      )}
                    </td>
                  ))}
                  <td>
                    {row.isExisting ? (
                      Number(row.trailer_stage || 0) < 2 && (
                        <button
                          type="button"
                          className="wm-builder-table__remove"
                          title="Delete trailer"
                          onClick={() => deleteSavedTrailer(row)}
                        >
                          <FaTimes />
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        className="wm-builder-table__remove"
                        title="Remove trailer"
                        onClick={() => removeTrailerRow(rowIndex)}
                      >
                        <FaTimes />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td
                  colSpan={3 + trailer_order.length}
                  className="wm-builder-table__addrow"
                  onClick={addTrailerRow}
                >
                  +
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ModalBody>

      <ModalFooter>
        <Button
          className="wm-btn wm-btn--primary"
          style={{ marginRight: 'auto' }}
          onClick={handleTrailerSave}
        >
          Save
        </Button>
        <Button className="wm-btn wm-btn--ghost" onClick={toggle}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export default WMModalTrailerModal;
