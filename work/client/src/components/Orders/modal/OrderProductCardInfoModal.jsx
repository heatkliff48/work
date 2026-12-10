import React, { useEffect, useMemo } from 'react';
import { ModalBody } from 'reactstrap';
import { FormGroup, Input, Label } from 'reactstrap';
import { useOrderContext } from '../../contexts/OrderContext';
import InputField from '#components/InputField/InputField.jsx';
import '../ordersView.css';
import {
  getUpdateProductInfoOfOrders,
  getUpdateAnchorProductsInfoOfOrder,
  getUpdateDryMixedProductsInfoOfOrder,
  getUpdateRelMatProductsInfoOfOrder,
  getUpdateToolProductsInfoOfOrder,
} from '#components/redux/actions/ordersAction.js';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { useProjectContext } from '#components/contexts/Context.js';
import { useProductsContext } from '#components/contexts/ProductContext.js';
import { useState } from 'react';
import {
  isLinearBlock,
  linearMetresForPieces,
  m2PerPallet,
  orderProductType,
  palletsForQuantity,
  piecesForLinearMetres,
  piecesPerQuantityUnit,
} from './packagingUtils.js';
import { fieldLabel, translateColumns } from '../ordersI18n.js';
import {
  getProductVersionIds,
  resolveBaseClientPrice,
} from '#utils/clientProductPrice.js';

const limitDecimalInput = (value, maxDecimals = 2) => {
  if (value === '' || value === null || value === undefined) return '';
  let str = String(value).replace(',', '.');
  str = str.replace(/[^\d.]/g, '');
  const parts = str.split('.');
  if (parts.length > 2) {
    str = parts[0] + '.' + parts.slice(1).join('');
  }
  if (parts.length === 2 && parts[1].length > maxDecimals) {
    str = parts[0] + '.' + parts[1].slice(0, maxDecimals);
  }
  return str;
};

const parseLocalNumber = (str) => {
  if (str === '' || str == null) return NaN;
  const normalized = String(str).replace(',', '.');
  const num = parseFloat(normalized);
  return isNaN(num) ? NaN : num;
};

const formatFixed = (num, decimals = 2, separator = ',') => {
  if (isNaN(num)) return '';
  const fixed = Number(num)?.toFixed(decimals);
  return separator === ',' ? fixed.replace('.', ',') : fixed;
};

const PRICE_PIECE_COLUMN = {
  Header: 'Price, EURO per piece',
  accessor: 'price_piece',
};

// Поле поштучного ввода для U-/O-block, в БД не хранится
const QUANTITY_PIECES_FIELD = { Header: 'Quantity, pcs', accessor: 'quantity_pcs' };

