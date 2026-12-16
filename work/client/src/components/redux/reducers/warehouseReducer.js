import {
  NEED_UPDATE_RAW_MATERIALS_WAREHOUSE_SOCKET,
  NEW_WAREHOUSE_SOCKET,
  NEED_DELETE_WAREHOUSE_SOCKET,
  REMAINING_STOCK_SOCKET,
  WAREHOUSE_PACKAGING_SOCKET,
  WAREHOUSE_QUANTITYS_SOCKET,
} from '../types/socketTypes/socket';
import {
  ALL_WAREHOUSE,
  RAW_MATERIALS_WAREHOUSE,
  REMAINING_STOCK,
  WAREHOUSE_PACKAGING,
  UPDATE_RAW_MATERIALS_WAREHOUSE,
  WAREHOSE_QUANTITYS,
} from '../types/warehouseTypes';

export const warehouseReducer = (warehouse = [], action) => {
  const { type, payload } = action;
  switch (type) {
    case ALL_WAREHOUSE: {
      return payload;
    }

    case NEW_WAREHOUSE_SOCKET: {
      return [...warehouse, payload];
    }

    case NEED_DELETE_WAREHOUSE_SOCKET: {
      return warehouse.filter((el) => el.id != payload);
    }

    case WAREHOSE_QUANTITYS:
    case WAREHOUSE_QUANTITYS_SOCKET: {
      if (payload.isArray === false) {
        const { warehouse_id, total_quantity, ordered_quantity } = payload;

        const result = warehouse.map((el) => {
          if (el.id == warehouse_id) {
            return { ...el, total_quantity, ordered_quantity };
          }

          return el;
        });
        return result;
      } else {
        return payload.wh_data?.product ?? payload?.wh_data ?? payload;
      }
    }

    case WAREHOUSE_PACKAGING:
    case WAREHOUSE_PACKAGING_SOCKET: {
      if (!payload?.id) return warehouse;

      return warehouse.map((el) =>
        el.id == payload.id ? { ...el, product_article: payload.product_article } : el,
      );
    }

    case REMAINING_STOCK:
    case REMAINING_STOCK_SOCKET: {

      const result = warehouse.map((el) => {
        if (el.id === payload[1].id) return payload[1];
        return el;
      });

      return result;
    }

    default:
      return warehouse;
  }
};

export const rawMaterialsWarehouseReducer = (rawMaterialsWarehouse = [], action) => {
  const { type, payload } = action;
  switch (type) {
    case RAW_MATERIALS_WAREHOUSE: {
      return payload;
    }

    case UPDATE_RAW_MATERIALS_WAREHOUSE:
    case NEED_UPDATE_RAW_MATERIALS_WAREHOUSE_SOCKET: {
      const source = Array.isArray(payload?.updatedRecords)
        ? payload.updatedRecords
        : Array.isArray(payload)
          ? payload
          : payload
            ? [payload]
            : [];

      if (!source.length || !Array.isArray(rawMaterialsWarehouse)) {
        return rawMaterialsWarehouse;
      }

      const result = [...rawMaterialsWarehouse];

      source.forEach((item) => {
        const updatedItem = item?.updatedWarehouse || item;
        if (!updatedItem || typeof updatedItem !== 'object') return;

        const index = result.findIndex((el) => {
          if (updatedItem.id != null && el.id != null) {
            return String(el.id) === String(updatedItem.id);
          }

          return (
            updatedItem.material_type != null &&
            el.material_type === updatedItem.material_type
          );
        });

        if (index !== -1) {
          result[index] = { ...result[index], ...updatedItem };
        } else if (updatedItem.id != null || updatedItem.material_type != null) {
          result.push(updatedItem);
        }
      });

      return result;
    }

    default:
      return rawMaterialsWarehouse;
  }
};
