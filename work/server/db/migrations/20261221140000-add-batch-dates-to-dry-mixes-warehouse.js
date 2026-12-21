'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('DryMixesWarehouses', 'production_date', {
      type: Sequelize.STRING,
      allowNull: true,
    });
    await queryInterface.addColumn('DryMixesWarehouses', 'batch_id', {
      type: Sequelize.STRING,
      allowNull: true,
    });
    await queryInterface.addColumn('DryMixesWarehouses', 'expiry_date', {
      type: Sequelize.STRING,
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('DryMixesWarehouses', 'expiry_date');
    await queryInterface.removeColumn('DryMixesWarehouses', 'batch_id');
    await queryInterface.removeColumn('DryMixesWarehouses', 'production_date');
  },
};
