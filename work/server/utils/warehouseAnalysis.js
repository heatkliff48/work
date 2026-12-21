const EPSILON = 1e-6;

const TYPE_LABELS = {
  product: 'Blocks',
  dryMixed: 'Dry mixes',
  anchor: 'Anchors',
  tool: 'Tools',
  relMat: 'Related materials',
};

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round2 = (value) => Number(number(value).toFixed(2));
const ceil = (value) => Math.ceil(Math.max(number(value), 0) - EPSILON);

const normalizeProductType = (type) => {
  if (type === 'dryMix') return 'dryMixed';
  return type;
};

const palletSizeLabel = (value) => {
  if (String(value) === '0') return '1200x1000';
  if (String(value) === '1') return '1200x800';
  return String(value || '').replace('*', 'x');
};

const packagingTypeLabel = (value) => {
  if (String(value) === '0') return 'Reusable';
  if (String(value) === '1') return 'Disposable';
  return value || '';
};

const linearMetresPerBlock = (product) =>
  number(product?.form === 'O-block' ? product?.height : product?.lengths) /
  1000;

const m2PerPallet = (product) => {
  if (product?.form === 'O-block') {
    return (
      round2(
        number(product.quantityBlockOnPallet) * linearMetresPerBlock(product),
      ) ||
      number(product.m) ||
      1
    );
  }
  if (product?.form === 'U-block') return number(product.m) || 1;
  return number(product?.m2) || 1;
};

const sameMeasure = (a, b) => number(a) === number(b);

const isSamePhysicalBlock = (a, b) =>
  Boolean(a) &&
  Boolean(b) &&
  a.form === b.form &&
  a.certificate === b.certificate &&
  sameMeasure(a.density, b.density) &&
  sameMeasure(a.width, b.width) &&
  sameMeasure(a.lengths, b.lengths) &&
  sameMeasure(a.height, b.height);

const physicalBlockKey = (product) =>
  [
    product.form,
    product.certificate,
    number(product.density),
    number(product.width),
    number(product.lengths),
    number(product.height),
  ].join('|');

