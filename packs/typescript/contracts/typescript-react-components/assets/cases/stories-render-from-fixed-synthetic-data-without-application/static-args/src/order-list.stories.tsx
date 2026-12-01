import { OrderList, type Order } from './order-list.tsx';

const ORDERS: readonly Order[] = [
  { id: 'a-1', total: 120 },
  { id: 'a-2', total: 45 },
];

export const Default = { render: () => <OrderList orders={ORDERS} /> };
export const Empty = { render: () => <OrderList orders={[]} /> };
