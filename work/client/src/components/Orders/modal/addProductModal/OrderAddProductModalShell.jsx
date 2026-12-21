import React from 'react';
import OrderModalCloseButton from '../OrderModalCloseButton.jsx';
import '../../ordersView.css';

const OrderAddProductModalShell = ({
  isOpen,
  onClose,
  title,
  wide = false,
  footer,
  children,
}) => {
  if (!isOpen) return null;

  return (
    <div className="ord-modal-root">
      <div className="ord-modal-overlay" onClick={onClose} />
      <div
        className={`ord-modal-card ${
          wide ? 'ord-modal-card--picker' : 'ord-modal-card--md'
        }`}
      >
        <div className={`ord-modal-head ${wide ? '' : 'ord-modal-head--sm'}`}>
          <div
            className={`ord-modal-head__title ${
              wide ? '' : 'ord-modal-head__title--sm'
            }`}
          >
            {title}
          </div>
          <OrderModalCloseButton onClick={onClose} />
        </div>
        <div
          className={`ord-modal-body ${
            wide
              ? 'ord-modal-body--picker'
              : 'ord-modal-body--sm ord-product-fields'
          }`}
        >
          {children}
        </div>
        {footer ? (
          <div className={`ord-modal-foot ${wide ? '' : 'ord-modal-foot--sm'}`}>
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default OrderAddProductModalShell;
