// Та же логика на сервере: server/services/clientProductPriceLookup.js
const projectIdOf = (projectId) => {
  if (projectId == null || projectId === '' || Number(projectId) === 0) return null;
  const id = Number(projectId);
  return Number.isFinite(id) ? id : null;
};

const latest = (rows) =>
  rows.reduce((best, row) => (Number(row.id) > Number(best.id) ? row : best));

export function getProductVersionIds(products, productId) {
  const id = Number(productId);
  if (!id) return [];
  const product = (products || []).find((item) => Number(item.id) === id);
  if (!product?.article) return [id];
  const versions = (products || [])
    .filter((item) => item.article === product.article)
    .map((item) => Number(item.id))
    .filter(Boolean);
  return versions.length ? versions : [id];
}

const matchingRows = (rows, { productId, clientId, productIds, productType = 'block' }) => {
  const ids = new Set(
    (productIds?.length ? productIds : [productId])
      .map(Number)
      .filter(Boolean),
  );
  const client = Number(clientId);
  return (rows || []).filter(
    (row) =>
      (row.product_type || 'block') === productType &&
      ids.has(Number(row.product_id)) &&
      Number(row.client_id) === client,
  );
};

export function orderLineHasClientPrice(rows, options) {
  if (!Number(options.productId) || !Number(options.clientId)) return false;
  return matchingRows(rows, options).length > 0;
}

export function resolveBaseClientPrice(rows, options) {
  const withoutProject = matchingRows(rows, options).filter(
    (row) => row.delivery_address_id == null,
  );
  if (!withoutProject.length) return null;
  return Number(latest(withoutProject).price);
}

export function resolveOrderLinePrices(rows, options) {
  const matches = matchingRows(rows, options);
  const withoutProject = matches.filter((row) => row.delivery_address_id == null);
  const priceM2 = withoutProject.length ? Number(latest(withoutProject).price) : null;
  const project = projectIdOf(options.projectId);
  let projectPrice = null;
  if (project != null && priceM2 != null) {
    const withProject = matches.filter(
      (row) => Number(row.delivery_address_id) === project,
    );
    if (withProject.length) projectPrice = Number(latest(withProject).price);
  }
  return { priceM2, projectPrice };
}
