'use strict';

const BLOCK_PRODUCT_TYPE = 'block';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.removeConstraint(
      'ClientProductPrices',
      'ClientProductPrices_product_id_fkey',
    );
    await queryInterface.addColumn('ClientProductPrices', 'product_type', {
      allowNull: false,
      type: Sequelize.STRING(32),
      defaultValue: BLOCK_PRODUCT_TYPE,
    });
    await queryInterface.addIndex('ClientProductPrices', [
      'product_type',
      'product_id',
      'client_id',
      'delivery_address_id',
    ]);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      "DELETE FROM \"ClientProductPrices\" WHERE product_type <> 'block'",
    );
    await queryInterface.removeColumn('ClientProductPrices', 'product_type');
    await queryInterface.addConstraint('ClientProductPrices', {
      fields: ['product_id'],
      type: 'foreign key',
      references: {
        table: 'Products',
        field: 'id',
      },
    });
  },
};
