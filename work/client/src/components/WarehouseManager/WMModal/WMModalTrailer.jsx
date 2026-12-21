import { useProjectContext } from '#components/contexts/Context.js';
import { useModalContext } from '#components/contexts/ModalContext.js';
import { useOrderContext } from '#components/contexts/OrderContext.js';
import { useProductsContext } from '#components/contexts/ProductContext.js';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';
import { useWarehouseContext } from '#components/contexts/WarehouseContext.js';
import Table from '#components/Table/Table.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import '../warehouseManagerView.css';

const DELIVERY_COST_COLUMNS = [
  {
    Header: 'Transport cost indicated separately',
    accessor: 'delivery_explicit',
    sortType: 'number',
  },
  {
    Header: 'Transport cost included in the price',
    accessor: 'delivery_absorbed',
    sortType: 'number',
  },
  {
    Header: 'Total transport cost',
    accessor: 'delivery_total',
    sortType: 'number',
  },
];

function WMModalTrailer({ setTrailerOrder }) {
  const { productVersions } = useProductsContext();
  const { order_dispatch_data, normalizeProductType } = useWarehouseContext();
  const {
    wmmodalTrailer,
    setwmmodalTrailer,
    wmmodalTrailerModal,
    setwmmodalTrailerModal,
  } = useModalContext();
  const { WAREHOUSE_MANAGER_TRAILER_TABLE } = useProjectContext();
  const { latestDryMix, latestAnchors, latestTools } =
    useProductsTypeJournalContext();
  const {
    list_of_orders,
    deliveryAddresses,
    productsOfOrders,
    dryMixedProductsOfOrders,
    anchorProductsOfOrders,
    toolProductsOfOrders,
    getCurrentOrderInfoHandler,
  } = useOrderContext();

  const [warehouse_trailer_data, setWarehouseTrailerData] = useState([]);

  // The order number alone doesn't say which order it is: its description
  // follows it. Delivery costs stay on this modal only.
  const trailerOrderColumns = useMemo(() => {
    const base = WAREHOUSE_MANAGER_TRAILER_TABLE.some(
      (c) => c.accessor === 'description',
    )
      ? WAREHOUSE_MANAGER_TRAILER_TABLE
      : [
          WAREHOUSE_MANAGER_TRAILER_TABLE[0],
          { Header: 'Description', accessor: 'description' },
          ...WAREHOUSE_MANAGER_TRAILER_TABLE.slice(1),
        ];

    return [...base, ...DELIVERY_COST_COLUMNS];
  }, [WAREHOUSE_MANAGER_TRAILER_TABLE]);

  const toggle = () => {
    setwmmodalTrailer(!wmmodalTrailer);
  };

  const getPlannedQuantity = (orderId, productType, orderProductId) => {
    return (order_dispatch_data || [])
      .filter(
        (item) =>
          Number(item.orderId) === Number(orderId) &&
          Number(item.orderProductId) === Number(orderProductId) &&
          normalizeProductType(item.product_table) ===
            normalizeProductType(productType),
      )
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  };

  const getRemainingQuantity = (
    orderRows,
    orderId,
    productType,
    quantityKey,
  ) => {
    if (!Array.isArray(orderRows)) return 0;

    return orderRows
      .filter((row) => Number(row.order_id) === Number(orderId))
      .reduce((sum, row) => {
        const totalQuantity = Number(row?.[quantityKey] || 0);
        const plannedQuantity = getPlannedQuantity(orderId, productType, row.id);
        return sum + Math.max(totalQuantity - plannedQuantity, 0);
      }, 0);
  };

  useEffect(() => {
    if (!list_of_orders || !Array.isArray(list_of_orders)) return;
    const readies_orders = list_of_orders
      .filter((order) => Number(order.status) >= 6)
      .reduce((acc, order) => {
        const id = order.id;
        const order_products = getRemainingQuantity(
          productsOfOrders,
          id,
          'product',
          'quantity_palet',
        );

        console.log('order_products WMModalTrailer.jsx line 84', order_products);
        const order_tools = getRemainingQuantity(
          toolProductsOfOrders,
          id,
          'tool',
          'quantity_ud',
        );
        const order_dry_mixes = getRemainingQuantity(
          dryMixedProductsOfOrders,
          id,
          'dryMix',
          'quantity_palet_dry',
        );
        const order_anchors = getRemainingQuantity(
          anchorProductsOfOrders,
          id,
          'anchor',
          'quantity_palet_anchor',
        );
        // Related materials не отгружаются через dispatch
        const remaining_quantity_of_pallets =
          order_products + order_dry_mixes + order_anchors;

        const hasRemovableDispatch = (order_dispatch_data || []).some(
          (item) =>
            Number(item.orderId) === Number(id) &&
            Number(item.trailer_stage || 0) < 2,
        );

        if (
          remaining_quantity_of_pallets + order_tools <= 0 &&
          !hasRemovableDispatch
        ) {
          return acc;
        }

        const del_adr = deliveryAddresses?.find(
          (del) => del?.id == order?.del_adr_id,
        );

        const deliveryExplicit = Number(order.delivery) || 0;
        const deliveryAbsorbed = Number(order.delivery_m2) || 0;

        const obj = {
          order_id: id,
          orders_article: order.article,
          description: order.description,
          projects_name: del_adr?.project_name,
          fecha: order?.shipping_date,
          orders_products: remaining_quantity_of_pallets,
          orders_tools: order_tools,
          delivery_explicit: deliveryExplicit,
          delivery_absorbed: deliveryAbsorbed,
          delivery_total:
            Math.round((deliveryExplicit + deliveryAbsorbed) * 100) / 100,
        };

        acc.push(obj);

        return acc;
      }, []);

    setWarehouseTrailerData(readies_orders);
  }, [
    list_of_orders,
    order_dispatch_data,
    productsOfOrders,
    dryMixedProductsOfOrders,
    anchorProductsOfOrders,
    toolProductsOfOrders,
    deliveryAddresses,
  ]);

  const extractProductTitle = (value = '') => {
    if (!value) return '';

    return String(value)
      .replace(/BAUBLOCK®/gi, '')
      .replace(/\s*Medidas[\s\S]*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const getTrailerProductsByOrder = (order) => {
    if (!order?.id) return [];

    const sources = [
      {
        type: 'product',
        orderRows: productsOfOrders,
        // Строка заказа ссылается на свою версию карточки
        productTable: productVersions,
        orderProductIdKey: 'product_id',
        quantityKey: 'quantity_palet',
      },
      {
        type: 'dryMix',
        orderRows: dryMixedProductsOfOrders,
        productTable: latestDryMix,
        orderProductIdKey: 'dry_mixed_id',
        quantityKey: 'quantity_palet_dry',
      },
      {
        type: 'anchor',
        orderRows: anchorProductsOfOrders,
        productTable: latestAnchors,
        orderProductIdKey: 'anchor_id',
        quantityKey: 'quantity_palet_anchor',
      },
      {
        type: 'tool',
        orderRows: toolProductsOfOrders,
        productTable: latestTools,
        orderProductIdKey: 'tool_id',
        quantityKey: 'quantity_ud',
      },
    ];

    return sources.flatMap(
      ({ type, orderRows, productTable, orderProductIdKey, quantityKey }) => {
        return orderRows
          .filter((row) => Number(row.order_id) === Number(order.id))
          .map((orderProductRow) => {
            const productId = orderProductRow[orderProductIdKey];

            const productInfo = productTable.find(
              (product) => Number(product.id) === Number(productId),
            );

            if (!productInfo) return null;

            const fullDescription =
              productInfo.description ||
              productInfo.name ||
              productInfo.title ||
              productInfo.article ||
              '';

            return {
              type,
              orderProductId: orderProductRow.id,
              productId,
              article: productInfo.article || '',
              title: extractProductTitle(fullDescription),
              quantity: Number(orderProductRow[quantityKey] || 0),
            };
          })
          .filter(Boolean);
      },
    );
  };

  const onClickTrailer = (data) => {
    const currentOrder = list_of_orders.find(
      (order) => order.article === data.orders_article,
    );

    if (!currentOrder) return;

    getCurrentOrderInfoHandler(currentOrder);

    const trailerProducts = getTrailerProductsByOrder(currentOrder);

    // const productNames = trailerProducts.map((product) => product.title);

    // const uniqueProductNames = [
    //   ...new Set(trailerProducts.map((product) => product.title)),
    // ];

    console.log('trailerProducts WMModalTrailer.jsx line 216', trailerProducts);

    setTrailerOrder(trailerProducts);
  };

  return (
    <Modal
      isOpen={wmmodalTrailer}
      toggle={toggle}
      size="lg"
      centered
      className="modal-auto-size wm-modal-dialog--trailer"
      contentClassName="wm-modal-card wm-modal-card--trailer wm-trailer-orders"
      backdropClassName="wm-modal-backdrop"
    >
      <ModalHeader toggle={toggle}>Plan nuevo trailer</ModalHeader>

      <ModalBody>
        <Table
          COLUMN_DATA={trailerOrderColumns}
          dataOfTable={warehouse_trailer_data}
          // userAccess={userAccess}
          onClickButton={() => {}}
          buttonText={''}
          tableName={'Order dispatch'}
          variant="card"
          handleRowClick={(row) => {
            onClickTrailer(row.original);
            setwmmodalTrailerModal(!wmmodalTrailerModal);
          }}
        />
      </ModalBody>

      <ModalFooter>
        <Button
          className="wm-btn wm-btn--ghost"
          onClick={() => setwmmodalTrailer(!wmmodalTrailer)}
        >
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export default WMModalTrailer;
