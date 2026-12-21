import { useModalContext } from '#components/contexts/ModalContext.js';
import { useWarehouseContext } from '#components/contexts/WarehouseContext.js';
import { useOrderContext } from '#components/contexts/OrderContext.js';
import { useProductsContext } from '#components/contexts/ProductContext.js';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';
import { Fragment } from 'react';
import { useLineDescription } from '../../useLineDescription.js';
import '../../../warehouseManagerView.css';

const WMOCTProduct = ({
  orderId,
  trailer,
  orderCartData,
  haveBatches,
  handlePlusBatch,
  handlePlus,
  handleMinus,
  isDisablePlus,
  isDisableMinus,
  isLoaded,
  onDownloadAlbaran,
}) => {
  const { wmoctProduct, order_dispatch_data } = useWarehouseContext();
  const {
    list_of_orders,
    productsOfOrders,
    dryMixedProductsOfOrders,
    anchorProductsOfOrders,
  } = useOrderContext();
  const { latestProducts, productVersions } = useProductsContext();
  const {
    dryMixesJournal,
    latestDryMix,
    anchor,
    latestAnchors,
  } = useProductsTypeJournalContext();
  const {
    wmoctModal,
    setWmoctModal,
    wmoctPdfAddDataModal,
    setWmoctPdfAddDataModal,
  } = useModalContext();
  const getDescription = useLineDescription();

  const getUnitsPerPallet = (product) => {
    let orderLines;
    let productIdKey;
    let catalogVersions;
    let latestCatalog;
    let unitsField;

    switch (product.product_type) {
      case 'product':
        orderLines = productsOfOrders;
        productIdKey = 'product_id';
        catalogVersions = productVersions;
        latestCatalog = latestProducts;
        unitsField = 'quantityBlockOnPallet';
        break;
      case 'dryMixed':
        orderLines = dryMixedProductsOfOrders;
        productIdKey = 'dry_mixed_id';
        catalogVersions = dryMixesJournal;
        latestCatalog = latestDryMix;
        unitsField = 'units_per_pallet';
        break;
      case 'anchor':
        orderLines = anchorProductsOfOrders;
        productIdKey = 'anchor_id';
        catalogVersions = anchor;
        latestCatalog = latestAnchors;
        unitsField = 'pieces_per_unit';
        break;
      default:
        return 1;
    }

    const orderLine = (orderLines || []).find(
      (line) => Number(line.id) === Number(product.orders_products_id),
    );
    const catalog =
      (catalogVersions || []).find(
        (item) => Number(item.id) === Number(orderLine?.[productIdKey]),
      ) ||
      (latestCatalog || []).find((item) => item.article === product.article);

    return Number(catalog?.[unitsField]) || 1;
  };

  const toPieces = (product, quantity) =>
    product.product_type === 'tool'
      ? Number(quantity || 0)
      : Number(quantity || 0) * getUnitsPerPallet(product);

  const isSaveButtonVisible = () => {
    if (!Array.isArray(wmoctProduct) || wmoctProduct.length === 0) {
      return false;
    }

    const currentTrailerDispatches = (order_dispatch_data || []).filter(
      (dispatch) =>
        Number(dispatch.orderId) === Number(orderId) &&
        Number(dispatch.trailer) === Number(trailer),
    );

    if (currentTrailerDispatches.length === 0) {
      return false;
    }

    const currentOrder =
      orderCartData && Number(orderCartData.id) === Number(orderId)
        ? orderCartData
        : list_of_orders?.find((o) => Number(o.id) === Number(orderId));

    return Number(currentOrder?.status) === 8;
  };

  const onSaveHandler = () => {
    const incorrectlyAllocatedProducts = wmoctProduct
      .map((product) => {
        const qtyTotal = Number(product.qty_total);

        const allocatedTotal = (product.batches || []).reduce(
          (sum, batch) => sum + Number(batch.allocated || 0),
          0,
        );

        return {
          article: product.article,
          qtyTotal,
          allocatedTotal,
        };
      })
      .filter((product) => product.allocatedTotal !== product.qtyTotal);

    if (incorrectlyAllocatedProducts.length > 0) {
      const errorDescription = incorrectlyAllocatedProducts
        .map(
          (product) =>
            `${product.article}: loaded ${product.allocatedTotal} of ${product.qtyTotal}`,
        )
        .join('\n');

      window.alert(
        `Cannot save.\n\n` +
          `Every product must be fully loaded:\n\n` +
          errorDescription,
      );

      return;
    }

    setWmoctPdfAddDataModal(!wmoctPdfAddDataModal);
  };

  const palletizedProducts = [];
  const tools = [];

  (wmoctProduct || []).forEach((product, productIndex) => {
    const item = { product, productIndex };
    if (product.product_type === 'tool') {
      tools.push(item);
    } else {
      palletizedProducts.push(item);
    }
  });

  const renderProductsTable = (items, toolsOnly = false) => (
    <div className="overflow-auto">
      <table className="wm-prod-table">
        <thead>
          <tr>
            <th>Product article</th>
            <th>Description</th>
            {!toolsOnly && (
              <>
                <th>Qty per pallet, pcs</th>
                <th>Qty total, pallet</th>
              </>
            )}
            <th>Qty total, pcs</th>
            {!toolsOnly && <th>Qty shipped, pallet</th>}
            <th>Qty shipped, pcs</th>
            {!toolsOnly && <th>Qty remaining, pallet</th>}
            <th>Qty remaining, pcs</th>
            <th>Batch ID</th>
            <th>Qty in batch, {toolsOnly ? 'pcs' : 'pallet'}</th>
            <th>Controls</th>
            <th>Qty allocated, {toolsOnly ? 'pcs' : 'pallet'}</th>
          </tr>
        </thead>
        <tbody>
          {items.map(({ product, productIndex }) => (
            <Fragment key={product.order_dispatch_id}>
              {/* Основная строка продукта */}
              <tr>
                <td className="wm-mono">{product.article}</td>
                <td>{getDescription(product)}</td>
                {!toolsOnly && (
                  <>
                    <td>{getUnitsPerPallet(product)}</td>
                    <td>{product.qty_total}</td>
                  </>
                )}
                <td>{toPieces(product, product.qty_total)}</td>
                {!toolsOnly && <td>{product.shipped}</td>}
                <td>{toPieces(product, product.shipped)}</td>
                {!toolsOnly && <td>{product.qty_rem}</td>}
                <td>{toPieces(product, product.qty_rem)}</td>
                {haveBatches(productIndex) ? (
                  <>
                    <td className="wm-mono">{product.batches[0]?.batchId}</td>
                    <td>{product.batches[0]?.remainingInBatch}</td>
                    <td>
                      <div className="wm-prod-table__controls">
                        <button
                          className="wm-round-btn"
                          disabled={isLoaded || isDisablePlus(product)}
                          onClick={() => handlePlus(product, 0)}
                        >
                          ＋
                        </button>
                        <button
                          className="wm-round-btn"
                          disabled={isLoaded || isDisableMinus(product.batches[0])}
                          onClick={() => handleMinus(product, 0)}
                        >
                          －
                        </button>
                      </div>
                    </td>
                    <td>{product.batches[0]?.allocated}</td>
                  </>
                ) : (
                  <>
                    <td>
                      {!isLoaded && (
                        <button
                          className="wm-add-batch-btn"
                          onClick={() => {
                            setWmoctModal(!wmoctModal);
                            handlePlusBatch(product);
                          }}
                        >
                          ＋
                        </button>
                      )}
                    </td>
                    <td></td>
                    <td></td>
                    <td></td>
                  </>
                )}
              </tr>
              {/* Дополнительные строки для батчей */}
              {product.batches?.slice(1).map((batch, batchIndex) => (
                <tr key={`${product.order_dispatch_id}__${batch.warehouseId}`}>
                  <td colSpan={toolsOnly ? 5 : 9}></td>
                  <td className="wm-mono">{batch.batchId}</td>
                  <td>{batch.remainingInBatch}</td>
                  <td>
                    <div className="wm-prod-table__controls">
                      <button
                        className="wm-round-btn"
                        disabled={isLoaded || isDisablePlus(product)}
                        onClick={() => handlePlus(product, batchIndex + 1)}
                      >
                        ＋
                      </button>
                      <button
                        className="wm-round-btn"
                        disabled={isLoaded || isDisableMinus(batch)}
                        onClick={() => handleMinus(product, batchIndex + 1)}
                      >
                        －
                      </button>
                    </div>
                  </td>
                  <td>{batch.allocated}</td>
                </tr>
              ))}
              {haveBatches(productIndex) && !isLoaded ? (
                <tr>
                  <td colSpan={toolsOnly ? 5 : 9}></td>
                  <td>
                    <button
                      className="wm-add-batch-btn"
                      onClick={() => {
                        setWmoctModal(!wmoctModal);
                        handlePlusBatch(product);
                      }}
                    >
                      ＋
                    </button>
                  </td>
                  <td></td>
                  <td></td>
                  <td></td>
                </tr>
              ) : (
                <></>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="wm-prod-card">
      {palletizedProducts.length > 0 && renderProductsTable(palletizedProducts)}
      {tools.length > 0 && renderProductsTable(tools, true)}
      {isSaveButtonVisible() && (
        <div className="wm-prod-card__foot">
          <button className="wm-btn wm-btn--primary" onClick={onSaveHandler}>
            SAVE
          </button>
        </div>
      )}
      {isLoaded && (
        <div className="wm-prod-card__foot">
          <button className="wm-btn wm-btn--primary" onClick={onDownloadAlbaran}>
            Download albaran
          </button>
        </div>
      )}
    </div>
  );
};

export default WMOCTProduct;
