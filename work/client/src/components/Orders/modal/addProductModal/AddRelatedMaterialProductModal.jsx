import React, { useCallback, useEffect, useMemo } from 'react';
import { Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import { useOrderContext } from '../../../contexts/OrderContext';
import InputField from '#components/InputField/InputField.jsx';
import Table from '#components/Table/Table.jsx';
import { getUpdateRelMatProductOfOrders } from '#components/redux/actions/ordersAction.js';
import { useDispatch, useSelector } from 'react-redux';
import {
  getProductVersionIds,
  resolveBaseClientPrice,
} from '#utils/clientProductPrice.js';
import { useTranslation } from 'react-i18next';
import { translateColumns } from '../../ordersI18n.js';
import '#components/Styles/modals.css';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';

const AddRelatedMaterialProductModal = React.memo(({ isOpen, toggle }) => {
  const {
    COLUMNS_ORDER_RELATED_MATERIAL,
    productOfOrder,
    setProductOfOrder,
    setSelectedProduct,
    selectedProduct,
    newOrder,
    list_of_orders,
  } = useOrderContext();

  const {
    COLUMNS_RELATED_MATERIALS_JOURNAL,
    latestRelatedMaterials,
    relatedMaterialsJournal,
  } = useProductsTypeJournalContext();

  const { t } = useTranslation('orders');
  const orderColumns = useMemo(
    () => translateColumns(t, COLUMNS_ORDER_RELATED_MATERIAL, { total: 'totalUd' }),
    [COLUMNS_ORDER_RELATED_MATERIAL, t],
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
      productIds: getProductVersionIds(relatedMaterialsJournal, selectedProduct.id),
      clientId: haveOrderClient.owner,
      productType: 'related_material',
    });
    return clientPrice ?? Number(selectedProduct.price_per_unit || 0);
  }, [
    selectedProduct,
    haveOrderClient,
    clientProductPrices,
    relatedMaterialsJournal,
  ]);

  const handlerAddProductOrder = useCallback((row) => {
    const product = latestRelatedMaterials.find(
      (el) => el.id === row.original.id,
    );

    setSelectedProduct(product);
    setProductOfOrder((prev) => ({
      ...prev,
      rel_mat_article: row.original.article,
      rel_mat_id: product?.id,
    }));
  }, []);

  const handleProductListOrderChange = (e) => {
    const { name, value } = e.target;
    // Скидка может быть дробной: храним с точкой, InputField покажет запятую
    setProductOfOrder((prev) => ({
      ...prev,
      [name]: name === 'discount' ? value.replace(',', '.') : value,
    }));
  };

  const total_value = useMemo(() => {
    const result = productOfOrder.quantity_ud;

    setProductOfOrder((prev) => ({
      ...prev,
      total: result,
    }));
    return result;
  }, [productOfOrder.quantity_ud, selectedProduct?.piece_weight]);

  const final_price_value = useMemo(() => {
    const discount = Number(productOfOrder?.discount) || 0;

    const result =
      (unitPrice * productOfOrder?.quantity_ud * Math.abs(100 - discount)) / 100;

    setProductOfOrder((prev) => ({
      ...prev,
      final_price: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [unitPrice, productOfOrder?.discount, productOfOrder?.quantity_ud]);

  const pvp_value = useMemo(() => {
    const result = total_value > 1 ? final_price_value / total_value : 0;

    setProductOfOrder((prev) => ({
      ...prev,
      pvp: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [final_price_value, total_value]);

  const addProductOrder = async () => {
    if (haveOrderClient) {
      if (
        !productOfOrder?.quantity_ud ||
        productOfOrder?.quantity_ud == 0 ||
        !productOfOrder?.total ||
        productOfOrder?.total == 0
      ) {
        alert(t('alerts.zeroQuantity'));
        return;
      }
      const newRelMatProductsOfOrder = {
        order_id: haveOrderClient.id,
        productOfOrder: {
          ...productOfOrder,
          discount: Number(productOfOrder?.discount) || 0,
        },
      };
      dispatch(getUpdateRelMatProductOfOrders(newRelMatProductsOfOrder));
      setProductOfOrder({});
      setSelectedProduct({});
    }
    toggle();
  };

  useEffect(() => {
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
            <p>{t('productModal.selectRelatedMaterial')}</p>
          )}
        </ModalHeader>
        <ModalBody>
          {haveProduct ? (
            <>
              {orderColumns.map((el) => {
                if (el.accessor === 'rel_mat_id') return null;
                if (el.accessor === 'rel_mat_article')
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
                COLUMN_DATA={COLUMNS_RELATED_MATERIALS_JOURNAL}
                dataOfTable={latestRelatedMaterials.filter(
                  (product) => product.active_status === true,
                )}
                // userAccess={userAccess}
                onClickButton={() => {}}
                buttonText={''}
                tableName={t('productModal.relatedMaterialsTable')}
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
export default AddRelatedMaterialProductModal;
