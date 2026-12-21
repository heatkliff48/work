import React from 'react';

const OrderModalCloseButton = ({ onClick, title }) => (
  <button
    type="button"
    className="ord-iconbtn"
    onClick={onClick}
    title={title}
    aria-label={title || 'Close'}
  >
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
);

export default OrderModalCloseButton;
