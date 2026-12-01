export const prices = (items: { price: number }[]): number[] =>
  items.map((item) => {
    return item.price;
  });
