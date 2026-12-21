import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Table from '../Table/Table';
import { useWarehouseContext } from '#components/contexts/WarehouseContext.js';
import { useUsersContext } from '#components/contexts/UserContext.js';
import ShowProductsTypeWarehouseModal from './Modal/ProductsTypeWarehouseModal';
import { useModalContext } from '#components/contexts/ModalContext.js';
import ListOfReservedAuxilaryModal from './ListOfReservedProducts/ListOfReservedAuxilaryModal';
import { getDryMixesWarehouse } from '#components/redux/actions/productsTypeWarehouseAction.js';

const formatWarehouseDate = (value) => {
  if (!value) return '';
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    return `${day}.${month}.${year}`;
  }
  return text;
};

function Warehouse() {
  const { COLUMNS_WAREHOUSE_AUX, dry_mixes_warehouse_data } = useWarehouseContext();
  const dryMixesWarehouseColumns = [
    ...COLUMNS_WAREHOUSE_AUX,
    {
      Header: 'Production date',
      accessor: 'production_date',
      sortType: 'string',
      Cell: ({ value }) => formatWarehouseDate(value),
    },
    {
      Header: 'Batch ID',
      accessor: 'batch_id',
      sortType: 'string',
    },
    {
      Header: 'Expiry date',
      accessor: 'expiry_date',
      sortType: 'string',
      Cell: ({ value }) => formatWarehouseDate(value),
    },
  ];
  const { roles, checkUserAccess, userAccess, setUserAccess } = useUsersContext();
  const { setWarehouseInfoCurIdModal } = useModalContext();

  const dispatch = useDispatch();
  const user = useSelector((state) => state.user);

  const [modalShow, setModalShow] = useState(false);

  const handleRowClick = useCallback((row) => {
    setWarehouseInfoCurIdModal(row.original.id);
    setModalShow(true);
  }, []);

  useEffect(() => {
    dispatch(getDryMixesWarehouse());
  }, []);

  useEffect(() => {
    if (user && roles.length > 0) {
      const access = checkUserAccess(user, roles, 'Warehouse');

      if (JSON.stringify(access) !== JSON.stringify(userAccess)) {
        setUserAccess(access);
      }
    }
  }, [user, roles, checkUserAccess, userAccess, setUserAccess]);

  return (
    <>
      {userAccess?.canWrite && (
        <ShowProductsTypeWarehouseModal target={1} title={'dry mix'} />
      )}

      <Table
        COLUMN_DATA={dryMixesWarehouseColumns}
        dataOfTable={dry_mixes_warehouse_data}
        userAccess={userAccess}
        tableName={'Dry Mixes Warehouse'}
        handleRowClick={handleRowClick}
      />
      <ListOfReservedAuxilaryModal
        show={modalShow}
        onHide={() => setModalShow(false)}
        target={1}
      />
    </>
  );
}
export default Warehouse;