const OrderProductCardInfoModal = React.memo(({ isOpen, toggle }) => {
  const {
    COLUMNS_ORDER_PRODUCT,
    COLUMNS_ORDER_DRY_MIXES,
    COLUMNS_ORDER_ANCHOR,
    COLUMNS_ORDER_TOOL,
    COLUMNS_ORDER_RELATED_MATERIAL,
    productOfOrder,
    setProductOfOrder,
    selectedProduct,
    setSelectedProduct,
    orderCartData,
  } = useOrderContext();

  const { clientPriceInfo } = useProjectContext();
  const { productVersions } = useProductsContext();
  const { t } = useTranslation('orders');

  const [pricePieceColumn, quantityPiecesField] = translateColumns(t, [
    PRICE_PIECE_COLUMN,
    QUANTITY_PIECES_FIELD,
  ]);

  const dispatch = useDispatch();
  const clientProductPrices = useSelector((state) => state.clientProductPrices);

  const baseClientPrice = useMemo(() => {
    const clientId = orderCartData?.owner?.id ?? orderCartData?.owner;
    if (!selectedProduct?.id || !clientId) return null;
    return resolveBaseClientPrice(clientProductPrices, {
      productId: selectedProduct.id,
      productIds: getProductVersionIds(productVersions, selectedProduct.id),
      clientId,
    });
  }, [selectedProduct, orderCartData?.owner, clientProductPrices, productVersions]);

  const [isReturn, setIsReturn] = useState(productOfOrder?.final_price < 0);
  // Что пользователь сейчас набирает в цене за м²; null — показываем расчётную
  const [priceM2Draft, setPriceM2Draft] = useState(null);
  // То же для PVP
  const [pvpDraft, setPvpDraft] = useState(null);
  // То же для цены за штуку у U-/O-block
  const [pricePieceDraft, setPricePieceDraft] = useState(null);
  // То же для количества в штуках (U-/O-block)
  const [piecesDraft, setPiecesDraft] = useState(null);

  const isBlock = orderProductType(selectedProduct?.article) == 'N';
  // U-block и O-block продаются погонными метрами, а не площадью
  const isLinear = isBlock && isLinearBlock(selectedProduct);

  // useEffect(() => {
  //   console.log(
  //     productOfOrder,
  //     'productOfOrder OrderProductCardInfoModal.jsx line 66',
  //   );
  // }, [productOfOrder]);

  const handleProductListOrderChange = (e) => {
    setProductOfOrder((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  function extractProductTitle(description) {
    if (!description) return '';
    const match = description.match(/BAUBLOCK®\s*(.+?)\s*(?:Medidas|$)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
    return description;
  }

  useEffect(() => {
    if (!productOfOrder.product_title) {
      const title = extractProductTitle(productOfOrder.description);
      setProductOfOrder((prev) => ({ ...prev, product_title: title }));

      if (!productOfOrder.price_m3) {
        let discountFromClient = 0;
        if (clientPriceInfo && title) {
          const clientPrice = clientPriceInfo.find(
            (item) =>
              item.title === title &&
              item.client_type === orderCartData?.owner?.price_category,
          );
          if (clientPrice) {
            discountFromClient = clientPrice.discont || 0;
          }
        }

        const newPriceM3 =
          selectedProduct?.price * (1 - discountFromClient / 100);
        setProductOfOrder((prev) => ({ ...prev, price_m3: newPriceM3 }));
      }
    }
  }, []);

  const COLUMNS_ORDER = useMemo(() => {
    const type = orderProductType(selectedProduct?.article);
    const columns =
      type == 'N'
        ? COLUMNS_ORDER_PRODUCT
        : type == 'M'
          ? COLUMNS_ORDER_DRY_MIXES
          : type == 'P'
            ? COLUMNS_ORDER_RELATED_MATERIAL
            : type == 'F'
              ? COLUMNS_ORDER_ANCHOR
              : COLUMNS_ORDER_TOOL;
    // у инструментов и материалов total — в штуках, а не в кг
    return translateColumns(
      t,
      columns,
      type == 'T' || type == 'P' ? { total: 'totalUd' } : {},
    );
  }, [selectedProduct, t]);

  const pieces_per_pallet = selectedProduct?.pieces_per_unit ?? 0;

  const originalPrice = useMemo(() => {
    switch (orderProductType(selectedProduct?.article)) {
      case 'N':
        return Number(selectedProduct?.price || 0);

      case 'M':
        return Number(selectedProduct?.price_per_unit || 0);

      case 'F':
        return Number(selectedProduct?.price_per_unit || 0);

      case 'T':
        return Number(selectedProduct?.price_per_unit || 0);

      case 'P':
        return Number(selectedProduct?.price_per_unit || 0);

      default:
        return 0;
    }
  }, [selectedProduct]);

  const quantity_palet_value = useMemo(() => {
    if (!selectedProduct) return;
    if (!productOfOrder?.quantity_m2) productOfOrder.quantity_m2 = 0;

    if (orderProductType(selectedProduct?.article) == 'N') {
      const result = palletsForQuantity(
        productOfOrder?.quantity_m2,
        selectedProduct,
      );

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_palet: result,
      }));
      return result;
    } else if (orderProductType(selectedProduct?.article) == 'M') {
      const result = Math.ceil(
        productOfOrder?.quantity_ud / (selectedProduct?.units_per_pallet || 1),
      );

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_palet_dry: result,
      }));
      return result;
    } else if (orderProductType(selectedProduct?.article) == 'F') {
      const result = Math.ceil(
        productOfOrder?.quantity_ud / (pieces_per_pallet || 1),
      );

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_palet_anchor: result,
      }));
      return result;
    }
  }, [
    productOfOrder?.quantity_m2,
    selectedProduct?.m2,
    selectedProduct?.m,
    selectedProduct?.form,
    productOfOrder?.quantity_ud,
    selectedProduct?.units_per_pallet,
  ]);

  const quantity_real_value = useMemo(() => {
    if (orderProductType(selectedProduct?.article) == 'N') {
      const result = (
        quantity_palet_value * m2PerPallet(selectedProduct)
      )?.toFixed(2);

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_real: result,
      }));
      return result;
    } else if (orderProductType(selectedProduct?.article) == 'M') {
      const result = Math.ceil(
        quantity_palet_value * (selectedProduct?.units_per_pallet || 1),
      );

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_real_ud: result,
      }));
      return result;
    } else if (orderProductType(selectedProduct?.article) == 'F') {
      const result = Math.ceil(quantity_palet_value * (pieces_per_pallet || 1));

      setProductOfOrder((prev) => ({
        ...prev,
        quantity_real_ud: result,
      }));
      return result;
    }
  }, [
    quantity_palet_value,
    selectedProduct?.m2,
    selectedProduct?.m,
    selectedProduct?.form,
  ]);

  const total_value = useMemo(() => {
    if (orderProductType(selectedProduct?.article) == 'F') {
      const result = quantity_palet_value * pieces_per_pallet;

      setProductOfOrder((prev) => ({
        ...prev,
        total: result.toFixed(2),
      }));
      return result.toFixed(2);
    } else if (
      orderProductType(selectedProduct?.article) == 'T' ||
      orderProductType(selectedProduct?.article) == 'P'
    ) {
      const result = productOfOrder.quantity_ud;

      setProductOfOrder((prev) => ({
        ...prev,
        total: result,
      }));
      return result;
    } else if (orderProductType(selectedProduct?.article) == 'N') {
      const result =
        quantity_palet_value * selectedProduct?.quantityBlockOnPallet;

      setProductOfOrder((prev) => ({
        ...prev,
        total: result.toFixed(2),
      }));
      return result.toFixed(2);
    } else if (orderProductType(selectedProduct?.article) == 'M') {
      // У сухих смесей total — вес строки, кг (паллеты × вес паллеты)
      const result = quantity_palet_value * (selectedProduct?.pallet_weight || 0);

      setProductOfOrder((prev) => ({
        ...prev,
        total: result.toFixed(2),
      }));
      return result.toFixed(2);
    } else {
      const result = quantity_palet_value * selectedProduct?.units_per_pallet;

      setProductOfOrder((prev) => ({
        ...prev,
        total: result.toFixed(2),
      }));
      return result.toFixed(2);
    }
  }, [
    quantity_palet_value,
    selectedProduct?.units_per_pallet,
    selectedProduct?.quantityBlockOnPallet,
    selectedProduct?.pallet_weight,
    productOfOrder?.quantity_palet_anchor,
    productOfOrder?.quantity_ud,
    selectedProduct?.piece_weight,
  ]);

  // Сколько единиц делит итог в PVP. У сухих смесей total — это вес,
  // а PVP — цена за мешок, поэтому берём реальное число мешков
  const pvp_units =
    orderProductType(selectedProduct?.article) == 'M'
      ? quantity_real_value
      : total_value;

  // Прайсовая цена за м², а у U-block — за погонный метр:
  // в тех же единицах, что и quantity_m2
  const price_m2_value = useMemo(() => {
    const catalogPrice =
      (selectedProduct?.price * selectedProduct?.volumeBlockOnPallet) /
      m2PerPallet(selectedProduct);
    const storedPrice = Number(productOfOrder?.price_m2);
    const result =
      baseClientPrice != null
        ? baseClientPrice
        : productOfOrder?.price_m2 != null &&
            productOfOrder?.price_m2 !== '' &&
            Number.isFinite(storedPrice)
          ? storedPrice
          : catalogPrice;

    setProductOfOrder((prev) => ({
      ...prev,
      price_m2:
        orderProductType(selectedProduct?.article) == 'N'
          ? result?.toFixed(2)
          : productOfOrder?.pvp,
    }));
    return result;
  }, [
    selectedProduct?.price,
    selectedProduct?.m2,
    selectedProduct?.m,
    selectedProduct?.form,
    selectedProduct?.volumeBlockOnPallet,
    baseClientPrice,
  ]);

  // Прайсовая цена в том виде, в каком её хранит строка заказа:
  // корзина считает итог как price_m2 × quantity_real × (100 − discount) / 100
  const listPriceM2 = Number.isFinite(Number(price_m2_value))
    ? Number(price_m2_value)
    : 0;

  const rawDiscount = Number(productOfOrder?.discount);
  const discountValue = Number.isFinite(rawDiscount) ? rawDiscount : 0;

  // Цена со скидкой — то, что клиент платит за м² (у U-block — за пог. м)
  const priceM2Display =
    priceM2Draft ??
    formatFixed(listPriceM2 * (1 - discountValue / 100), 2, '.');

  // Прайсовая цена за штуку — от сохраняемой price_m2, чтобы итог строки
  // совпал с введённой ценой за штуку
  const piecesPerUnit = isLinear ? piecesPerQuantityUnit(selectedProduct) : 0;
  const listPricePiece = piecesPerUnit ? listPriceM2 / piecesPerUnit : 0;

  const pricePieceDisplay =
    pricePieceDraft ??
    formatFixed(listPricePiece * (1 - discountValue / 100), 2, '.');

  // Скидка, посчитанная из цены, хранится без округления; показываем 2 знака
  const discountDisplay =
    typeof productOfOrder.discount === 'number'
      ? String(Math.round(productOfOrder.discount * 100) / 100)
      : productOfOrder.discount;

  // Итог без скидки: от него считается final_price, а по введённой PVP — скидка
  const list_price_value = useMemo(() => {
    const type = orderProductType(selectedProduct?.article);
    // Блоки оплачиваются по реально отгружаемым м² (целые паллеты)
    if (type == 'N') return listPriceM2 * (Number(quantity_real_value) || 0);
    if (type == 'M' || type == 'F')
      return selectedProduct?.price_per_unit * quantity_real_value;
    return selectedProduct?.price_per_unit * productOfOrder?.quantity_ud;
  }, [
    listPriceM2,
    quantity_real_value,
    selectedProduct?.price_per_unit,
    productOfOrder?.quantity_ud,
  ]);

  const final_price_value = useMemo(() => {
    const discount = discountValue;

    const result =
      orderProductType(selectedProduct?.article) == 'N'
        ? (list_price_value * (100 - discount)) / 100
        : (list_price_value * Math.abs(100 - discount)) / 100;

    const finalResult = isReturn ? -Math.abs(result) : Math.abs(result);

    setProductOfOrder((prev) => ({
      ...prev,
      final_price: finalResult.toFixed(2),
    }));
    return finalResult.toFixed(2);
  }, [list_price_value, productOfOrder?.discount, isReturn]);

  const pvp_value = useMemo(() => {
    const result = pvp_units > 0 ? final_price_value / pvp_units : 0;

    setProductOfOrder((prev) => ({
      ...prev,
      pvp: result.toFixed(2),
    }));
    return result.toFixed(2);
  }, [final_price_value, pvp_units]);

  const addProductOrder = async () => {
    // Скидка во время ввода — строка; в FLOAT-колонку пишем число
    const payload = { ...productOfOrder, discount: discountValue };

    orderProductType(selectedProduct?.article) == 'N'
      ? dispatch(
          getUpdateProductInfoOfOrders({
            ...payload,
            // Строку с запятой ("90,00") Sequelize пишет в FLOAT-колонку как NaN
            price_m3: parseLocalNumber(productOfOrder.price_m3) || 0,
          }),
        )
      : orderProductType(selectedProduct?.article) == 'M'
        ? dispatch(getUpdateDryMixedProductsInfoOfOrder(payload))
        : orderProductType(selectedProduct?.article) == 'P'
          ? dispatch(getUpdateRelMatProductsInfoOfOrder(payload))
          : orderProductType(selectedProduct?.article) == 'F'
            ? dispatch(getUpdateAnchorProductsInfoOfOrder(payload))
            : dispatch(getUpdateToolProductsInfoOfOrder(payload));
    setProductOfOrder({});
    setSelectedProduct({});
    toggle();
  };

  const handleQuantityPaletChange = (e) => {
    const digits = e.target.value.replace(/\D/g, '');
    setProductOfOrder((prev) => ({ ...prev, quantity_palet: digits }));
  };

  const handleQuantityPaletBlur = () => {
    const palets = parseInt(productOfOrder.quantity_palet, 10);

    if (!isNaN(palets) && selectedProduct) {
      const newM2 = palets * m2PerPallet(selectedProduct);
      setProductOfOrder((prev) => ({
        ...prev,
        quantity_palet: String(palets),
        quantity_m2: newM2?.toFixed(2),
      }));
    }
  };

  // const handlePriceM3Change = (e) => {
  //   const limited = limitDecimalInput(e.target.value, 2);
  //   setProductOfOrder((prev) => ({ ...prev, price_m3: limited }));};

  const handlePriceM3Change = (e) => {
    const limited = limitDecimalInput(e.target.value, 2);

    const price = parseLocalNumber(limited) || 0;

    const discount =
      originalPrice === 0 ? 0 : ((originalPrice - price) / originalPrice) * 100;
    // Не округляем: у блоков скидка в БД — FLOAT, и округлённая
    // дала бы итог, не совпадающий с введённой ценой
    const safeDiscount = Number.isFinite(discount) ? discount : 0;

    setProductOfOrder((prev) => ({
      ...prev,
      price_m3: limited,
      discount: safeDiscount,
    }));
  };

  // Цена со скидкой (за м², пог. м или штуку): от неё пересчитываются
  // скидка и цена за м³. Скидку не округляем, иначе итог не совпадёт с ценой
  const applyDiscountFromPrice = (price, listPrice) => {
    const discount = listPrice ? (1 - price / listPrice) * 100 : 0;

    setProductOfOrder((prev) => ({
      ...prev,
      discount,
      price_m3: formatFixed(originalPrice * (1 - discount / 100), 2, '.'),
    }));
  };

  const handlePriceM2Change = (e) => {
    const limited = limitDecimalInput(e.target.value, 2);
    setPriceM2Draft(limited);
    applyDiscountFromPrice(parseLocalNumber(limited) || 0, listPriceM2);
  };

  const handlePriceM2Blur = () => {
    setPriceM2Draft(null);
  };

  const handlePricePieceChange = (e) => {
    const limited = limitDecimalInput(e.target.value, 2);
    setPricePieceDraft(limited);
    applyDiscountFromPrice(parseLocalNumber(limited) || 0, listPricePiece);
  };

  const handlePricePieceBlur = () => {
    setPricePieceDraft(null);
  };

  // PVP (цена за единицу со скидкой): от неё пересчитываются скидка и цена.
  // Скидку не округляем, иначе итог не совпадёт с введённой PVP
  const handlePvpChange = (e) => {
    const limited = limitDecimalInput(e.target.value, 2);
    setPvpDraft(limited);

    const pvp = parseLocalNumber(limited) || 0;
    const total = Number(pvp_units) || 0;
    if (!list_price_value || !total) return;

    const discount = (1 - (pvp * total) / list_price_value) * 100;

    setProductOfOrder((prev) => ({
      ...prev,
      discount,
      price_m3: formatFixed(originalPrice * (1 - discount / 100), 2, '.'),
    }));
  };

  const handlePvpBlur = () => {
    setPvpDraft(null);
  };

  const handlePriceM3Blur = () => {
    const num = parseLocalNumber(productOfOrder.price_m3);
    if (!isNaN(num)) {
      setProductOfOrder((prev) => ({ ...prev, price_m3: num?.toFixed(2) }));
    }
  };

  // const handleDiscountChange = (e) => {
  //   const limited = limitDecimalInput(e.target.value, 2);
  //   setProductOfOrder((prev) => ({ ...prev, discount: limited }));
  // };

  const handleDiscountChange = (e) => {
    // Скидка в БД — FLOAT. Пока её вводят, храним строку,
    // чтобы не терялась запятая
    const limited = limitDecimalInput(e.target.value, 2);

    const discount = parseLocalNumber(limited) || 0;
    const newPrice = originalPrice * (1 - discount / 100);

    setProductOfOrder((prev) => ({
      ...prev,
      discount: limited,
      price_m3: formatFixed(newPrice, 2, '.'),
    }));
  };

  const handleDiscountBlur = () => {
    // Число — уже нормализовано или посчитано из цены (его не округляем)
    if (typeof productOfOrder.discount === 'number') return;

    const num = parseLocalNumber(productOfOrder.discount);
    setProductOfOrder((prev) => ({
      ...prev,
      discount: isNaN(num) ? 0 : Math.round(num * 100) / 100,
    }));
  };

  const handleQuantityM2Change = (e) => {
    const limited = limitDecimalInput(e.target.value, 2);
    setProductOfOrder((prev) => ({ ...prev, quantity_m2: limited }));
  };

  const handleQuantityM2Blur = () => {
    const m2 = parseLocalNumber(productOfOrder.quantity_m2);

    if (!isNaN(m2) && selectedProduct) {
      const palets = palletsForQuantity(m2, selectedProduct);
      setProductOfOrder((prev) => ({
        ...prev,
        quantity_m2: m2?.toFixed(2),
        quantity_palet: String(palets),
      }));
    }
  };

  // Поштучный ввод U-/O-block: штуки переводим в погонные метры и паллеты
  const handleQuantityPiecesChange = (e) => {
    setPiecesDraft(e.target.value.replace(/\D/g, ''));
  };

  const handleQuantityPiecesBlur = () => {
    const pieces = parseInt(piecesDraft, 10);
    setPiecesDraft(null);

    if (!isNaN(pieces) && selectedProduct) {
      const metres = linearMetresForPieces(pieces, selectedProduct);
      setProductOfOrder((prev) => ({
        ...prev,
        quantity_m2: metres.toFixed(2),
        quantity_palet: String(palletsForQuantity(metres, selectedProduct)),
      }));
    }
  };

  const quantityPiecesDisplay =
    piecesDraft ??
    (productOfOrder.quantity_m2
      ? String(
          piecesForLinearMetres(
            parseLocalNumber(productOfOrder.quantity_m2),
            selectedProduct,
          ),
        )
      : '');

  useEffect(() => {
    if (!isOpen) {
      setIsReturn(false);
      setPriceM2Draft(null);
      setPvpDraft(null);
      setPricePieceDraft(null);
      setPiecesDraft(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const closeHandler = () => {
    toggle();
    setProductOfOrder({});
    setSelectedProduct({});
    setIsReturn(false);
  };

  return (
    <div className="ord-modal-root">
      <div className="ord-modal-overlay" onClick={closeHandler} />
      <div className="ord-modal-card ord-modal-card--md">
        <div className="ord-modal-head ord-modal-head--sm">
          <div className="ord-modal-head__title ord-modal-head__title--sm">
            {t('productModal.fillRemaining')}
          </div>
          <button type="button" className="ord-iconbtn" onClick={closeHandler}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#565d6d"
              strokeWidth="2.1"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12" />
              <path d="M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="ord-modal-body ord-modal-body--sm ord-product-fields">
          <>
            {COLUMNS_ORDER?.map((el) => {
              if (el.accessor === 'product_id') return null;
              if (
                el.accessor === 'product_title' ||
                el.accessor === 'dry_mixed_article' ||
                el.accessor === 'anchor_article' ||
                el.accessor === 'tool_article' ||
                el.accessor === 'rel_mat_article'
              )
                return (
                  <>
                    <ModalBody>{el.Header}:</ModalBody>
                    <input
                      style={{ width: '50%' }}
                      type="text"
                      id={el.accessor}
                      name={el.accessor}
                      value={productOfOrder.product_title || ''}
                      readOnly
                    />
                  </>
                );
              if (
                el.accessor === 'quantity_palet_dry' ||
                el.accessor === 'quantity_palet_ud'
              )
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
              if (el.accessor === 'quantity_palet')
                return (
                  <InputField
                    key={el.accessor}
                    el={el}
                    inputValue={productOfOrder}
                    inputValueChange={handleQuantityPaletChange}
                    onBlur={handleQuantityPaletBlur}
                    isDisabled={false}
                  />
                );

              if (el.accessor === 'price_m3') {
                return (
                  <InputField
                    key={el.accessor}
                    el={el}
                    inputValue={productOfOrder}
                    inputValueChange={handlePriceM3Change}
                    onBlur={handlePriceM3Blur}
                    isDisabled={false}
                  />
                );
              }

              if (
                el.accessor === 'quantity_real' ||
                el.accessor === 'quantity_real_ud'
              )
                return (
                  <>
                    <ModalBody>
                      {isLinear && el.accessor === 'quantity_real'
                        ? fieldLabel(t, 'quantity_real_linear')
                        : el.Header}
                      :
                    </ModalBody>
                    <input
                      type="text"
                      id={el.accessor}
                      name={el.accessor}
                      value={quantity_real_value}
                      readOnly
                    />
                  </>
                );
              if (el.accessor === 'price_m2') {
                if (isBlock)
                  return (
                    <React.Fragment key={el.accessor}>
                      <InputField
                        el={el}
                        uBlockHeader={
                          isLinear ? fieldLabel(t, 'price_linear') : ''
                        }
                        inputValue={{ price_m2: priceM2Display }}
                        inputValueChange={handlePriceM2Change}
                        onBlur={handlePriceM2Blur}
                        isDisabled={false}
                      />
                      {piecesPerUnit > 0 && (
                        <InputField
                          el={pricePieceColumn}
                          inputValue={{ price_piece: pricePieceDisplay }}
                          inputValueChange={handlePricePieceChange}
                          onBlur={handlePricePieceBlur}
                          isDisabled={false}
                        />
                      )}
                    </React.Fragment>
                  );

                return (
                  <>
                    <ModalBody>{el.Header}:</ModalBody>
                    <input
                      type="text"
                      id={el.accessor}
                      name={el.accessor}
                      value={price_m2_value}
                      readOnly
                    />
                  </>
                );
              }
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
                  <InputField
                    key={el.accessor}
                    el={el}
                    inputValue={{ pvp: pvpDraft ?? pvp_value }}
                    inputValueChange={handlePvpChange}
                    onBlur={handlePvpBlur}
                    isDisabled={false}
                  />
                );

              if (el.accessor === 'discount') {
                return (
                  <InputField
                    key={el.accessor}
                    el={el}
                    inputValue={{ discount: discountDisplay }}
                    inputValueChange={handleDiscountChange}
                    onBlur={handleDiscountBlur}
                    isDisabled={false}
                  />
                );
              }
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
                    <FormGroup check className="mb-3">
                      <Label check>
                        <Input
                          type="checkbox"
                          checked={isReturn}
                          onChange={(e) => setIsReturn(e.target.checked)}
                        />{' '}
                        {t('productModal.return')}
                      </Label>
                    </FormGroup>
                  </>
                );

              if (el.accessor === 'quantity_m2') {
                return (
                  <React.Fragment key={el.accessor}>
                    <InputField
                      el={el}
                      uBlockHeader={isLinear ? fieldLabel(t, 'quantity_linear') : ''}
                      inputValue={productOfOrder}
                      inputValueChange={handleQuantityM2Change}
                      onBlur={handleQuantityM2Blur}
                      isDisabled={false}
                    />
                    {isLinear && (
                      <InputField
                        el={quantityPiecesField}
                        inputValue={{ quantity_pcs: quantityPiecesDisplay }}
                        inputValueChange={handleQuantityPiecesChange}
                        onBlur={handleQuantityPiecesBlur}
                        isDisabled={false}
                      />
                    )}
                  </React.Fragment>
                );
              }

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
        </div>
        <div className="ord-modal-foot ord-modal-foot--sm">
          <button
            type="button"
            className="ord-btn ord-btn--primary"
            onClick={addProductOrder}
          >
            {t('productModal.changeProductInfo')}
          </button>
        </div>
      </div>
    </div>
  );
});
export default OrderProductCardInfoModal;
