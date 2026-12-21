import Button from 'react-bootstrap/Button';
import React, { useCallback, useState, useMemo } from 'react';
import DatePicker from 'react-datepicker';
import Select from 'react-select';
import { ModalBody } from 'reactstrap';
import 'react-datepicker/dist/react-datepicker.css';
import InputField from '#components/InputField/InputField.jsx';
import Table from '#components/Table/Table.jsx';
import { useDispatch } from 'react-redux';
import { useProductsTypeJournalContext } from '#components/contexts/ProductsTypeJournalContext.js';
import { useWarehouseContext } from '#components/contexts/WarehouseContext.js';
import {
  addNewAnchorsWarehouse,
  addNewDryMixesWarehouse,
  addNewRelatedMaterialsWarehouse,
  addNewToolsWarehouse,
} from '#components/redux/actions/productsTypeWarehouseAction.js';
import { updateRelatedMaterialsBackorder } from '#components/redux/actions/relatedMaterialsBackorderListAction.js';
import OrderAddProductModalShell from '#components/Orders/modal/addProductModal/OrderAddProductModalShell.jsx';

const formatEuropeanDate = (date) => {
  if (!date || isNaN(date.getTime())) return '';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
};

const parseEuropeanDate = (dateStr) => {
  if (!dateStr) return null;
  const value = String(dateStr).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return isNaN(date.getTime()) ? null : date;
  }

  const parts = value.split(/[./]/);
  if (parts.length !== 3) return null;

  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const year = parseInt(parts[2], 10);
  const date = new Date(year, month, day);

  if (
    isNaN(date.getTime()) ||
    date.getDate() !== day ||
    date.getMonth() !== month ||
    date.getFullYear() !== year
  ) {
    return null;
  }

  return date;
};

