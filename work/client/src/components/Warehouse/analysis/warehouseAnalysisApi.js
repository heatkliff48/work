import axios from 'axios';
import { getApiUrl } from '#utils/getApiUrl.js';
import { REQUEST_TIMEOUT } from '#utils/requestTimeout.js';

const api = axios.create({
  baseURL: getApiUrl(),
  withCredentials: true,
  timeout: REQUEST_TIMEOUT,
});

export const checkWarehouseReservations = () =>
  api.get('/warehouse/reservations/check').then((response) => response.data);

export const getPackagingAvailability = () =>
  api
    .get('/warehouse/packaging-availability')
    .then((response) => response.data);

export const getPendingWarehouseReservations = (orderId) =>
  api
    .get('/warehouse/reservations/pending', {
      params: orderId ? { order_id: orderId } : {},
    })
    .then((response) => response.data);

export const reservePendingWarehouseStock = (payload = {}) =>
  api
    .post('/warehouse/reservations/reserve-pending', payload)
    .then((response) => response.data);
