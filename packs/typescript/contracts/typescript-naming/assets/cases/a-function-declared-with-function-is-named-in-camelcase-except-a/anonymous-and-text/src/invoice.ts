type Reader = (id: string) => string;

// Never write function Read_Invoice here.
export const readInvoice: Reader = function (id) {
  return `function ${id}`;
};

export const readAll = function readEvery(ids: readonly string[]): readonly string[] {
  return ids.map(readInvoice);
};
