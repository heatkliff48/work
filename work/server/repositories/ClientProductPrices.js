'use strict';

const { Op } = require('sequelize');
const {
  ClientProductPrices,
  Products,
  Clients,
  DeliveryAddresses,
} = require('../db/models');
const { BadRequest, Conflict, NotFound } = require('../utils/Errors.js');
const { resolveOrderLinePrices } = require('../services/clientProductPriceLookup.js');

const priceNumber = (value) => {
  const num = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) {
    throw new BadRequest('Price is required');
  }
  return num;
};

const getProductVersionIds = async (product, transaction) => {
  if (!product) return [];
  const versions = await Products.findAll({
    where: { article: product.article },
    attributes: ['id'],
    transaction,
  });
  return versions.map((item) => item.id);
};

const lockProductPriceRules = async (product, clientId, transaction) => {
  if (ClientProductPrices.sequelize.getDialect() !== 'postgres') return;
  const key = `client-product-prices:${product.article}:${clientId}`;
  await ClientProductPrices.sequelize.query(
    'SELECT pg_advisory_xact_lock(hashtext(:key))',
    { replacements: { key }, transaction },
  );
};

class ClientProductPricesRepository {
  static async getAll() {
    return ClientProductPrices.findAll({ order: [['id', 'DESC']] });
  }

  static async findApplicable({ productId, clientId, projectId }) {
    const product = await Products.findByPk(productId, {
      attributes: ['id', 'article'],
    });
    const productIds = await getProductVersionIds(product);
    const rows = await ClientProductPrices.findAll({
      where: {
        product_id: { [Op.in]: productIds },
        client_id: clientId,
      },
    });
    return resolveOrderLinePrices(rows, {
      productId,
      clientId,
      projectId,
      productIds,
    });
  }

  static async create({ product_id, client_id, delivery_address_id, price }) {
    const productId = Number(product_id);
    const clientId = Number(client_id);
    if (!Number.isInteger(productId) || productId <= 0) {
      throw new BadRequest('Product is required');
    }
    if (!Number.isInteger(clientId) || clientId <= 0) {
      throw new BadRequest('Client is required');
    }
    const product = await Products.findByPk(productId);
    if (!product) throw new BadRequest('Product is required');
    const client = await Clients.findByPk(clientId);
    if (!client) throw new BadRequest('Client is required');

    let projectId = null;
    if (
      delivery_address_id != null &&
      delivery_address_id !== '' &&
      Number(delivery_address_id) !== 0
    ) {
      projectId = Number(delivery_address_id);
      if (!Number.isInteger(projectId) || projectId <= 0) {
        throw new BadRequest('Project is invalid');
      }
      const project = await DeliveryAddresses.findByPk(projectId);
      if (!project || Number(project.client_id) !== clientId) {
        throw new BadRequest('Project is invalid');
      }
    }

    const priceValue = priceNumber(price);
    return ClientProductPrices.sequelize.transaction(async (transaction) => {
      await lockProductPriceRules(product, clientId, transaction);
      const productIds = await getProductVersionIds(product, transaction);
      const existing = await ClientProductPrices.findOne({
        where: {
          product_id: { [Op.in]: productIds },
          client_id: clientId,
          delivery_address_id: projectId,
        },
        transaction,
      });
      if (existing) {
        throw new Conflict('A price for this product, client and project already exists');
      }

      if (projectId != null) {
        const basePrice = await ClientProductPrices.findOne({
          where: {
            product_id: { [Op.in]: productIds },
            client_id: clientId,
            delivery_address_id: null,
          },
          transaction,
        });
        if (!basePrice) {
          throw new BadRequest(
            'Add a price for this client and product without a project first',
          );
        }
      }

      return ClientProductPrices.create(
        {
          product_id: productId,
          client_id: clientId,
          delivery_address_id: projectId,
          price: priceValue,
        },
        { transaction },
      );
    });
  }

  static async update(id, { price }) {
    const rowId = Number(id);
    if (!Number.isInteger(rowId) || rowId <= 0) throw new NotFound('Price not found');
    const row = await ClientProductPrices.findByPk(rowId);
    if (!row) throw new NotFound('Price not found');
    await row.update({ price: priceNumber(price) });
    return row;
  }

  static async remove(id) {
    const rowId = Number(id);
    if (!Number.isInteger(rowId) || rowId <= 0) throw new NotFound('Price not found');

    return ClientProductPrices.sequelize.transaction(async (transaction) => {
      const row = await ClientProductPrices.findByPk(rowId, { transaction });
      if (!row) throw new NotFound('Price not found');
      const product = await Products.findByPk(row.product_id, {
        attributes: ['id', 'article'],
        transaction,
      });
      await lockProductPriceRules(product, row.client_id, transaction);

      if (row.delivery_address_id == null) {
        const productIds = await getProductVersionIds(product, transaction);
        const projectPrice = await ClientProductPrices.findOne({
          where: {
            product_id: { [Op.in]: productIds },
            client_id: row.client_id,
            delivery_address_id: { [Op.ne]: null },
          },
          transaction,
        });
        if (projectPrice) {
          throw new BadRequest(
            'Remove the project prices for this client and product first',
          );
        }
      }

      await row.destroy({ transaction });
      return rowId;
    });
  }
}

module.exports = ClientProductPricesRepository;