const productName = (product) => {
  const description = String(product?.description || '');
  const title = description
    .replace(/BAUBLOCK®/gi, '')
    .replace(/\s*Medidas[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return title || product?.tradingMark || product?.article || '';
};

const latestProductsByArticle = (products) => {
  const result = new Map();
  for (const product of products || []) {
    const current = result.get(product.article);
    if (
      !current ||
      number(product.version || 1) > number(current.version || 1)
    ) {
      result.set(product.article, product);
    }
  }
  return result;
};

const dateScore = (value) => {
  const text = String(value || '').trim();
  if (!text) return Number.MAX_SAFE_INTEGER;

  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match)
    return new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00`).getTime();

  match = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (match) {
    return new Date(
      `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}T00:00:00`,
    ).getTime();
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
};

const compareLines = (a, b) =>
  dateScore(a.shippingDate) - dateScore(b.shippingDate) ||
  number(a.orderId) - number(b.orderId) ||
  number(a.orderProductId) - number(b.orderProductId);

function buildReservationCheck({ orders, orderDispatches, products, types }) {
  const issues = [];
  const orderById = new Map(
    (orders || []).map((order) => [Number(order.id), order]),
  );
  const dispatchById = new Map(
    (orderDispatches || []).map((dispatch) => [Number(dispatch.id), dispatch]),
  );
  const productById = new Map(
    (products || []).map((product) => [Number(product.id), product]),
  );
  const latestByArticle = latestProductsByArticle(products);
  const affectedOrders = new Set();
  let reservationCount = 0;

  const addIssue = (issue) => {
    issues.push({
      severity: 'error',
      actual: null,
      expected: null,
      ...issue,
      productTypeLabel: TYPE_LABELS[issue.productType] || issue.productType,
    });
    if (issue.orderId) affectedOrders.add(Number(issue.orderId));
  };

  for (const [type, data] of Object.entries(types || {})) {
    const orderProductById = new Map(
      (data.orderProducts || []).map((product) => [
        Number(product.id),
        product,
      ]),
    );
    const warehouseById = new Map(
      (data.warehouses || []).map((warehouse) => [
        Number(warehouse.id),
        warehouse,
      ]),
    );
    const reservationGroups = new Map();
    const dispatchGroups = new Map();
    const activeByWarehouse = new Map();
    const duplicateGroups = new Map();

    for (const reservation of data.reservations || []) {
      reservationCount += 1;
      const orderProduct = orderProductById.get(
        Number(reservation.orders_products_id),
      );
      const order = orderProduct
        ? orderById.get(Number(orderProduct.order_id))
        : null;
      const warehouse = warehouseById.get(Number(reservation.warehouse_id));
      const dispatch = reservation.order_dispatch_id
        ? dispatchById.get(Number(reservation.order_dispatch_id))
        : null;
      const context = {
        productType: type,
        reservationId: reservation.id,
        reservationIds: [reservation.id],
        orderProductId: reservation.orders_products_id,
        orderId: orderProduct?.order_id || dispatch?.orderId || null,
        orderArticle: order?.article || dispatch?.article || '',
        warehouseId: reservation.warehouse_id,
        warehouseArticle: warehouse?.article || '',
        productArticle: warehouse?.product_article || '',
        dispatchId: reservation.order_dispatch_id || null,
        trailer: dispatch?.trailer || null,
        quantity: reservation.quantity,
      };

      if (order?.id) affectedOrders.add(Number(order.id));

      const quantity = Number(reservation.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        addIssue({
          ...context,
          code: 'INVALID_QUANTITY',
          message: 'Reservation quantity must be greater than zero',
          actual: reservation.quantity,
          expected: '> 0',
        });
      }

      if (!orderProduct) {
        addIssue({
          ...context,
          code: 'ORPHAN_ORDER_PRODUCT',
          message: 'The reserved order product no longer exists',
        });
      } else if (!order) {
        addIssue({
          ...context,
          code: 'ORPHAN_ORDER',
          message: 'The reserved order no longer exists',
        });
      }

      if (!warehouse) {
        addIssue({
          ...context,
          code: 'ORPHAN_WAREHOUSE',
          message: 'The reserved warehouse entry no longer exists',
        });
      }

      if (reservation.order_dispatch_id && !dispatch) {
        addIssue({
          ...context,
          code: 'ORPHAN_DISPATCH',
          message: 'The reservation refers to a dispatch that no longer exists',
        });
      }

      if (dispatch) {
        if (
          dispatch.orderProductId &&
          Number(dispatch.orderProductId) !==
            Number(reservation.orders_products_id)
        ) {
          addIssue({
            ...context,
            code: 'DISPATCH_ORDER_PRODUCT_MISMATCH',
            message:
              'The reservation and dispatch refer to different order products',
            actual: reservation.orders_products_id,
            expected: dispatch.orderProductId,
          });
        }

        if (
          orderProduct &&
          dispatch.orderId &&
          Number(dispatch.orderId) !== Number(orderProduct.order_id)
        ) {
          addIssue({
            ...context,
            code: 'DISPATCH_ORDER_MISMATCH',
            message: 'The reservation and dispatch refer to different orders',
            actual: dispatch.orderId,
            expected: orderProduct.order_id,
          });
        }

        if (
          dispatch.product_table &&
          normalizeProductType(dispatch.product_table) !== type
        ) {
          addIssue({
            ...context,
            code: 'DISPATCH_PRODUCT_TYPE_MISMATCH',
            message:
              'The reservation product type differs from the dispatch type',
            actual: type,
            expected: normalizeProductType(dispatch.product_table),
          });
        }

        const key = `${type}:${dispatch.id}`;
        const group = dispatchGroups.get(key) || {
          type,
          dispatch,
          reservations: [],
          quantity: 0,
        };
        group.reservations.push(reservation);
        group.quantity += number(reservation.quantity);
        dispatchGroups.set(key, group);
      } else {
        if (order && Number(order.status) >= 9) {
          addIssue({
            ...context,
            code: 'STALE_ACTIVE_RESERVATION',
            message:
              'An active reservation remains on a shipped or completed order',
            actual: order.status,
            expected: '< 9 or a linked dispatch',
          });
        }

        if (type === 'relMat') {
          addIssue({
            ...context,
            severity: 'warning',
            code: 'OBSOLETE_REL_MAT_RESERVATION',
            message: 'Related materials are no longer reserved for orders',
          });
        }

        if (warehouse) {
          const key = `${type}:${warehouse.id}`;
          const group = activeByWarehouse.get(key) || {
            type,
            warehouse,
            reservations: [],
            quantity: 0,
          };
          group.reservations.push(reservation);
          group.quantity += number(reservation.quantity);
          activeByWarehouse.set(key, group);
        }
      }

      if (orderProduct) {
        const key = `${type}:${orderProduct.id}`;
        const group = reservationGroups.get(key) || {
          type,
          orderProduct,
          order,
          reservations: [],
        };
        group.reservations.push(reservation);
        reservationGroups.set(key, group);
      }

      const duplicateKey = [
        reservation.warehouse_id,
        reservation.orders_products_id,
        reservation.order_dispatch_id ?? 'active',
      ].join(':');
      const duplicates = duplicateGroups.get(duplicateKey) || [];
      duplicates.push({ reservation, context });
      duplicateGroups.set(duplicateKey, duplicates);
    }

    for (const duplicates of duplicateGroups.values()) {
      if (duplicates.length < 2) continue;
      const first = duplicates[0].context;
      addIssue({
        ...first,
        reservationId: null,
        reservationIds: duplicates.map(({ reservation }) => reservation.id),
        code: 'DUPLICATE_RESERVATIONS',
        message: 'Several rows represent the same reservation',
        actual: duplicates.length,
        expected: 1,
      });
    }

    for (const group of dispatchGroups.values()) {
      const { dispatch, reservations, quantity } = group;
      const planned = number(dispatch.quantity);
      const firstReservation = reservations[0];
      const orderProduct = orderProductById.get(
        Number(firstReservation.orders_products_id),
      );
      const order = orderProduct
        ? orderById.get(Number(orderProduct.order_id))
        : orderById.get(Number(dispatch.orderId));
      const context = {
        productType: group.type,
        reservationId: null,
        reservationIds: reservations.map((reservation) => reservation.id),
        orderProductId: firstReservation.orders_products_id,
        orderId: dispatch.orderId,
        orderArticle: order?.article || dispatch.article || '',
        warehouseId: null,
        warehouseArticle: '',
        productArticle: dispatch.article || '',
        dispatchId: dispatch.id,
        trailer: dispatch.trailer,
        quantity,
      };

      if (quantity > planned + EPSILON) {
        addIssue({
          ...context,
          code: 'DISPATCH_OVER_RESERVED',
          message: 'Reserved quantity exceeds the dispatch quantity',
          actual: quantity,
          expected: planned,
        });
      } else if (quantity < planned - EPSILON) {
        const loaded = [2, 4].includes(Number(dispatch.trailer_stage));
        addIssue({
          ...context,
          severity: loaded ? 'error' : 'warning',
          code: loaded ? 'DISPATCH_INCOMPLETE' : 'DISPATCH_PARTIAL',
          message: loaded
            ? 'A loaded or shipped dispatch is not fully reserved'
            : 'The planned dispatch is only partially reserved',
          actual: quantity,
          expected: planned,
        });
      }
    }

    for (const dispatch of orderDispatches) {
      const dispatchType = normalizeProductType(dispatch.product_table);
      if (
        dispatchType === 'relMat' ||
        dispatchType !== type ||
        ![2, 4].includes(Number(dispatch.trailer_stage)) ||
        dispatchGroups.has(`${type}:${dispatch.id}`)
      ) {
        continue;
      }
      const order = orderById.get(Number(dispatch.orderId));
      addIssue({
        productType: type,
        reservationId: null,
        reservationIds: [],
        orderProductId: null,
        orderId: dispatch.orderId,
        orderArticle: order?.article || dispatch.article || '',
        warehouseId: null,
        warehouseArticle: '',
        productArticle: dispatch.article || '',
        dispatchId: dispatch.id,
        trailer: dispatch.trailer,
        quantity: 0,
        code: 'DISPATCH_INCOMPLETE',
        message: 'A loaded or shipped dispatch has no reservations',
        actual: 0,
        expected: number(dispatch.quantity),
      });
    }

    for (const group of activeByWarehouse.values()) {
      const ordered = number(group.warehouse.ordered_quantity);
      if (group.quantity <= ordered + EPSILON) continue;
      const first = group.reservations[0];
      const orderProduct = orderProductById.get(
        Number(first.orders_products_id),
      );
      const order = orderProduct
        ? orderById.get(Number(orderProduct.order_id))
        : null;
      addIssue({
        productType: group.type,
        reservationId: null,
        reservationIds: group.reservations.map((reservation) => reservation.id),
        orderProductId: first.orders_products_id,
        orderId: order?.id || null,
        orderArticle: order?.article || '',
        warehouseId: group.warehouse.id,
        warehouseArticle: group.warehouse.article || '',
        productArticle: group.warehouse.product_article || '',
        dispatchId: null,
        trailer: null,
        quantity: group.quantity,
        code: 'WAREHOUSE_OVER_RESERVED',
        message:
          'Active reservations exceed the ordered quantity of the warehouse entry',
        actual: group.quantity,
        expected: ordered,
      });
    }

    for (const group of reservationGroups.values()) {
      const { orderProduct, order, reservations } = group;
      const ordered = Math.max(
        number(orderProduct[data.quantityField]) -
          number(orderProduct.quantity_liberated),
        0,
      );
      let reserved = 0;

      for (const reservation of reservations) {
        if (type === 'product') {
          const warehouse = warehouseById.get(Number(reservation.warehouse_id));
          const reservedProduct = latestByArticle.get(
            warehouse?.product_article,
          );
          const orderedProduct = productById.get(
            Number(orderProduct.product_id),
          );
          const conversion = orderedProduct
            ? m2PerPallet(reservedProduct || orderedProduct) /
              m2PerPallet(orderedProduct)
            : 1;
          reserved += number(reservation.quantity) * conversion;
        } else {
          reserved += number(reservation.quantity);
        }
      }

      if (reserved <= ordered + EPSILON) continue;
      addIssue({
        productType: type,
        reservationId: null,
        reservationIds: reservations.map((reservation) => reservation.id),
        orderProductId: orderProduct.id,
        orderId: order?.id || orderProduct.order_id,
        orderArticle: order?.article || '',
        warehouseId: null,
        warehouseArticle: '',
        productArticle:
          type === 'product'
            ? productById.get(Number(orderProduct.product_id))?.article || ''
            : '',
        dispatchId: null,
        trailer: null,
        quantity: round2(reserved),
        code: 'ORDER_OVER_RESERVED',
        message: 'Total reservations exceed the remaining order quantity',
        actual: round2(reserved),
        expected: round2(ordered),
      });
    }
  }

  issues.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1) ||
      String(a.orderArticle || '').localeCompare(
        String(b.orderArticle || ''),
      ) ||
      number(a.reservationId) - number(b.reservationId),
  );

  return {
    checkedAt: new Date().toISOString(),
    summary: {
      reservations: reservationCount,
      orders: affectedOrders.size,
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
    },
    issues,
  };
}

function buildPackagingAvailability({
  orders,
  orderProducts,
  orderDispatches,
  products,
  warehouses,
  reservations,
}) {
  const orderById = new Map(
    (orders || []).map((order) => [Number(order.id), order]),
  );
  const productById = new Map(
    (products || []).map((product) => [Number(product.id), product]),
  );
  const latestByArticle = latestProductsByArticle(products);
  const warehouseById = new Map(
    (warehouses || []).map((warehouse) => [Number(warehouse.id), warehouse]),
  );
  const validDispatchIds = new Set(
    (orderDispatches || []).map((dispatch) => Number(dispatch.id)),
  );
  const orderProductById = new Map(
    (orderProducts || []).map((product) => [Number(product.id), product]),
  );
  const groups = new Map();
  const skipped = { orderLines: 0, warehouseEntries: 0 };

  const getGroup = (product) => {
    const key = physicalBlockKey(product);
    if (!groups.has(key)) {
      groups.set(key, { key, lines: [], stockByArticle: new Map() });
    }
    return groups.get(key);
  };

  for (const warehouse of warehouses || []) {
    const pallets = number(warehouse.total_quantity);
    const product = latestByArticle.get(warehouse.product_article);
    if (warehouse.type !== 'OK' || pallets <= 0) continue;
    if (!product || m2PerPallet(product) <= 0) {
      skipped.warehouseEntries += 1;
      continue;
    }

    const group = getGroup(product);
    if (!group.stockByArticle.has(product.article)) {
      group.stockByArticle.set(product.article, { product, batches: [] });
    }
    group.stockByArticle.get(product.article).batches.push({
      warehouseId: warehouse.id,
      warehouseArticle: warehouse.article,
      initialPallets: pallets,
      remainingPallets: pallets,
    });
  }

  const dispatchedAreaByOrderProduct = new Map();
  for (const reservation of reservations || []) {
    if (
      !reservation.order_dispatch_id ||
      !validDispatchIds.has(Number(reservation.order_dispatch_id))
    ) {
      continue;
    }
    const orderProduct = orderProductById.get(
      Number(reservation.orders_products_id),
    );
    if (!orderProduct) continue;
    const orderedProduct = productById.get(Number(orderProduct.product_id));
    const warehouse = warehouseById.get(Number(reservation.warehouse_id));
    const reservedProduct = latestByArticle.get(warehouse?.product_article);
    const area =
      number(reservation.quantity) *
      m2PerPallet(reservedProduct || orderedProduct);
    const key = Number(orderProduct.id);
    dispatchedAreaByOrderProduct.set(
      key,
      (dispatchedAreaByOrderProduct.get(key) || 0) + area,
    );
  }

  for (const orderProduct of orderProducts || []) {
    const order = orderById.get(Number(orderProduct.order_id));
    if (!order || Number(order.status) < 5 || Number(order.status) > 8)
      continue;

    const product = productById.get(Number(orderProduct.product_id));
    if (!product || !String(product.article || '').startsWith('T.')) {
      skipped.orderLines += 1;
      continue;
    }

    const areaPerPallet = m2PerPallet(product);
    if (areaPerPallet <= 0) {
      skipped.orderLines += 1;
      continue;
    }

    const remainingOrderedPallets = Math.max(
      number(orderProduct.quantity_palet) -
        number(orderProduct.quantity_liberated),
      0,
    );
    const requiredArea = Math.max(
      remainingOrderedPallets * areaPerPallet -
        (dispatchedAreaByOrderProduct.get(Number(orderProduct.id)) || 0),
      0,
    );
    if (requiredArea <= EPSILON) continue;

    const line = {
      orderId: order.id,
      orderArticle: order.article,
      shippingDate: order.shipping_date || '',
      orderProductId: orderProduct.id,
      productName: productName(product),
      orderedArticle: product.article,
      orderedPackaging: {
        palletSize: palletSizeLabel(product.palletSize),
        typeOfPackaging: packagingTypeLabel(product.typeOfPackaging),
        areaPerPallet: round2(areaPerPallet),
        unit: ['U-block', 'O-block'].includes(product.form) ? 'linear m' : 'm²',
      },
      areaPerPallet,
      requiredArea,
      remainingArea: requiredArea,
      alternatives: [],
    };

    getGroup(product).lines.push(line);
  }

  const allocate = (stock, requiredPallets) => {
    const result = { allocatedPallets: 0, batches: [] };
    if (!stock || requiredPallets <= 0) return result;

    const batches = [...stock.batches].sort(
      (a, b) => number(a.warehouseId) - number(b.warehouseId),
    );
    let remaining = ceil(requiredPallets);

    for (const batch of batches) {
      if (remaining <= 0) break;
      const available = Math.max(
        0,
        Math.floor(batch.remainingPallets + EPSILON),
      );
      const allocated = Math.min(available, remaining);
      if (allocated <= 0) continue;

      batch.remainingPallets -= allocated;
      result.allocatedPallets += allocated;
      result.batches.push({
        warehouseId: batch.warehouseId,
        warehouseArticle: batch.warehouseArticle,
        availablePallets: available,
        allocatedPallets: allocated,
      });
      remaining -= allocated;
    }

    return result;
  };

  const availablePallets = (stock) =>
    stock
      ? stock.batches.reduce(
          (sum, batch) =>
            sum + Math.max(0, Math.floor(batch.remainingPallets + EPSILON)),
          0,
        )
      : 0;

  const rows = [];
  for (const group of groups.values()) {
    group.lines.sort(compareLines);

    for (const line of group.lines) {
      const stock = group.stockByArticle.get(line.orderedArticle);
      const needed = ceil(line.remainingArea / line.areaPerPallet);
      const allocation = allocate(stock, needed);
      line.exactAllocatedPallets = allocation.allocatedPallets;
      line.exactBatches = allocation.batches;
      line.remainingArea = Math.max(
        line.remainingArea - allocation.allocatedPallets * line.areaPerPallet,
        0,
      );
      line.exactShortageArea = line.remainingArea;
      line.exactShortagePallets = ceil(line.remainingArea / line.areaPerPallet);
    }

    for (const line of group.lines) {
      if (line.remainingArea <= EPSILON) {
        line.coverageStatus = 'exact';
      } else {
        const candidates = [...group.stockByArticle.values()]
          .filter((stock) => availablePallets(stock) > 0)
          .sort((a, b) => {
            const aSameSize =
              palletSizeLabel(a.product.palletSize) ===
              line.orderedPackaging.palletSize;
            const bSameSize =
              palletSizeLabel(b.product.palletSize) ===
              line.orderedPackaging.palletSize;
            return (
              Number(bSameSize) - Number(aSameSize) ||
              String(a.product.article).localeCompare(String(b.product.article))
            );
          });

        for (const stock of candidates) {
          if (line.remainingArea <= EPSILON) break;
          const alternativeAreaPerPallet = m2PerPallet(stock.product);
          const available = availablePallets(stock);
          const required = ceil(line.remainingArea / alternativeAreaPerPallet);
          const allocation = allocate(stock, required);
          if (allocation.allocatedPallets <= 0) continue;

          line.alternatives.push({
            article: stock.product.article,
            productName: productName(stock.product),
            palletSize: palletSizeLabel(stock.product.palletSize),
            typeOfPackaging: packagingTypeLabel(stock.product.typeOfPackaging),
            areaPerPallet: round2(alternativeAreaPerPallet),
            unit: line.orderedPackaging.unit,
            availablePallets: available,
            requiredPallets: required,
            allocatedPallets: allocation.allocatedPallets,
            batches: allocation.batches,
          });
          line.remainingArea = Math.max(
            line.remainingArea -
              allocation.allocatedPallets * alternativeAreaPerPallet,
            0,
          );
        }

        line.coverageStatus =
          line.remainingArea <= EPSILON
            ? 'alternative'
            : line.alternatives.length > 0
              ? 'partial'
              : 'unavailable';
      }

      const alternativePallets = line.alternatives.reduce(
        (sum, alternative) => sum + alternative.allocatedPallets,
        0,
      );
      rows.push({
        orderId: line.orderId,
        orderArticle: line.orderArticle,
        shippingDate: line.shippingDate,
        orderProductId: line.orderProductId,
        productName: line.productName,
        orderedArticle: line.orderedArticle,
        orderedPackaging: line.orderedPackaging,
        requiredPallets: ceil(line.requiredArea / line.areaPerPallet),
        requiredArea: round2(line.requiredArea),
        exactAllocatedPallets: line.exactAllocatedPallets,
        exactShortagePallets: line.exactShortagePallets,
        exactShortageArea: round2(line.exactShortageArea),
        alternativePallets,
        remainingPallets: ceil(line.remainingArea / line.areaPerPallet),
        remainingArea: round2(line.remainingArea),
        coverageStatus: line.coverageStatus,
        exactBatches: line.exactBatches,
        alternatives: line.alternatives,
      });
    }
  }

  rows.sort(
    (a, b) =>
      Number(b.exactShortageArea > EPSILON) -
        Number(a.exactShortageArea > EPSILON) || compareLines(a, b),
  );

  return {
    checkedAt: new Date().toISOString(),
    summary: {
      orderLines: rows.length,
      shortages: rows.filter((row) => row.exactShortageArea > EPSILON).length,
      exact: rows.filter((row) => row.coverageStatus === 'exact').length,
      alternative: rows.filter((row) => row.coverageStatus === 'alternative')
        .length,
      partial: rows.filter((row) => row.coverageStatus === 'partial').length,
      unavailable: rows.filter((row) => row.coverageStatus === 'unavailable')
        .length,
    },
    skipped,
    rows,
  };
}

function buildPendingReservationPlan({
  orders,
  orderProducts,
  products,
  warehouses,
  reservations,
  orderedProduction,
}) {
  const pendingOrders = (orders || []).filter(
    (order) => Number(order.status) === 6,
  );
  const orderById = new Map(
    pendingOrders.map((order) => [Number(order.id), order]),
  );
  const productById = new Map(
    (products || []).map((product) => [Number(product.id), product]),
  );
  const backorderByKey = new Map();
  for (const backorder of orderedProduction || []) {
    const key = `${backorder.order_article}:${backorder.product_article}`;
    if (!backorderByKey.has(key)) backorderByKey.set(key, backorder);
  }

  const activeReservations = (reservations || []).filter(
    (reservation) => reservation.order_dispatch_id == null,
  );
  const reservedByOrderProduct = new Map();
  const activeReservedByOrderProduct = new Map();
  const activeReservedByWarehouse = new Map();
  const activeReservationByPair = new Map();

  const addQuantity = (map, key, quantity) => {
    map.set(key, (map.get(key) || 0) + number(quantity));
  };

  for (const reservation of reservations || []) {
    addQuantity(
      reservedByOrderProduct,
      Number(reservation.orders_products_id),
      reservation.quantity,
    );
  }

  for (const reservation of activeReservations) {
    const orderProductId = Number(reservation.orders_products_id);
    const warehouseId = Number(reservation.warehouse_id);
    addQuantity(activeReservedByOrderProduct, orderProductId, reservation.quantity);
    addQuantity(activeReservedByWarehouse, warehouseId, reservation.quantity);

    const key = `${warehouseId}:${orderProductId}`;
    if (!activeReservationByPair.has(key)) {
      activeReservationByPair.set(key, reservation);
    }
  }

  const warehouseStates = (warehouses || [])
    .filter((warehouse) => warehouse.type === 'OK')
    .map((warehouse) => {
      const totalQuantity = Math.max(number(warehouse.total_quantity), 0);
      const activeReserved = activeReservedByWarehouse.get(Number(warehouse.id)) || 0;
      return {
        ...warehouse,
        totalQuantity,
        activeReserved,
        remainingPallets: Math.max(totalQuantity - activeReserved, 0),
        allocatedPallets: 0,
      };
    });
  const warehousesByArticle = new Map();
  for (const warehouse of warehouseStates) {
    const article = warehouse.product_article;
    if (!warehousesByArticle.has(article)) warehousesByArticle.set(article, []);
    warehousesByArticle.get(article).push(warehouse);
  }
  for (const stocks of warehousesByArticle.values()) {
    stocks.sort((a, b) => number(a.id) - number(b.id));
  }

  const lines = [];
  const skipped = { oemLines: 0, missingProducts: 0 };
  for (const orderProduct of orderProducts || []) {
    const order = orderById.get(Number(orderProduct.order_id));
    if (!order) continue;

    const product = productById.get(Number(orderProduct.product_id));
    if (!product) {
      skipped.missingProducts += 1;
      continue;
    }
    if (product.placeOfProduction !== 'Spain') {
      skipped.oemLines += 1;
      continue;
    }

    const orderedPallets = ceil(
      number(orderProduct.quantity_palet) - number(orderProduct.quantity_liberated),
    );
    if (orderedPallets <= 0) continue;

    const reservedBefore = reservedByOrderProduct.get(Number(orderProduct.id)) || 0;
    const activeReservedBefore =
      activeReservedByOrderProduct.get(Number(orderProduct.id)) || 0;
    const neededPallets = ceil(orderedPallets - reservedBefore);
    const backorder = backorderByKey.get(`${order.article}:${product.article}`);

    lines.push({
      orderId: order.id,
      orderArticle: order.article,
      shippingDate: order.shipping_date || '',
      orderProductId: orderProduct.id,
      productArticle: product.article,
      orderedPallets,
      reservedBefore: round2(reservedBefore),
      activeReservedBefore: round2(activeReservedBefore),
      neededPallets,
      availablePallets: 0,
      allocatedPallets: 0,
      remainingPallets: neededPallets,
      quantityInWarehouse: Math.min(activeReservedBefore, orderedPallets),
      coverageStatus: neededPallets > 0 ? 'unavailable' : 'already_reserved',
      allocations: [],
      backorderId: backorder?.id || null,
      backorderQuantity: orderedPallets,
    });
  }

  lines.sort(compareLines);

  for (const line of lines) {
    let remaining = line.neededPallets;
    const stocks = warehousesByArticle.get(line.productArticle) || [];
    line.availablePallets = stocks.reduce(
      (sum, stock) =>
        sum + Math.max(0, Math.floor(stock.remainingPallets + EPSILON)),
      0,
    );

    for (const stock of stocks) {
      if (remaining <= 0) break;
      const available = Math.max(0, Math.floor(stock.remainingPallets + EPSILON));
      const allocated = Math.min(available, remaining);
      if (allocated <= 0) continue;

      const existing = activeReservationByPair.get(
        `${Number(stock.id)}:${Number(line.orderProductId)}`,
      );
      stock.remainingPallets -= allocated;
      stock.allocatedPallets += allocated;
      line.allocatedPallets += allocated;
      line.allocations.push({
        warehouseId: stock.id,
        warehouseArticle: stock.article,
        orderProductId: line.orderProductId,
        quantity: allocated,
        existingReservationId: existing?.id || null,
        existingReservationQuantity: number(existing?.quantity),
      });
      remaining -= allocated;
    }

    line.remainingPallets = Math.max(remaining, 0);
    line.quantityInWarehouse = Math.min(
      line.activeReservedBefore + line.allocatedPallets,
      line.orderedPallets,
    );
    if (line.remainingPallets <= 0) {
      line.coverageStatus =
        line.allocatedPallets > 0 ? 'reserved' : 'already_reserved';
    } else if (line.allocatedPallets > 0) {
      line.coverageStatus = 'partial';
    }
  }

  const pendingArticles = new Set(lines.map((line) => line.productArticle));
  const operations = {
    reservations: lines.flatMap((line) => line.allocations),
    warehouses: warehouseStates
      .filter((warehouse) => {
        if (!pendingArticles.has(warehouse.product_article)) return false;
        const freeQuantity = Math.max(
          warehouse.totalQuantity -
            warehouse.activeReserved -
            warehouse.allocatedPallets,
          0,
        );
        const orderedQuantity = warehouse.activeReserved + warehouse.allocatedPallets;
        return (
          warehouse.allocatedPallets > 0 ||
          number(warehouse.free_quantity_remaining) !== freeQuantity ||
          number(warehouse.ordered_quantity) !== orderedQuantity
        );
      })
      .map((warehouse) => ({
        warehouseId: warehouse.id,
        freeQuantityRemaining: Math.max(
          warehouse.totalQuantity -
            warehouse.activeReserved -
            warehouse.allocatedPallets,
          0,
        ),
        orderedQuantity: warehouse.activeReserved + warehouse.allocatedPallets,
      })),
    backorders: lines.map((line) => ({
      id: line.backorderId,
      shipping_date: line.shippingDate,
      product_article: line.productArticle,
      order_article: line.orderArticle,
      quantity: line.backorderQuantity,
      quantity_in_warehouse: line.quantityInWarehouse,
    })),
  };

  return {
    checkedAt: new Date().toISOString(),
    summary: {
      orders: pendingOrders.length,
      orderLines: lines.length,
      fullyReserved: lines.filter((line) => line.remainingPallets <= 0).length,
      partial: lines.filter((line) => line.coverageStatus === 'partial').length,
      unavailable: lines.filter((line) => line.coverageStatus === 'unavailable')
        .length,
      availableToReserve: lines.reduce(
        (sum, line) => sum + line.allocatedPallets,
        0,
      ),
      reservationsToCreate: operations.reservations.filter(
        (reservation) => !reservation.existingReservationId,
      ).length,
      reservationsToUpdate: operations.reservations.filter(
        (reservation) => reservation.existingReservationId,
      ).length,
      warehouseStockCorrections: operations.warehouses.filter((operation) => {
        const warehouse = warehouseStates.find(
          (item) => Number(item.id) === Number(operation.warehouseId),
        );
        return (
          number(warehouse?.free_quantity_remaining) !==
            number(operation.freeQuantityRemaining) ||
          number(warehouse?.ordered_quantity) !== number(operation.orderedQuantity)
        );
      }).length,
    },
    skipped,
    rows: lines,
    operations,
  };
}

module.exports = {
  buildPackagingAvailability,
  buildPendingReservationPlan,
  buildReservationCheck,
  isSamePhysicalBlock,
  m2PerPallet,
};
