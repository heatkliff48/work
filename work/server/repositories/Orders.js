const { Op } = require('sequelize');
const {
  Orders,
  OrdersProducts,
  OrderDryMixedProducts,
  OrderAnchorProducts,
  OrderToolProducts,
  OrderRelMatProducts,
  ReservedProducts,
  ReservedDryMixes,
  ReservedAnchors,
  ReservedTools,
  ReservedRelatedMaterials,
  Warehouses,
  DryMixesWarehouse,
  AnchorsWarehouse,
  ToolsWarehouse,
  RelatedMaterialsWarehouse,
  OrderDispatches,
  ListOfOrderedProductions,
  ListOfOrderedProductionOEMs,
  RelatedMaterialsBackorderList,
  BatchOutside,
  FilesOrder,
  Aldabarans,
} = require('../db/models');
const ClientProductPricesRepository = require('./ClientProductPrices.js');
const { BadRequest, Conflict } = require('../utils/Errors.js');
const myEmitter = require('../src/ee.js');
const {
  UPDATE_DRY_MIXED_PRODUCT_OF_ORDER_SOCKET,
  UPDATE_ANCHOR_PRODUCT_OF_ORDER_SOCKET,
  UPDATE_TOOL_PRODUCT_OF_ORDER_SOCKET,
  UPDATE_REL_MAT_PRODUCT_OF_ORDER_SOCKET,
  ADD_NEW_DELIVERY_PRICE_SOCKET,
} = require('../src/constants/event');

// Имя нового события одинаково в репозитории, wsEmitter и клиентском обработчике.
const UPDATE_ORDER_PDF_DATE_SOCKET = 'UPDATE_ORDER_PDF_DATE_SOCKET';

const notifyPdfDateAfterCommit = async (order, transaction) => {
  // Читаем именно сохранённое значение: точность DATE зависит от диалекта БД.
  const savedOrder = await Orders.findByPk(order.id, {
    attributes: ['id', 'pdf_updated_at', 'pdf_version'],
    transaction,
  });
  const payload = {
    order_id: savedOrder.id,
    pdf_updated_at: savedOrder.pdf_updated_at,
    pdf_version: savedOrder.pdf_version,
  };
  transaction.afterCommit(() => {
    // Ошибка доставки сообщения не должна превращать выполненное сохранение в ошибку.
    try {
      myEmitter.emit(UPDATE_ORDER_PDF_DATE_SOCKET, payload);
    } catch (error) {
      console.error('Failed to publish order PDF date:', error);
    }
  });
};

// Новая дата PDF и следующий порядковый номер версии.
// Заказ заблокирован (lockOrder), поэтому номер не теряется при параллельных изменениях.
const nextPdfRevision = (order, modifiedAt = new Date()) => ({
  pdf_updated_at: modifiedAt,
  pdf_version: order.pdf_version + 1,
});

// Все изменения заказа и его даты сохраняются в одной транзакции.
// Блокировка заказа сериализует одновременные изменения его товаров.
const definedValues = (values) => Object.fromEntries(
  Object.entries(values).filter(([, value]) => value !== undefined),
);

const numericTypes = new Set([
  'INTEGER', 'BIGINT', 'SMALLINT', 'TINYINT', 'MEDIUMINT',
  'FLOAT', 'DOUBLE', 'REAL', 'DECIMAL',
]);

const hasChangedValues = (Model, record, values) => Object.entries(values).some(
  ([field, value]) => {
    const previous = record[field];
    if (previous === value) return false;
    if (previous == null || value == null) return true;

    const type = Model.rawAttributes[field]?.type?.key;
    if (numericTypes.has(type) && previous !== '' && value !== '') {
      const oldNumber = Number(previous);
      const newNumber = Number(value);
      if (Number.isFinite(oldNumber) && Number.isFinite(newNumber)) {
        return oldNumber !== newNumber;
      }
    }
    if (type === 'DATE') {
      return new Date(previous).getTime() !== new Date(value).getTime();
    }
    return String(previous) !== String(value);
  },
);

const getOrderId = (value) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('A valid order_id is required');
  }
  return id;
};

