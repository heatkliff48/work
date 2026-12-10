import { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Modal from 'react-bootstrap/Modal';
import Select from 'react-select';
import {
  FiPlus,
  FiEdit2,
  FiTrash2,
  FiSearch,
  FiInfo,
  FiAlertTriangle,
  FiX,
  FiRotateCcw,
} from 'react-icons/fi';
import Table from '#components/Table/Table.jsx';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';
import { useUsersContext } from '#components/contexts/UserContext.js';
import {
  addClientProductPrice,
  updateClientProductPrice,
  deleteClientProductPrice,
} from '#components/redux/actions/clientProductPricesAction.js';

const PRODUCT_TYPES = [
  { value: 'dry_mix', label: 'Dry mixes' },
  { value: 'anchor', label: 'Anchors' },
  { value: 'tool', label: 'Tools' },
  { value: 'related_material', label: 'Related materials' },
];

const PRODUCT_TYPE_LABELS = Object.fromEntries(
  PRODUCT_TYPES.map((type) => [type.value, type.label]),
);

const selectStyles = {
  menuPortal: (base) => ({ ...base, zIndex: 99999 }),
  control: (base, state) => ({
    ...base,
    minHeight: 40,
    borderRadius: 8,
    borderColor: state.isFocused ? '#bc1212' : '#dee1e6',
    boxShadow: state.isFocused ? '0 0 0 3px rgba(188, 18, 18, 0.1)' : 'none',
    '&:hover': {
      borderColor: state.isFocused ? '#bc1212' : '#c4c8d0',
    },
  }),
};

const formatMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const parsePrice = (value) => {
  const num = Number(String(value ?? '').replace(',', '.').trim());
  return Number.isFinite(num) ? num : null;
};

const productKey = (productType, productId) => `${productType}:${productId}`;

const parseProductKey = (value) => {
  const separator = String(value || '').indexOf(':');
  if (separator < 1) return null;
  return {
    productType: value.slice(0, separator),
    productId: Number(value.slice(separator + 1)),
  };
};

const productLabel = (product) => {
  if (!product) return '';
  return [product.article, product.name || product.description]
    .filter(Boolean)
    .join(' — ');
};

export default function ClientAuxiliaryProductPrices() {
  const dispatch = useDispatch();
  const { user, roles, checkUserAccess } = useUsersContext();
  const {
    latestDryMix,
    latestRelatedMaterials,
    latestAnchors,
    latestTools,
    dryMixesJournal,
    relatedMaterialsJournal,
    anchor,
    tool,
  } = useProductsTypeJournalContext();
  const clients = useSelector((state) => state.clients);
  const allRows = useSelector((state) => state.clientProductPrices);
  const access = checkUserAccess(user, roles, 'client_product_prices');

  const [clientFilter, setClientFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [deletingRow, setDeletingRow] = useState(null);
  const [createProductKey, setCreateProductKey] = useState('');
  const [createClientId, setCreateClientId] = useState('');
  const [createPrice, setCreatePrice] = useState('');
  const [createError, setCreateError] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editError, setEditError] = useState('');

  const products = useMemo(() => {
    const groups = [
      ['dry_mix', latestDryMix],
      ['anchor', latestAnchors],
      ['tool', latestTools],
      ['related_material', latestRelatedMaterials],
    ];
    return groups
      .flatMap(([productType, items]) =>
        (items || []).map((product) => ({
          ...product,
          product_type: productType,
          productTypeLabel: PRODUCT_TYPE_LABELS[productType],
        })),
      )
      .sort((a, b) =>
        productLabel(a).localeCompare(productLabel(b), 'en', { sensitivity: 'base' }),
      );
  }, [latestDryMix, latestAnchors, latestTools, latestRelatedMaterials]);

  const productVersions = useMemo(() => {
    const groups = [
      ['dry_mix', dryMixesJournal],
      ['anchor', anchor],
      ['tool', tool],
      ['related_material', relatedMaterialsJournal],
    ];
    return groups.flatMap(([productType, items]) =>
      (items || []).map((product) => ({ ...product, product_type: productType })),
    );
  }, [dryMixesJournal, anchor, tool, relatedMaterialsJournal]);

  const productByKey = useMemo(() => {
    const map = new Map();
    productVersions.forEach((product) => {
      map.set(productKey(product.product_type, product.id), product);
    });
    return map;
  }, [productVersions]);

  const clientById = useMemo(() => {
    const map = new Map();
    (clients || []).forEach((client) => map.set(Number(client.id), client));
    return map;
  }, [clients]);

  const clientList = useMemo(
    () =>
      [...(clients || [])].sort((a, b) =>
        String(a.c_name || '').localeCompare(String(b.c_name || '')),
      ),
    [clients],
  );

  const productOptions = useMemo(
    () =>
      products.map((product) => ({
        value: productKey(product.product_type, product.id),
        label: `${product.productTypeLabel} · ${productLabel(product)}`,
      })),
    [products],
  );

  const clientOptions = useMemo(
    () =>
      clientList.map((client) => ({
        value: client.id,
        label: client.c_name || String(client.id),
      })),
    [clientList],
  );

  const getVersionIds = (productType, productId) => {
    const selected = productByKey.get(productKey(productType, productId));
    if (!selected?.article) return [Number(productId)];
    return productVersions
      .filter(
        (product) =>
          product.product_type === productType && product.article === selected.article,
      )
      .map((product) => Number(product.id));
  };

  const isSameProduct = (row, key) => {
    const selected = parseProductKey(key);
    if (!selected || (row.product_type || 'block') !== selected.productType) {
      return false;
    }
    return getVersionIds(selected.productType, selected.productId).includes(
      Number(row.product_id),
    );
  };

  const rows = useMemo(
    () =>
      (allRows || []).filter((row) =>
        PRODUCT_TYPE_LABELS.hasOwnProperty(row.product_type),
      ),
    [allRows],
  );

  const tableRows = useMemo(
    () =>
      [...rows]
        .sort((a, b) => Number(b.id) - Number(a.id))
        .map((row) => {
          const product = productByKey.get(
            productKey(row.product_type, row.product_id),
          );
          const client = clientById.get(Number(row.client_id));
          return {
            ...row,
            productData: product,
            clientData: client,
            productTypeLabel: PRODUCT_TYPE_LABELS[row.product_type],
            productLabel: productLabel(product),
            clientName: client?.c_name || `Client #${row.client_id}`,
            catalogPrice:
              product?.price_per_unit != null ? Number(product.price_per_unit) : null,
          };
        }),
    [rows, productByKey, clientById],
  );

  const filteredRows = useMemo(
    () =>
      tableRows.filter((row) => {
        if (clientFilter && String(row.client_id) !== String(clientFilter)) return false;
        if (typeFilter && row.product_type !== typeFilter) return false;
        if (productFilter && !isSameProduct(row, productFilter)) return false;
        return true;
      }),
    [tableRows, clientFilter, typeFilter, productFilter, productVersions],
  );

  const selectedCreateProduct = parseProductKey(createProductKey);
  const selectedCreateProductData = selectedCreateProduct
    ? productByKey.get(
        productKey(selectedCreateProduct.productType, selectedCreateProduct.productId),
      )
    : null;

  const existingRuleInCreate = useMemo(() => {
    if (!selectedCreateProduct || !createClientId) return null;
    const versionIds = getVersionIds(
      selectedCreateProduct.productType,
      selectedCreateProduct.productId,
    );
    return rows.find(
      (row) =>
        row.product_type === selectedCreateProduct.productType &&
        versionIds.includes(Number(row.product_id)) &&
        Number(row.client_id) === Number(createClientId) &&
        row.delivery_address_id == null,
    );
  }, [rows, createProductKey, createClientId, productVersions]);

  const handleOpenCreate = () => {
    setCreateProductKey(productFilter || '');
    setCreateClientId(clientFilter || '');
    setCreatePrice('');
    setCreateError('');
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = (event) => {
    event.preventDefault();
    setCreateError('');
    const selected = parseProductKey(createProductKey);
    const priceNum = parsePrice(createPrice);
    if (!selected) {
      setCreateError('Please select a product');
      return;
    }
    if (!createClientId) {
      setCreateError('Please select a client');
      return;
    }
    if (priceNum == null || priceNum < 0) {
      setCreateError('Please enter a valid price (greater than or equal to 0)');
      return;
    }

    if (existingRuleInCreate) {
      dispatch(updateClientProductPrice({ id: existingRuleInCreate.id, price: priceNum }));
    } else {
      dispatch(
        addClientProductPrice({
          product_type: selected.productType,
          product_id: selected.productId,
          client_id: Number(createClientId),
          delivery_address_id: null,
          price: priceNum,
        }),
      );
    }
    setIsCreateOpen(false);
  };

  const handleEditSubmit = (event) => {
    event.preventDefault();
    if (!editingRow) return;
    const priceNum = parsePrice(editPrice);
    if (priceNum == null || priceNum < 0) {
      setEditError('Please enter a valid price (greater than or equal to 0)');
      return;
    }
    dispatch(updateClientProductPrice({ id: editingRow.id, price: priceNum }));
    setEditingRow(null);
  };

  const columns = useMemo(
    () => [
      {
        Header: 'Product type',
        accessor: 'productTypeLabel',
        Cell: ({ value }) => <span className="cpp-badge cpp-badge--base">{value}</span>,
      },
      {
        Header: 'Product',
        accessor: 'productLabel',
        Cell: ({ row }) => (
          <div className="cpp-cell-product">
            <span className="cpp-art">{row.original.productData?.article || '—'}</span>
            <span className="cpp-desc">
              {row.original.productData?.name ||
                row.original.productData?.description ||
                '—'}
            </span>
          </div>
        ),
      },
      {
        Header: 'Client',
        accessor: 'clientName',
        Cell: ({ row }) => (
          <div className="cpp-cell-client">
            <span className="cpp-client-name">{row.original.clientName}</span>
            {row.original.clientData?.cif_vat && (
              <span className="cpp-sub">CIF/VAT: {row.original.clientData.cif_vat}</span>
            )}
          </div>
        ),
      },
      {
        Header: 'Scope',
        accessor: 'delivery_address_id',
        Cell: () => <span className="cpp-badge cpp-badge--base">Base · no delivery</span>,
      },
      {
        Header: 'Catalog price',
        accessor: 'catalogPrice',
        Cell: ({ value }) => (
          <span className="cpp-catalog-price">
            {value != null ? `${formatMoney(value)} €/unit` : '—'}
          </span>
        ),
      },
      {
        Header: 'Base price',
        accessor: 'price',
        Cell: ({ row }) => {
          const { price, catalogPrice } = row.original;
          const diff =
            catalogPrice > 0 ? ((price - catalogPrice) / catalogPrice) * 100 : null;
          return (
            <div className="cpp-cell-price">
              <span className="cpp-price-val">{formatMoney(price)} €/unit</span>
              {diff != null && Math.abs(diff) >= 0.1 && (
                <span
                  className={`cpp-pill ${
                    diff < 0 ? 'cpp-pill--discount' : 'cpp-pill--markup'
                  }`}
                  title="Difference compared to standard catalog price"
                >
                  {diff < 0 ? `${diff.toFixed(1)}%` : `+${diff.toFixed(1)}%`}
                </span>
              )}
            </div>
          );
        },
      },
      {
        Header: '',
        accessor: 'id',
        disableSortBy: true,
        Cell: ({ row }) => {
          if (!access.canWrite) return null;
          return (
            <div className="cpp-actions" onClick={(event) => event.stopPropagation()}>
              <button
                type="button"
                className="cpp-btn-action cpp-btn-action--edit"
                title="Edit base price"
                onClick={() => {
                  setEditingRow(row.original);
                  setEditPrice(String(row.original.price));
                  setEditError('');
                }}
              >
                <FiEdit2 size={14} />
              </button>
              <button
                type="button"
                className="cpp-btn-action cpp-btn-action--delete"
                title="Delete base price"
                onClick={() => setDeletingRow(row.original)}
              >
                <FiTrash2 size={14} />
              </button>
            </div>
          );
        },
      },
    ],
    [access.canWrite],
  );

  return (
    <>
      <Table
        COLUMN_DATA={columns}
        dataOfTable={filteredRows}
        tableName="Other product base prices"
        userAccess={access}
        variant="card"
        hideTitle
        emptyTitle="No base prices match your search or filters"
        emptySubtitle="Select another product type, client, or clear the filters."
        renderToolbar={({ globalFilter, setGlobalFilter }) => {
          const hasActiveFilters =
            Boolean(globalFilter) ||
            Boolean(clientFilter) ||
            Boolean(typeFilter) ||
            Boolean(productFilter);
          return (
            <div className="cpp-toolbar">
              <div className="cpp-search">
                <FiSearch className="cpp-search__ic" size={17} />
                <input
                  type="text"
                  className="cpp-search__input"
                  placeholder="Search product, client, type..."
                  value={globalFilter || ''}
                  onChange={(event) => setGlobalFilter(event.target.value || undefined)}
                />
                {globalFilter && (
                  <button
                    type="button"
                    className="cpp-search-clear"
                    onClick={() => setGlobalFilter(undefined)}
                    title="Clear search"
                  >
                    ×
                  </button>
                )}
              </div>

              <select
                className="cpp-select"
                value={typeFilter}
                onChange={(event) => {
                  setTypeFilter(event.target.value);
                  setProductFilter('');
                }}
                title="Filter by product type"
              >
                <option value="">All product types</option>
                {PRODUCT_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>

              <select
                className="cpp-select"
                value={productFilter}
                onChange={(event) => setProductFilter(event.target.value)}
                title="Filter by product"
              >
                <option value="">All products ({products.length})</option>
                {products
                  .filter((product) => !typeFilter || product.product_type === typeFilter)
                  .map((product) => (
                    <option
                      key={productKey(product.product_type, product.id)}
                      value={productKey(product.product_type, product.id)}
                    >
                      {productLabel(product)}
                    </option>
                  ))}
              </select>

              <select
                className="cpp-select"
                value={clientFilter}
                onChange={(event) => setClientFilter(event.target.value)}
                title="Filter by client"
              >
                <option value="">All clients ({clientList.length})</option>
                {clientList.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.c_name || `Client #${client.id}`}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  className="cpp-reset-btn"
                  onClick={() => {
                    setGlobalFilter(undefined);
                    setClientFilter('');
                    setTypeFilter('');
                    setProductFilter('');
                  }}
                  title="Reset all filters"
                >
                  <FiRotateCcw size={13} />
                  Reset
                </button>
              )}

              <div className="cl-toolbar__spacer" />
              {access.canWrite && (
                <button
                  type="button"
                  className="cl-btn cl-btn--primary cl-btn--new"
                  onClick={handleOpenCreate}
                >
                  <FiPlus size={16} />
                  New base price
                </button>
              )}
            </div>
          );
        }}
      />

      <Modal
        show={isCreateOpen}
        onHide={() => setIsCreateOpen(false)}
        centered
        size="lg"
        className="cpp-modal"
      >
        <div className="cpp-modal-header">
          <div>
            <h3 className="cpp-modal-title">Create base price</h3>
            <div className="cpp-modal-subtitle">
              Fixed client price per unit, without delivery
            </div>
          </div>
          <button
            type="button"
            className="cpp-btn-action"
            onClick={() => setIsCreateOpen(false)}
            title="Close"
          >
            <FiX size={18} />
          </button>
        </div>
        <form onSubmit={handleCreateSubmit}>
          <div className="cpp-modal-body">
            <div className="cpp-form-group">
              <label className="cpp-form-label" htmlFor="create-other-client-select">
                <span>Client <strong className="cpp-required">*</strong></span>
              </label>
              <Select
                inputId="create-other-client-select"
                options={clientOptions}
                value={
                  clientOptions.find(
                    (option) => String(option.value) === String(createClientId),
                  ) || null
                }
                onChange={(option) => setCreateClientId(option?.value || '')}
                placeholder="Search and select client..."
                isSearchable
                isClearable
                menuPortalTarget={document.body}
                styles={selectStyles}
              />
            </div>

            <div className="cpp-form-group">
              <label className="cpp-form-label" htmlFor="create-other-product-select">
                <span>Product <strong className="cpp-required">*</strong></span>
                {selectedCreateProductData?.price_per_unit != null && (
                  <span className="cpp-form-hint">
                    Catalog: {formatMoney(selectedCreateProductData.price_per_unit)} €/unit
                  </span>
                )}
              </label>
              <Select
                inputId="create-other-product-select"
                options={productOptions}
                value={
                  productOptions.find((option) => option.value === createProductKey) ||
                  null
                }
                onChange={(option) => setCreateProductKey(option?.value || '')}
                placeholder="Search by product type, ID or name..."
                isSearchable
                isClearable
                menuPortalTarget={document.body}
                styles={selectStyles}
              />
            </div>

            <div className="cpp-form-group">
              <label className="cpp-form-label" htmlFor="create-other-price-input">
                <span>Base price <strong className="cpp-required">*</strong></span>
                <span className="cpp-form-hint">Price in EURO per unit, no delivery</span>
              </label>
              <div className="cpp-input-addon-wrap">
                <input
                  id="create-other-price-input"
                  className="cpp-modal-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={createPrice}
                  onChange={(event) => setCreatePrice(event.target.value)}
                  required
                />
                <span className="cpp-addon">€ / unit</span>
              </div>

              {existingRuleInCreate && (
                <div className="cpp-alert cpp-alert--info">
                  <FiInfo size={16} />
                  <div>
                    This base price already exists (current:{' '}
                    <strong>{formatMoney(existingRuleInCreate.price)} €/unit</strong>).
                    Saving will update it.
                  </div>
                </div>
              )}
              {createError && (
                <div className="cpp-alert cpp-alert--danger">
                  <FiAlertTriangle size={16} />
                  <div>{createError}</div>
                </div>
              )}
            </div>
          </div>
          <div className="cpp-modal-footer">
            <button
              type="button"
              className="cl-btn cl-btn--ghost"
              onClick={() => setIsCreateOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="cl-btn cl-btn--primary">
              {existingRuleInCreate ? 'Update price' : 'Create price'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        show={Boolean(editingRow)}
        onHide={() => setEditingRow(null)}
        centered
        className="cpp-modal"
      >
        <div className="cpp-modal-header">
          <div>
            <h3 className="cpp-modal-title">Edit base price</h3>
            <div className="cpp-modal-subtitle">Price per unit, without delivery</div>
          </div>
          <button
            type="button"
            className="cpp-btn-action"
            onClick={() => setEditingRow(null)}
            title="Close"
          >
            <FiX size={18} />
          </button>
        </div>
        {editingRow && (
          <form onSubmit={handleEditSubmit}>
            <div className="cpp-modal-body">
              <div className="cpp-summary-card">
                <div className="cpp-summary-item">
                  <span className="cpp-summary-label">Product type:</span>
                  <span className="cpp-summary-val">{editingRow.productTypeLabel}</span>
                </div>
                <div className="cpp-summary-item">
                  <span className="cpp-summary-label">Product:</span>
                  <span className="cpp-summary-val">{editingRow.productLabel}</span>
                </div>
                <div className="cpp-summary-item">
                  <span className="cpp-summary-label">Client:</span>
                  <span className="cpp-summary-val">{editingRow.clientName}</span>
                </div>
                <div className="cpp-summary-item">
                  <span className="cpp-summary-label">Current price:</span>
                  <span className="cpp-summary-val">
                    {formatMoney(editingRow.price)} €/unit
                  </span>
                </div>
              </div>
              <div className="cpp-form-group">
                <label className="cpp-form-label" htmlFor="edit-other-price-input">
                  <span>New base price <strong className="cpp-required">*</strong></span>
                  <span className="cpp-form-hint">Price in EURO per unit</span>
                </label>
                <div className="cpp-input-addon-wrap">
                  <input
                    id="edit-other-price-input"
                    className="cpp-modal-input"
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    placeholder="0.00"
                    value={editPrice}
                    onChange={(event) => setEditPrice(event.target.value)}
                    required
                  />
                  <span className="cpp-addon">€ / unit</span>
                </div>
                {editError && (
                  <div className="cpp-alert cpp-alert--danger">
                    <FiAlertTriangle size={16} />
                    <div>{editError}</div>
                  </div>
                )}
              </div>
            </div>
            <div className="cpp-modal-footer">
              <button
                type="button"
                className="cl-btn cl-btn--ghost"
                onClick={() => setEditingRow(null)}
              >
                Cancel
              </button>
              <button type="submit" className="cl-btn cl-btn--primary">
                Save changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        show={Boolean(deletingRow)}
        onHide={() => setDeletingRow(null)}
        centered
        className="cpp-modal"
      >
        <div className="cpp-modal-header">
          <div>
            <h3 className="cpp-modal-title">Delete base price</h3>
            <div className="cpp-modal-subtitle">
              Are you sure you want to remove this price rule?
            </div>
          </div>
          <button
            type="button"
            className="cpp-btn-action"
            onClick={() => setDeletingRow(null)}
            title="Close"
          >
            <FiX size={18} />
          </button>
        </div>
        {deletingRow && (
          <div className="cpp-modal-body">
            <div className="cpp-summary-card">
              <div className="cpp-summary-item">
                <span className="cpp-summary-label">Product:</span>
                <span className="cpp-summary-val">{deletingRow.productLabel}</span>
              </div>
              <div className="cpp-summary-item">
                <span className="cpp-summary-label">Client:</span>
                <span className="cpp-summary-val">{deletingRow.clientName}</span>
              </div>
              <div className="cpp-summary-item">
                <span className="cpp-summary-label">Price:</span>
                <span className="cpp-summary-val">
                  {formatMoney(deletingRow.price)} €/unit
                </span>
              </div>
            </div>
            <div className="cpp-alert cpp-alert--danger">
              <FiAlertTriangle size={18} />
              <div>Future orders will use the standard catalog price for this product.</div>
            </div>
          </div>
        )}
        <div className="cpp-modal-footer">
          <button
            type="button"
            className="cl-btn cl-btn--ghost"
            onClick={() => setDeletingRow(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="cl-btn cl-btn--primary cpp-danger-button"
            onClick={() => {
              if (!deletingRow) return;
              dispatch(deleteClientProductPrice(deletingRow.id));
              setDeletingRow(null);
            }}
          >
            Delete price
          </button>
        </div>
      </Modal>
    </>
  );
}