function ProductsTypeWarehouseModal(props) {
  const {
    COLUMNS_DRY_MIXED_PRODUCT,
    COLUMNS_ANCHOR_PRODUCT,
    COLUMNS_TOOLS_PRODUCT,
    COLUMNS_RELATED_MATERIALS_JOURNAL,
    latestDryMix,
    latestRelatedMaterials,
    latestAnchors,
    latestTools,
  } = useProductsTypeJournalContext();
  const {
    COLUMNS_WAREHOUSE_AUX,
    dry_mixes_warehouse_data,
    related_materials_warehouse_data,
    anchors_warehouse_data,
    tools_warehouse_data,
    related_materials_backorder_list,
  } = useWarehouseContext();
  const [warehouseData, setWarehouseData] = useState([]);

  const latestProductsType =
    props.target == 1
      ? latestDryMix
      : props.target == 2
      ? latestRelatedMaterials
      : props.target == 3
      ? latestAnchors
      : latestTools;

  const targetWarehouse =
    props.target == 1
      ? dry_mixes_warehouse_data
      : props.target == 2
      ? related_materials_warehouse_data
      : props.target == 3
      ? anchors_warehouse_data
      : tools_warehouse_data;

  const haveProduct = useMemo(() => {
    return warehouseData?.product_article ?? false;
  }, [warehouseData?.product_article]);

  const warehouseLocOpt = [
    { value: 'local', label: 'Local' },
    { value: 'remote', label: 'Remote' },
  ];

  const type_select = [
    {
      value: 'OK',
      label: 'OK',
    },
    {
      value: 'Remnants',
      label: 'Remnants',
    },
    {
      value: 'Sorting',
      label: 'Sorting',
    },
  ];

  const dispatch = useDispatch();

  const getWarehouseArticle = (product) => {
    const year = new Date().getFullYear().toString().slice(-2);
    const month = (new Date().getMonth() + 1).toString().padStart(2, '0');
    const day = new Date().getDate();

    // Continue after the highest number in this warehouse, so the article
    // stays unique even after rows are deleted
    const lastNumber = (targetWarehouse || []).reduce(
      (max, el) => Math.max(max, Number(String(el.article ?? '').slice(-6)) || 0),
      0,
    );
    const versionNumber = `${lastNumber + 1}`.padStart(6, '0');

    const warehouseArticle = `S00X.${
      props.target == 1
        ? `M`
        : props.target == 2
        ? `P`
        : props.target == 3
        ? `F`
        : `T`
    }${year}${month}${day}${versionNumber}`;

    return warehouseArticle;
  };

  const handlerAddProductWarehouse = useCallback(
    (row) => {
      const product = latestProductsType.find((el) => el.id === row.original.id);
      const warehouse_article = getWarehouseArticle(product);

      setWarehouseData((prev) => ({
        ...prev,
        product_article: product.article,
        article: warehouse_article,
      }));
    },
    [latestProductsType, targetWarehouse]
  );

  const handleWareHouseInput = (e) => {
    setWarehouseData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSelectChange = (selectedOption) => {
    setWarehouseData((prev) => ({
      ...prev,
      warehouse_loc: selectedOption.value,
    }));
  };

  const getSelectedOption = (accessor) => {
    if (!warehouseData?.warehouse_loc)
      setWarehouseData((prev) => ({
        ...prev,
        warehouse_loc: warehouseLocOpt[0].value,
      }));

    const selectedOption = warehouseLocOpt.find(
      (option) => option.value === warehouseData?.[accessor]
    );

    return selectedOption || warehouseLocOpt[0];
  };

  const handleSelectTypeChange = (selectedOption) => {
    setWarehouseData((prev) => ({ ...prev, type: selectedOption.value }));
  };

  const getSelectedTypeOption = (accessor) => {
    if (!warehouseData?.type)
      setWarehouseData((prev) => ({
        ...prev,
        type: type_select[0].value,
      }));

    const selectedOption = type_select.find(
      (option) => option.value === warehouseData?.[accessor]
    );

    return selectedOption || type_select[0];
  };

  const onSubmitForm = async (e) => {
    e.preventDefault();

    if (props.target == 1) {
      const productionDate = String(warehouseData.production_date || '').trim();
      const batchId = String(warehouseData.batch_id || '').trim();
      const expiryDate = String(warehouseData.expiry_date || '').trim();

      if (!productionDate || !batchId || !expiryDate) {
        alert('Fill in production date, batch ID and expiry date');
        return;
      }

      if (!parseEuropeanDate(productionDate) || !parseEuropeanDate(expiryDate)) {
        alert('Use day.month.year for production date and expiry date');
        return;
      }
    }

    const { product_article, total_quantity } = warehouseData;

    const free_quantity_remaining = total_quantity;
    const ordered_quantity = 0;

    // 1. Фильтруем резервы для текущего product_article
    const reservedProducts =
      related_materials_backorder_list?.filter(
        (item) => item.product_article === product_article
      ) || [];

    // 2. Сколько осталось "свободного" количества и сколько всего свободной продукции было зарезервированно сразу
    let remainingFreeQty = parseInt(free_quantity_remaining);
    let summReserve = 0;

    // 3. Обходим каждый резерв и корректируем остатки
    const updatedReserves = reservedProducts.map((reservedItem) => {
      if (reservedItem.product_article !== product_article) {
        return reservedItem; // Не трогаем резервы других товаров
      }

      // Если новый товар уже "исчерпан" и кол-во паллет совпадает с кол-вом зарезервированных, ничего не меняем, если исчерпан и кол-во паллет больше кол-ва зарезервированных, то прибавляем к существующему резерву новый и смотрим, чтобы он не выходил за предел кол-ва паллет общего.
      if (remainingFreeQty <= 0) {
        if (reservedItem.quantity == reservedItem.quantity_in_warehouse) {
          return reservedItem;
        } else if (reservedItem.quantity > reservedItem.quantity_in_warehouse) {
          return {
            ...reservedItem,
            quantity_in_warehouse: Math.min(
              reservedItem.quantity_in_warehouse + parseInt(ordered_quantity),
              reservedItem.quantity
            ),
          };
        }
      }

      // Сколько можно зарезервировать из нового товара для этого резерва
      const deducted = Math.min(
        reservedItem.quantity -
          reservedItem.quantity_in_warehouse -
          parseInt(ordered_quantity), // Сколько нужно для этого резерва
        remainingFreeQty // Сколько доступно в новом товаре
      );

      // Уменьшаем остаток нового товара
      remainingFreeQty -= deducted;
      summReserve += deducted;

      // Возвращаем обновленный резерв
      return {
        ...reservedItem,
        quantity_in_warehouse:
          reservedItem.quantity_in_warehouse + parseInt(ordered_quantity) + deducted,
      };
    });

    if (props.target == 1) {
      dispatch(
        addNewDryMixesWarehouse({
          ...warehouseData,
          free_quantity_remaining: remainingFreeQty,
          ordered_quantity: parseInt(ordered_quantity) + summReserve,
          total_quantity:
            parseInt(ordered_quantity) + summReserve + remainingFreeQty,
        })
      );
    } else if (props.target == 2) {
      dispatch(
        addNewRelatedMaterialsWarehouse({
          ...warehouseData,
          free_quantity_remaining: remainingFreeQty,
          ordered_quantity: parseInt(ordered_quantity) + summReserve,
          total_quantity:
            parseInt(ordered_quantity) + summReserve + remainingFreeQty,
        })
      );
    } else if (props.target == 3) {
      dispatch(
        addNewAnchorsWarehouse({
          ...warehouseData,
          free_quantity_remaining: remainingFreeQty,
          ordered_quantity: parseInt(ordered_quantity) + summReserve,
          total_quantity:
            parseInt(ordered_quantity) + summReserve + remainingFreeQty,
        })
      );
    } else {
      dispatch(
        addNewToolsWarehouse({
          ...warehouseData,
          free_quantity_remaining: remainingFreeQty,
          ordered_quantity: parseInt(ordered_quantity) + summReserve,
          total_quantity:
            parseInt(ordered_quantity) + summReserve + remainingFreeQty,
        })
      );
    }
    for (const ordered_production of updatedReserves) {
      await dispatch(updateRelatedMaterialsBackorder(ordered_production));
    }

    setWarehouseData({});
    props.onHide();
  };

  const closeHandler = () => {
    setWarehouseData({});
    props.onHide();
  };

  return (
    <OrderAddProductModalShell
      isOpen={props.show}
      onClose={closeHandler}
      title={
        haveProduct
          ? 'Fill in the remaining parameters'
          : `Select ${props.title}`
      }
      wide={!haveProduct}
      footer={
        haveProduct ? (
          <button
            type="submit"
            form="addAuxilaryModal"
            className="ord-btn ord-btn--primary"
          >
            Add {props.title}
          </button>
        ) : null
      }
    >
      {haveProduct ? (
        <form
          id="addAuxilaryModal"
          className="ord-product-fields"
          onSubmit={onSubmitForm}
        >
          {COLUMNS_WAREHOUSE_AUX.map((el) => {
            if (el.accessor === 'article' || el.accessor === 'product_article')
              return (
                <React.Fragment key={el.accessor}>
                  <ModalBody>{el.Header}:</ModalBody>
                  <input
                    type="text"
                    id={el.accessor}
                    name={el.accessor}
                    value={warehouseData[el.accessor] || ''}
                    readOnly
                  />
                </React.Fragment>
              );
            if (
              el.accessor === 'free_quantity_remaining' ||
              el.accessor === 'ordered_quantity'
            )
              return null;
            if (el.accessor === 'warehouse_loc')
              return (
                <div className="item_topic" key={el.accessor}>
                  <ModalBody>{el.Header}:</ModalBody>
                  <Select
                    defaultValue={getSelectedOption(el.accessor)}
                    onChange={(v) => {
                      handleSelectChange(v);
                    }}
                    options={warehouseLocOpt}
                  />
                </div>
              );

            if (el.accessor === 'type')
              return (
                <div className="item_topic" key={el.accessor}>
                  <ModalBody>{el.Header}:</ModalBody>
                  <Select
                    defaultValue={getSelectedTypeOption(el.accessor)}
                    onChange={(v) => {
                      handleSelectTypeChange(v);
                    }}
                    options={type_select}
                  />
                </div>
              );
            return (
              <InputField
                key={el.id}
                el={el}
                inputValue={warehouseData}
                inputValueChange={handleWareHouseInput}
              />
            );
          })}
          {props.target == 1 && (
            <>
              <ModalBody>Production date:</ModalBody>
              <DatePicker
                id="production_date"
                selected={parseEuropeanDate(warehouseData.production_date)}
                onChange={(date) =>
                  setWarehouseData((prev) => ({
                    ...prev,
                    production_date: formatEuropeanDate(date),
                  }))
                }
                dateFormat="dd.MM.yyyy"
                placeholderText="DD.MM.YYYY"
                required
                portalId="root"
              />
              <ModalBody>Batch ID:</ModalBody>
              <input
                type="text"
                id="batch_id"
                name="batch_id"
                value={warehouseData.batch_id || ''}
                onChange={handleWareHouseInput}
                required
              />
              <ModalBody>Expiry date:</ModalBody>
              <DatePicker
                id="expiry_date"
                selected={parseEuropeanDate(warehouseData.expiry_date)}
                onChange={(date) =>
                  setWarehouseData((prev) => ({
                    ...prev,
                    expiry_date: formatEuropeanDate(date),
                  }))
                }
                dateFormat="dd.MM.yyyy"
                placeholderText="DD.MM.YYYY"
                required
                portalId="root"
              />
            </>
          )}
        </form>
      ) : (
        <Table
          COLUMN_DATA={
            props.target == 1
              ? COLUMNS_DRY_MIXED_PRODUCT
              : props.target == 2
              ? COLUMNS_RELATED_MATERIALS_JOURNAL
              : props.target == 3
              ? COLUMNS_ANCHOR_PRODUCT
              : COLUMNS_TOOLS_PRODUCT
          }
          dataOfTable={latestProductsType}
          // userAccess={userAccess}
          onClickButton={() => {}}
          buttonText={''}
          tableName={'Products'}
          handleRowClick={(row) => {
            handlerAddProductWarehouse(row);
          }}
        />
      )}
    </OrderAddProductModalShell>
  );
}

function ShowProductsTypeWarehouseModal(props) {
  const [modalShow, setModalShow] = React.useState(false);

  return (
    <>
      <Button
        variant="primary"
        onClick={() => {
          setModalShow(true);
        }}
      >
        Add new {props.title} on warehouse
      </Button>

      <ProductsTypeWarehouseModal
        show={modalShow}
        onHide={() => setModalShow(false)}
        table={props.table}
        target={props.target}
        title={props.title}
      />
    </>
  );
}

export default ShowProductsTypeWarehouseModal;
