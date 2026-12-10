import React, { useCallback, useEffect, useMemo } from 'react';
import { Modal, ModalHeader, ModalBody, ModalFooter } from 'reactstrap';
import { useOrderContext } from '../../../contexts/OrderContext';
import InputField from '#components/InputField/InputField.jsx';
import Table from '#components/Table/Table.jsx';
import { useDispatch, useSelector } from 'react-redux';
import {
  getProductVersionIds,
  resolveBaseClientPrice,
} from '#utils/clientProductPrice.js';
import { useTranslation } from 'react-i18next';
import { translateColumns } from '../../ordersI18n.js';
import '#components/Styles/modals.css';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';
import { getUpdateAnchorProductOfOrders } from '#components/redux/actions/ordersAction.js';

const AddAnchorProductModal = React.memo(({ isOpen, toggle }) => {
  const {
    COLUMNS_ORDER_ANCHOR,
    productOfOrder,
    setProductOfOrder,
    setSelectedProduct,
    selectedProduct,
    newOrder,
    list_of_orders,
  } = useOrderContext();

  const { COLUMNS_ANCHOR_PRODUCT, latestAnchors, anchor } =
    useProductsTypeJournalContext();

  const { t } = useTranslation('orders');
  const orderColumns = useMemo(
    () => translateColumns(t, COLUMNS_ORDER_ANCHOR),
    [COLUMNS_ORDER_ANCHOR, t],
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
      productIds: getProductVersionIds(anchor, selectedProduct.id),
      clientId: haveOrderClient.owner,
      productType: 'anchor',
    });
    return clientPrice ?? Number(selectedProduct.price_per_unit || 0);
  }, [selectedProduct, haveOrderClient, clientProductPrices, anchor]);

  const handlerAddProductOrder = useCallback((row) => {
    const product = latestAnchors.find((el) => el.id === row.original.id);

    setSelectedProduct(product);
    setProductOfOrder((prev) => ({
      ...prev,
      anchor_article: row.original.article,
      anchor_id: product?.id,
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

  const pieces_per_pallet = selectedProduct?.pieces_per_unit ?? 0;

  const quantity_palet_value = useMemo(() => {
    if (!selectedProduct) return;
    if (!productOfOrder?.quantity_ud) productOfOrder.quantity_ud = 0;

    const result = Math.ceil(
      productOfOrder?.quantity_ud / (pieces_per_pallet || 1),
    );

    setProductOfOrder((prev) => ({
      ...prev,
      quantity_palet_anchor: result,
    }));
    return result;
  }, [productOfOrder.quantity_ud]);

  const quantity_real_value = useMemo(() => {
    const result = Math.ceil(quantity_palet_value * (pieces_per_pallet || 1));

    setProductOfOrder((prev) => ({
      ...prev,
      quantity_real_ud: result,
    }));
    return result;
  }, [quantity_palet_value, selectedProduct?.m2]);

  const total_value = useMemo(() => {
    const result = quantity_palet_value * pieces_per_pallet;

    setProductOfOrder((prev) => ({
      ...prev,
      total: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [productOfOrder?.quantity_palet_anchor]);

  const final_price_value = useMemo(() => {
    const discount = Number(productOfOrder?.discount) || 0;

    const result =
      (unitPrice * quantity_real_value * Math.abs(100 - discount)) / 100;

    setProductOfOrder((prev) => ({
      ...prev,
      final_price: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [unitPrice, quantity_real_value, productOfOrder?.discount]);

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
        !productOfOrder?.quantity_real_ud ||
        productOfOrder?.quantity_real_ud == 0
      ) {
        alert(t('alerts.zeroQuantity'));
        return;
      }
      const newAnchorProductsOfOrder = {
        order_id: haveOrderClient.id,
        productOfOrder: {
          ...productOfOrder,
          discount: Number(productOfOrder?.discount) || 0,
        },
      };
      dispatch(getUpdateAnchorProductOfOrders(newAnchorProductsOfOrder));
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
            <p>{t('productModal.selectFastener')}</p>
          )}
        </ModalHeader>
        <ModalBody>
          {haveProduct ? (
            <>
              {orderColumns.map((el) => {
                if (el.accessor === 'anchor_id') return null;
                if (el.accessor === 'anchor_article')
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
                if (el.accessor === 'quantity_palet_ud')
                  return (
                    <>
                      <ModalBody>{el.Header}:</ModalBody>
                      <input
                        type="text"
                        id={el.accessor}
                        name={el.accessor}
                        value={quantity_palet_value}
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
                COLUMN_DATA={COLUMNS_ANCHOR_PRODUCT}
                dataOfTable={latestAnchors.filter(
                  (product) => product.active_status === true,
                )}
                // userAccess={userAccess}
                onClickButton={() => {}}
                buttonText={''}
                tableName={t('productModal.fastenersTable')}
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
export default AddAnchorProductModal;
