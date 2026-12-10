import React, { useCallback, useEffect, useMemo } from 'react';
import { Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import { useOrderContext } from '../../../contexts/OrderContext';
import InputField from '#components/InputField/InputField.jsx';
import Table from '#components/Table/Table.jsx';
import { getUpdateDryMixedProductOfOrders } from '#components/redux/actions/ordersAction.js';
import { useDispatch, useSelector } from 'react-redux';
import {
  getProductVersionIds,
  resolveBaseClientPrice,
} from '#utils/clientProductPrice.js';
import { useTranslation } from 'react-i18next';
import { translateColumns } from '../../ordersI18n.js';
import '#components/Styles/modals.css';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';

const AddDryMixesProductModal = React.memo(({ isOpen, toggle }) => {
  const {
    COLUMNS_ORDER_DRY_MIXES,
    productOfOrder,
    setProductOfOrder,
    setSelectedProduct,
    selectedProduct,
    newOrder,
    list_of_orders,
  } = useOrderContext();

  const { COLUMNS_DRY_MIXED_PRODUCT, latestDryMix, dryMixesJournal } =
    useProductsTypeJournalContext();

  const { t } = useTranslation('orders');
  const orderColumns = useMemo(
    () => translateColumns(t, COLUMNS_ORDER_DRY_MIXES),
    [COLUMNS_ORDER_DRY_MIXES, t],
  );

  const dispatch = useDispatch();
  const clientProductPrices = useSelector((state) => state.clientProductPrices);

  const haveProduct = useMemo(
    () => selectedProduct?.id ?? false,
    [selectedProduct?.id],
  );

  const haveOrderClient = list_of_orders.find(
    (el) => el.article === newOrder.article,
  );

  const unitPrice = useMemo(() => {
    if (!selectedProduct?.id || !haveOrderClient?.owner) {
      return Number(selectedProduct?.price_per_unit || 0);
    }
    const clientPrice = resolveBaseClientPrice(clientProductPrices, {
      productId: selectedProduct.id,
      productIds: getProductVersionIds(dryMixesJournal, selectedProduct.id),
      clientId: haveOrderClient.owner,
      productType: 'dry_mix',
    });
    return clientPrice ?? Number(selectedProduct.price_per_unit || 0);
  }, [selectedProduct, haveOrderClient, clientProductPrices, dryMixesJournal]);

  const handlerAddProductOrder = useCallback((row) => {
    const product = latestDryMix.find((el) => el.id === row.original.id);

    setSelectedProduct(product);
    setProductOfOrder((prev) => ({
      ...prev,
      dry_mixed_article: row.original.article,
      dry_mixed_id: product?.id,
    }));
  }, []);

  const handleProductListOrderChange = (e) => {
    const { name, value } = e.target;
    const units_per_pallet = selectedProduct?.units_per_pallet || 1;

    if (name === 'quantity_ud') {
      const quantity_palet_dry = value
        ? Math.ceil(Number(value) / units_per_pallet)
        : 0;

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_ud: value,
        quantity_palet_dry,
      }));
      return;
    }

    if (name === 'quantity_palet_dry') {
      const quantity_ud = value
        ? Math.ceil(Number(value) * units_per_pallet)
        : 0;

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_palet_dry: value,
        quantity_ud,
      }));
      return;
    }

    // Скидка может быть дробной: храним с точкой, InputField покажет запятую
    setProductOfOrder((prev) => ({
      ...prev,
      [name]: name === 'discount' ? value.replace(',', '.') : value,
    }));
  };

  const quantity_real_value = useMemo(() => {
    if (!selectedProduct) return 0;
    const quantity_palet_dry = Number(productOfOrder?.quantity_palet_dry || 0);
    const result = Math.ceil(
      quantity_palet_dry * (selectedProduct?.units_per_pallet || 1),
    );

    setProductOfOrder((prev) => ({
      ...prev,
      quantity_real_ud: result,
    }));
    return result;
  }, [productOfOrder.quantity_palet_dry, selectedProduct?.units_per_pallet]);

  // Вес строки, кг: в справочнике pallet_weight — вес паллеты с поддоном
  const total_value = useMemo(() => {
    const quantity_palet_dry = Number(productOfOrder?.quantity_palet_dry || 0);
    const result = quantity_palet_dry * (selectedProduct?.pallet_weight || 0);

    setProductOfOrder((prev) => ({
      ...prev,
      total: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [productOfOrder.quantity_palet_dry, selectedProduct?.pallet_weight]);

  const final_price_value = useMemo(() => {
    const rawDiscount = Number(productOfOrder?.discount);
    const discount = Number.isFinite(rawDiscount) ? rawDiscount : 0;

    const result =
      (unitPrice * quantity_real_value * Math.abs(100 - discount)) / 100;

    setProductOfOrder((prev) => ({
      ...prev,
      final_price: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [unitPrice, quantity_real_value, productOfOrder?.discount]);

  // PVP — цена за мешок, поэтому делим на мешки, а не на вес из total
  const pvp_value = useMemo(() => {
    const result =
      quantity_real_value > 0 ? final_price_value / quantity_real_value : 0;

    setProductOfOrder((prev) => ({
      ...prev,
      pvp: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [final_price_value, quantity_real_value]);

  const addProductOrder = async () => {
    if (haveOrderClient) {
      if (
        !productOfOrder?.quantity_ud ||
        productOfOrder?.quantity_ud == 0 ||
        !productOfOrder?.quantity_palet_dry ||
        productOfOrder?.quantity_palet_dry == 0
      ) {
        alert(t('alerts.zeroQuantity'));
        return;
      }
      const newDryMixedProductsOfOrder = {
        order_id: haveOrderClient.id,
        productOfOrder: {
          ...productOfOrder,
          discount: Number(productOfOrder?.discount) || 0,
        },
      };
      dispatch(getUpdateDryMixedProductOfOrders(newDryMixedProductsOfOrder));
      setProductOfOrder({});
      setSelectedProduct({});
    }
    toggle();
  };

  useEffect(() => {
    // Не приводим к числу: иначе при вводе "11," запятая сразу пропадает
    const discount = productOfOrder?.discount ?? 0;

    setProductOfOrder((prev) => ({
      ...prev,
      discount,
    }));
  }, [productOfOrder?.discount]);

  return (
    <div>
      <Modal
        isOpen={isOpen}
        toggle={() => {
          toggle();
          setProductOfOrder({});
          setSelectedProduct({});
        }}
        className="modal-products-table"
        scrollable={true}
      >
        <ModalHeader
          toggle={() => {
            toggle();
            setProductOfOrder({});
            setSelectedProduct({});
          }}
        >
          {haveProduct ? (
            <p>{t('productModal.fillRemaining')}</p>
          ) : (
            <p>{t('productModal.selectDryMix')}</p>
          )}
        </ModalHeader>
        <ModalBody>
          {haveProduct ? (
            <>
              {orderColumns.map((el) => {
                if (el.accessor === 'dry_mixed_id') return null;
                if (el.accessor === 'dry_mixed_article')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={productOfOrder[el.accessor] || ''}
                        readOnly
                      />
                    </>
                  );
                if (el.accessor === 'quantity_real_ud')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={quantity_real_value}
                        readOnly
                      />
                    </>
                  );
                if (el.accessor === 'total')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={total_value}
                        readOnly
                      />
                    </>
                  );
                if (el.accessor === 'pvp')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={pvp_value}
                        readOnly
                      />
                    </>
                  );
                if (el.accessor === 'final_price')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={final_price_value}
                        readOnly
                      />
                    </>
                  );
                return (
                  <InputField
                    key={el.id}
                    el={el}
                    inputValue={productOfOrder}
                    inputValueChange={handleProductListOrderChange}
                  />
                );
              })}
            </>
          ) : (
            <>
              <Table
                COLUMN_DATA={COLUMNS_DRY_MIXED_PRODUCT}
                dataOfTable={latestDryMix.filter(
                  (product) => product.active_status === true,
                )}
                // userAccess={userAccess}
                onClickButton={() => {}}
                buttonText={''}
                tableName={t('productModal.dryMixesTable')}
                handleRowClick={(row) => {
                  handlerAddProductOrder(row);
                }}
              />
            </>
          )}
        </ModalBody>
        {!haveProduct ? (
          <></>
        ) : (
          <ModalFooter>
            <button onClick={addProductOrder}>
              {t('productModal.addProduct')}
            </button>
          </ModalFooter>
        )}
      </Modal>
    </div>
  );
});
export default AddDryMixesProductModal;
