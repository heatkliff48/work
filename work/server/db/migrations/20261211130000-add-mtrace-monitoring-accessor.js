'use strict';

const { QueryTypes } = require('sequelize');
const {
  PAGE_ACCESSORS,
  addPageAccessors,
  removePageAccessors,
} = require('../pageAccessors.js');

const ACCESSORS = PAGE_ACCESSORS.filter(
  (a) => a.page_name === 'mtrace_monitoring',
);

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const [{ count }] = await queryInterface.sequelize.query(
        'SELECT COUNT(*)::int AS count FROM "Pages"',
        { type: QueryTypes.SELECT, transaction },
      );
      if (!count) return;

      await addPageAccessors(queryInterface, transaction, ACCESSORS);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction((transaction) =>
      removePageAccessors(queryInterface, transaction, ACCESSORS),
    );
  },
};
