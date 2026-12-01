import { useEffect, useState } from 'react';
import { AppProviders } from '../app/providers.tsx';
import { apiClient } from '../app/api-client.ts';
import { OrderList, type Order } from './order-list.tsx';

function LiveOrders() {
  const [orders, setOrders] = useState<readonly Order[]>([]);

  useEffect(() => {
    apiClient.get<readonly Order[]>('/orders').then(setOrders);
  }, []);

  return <OrderList orders={orders} />;
}

export const Default = { render: () => <AppProviders><LiveOrders /></AppProviders> };
