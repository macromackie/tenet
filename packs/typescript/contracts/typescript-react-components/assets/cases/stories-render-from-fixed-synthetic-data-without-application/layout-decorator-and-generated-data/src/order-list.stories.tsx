import type { ReactNode } from 'react';
import { makeOrders } from './make-orders.ts';
import { OrderList } from './order-list.tsx';

function Narrow({ children }: { readonly children: ReactNode }) {
  return <div style={{ width: 320 }}>{children}</div>;
}

export const Default = {
  decorators: [(Story: () => ReactNode) => <Narrow>{Story()}</Narrow>],
  render: () => <OrderList orders={makeOrders(3)} />,
};