const lockOrder = async (orderId, transaction) => {
  const order = await Orders.findByPk(getOrderId(orderId), {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!order) throw new Error('Order not found');
  return order;
};

const updateOrderFields = async (orderId, values) => Orders.sequelize.transaction(
  async (transaction) => {
    const order = await lockOrder(orderId, transaction);
    const changes = definedValues(values);
    if (!hasChangedValues(Orders, order, changes)) return order;

    await order.update({
      ...changes,
      ...nextPdfRevision(order),
    }, { transaction });
    await notifyPdfDateAfterCommit(order, transaction);
    return order;
  },
);

const applyClientBasePrice = async (
  orderId,
  productId,
  productType,
  productOfOrder,
  quantityField,
) => {
  const order = await Orders.findByPk(orderId, { attributes: ['owner'] });
  if (!order?.owner) return productOfOrder;
  const clientPrice = await ClientProductPricesRepository.findBasePrice({
    productId,
    clientId: order.owner,
    productType,
  });
  if (clientPrice == null) return productOfOrder;

  const quantity = Number(productOfOrder[quantityField] || 0);
  const discount = Number(productOfOrder.discount) || 0;
  const finalPrice = clientPrice * quantity * Math.abs(100 - discount) / 100;
  return {
    ...productOfOrder,
    pvp: quantity > 0 ? (finalPrice / quantity).toFixed(2) : 0,
    final_price: finalPrice.toFixed(2),
  };
};

const createOrderProduct = async (Model, values) => Orders.sequelize.transaction(
  async (transaction) => {
    const order = await lockOrder(values.order_id, transaction);
    const product = await Model.create(values, { transaction });
    await order.update(nextPdfRevision(order), { transaction });
    await notifyPdfDateAfterCommit(order, transaction);
    return product;
  },
);

const deleteOrderProduct = async (Model, productId) => Orders.sequelize.transaction(
  async (transaction) => {
    // order_id берём из БД до удаления, а не из тела запроса.
    const existing = await Model.findByPk(productId, { transaction });
    if (!existing) return;
    const order = await lockOrder(existing.order_id, transaction);
    const product = await Model.findByPk(productId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!product) return;
    if (getOrderId(product.order_id) !== getOrderId(existing.order_id)) {
      throw new Error('Product changed concurrently; retry the operation');
    }

    await product.destroy({ transaction });
    await order.update(nextPdfRevision(order), { transaction });
    await notifyPdfDateAfterCommit(order, transaction);
  },
);

const updateOrderProduct = async (
  Model,
  productId,
  values,
  { quantity_liberated, maximumField },
) => Orders.sequelize.transaction(async (transaction) => {
  const existing = await Model.findByPk(productId, { transaction });
  if (!existing) throw new Error('Order product not found');

  const changes = definedValues(values);
  // При переносе позиции отмечаем оба заказа; блокируем их по порядку id.
  const orderIds = [...new Set([
    getOrderId(existing.order_id),
    getOrderId(changes.order_id === undefined ? existing.order_id : changes.order_id),
  ])].sort((a, b) => a - b);
  const orders = [];
  for (const orderId of orderIds) {
    orders.push(await lockOrder(orderId, transaction));
  }

  const product = await Model.findByPk(productId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!product) throw new Error('Order product not found');
  if (getOrderId(product.order_id) !== getOrderId(existing.order_id)) {
    throw new Error('Product changed concurrently; retry the operation');
  }

  // Сохраняем существующую механику накопления quantity_liberated.
  if (quantity_liberated !== undefined && quantity_liberated !== null) {
    const total = Number(product.quantity_liberated || 0) + Number(quantity_liberated);
    if (!Number.isFinite(total)) throw new Error('Invalid quantity liberated');
    if (total > Number(product[maximumField])) {
      throw new Error(
        `Quantity liberated (${total}) exceeds ${maximumField} (${product[maximumField]})`,
      );
    }
    changes.quantity_liberated = total;
  }

  if (!hasChangedValues(Model, product, changes)) return product;
  await product.update(changes, { transaction });
  const modifiedAt = new Date();
  for (const order of orders) {
    await order.update(nextPdfRevision(order, modifiedAt), { transaction });
    await notifyPdfDateAfterCommit(order, transaction);
  }
  return product;
});

// Номер заказа: Z0000 + дата ДДММГГ + порядковый номер за день из 8 цифр.
// Раньше номер считал браузер по своему (возможно устаревшему) списку
// заказов, и два заказа могли получить один номер
const ORDER_ARTICLE_PREFIX = 'Z0000';

const pad2 = (value) => String(value).padStart(2, '0');

// Дату берём у клиента (ДДММГГ), чтобы номер совпадал с днём пользователя,
// а не с часовым поясом сервера
const getArticleDate = (articleDate) => {
  const match = /^(\d{2})(\d{2})\d{2}$/.exec(articleDate ?? '');
  if (match && +match[1] >= 1 && +match[1] <= 31 && +match[2] >= 1 && +match[2] <= 12) {
    return articleDate;
  }
  const now = new Date();
  return `${pad2(now.getDate())}${pad2(now.getMonth() + 1)}${pad2(now.getFullYear() % 100)}`;
};

// Блокировка до конца транзакции: параллельные создания заказов ждут
// друг друга и не могут выдать один и тот же номер
const lockOrderArticles = async (transaction) => {
  if (Orders.sequelize.getDialect() !== 'postgres') return;
  await Orders.sequelize.query("SELECT pg_advisory_xact_lock(hashtext('orders.article'))", {
    transaction,
  });
};

const nextOrderArticle = async (articleDate, transaction) => {
  const prefix = `${ORDER_ARTICLE_PREFIX}${getArticleDate(articleDate)}`;
  const sameDayOrders = await Orders.findAll({
    attributes: ['article'],
    where: { article: { [Op.startsWith]: prefix } },
    transaction,
  });
  const maxNumber = sameDayOrders.reduce((max, { article }) => {
    const match = /(\d{8})$/.exec(article);
    return match ? Math.max(max, parseInt(match[1], 10)) : max;
  }, 0);
  return `${prefix}${String(maxNumber + 1).padStart(8, '0')}`;
};

// Ключ попытки создания от клиента: повторная отправка того же заказа
// (после обрыва связи) возвращает уже созданный заказ, а не дубль
const getClientRequestId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null;

class OrdersRepository {
  static async getOrdersListData() {
    try {
      const orders = await Orders.findAll();
      return orders;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  // Возвращает { order, created }: created = false, если заказ с этим
  // client_request_id уже был создан предыдущей попыткой
  static async addNewOrderData({ article_date, client_request_id, ...new_order }) {
    try {
      const requestId = getClientRequestId(client_request_id);

      return await Orders.sequelize.transaction(async (transaction) => {
        await lockOrderArticles(transaction);

        if (requestId) {
          const existingOrder = await Orders.findOne({
            where: { client_request_id: requestId },
            transaction,
          });
          if (existingOrder) return { order: existingOrder, created: false };
        }

        const order = await Orders.create(
          {
            ...new_order,
            article: await nextOrderArticle(article_date, transaction),
            client_request_id: requestId,
            pdf_updated_at: new Date(),
          },
          { transaction },
        );
        return { order, created: true };
      });
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }
  static async addDeliveryPrice({ delivery, order_id }) {
    try {
      await updateOrderFields(order_id, { delivery });
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async addDeliveryM2Price({ delivery_m2, order_id }) {
    try {
      const order = await Orders.findByPk(order_id, {
        attributes: ['delivery_m2', 'delivery_m2_locked'],
      });
      const nextDelivery = Number(delivery_m2);
      if (order?.delivery_m2_locked) {
        const orderProducts = await OrdersProducts.findAll({
          where: { order_id },
          attributes: [
            'price_m2',
            'fixed_price_m2_with_delivery',
            'quantity_real',
            'quantity_m2',
          ],
        });
        const minDelivery = orderProducts.reduce((acc, el) => {
          const fixedPrice = el?.fixed_price_m2_with_delivery;
          if (fixedPrice != null && fixedPrice !== '') {
            const fixed = Number(fixedPrice);
            const base = Number(el?.price_m2 || 0);
            const qty = Number(el?.quantity_real ?? el?.quantity_m2 ?? 0);
            if (fixed > base && qty > 0) {
              return Number(
                (acc + Number(((fixed - base) * qty).toFixed(2))).toFixed(2),
              );
            }
          }
          return acc;
        }, 0);
        if (Math.round(nextDelivery * 100) < Math.round(minDelivery * 100)) {
          throw new BadRequest(
            `Delivery cost cannot be lower than ${minDelivery}`,
          );
        }
      }
      await updateOrderFields(order_id, { delivery_m2: nextDelivery });
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async addShippingDateOrder({ order_id, shipping_date }) {
    try {
      await updateOrderFields(order_id, { shipping_date });

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  // Сохраняет description, otros и/или additional_contact_info — обновляется только переданное поле
  static async addDescriptionOrder({
    order_id,
    description,
    otros,
    additional_contact_info,
  }) {
    try {
          await updateOrderFields(order_id, {
            ...(description !== undefined && { description }),
            ...(otros !== undefined && { otros }),
            ...(additional_contact_info !== undefined && {
              additional_contact_info,
            }),
          });

      const order_desc = await Orders.findOne({ where: { id: order_id } });

      return order_desc;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async addSecondaryContact({ secondary_contact, order_id }) {
    try {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.secondary_contact',
        secondary_contact,
      );
      await updateOrderFields(order_id, { secondary_contact });

      const order_newContact = await Orders.findOne({
        where: { id: order_id },
      });
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.order_newContact',
        order_newContact,
      );
      return order_newContact;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async deleteSecondaryContact(order_id) {
    try {
      await updateOrderFields(order_id, { secondary_contact: null });

      const order_newContact = await Orders.findOne({
        where: { id: order_id },
      });

      return order_newContact;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getProductsOfOrder() {
    try {
      const product_list = await OrdersProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'product_id',
          'quantity_m2',
          'quantity_palet',
          'quantity_real',
          'price_m2',
          'fixed_price_m2_with_delivery',
          'price_m3',
          'discount',
          'final_price',
          'warehouse_id',
          'quantity_liberated',
        ],
      });
      return product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getDryMixedProductsOfOrder() {
    try {
      const dry_mixed_product_list = await OrderDryMixedProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'dry_mixed_id',
          'quantity_ud',
          'quantity_palet_dry',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'quantity_liberated',
        ],
      });
      return dry_mixed_product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getAnchorProductsOfOrder() {
    try {
      const anchor_product_list = await OrderAnchorProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'anchor_id',
          'quantity_ud',
          'quantity_palet_anchor',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'quantity_liberated',
        ],
      });
      return anchor_product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getToolProductsOfOrder() {
    try {
      const tool_product_list = await OrderToolProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'tool_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'quantity_liberated',
        ],
      });
      return tool_product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getRelMatProductsOfOrder() {
    try {
      const rel_mat_product_list = await OrderRelMatProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'rel_mat_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'quantity_liberated',
        ],
      });
      return rel_mat_product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getCurrentProductsOfOrder({ order_id }) {
    try {
      const product_list = await OrdersProducts.findAll({
        where: { order_id },
        attributes: [
          'id',
          'order_id',
          'product_id',
          'quantity_m2',
          'quantity_palet',
          'quantity_real',
          'price_m2',
          'fixed_price_m2_with_delivery',
          'price_m3',
          'discount',
          'final_price',
          'warehouse_id',
          'quantity_liberated',
        ],
      });

      return product_list;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      return error;
    }
  }

  static async getUpdateProductsOfOrder(newProductsOfOrder) {
    try {
      const { order_id, productOfOrder } = newProductsOfOrder;

      const {
        product_id,
        quantity_m2,
        quantity_palet,
        quantity_real,
        price_m2,
        price_m3,
        discount,
        final_price,
        warehouse_id,
      } = productOfOrder;

      const order = await Orders.findByPk(order_id, {
        attributes: ['owner', 'del_adr_id'],
      });
      const prices = order
        ? await ClientProductPricesRepository.findApplicable({
            productId: product_id,
            clientId: order.owner,
            projectId: order.del_adr_id,
          })
        : null;

      const discountNum = Number(discount) || 0;
      const quantityRealNum = Number(quantity_real) || 0;
      const lineTotal = (price) =>
        Number(
          ((Number(price) * quantityRealNum * (100 - discountNum)) / 100).toFixed(2),
        );

      let nextPriceM2 = price_m2;
      let nextFinalPrice = final_price;
      let fixedPrice = null;
      let transport = null;
      if (prices?.priceM2 != null) {
        nextPriceM2 = Number(Number(prices.priceM2).toFixed(2));
        nextFinalPrice = lineTotal(nextPriceM2);
      }
      if (prices?.projectPrice != null && prices?.priceM2 != null) {
        fixedPrice = Number(Number(prices.projectPrice).toFixed(2));
        nextFinalPrice = lineTotal(fixedPrice);
        transport = Number(
          ((fixedPrice - Number(prices.priceM2)) * quantityRealNum).toFixed(2),
        );
      }

      const product_of_order = await createOrderProduct(OrdersProducts, {
        order_id,
        product_id,
        quantity_m2,
        quantity_palet,
        quantity_real,
        price_m2: nextPriceM2,
        fixed_price_m2_with_delivery: fixedPrice,
        price_m3,
        discount,
        final_price: nextFinalPrice,
        warehouse_id,
      });

      const allOrdrProd = await OrdersProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'product_id',
          'quantity_m2',
          'quantity_palet',
          'quantity_real',
          'price_m2',
          'fixed_price_m2_with_delivery',
          'price_m3',
          'discount',
          'final_price',
          'warehouse_id',
        ],
      });

      const tid = allOrdrProd[allOrdrProd.length - 1].id;

      if (fixedPrice != null) {
        const delivery_m2 = await Orders.sequelize.transaction(async (transaction) => {
          const locked = await lockOrder(order_id, transaction);
          const nextDelivery = Number(
            ((Number(locked.delivery_m2) || 0) + transport).toFixed(2),
          );
          await locked.update(
            {
              delivery_m2: nextDelivery,
              delivery_m2_locked: true,
              ...nextPdfRevision(locked),
            },
            { transaction },
          );
          await notifyPdfDateAfterCommit(locked, transaction);
          return nextDelivery;
        });
        myEmitter.emit(ADD_NEW_DELIVERY_PRICE_SOCKET, {
          order_id: Number(order_id),
          delivery_m2,
          delivery_m2_locked: true,
        });
      }

      return { id: tid, ...product_of_order.toJSON() };
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateDryMixedProductsOfOrder(newDryMixedProductsOfOrder) {
    try {
      const { order_id, productOfOrder } = newDryMixedProductsOfOrder;
      const pricedProductOfOrder = await applyClientBasePrice(
        order_id,
        productOfOrder.dry_mixed_id,
        'dry_mix',
        productOfOrder,
        'quantity_real_ud',
      );

      const {
        dry_mixed_id,
        quantity_ud,
        quantity_palet_dry,
        quantity_real_ud,
        total,
        discount,
        final_price,
        pvp,
      } = pricedProductOfOrder;

      const product_of_order = await createOrderProduct(OrderDryMixedProducts, {
        order_id,
        dry_mixed_id,
        quantity_ud,
        quantity_palet_dry,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
      });

      const allOrdrProd = await OrderDryMixedProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'dry_mixed_id',
          'quantity_ud',
          'quantity_palet_dry',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
        ],
      });

      const tid = allOrdrProd[allOrdrProd.length - 1].id;
      return { id: tid, ...product_of_order.toJSON() };
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateAnchorProductsOfOrder(newAnchorProductsOfOrder) {
    try {
      const { order_id, productOfOrder } = newAnchorProductsOfOrder;
      const pricedProductOfOrder = await applyClientBasePrice(
        order_id,
        productOfOrder.anchor_id,
        'anchor',
        productOfOrder,
        'quantity_real_ud',
      );

      const {
        anchor_id,
        quantity_ud,
        quantity_palet_anchor,
        quantity_real_ud,
        total,
        discount,
        final_price,
        pvp,
      } = pricedProductOfOrder;

      const product_of_order = await createOrderProduct(OrderAnchorProducts, {
        order_id,
        anchor_id,
        quantity_ud,
        quantity_palet_anchor,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
      });

      const allOrdrProd = await OrderAnchorProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'anchor_id',
          'quantity_ud',
          'quantity_palet_anchor',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
        ],
      });

      const tid = allOrdrProd[allOrdrProd.length - 1].id;
      return { id: tid, ...product_of_order.toJSON() };
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateToolProductsOfOrder(newToolProductsOfOrder) {
    try {
      const { order_id, productOfOrder } = newToolProductsOfOrder;
      const pricedProductOfOrder = await applyClientBasePrice(
        order_id,
        productOfOrder.tool_id,
        'tool',
        productOfOrder,
        'quantity_ud',
      );

      const { tool_id, quantity_ud, total, discount, final_price, pvp } =
        pricedProductOfOrder;

      const product_of_order = await createOrderProduct(OrderToolProducts, {
        order_id,
        tool_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
      });

      const allOrdrProd = await OrderToolProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'tool_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
        ],
      });

      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>allOrdrProd',
        allOrdrProd,
      );

      const tid = allOrdrProd[allOrdrProd.length - 1].id;
      console.log('tid', tid);

      return { id: tid, ...product_of_order.toJSON() };
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateRelMatProductsOfOrder(newRelMatProductsOfOrder) {
    try {
      const { order_id, productOfOrder } = newRelMatProductsOfOrder;
      const pricedProductOfOrder = await applyClientBasePrice(
        order_id,
        productOfOrder.rel_mat_id,
        'related_material',
        productOfOrder,
        'quantity_ud',
      );

      const { rel_mat_id, quantity_ud, total, discount, final_price, pvp } =
        pricedProductOfOrder;

      const product_of_order = await createOrderProduct(OrderRelMatProducts, {
        order_id,
        rel_mat_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
      });

      const allOrdrProd = await OrderRelMatProducts.findAll({
        attributes: [
          'id',
          'order_id',
          'rel_mat_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
        ],
      });

      const tid = allOrdrProd[allOrdrProd.length - 1].id;

      return { id: tid, ...product_of_order.toJSON() };
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getDeleteProductOfOrder({ product_id }) {
    try {
      await deleteOrderProduct(OrdersProducts, product_id);

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getDeleteDryMixedProductOfOrder({ product_id }) {
    try {
      await deleteOrderProduct(OrderDryMixedProducts, product_id);

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getDeleteAnchorProductOfOrder({ product_id }) {
    try {
      await deleteOrderProduct(OrderAnchorProducts, product_id);

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getDeleteToolProductOfOrder({ product_id }) {
    try {
      await deleteOrderProduct(OrderToolProducts, product_id);

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getDeleteRelMatProductOfOrder({ product_id }) {
    try {
      await deleteOrderProduct(OrderRelMatProducts, product_id);

      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateProductInfoOfOrder(productOfOrder) {
    try {
      const {
        product_id,
        order_id,
        quantity_m2,
        quantity_palet,
        quantity_real,
        price_m2,
        price_m3,
        discount,
        final_price,
        warehouse_id,
        id,
        quantity_liberated,
      } = productOfOrder;

      await updateOrderProduct(OrdersProducts, id, {
        order_id,
        product_id,
        quantity_m2,
        quantity_palet,
        quantity_real,
        price_m2,
        price_m3,
        discount,
        final_price,
        warehouse_id,
      }, {
        quantity_liberated,
        maximumField: 'quantity_palet',
      });

      const upd_prod_info = await OrdersProducts.findOne({
        where: { id },
        attributes: [
          'id',
          'order_id',
          'product_id',
          'quantity_m2',
          'quantity_palet',
          'quantity_real',
          'price_m2',
          'fixed_price_m2_with_delivery',
          'price_m3',
          'discount',
          'final_price',
          'warehouse_id',
          'quantity_liberated',
        ],
      });

      return upd_prod_info;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateDryMixedProductsInfoOfOrder(productOfOrder) {
    try {
      const {
        order_id,
        dry_mixed_id,
        quantity_ud,
        quantity_palet_dry,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
        id,
        quantity_liberated,
      } = productOfOrder;

      await updateOrderProduct(OrderDryMixedProducts, id, {
        order_id,
        dry_mixed_id,
        quantity_ud,
        quantity_palet_dry,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
      }, {
        quantity_liberated,
        maximumField: 'quantity_palet_dry',
      });

      const upd_prod_info = await OrderDryMixedProducts.findOne({
        where: { id },
        attributes: [
          'order_id',
          'dry_mixed_id',
          'quantity_ud',
          'quantity_palet_dry',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'id',
          'quantity_liberated',
        ],
      });

      return upd_prod_info;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateAnchorProductsInfoOfOrder(productOfOrder) {
    try {
      const {
        order_id,
        anchor_id,
        quantity_ud,
        quantity_palet_anchor,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
        id,
        quantity_liberated,
      } = productOfOrder;

      await updateOrderProduct(OrderAnchorProducts, id, {
        order_id,
        anchor_id,
        quantity_ud,
        quantity_palet_anchor,
        quantity_real_ud,
        total,
        discount,
        pvp,
        final_price,
      }, {
        quantity_liberated,
        maximumField: 'quantity_ud',
      });

      const upd_prod_info = await OrderAnchorProducts.findOne({
        where: { id },
        attributes: [
          'order_id',
          'anchor_id',
          'quantity_ud',
          'quantity_palet_anchor',
          'quantity_real_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'id',
          'quantity_liberated',
        ],
      });

      return upd_prod_info;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateToolProductsInfoOfOrder(productOfOrder) {
    try {
      const {
        order_id,
        tool_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
        id,
        quantity_liberated,
      } = productOfOrder;

      await updateOrderProduct(OrderToolProducts, id, {
        order_id,
        tool_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
      }, {
        quantity_liberated,
        maximumField: 'quantity_ud',
      });

      const upd_prod_info = await OrderToolProducts.findOne({
        where: { id },
        attributes: [
          'order_id',
          'tool_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'id',
          'quantity_liberated',
        ],
      });

      return upd_prod_info;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateRelMatProductsInfoOfOrder(productOfOrder) {
    try {
      const {
        order_id,
        rel_mat_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
        id,
        quantity_liberated,
      } = productOfOrder;

      await updateOrderProduct(OrderRelMatProducts, id, {
        order_id,
        rel_mat_id,
        quantity_ud,
        total,
        discount,
        pvp,
        final_price,
      }, {
        quantity_liberated,
        maximumField: 'quantity_ud',
      });

      const upd_prod_info = await OrderRelMatProducts.findOne({
        where: { id },
        attributes: [
          'order_id',
          'rel_mat_id',
          'quantity_ud',
          'total',
          'discount',
          'pvp',
          'final_price',
          'id',
          'quantity_liberated',
        ],
      });

      return upd_prod_info;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateContactInfoOrder({ contact_id, order_id }) {
    try {
      await updateOrderFields(order_id, { contact_id });
      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateDeliveryAddressOrder({ address_id, order_id }) {
    try {
      await updateOrderFields(order_id, { del_adr_id: address_id });
      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdateStatusOrder({ order_id, status }) {
    try {
      await updateOrderFields(order_id, { status });
      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  // Updates status and resets accounting approval in one query.
  // Returns undefined when the order already has this status (nothing is reset).
  static async updateStatusAndResetAccountingApproved({ order_id, status }) {
    const [, [order]] = await Orders.update(
      { status, accounting_approved: false },
      { where: { id: order_id, status: { [Op.ne]: status } }, returning: true },
    );

    return order;
  }

  static async getUpdateInChargeOrder({ order_id, person_in_charge }) {
    try {
      await updateOrderFields(order_id, { person_in_charge });
      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async getUpdatePaymentOrder({
    order_id,
    payment_method,
    confirming_surcharge,
  }) {
    try {
      await updateOrderFields(order_id, {
        payment_method,
        confirming_surcharge,
      });
      return;
    } catch (error) {
      console.log(
        '>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>.error',
        error,
      );
      throw error;
    }
  }

  static async updateAgentCommissionOrder({ order_id, agent_commission }) {
    const [, [order]] = await Orders.update(
      { agent_commission },
      { where: { id: order_id }, returning: true },
    );

    return order;
  }

  static async updateAccountingApprovedOrder({ order_id, accounting_approved }) {
    const [, [order]] = await Orders.update(
      { accounting_approved },
      { where: { id: order_id }, returning: true },
    );

    return order;
  }

  static async getDeleteOrder({ order_id }) {
    const orderId = getOrderId(order_id);

    await Orders.sequelize.transaction(async (transaction) => {
      const order = await Orders.findByPk(orderId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!order) return;

      if (Number(order.status) >= 9) {
        throw new Conflict('Cannot delete an order that has already been shipped');
      }

      const dispatchRows = await OrderDispatches.findAll({
        where: { orderId },
        attributes: ['id'],
        transaction,
      });
      const dispatchIds = dispatchRows.map((d) => d.id);

      const productWarehouseGroups = [
        {
          OrderProductModel: OrdersProducts,
          ReservedModel: ReservedProducts,
          WarehouseModel: Warehouses,
        },
        {
          OrderProductModel: OrderDryMixedProducts,
          ReservedModel: ReservedDryMixes,
          WarehouseModel: DryMixesWarehouse,
        },
        {
          OrderProductModel: OrderAnchorProducts,
          ReservedModel: ReservedAnchors,
          WarehouseModel: AnchorsWarehouse,
        },
        {
          OrderProductModel: OrderToolProducts,
          ReservedModel: ReservedTools,
          WarehouseModel: ToolsWarehouse,
        },
        {
          OrderProductModel: OrderRelMatProducts,
          ReservedModel: ReservedRelatedMaterials,
          WarehouseModel: RelatedMaterialsWarehouse,
        },
      ];

      const dispatchedQtyByArticle = new Map();

      for (const {
        OrderProductModel,
        ReservedModel,
        WarehouseModel,
      } of productWarehouseGroups) {
        const orderProducts = await OrderProductModel.findAll({
          where: { order_id: orderId },
          attributes: ['id'],
          transaction,
        });
        const orderProductIds = orderProducts.map((p) => p.id);

        const orConditions = [];
        if (orderProductIds.length > 0) {
          orConditions.push({ orders_products_id: { [Op.in]: orderProductIds } });
        }
        if (dispatchIds.length > 0) {
          orConditions.push({ order_dispatch_id: { [Op.in]: dispatchIds } });
        }
        if (orConditions.length === 0) continue;

        const reservedRows = await ReservedModel.findAll({
          where: { [Op.or]: orConditions },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (reservedRows.length === 0) continue;

        const warehouseAdjustments = new Map();
        for (const row of reservedRows) {
          const qty = Number(row.quantity || 0);
          if (qty <= 0 || !row.warehouse_id) continue;

          const current = warehouseAdjustments.get(row.warehouse_id) || {
            freeDelta: 0,
            totalDelta: 0,
            dispatchedQty: 0,
          };
          current.freeDelta += qty;
          if (row.order_dispatch_id != null) {
            current.totalDelta += qty;
            current.dispatchedQty += qty;
          }
          warehouseAdjustments.set(row.warehouse_id, current);
        }

        if (warehouseAdjustments.size > 0) {
          const warehouseRows = await WarehouseModel.findAll({
            where: { id: { [Op.in]: [...warehouseAdjustments.keys()] } },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          for (const wh of warehouseRows) {
            const adj = warehouseAdjustments.get(wh.id);
            if (!adj) continue;

            const nextFree = Number(wh.free_quantity_remaining || 0) + adj.freeDelta;
            const ordered = Number(wh.ordered_quantity || 0);
            const nextTotal = Math.max(
              Number(wh.total_quantity || 0) + adj.totalDelta,
              nextFree + ordered,
            );

            await wh.update(
              {
                free_quantity_remaining: nextFree,
                total_quantity: nextTotal,
              },
              { transaction },
            );

            if (adj.dispatchedQty > 0 && wh.product_article) {
              dispatchedQtyByArticle.set(
                wh.product_article,
                (dispatchedQtyByArticle.get(wh.product_article) || 0) + adj.dispatchedQty,
              );
            }
          }
        }

        await ReservedModel.destroy({
          where: { id: { [Op.in]: reservedRows.map((r) => r.id) } },
          transaction,
        });
      }

      const releaseOrderedQty = async (WarehouseModel, productArticle, qty) => {
        let remaining = Number(qty || 0);
        if (remaining <= 0 || !productArticle) return;

        const whRows = await WarehouseModel.findAll({
          where: {
            product_article: productArticle,
            ordered_quantity: { [Op.gt]: 0 },
          },
          order: [['id', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        for (const wh of whRows) {
          if (remaining <= 0) break;
          const ordered = Number(wh.ordered_quantity || 0);
          const release = Math.min(ordered, remaining);
          if (release <= 0) continue;

          await wh.update(
            {
              ordered_quantity: ordered - release,
              free_quantity_remaining:
                Number(wh.free_quantity_remaining || 0) + release,
            },
            { transaction },
          );
          remaining -= release;
        }
      };

      if (order.article) {
        const orderedProductions = await ListOfOrderedProductions.findAll({
          where: { order_article: order.article },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        for (const prod of orderedProductions) {
          const inWh = Number(prod.quantity_in_warehouse || 0);
          const alreadyDispatched = dispatchedQtyByArticle.get(prod.product_article) || 0;
          const used = Math.min(inWh, alreadyDispatched);
          dispatchedQtyByArticle.set(prod.product_article, alreadyDispatched - used);
          const toRelease = inWh - used;
          await releaseOrderedQty(Warehouses, prod.product_article, toRelease);
        }

        const orderedProdIds = orderedProductions.map((p) => p.id);
        if (orderedProdIds.length > 0) {
          await BatchOutside.update(
            { id_list_of_ordered_production: null },
            {
              where: { id_list_of_ordered_production: { [Op.in]: orderedProdIds } },
              transaction,
            },
          );
        }

        const backorderRows = await RelatedMaterialsBackorderList.findAll({
          where: { order_article: order.article },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        for (const row of backorderRows) {
          const inWh = Number(row.quantity_in_warehouse || 0);
          const alreadyDispatched = dispatchedQtyByArticle.get(row.product_article) || 0;
          const used = Math.min(inWh, alreadyDispatched);
          dispatchedQtyByArticle.set(row.product_article, alreadyDispatched - used);
          let toRelease = inWh - used;

          for (const Model of [DryMixesWarehouse, AnchorsWarehouse, ToolsWarehouse]) {
            if (toRelease <= 0) break;
            const before = await Model.sum('ordered_quantity', {
              where: { product_article: row.product_article },
              transaction,
            });
            const available = Number(before || 0);
            if (available > 0) {
              const releaseHere = Math.min(available, toRelease);
              await releaseOrderedQty(Model, row.product_article, releaseHere);
              toRelease -= releaseHere;
            }
          }
        }

        await ListOfOrderedProductions.destroy({
          where: { order_article: order.article },
          transaction,
        });
        await ListOfOrderedProductionOEMs.destroy({
          where: { order_article: order.article },
          transaction,
        });
        await RelatedMaterialsBackorderList.destroy({
          where: { order_article: order.article },
          transaction,
        });
      }

      await OrderDispatches.destroy({ where: { orderId }, transaction });
      await FilesOrder.destroy({ where: { order_id: orderId }, transaction });
      await Aldabarans.destroy({ where: { order_id: orderId }, transaction });

      for (const { OrderProductModel } of productWarehouseGroups) {
        await OrderProductModel.destroy({ where: { order_id: orderId }, transaction });
      }

      await Orders.destroy({ where: { id: orderId }, transaction });
    });
  }

  static async addChildOrder({
    article_date,
    owner,
    del_adr_id,
    contact_id,
    secondary_contact,
    person_in_charge,
    shipping_date,
    main_order,
    products,
    dryMixes,
    anchors,
    tools,
    relMats,
    delivery_m2,
    region,
    payment_method,
    agent_commission,
    confirming_surcharge,
    otros,
    additional_contact_info,
  }) {
    try {
      const { childOrder, createdProducts } = await Orders.sequelize.transaction(async (transaction) => {
        await lockOrderArticles(transaction);
        const childOrder = await Orders.create({
          article: await nextOrderArticle(article_date, transaction),
          owner,
          del_adr_id,
          contact_id,
          secondary_contact: secondary_contact || null,
          person_in_charge: person_in_charge || 0,
          shipping_date,
          status: 4,
          main_order,
          delivery_m2,
          region,
          payment_method,
          pdf_updated_at: new Date(),
          agent_commission: Number(agent_commission) || 0,
          confirming_surcharge: Boolean(confirming_surcharge),
          otros,
          additional_contact_info,
        }, { transaction });

        const order_id = childOrder.id;
        const createdProducts = {
          products: [],
          dryMixes: [],
          anchors: [],
          tools: [],
          relMats: [],
        };

        if (products && products.length > 0) {
          createdProducts.products = await OrdersProducts.bulkCreate(
            products.map((p) => ({
              order_id,
              product_id: p.product_id,
              quantity_palet: p.quantity_palet,
              quantity_m2: p.quantity_m2 || 0,
              quantity_real: p.quantity_real || 0,
              price_m2: p.price_m2 || 0,
              fixed_price_m2_with_delivery:
                p.fixed_price_m2_with_delivery == null
                  ? null
                  : Number(p.fixed_price_m2_with_delivery),
              price_m3: p.price_m3 || 0,
              discount: p.discount || 0,
              final_price: p.final_price || 0,
            })),
            { transaction },
          );
        }

        if (dryMixes && dryMixes.length > 0) {
          createdProducts.dryMixes = await OrderDryMixedProducts.bulkCreate(
            dryMixes.map((p) => ({
              order_id,
              dry_mixed_id: p.dry_mixed_id,
              quantity_palet_dry: p.quantity_palet_dry,
              quantity_ud: p.quantity_ud || 0,
              quantity_real_ud: p.quantity_real_ud || 0,
              total: p.total || 0,
              discount: p.discount || 0,
              pvp: p.pvp || 0,
              final_price: p.final_price || 0,
            })),
            { transaction },
          );
        }

        if (anchors && anchors.length > 0) {
          createdProducts.anchors = await OrderAnchorProducts.bulkCreate(
            anchors.map((p) => ({
              order_id,
              anchor_id: p.anchor_id,
              quantity_palet_anchor: p.quantity_palet_anchor,
              quantity_ud: p.quantity_ud || 0,
              quantity_real_ud: p.quantity_real_ud || 0,
              total: p.total || 0,
              discount: p.discount || 0,
              pvp: p.pvp || 0,
              final_price: p.final_price || 0,
            })),
            { transaction },
          );
        }

        if (tools && tools.length > 0) {
          createdProducts.tools = await OrderToolProducts.bulkCreate(
            tools.map((p) => ({
              order_id,
              tool_id: p.tool_id,
              quantity_ud: p.quantity_ud,
              total: p.total || 0,
              discount: p.discount || 0,
              pvp: p.pvp || 0,
              final_price: p.final_price || 0,
            })),
            { transaction },
          );
        }

        if (relMats && relMats.length > 0) {
          createdProducts.relMats = await OrderRelMatProducts.bulkCreate(
            relMats.map((p) => ({
              order_id,
              rel_mat_id: p.rel_mat_id,
              quantity_ud: p.quantity_ud,
              total: p.total || 0,
              discount: p.discount || 0,
              pvp: p.pvp || 0,
              final_price: p.final_price || 0,
            })),
            { transaction },
          );
        }

        await childOrder.update({ pdf_updated_at: new Date() }, { transaction });
        return { childOrder, createdProducts };
      });

      // Вместо отправки всего массива, отправляем каждый элемент по отдельности
      if (createdProducts.dryMixes && createdProducts.dryMixes.length > 0) {
        createdProducts.dryMixes.forEach((dryMix) => {
          // Преобразуем Sequelize объект в обычный объект
          const plainDryMix = dryMix.toJSON ? dryMix.toJSON() : dryMix;
          myEmitter.emit(UPDATE_DRY_MIXED_PRODUCT_OF_ORDER_SOCKET, plainDryMix);
        });
      }

      if (createdProducts.anchors && createdProducts.anchors.length > 0) {
        createdProducts.anchors.forEach((anchor) => {
          const plainAnchor = anchor.toJSON ? anchor.toJSON() : anchor;
          myEmitter.emit(UPDATE_ANCHOR_PRODUCT_OF_ORDER_SOCKET, plainAnchor);
        });
      }

      if (createdProducts.tools && createdProducts.tools.length > 0) {
        createdProducts.tools.forEach((tool) => {
          const plainTool = tool.toJSON ? tool.toJSON() : tool;
          myEmitter.emit(UPDATE_TOOL_PRODUCT_OF_ORDER_SOCKET, plainTool);
        });
      }

      if (createdProducts.relMats && createdProducts.relMats.length > 0) {
        createdProducts.relMats.forEach((relMat) => {
          const plainRelMat = relMat.toJSON ? relMat.toJSON() : relMat;
          myEmitter.emit(UPDATE_REL_MAT_PRODUCT_OF_ORDER_SOCKET, plainRelMat);
        });
      }

      // Возвращаем полный объект
      return {
        ...childOrder.toJSON(),
        products: createdProducts.products,
        dryMixes: createdProducts.dryMixes,
        anchors: createdProducts.anchors,
        tools: createdProducts.tools,
        relMats: createdProducts.relMats,
      };
    } catch (error) {
      console.log('Error in addChildOrder:', error);
      throw error;
    }
  }
}

module.exports = OrdersRepository;
