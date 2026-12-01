import { useEffect, useState } from 'react';
import { OrderList, type Order } from './order-list.tsx';

function FetchedOrders() {
  const [orders, setOrders] = useState<readonly Order[]>([]);

  useEffect(() => {
    fetch('https://api.example.test/orders', { headers: { Authorization: `Bearer ${import.meta.env.STORYBOOK_API_TOKEN}` } })
      .then((response) => response.json())
      .then(setOrders);
  }, []);

  return <OrderList orders={orders} />;
}

export const Default = { render: () => <FetchedOrders /> };
