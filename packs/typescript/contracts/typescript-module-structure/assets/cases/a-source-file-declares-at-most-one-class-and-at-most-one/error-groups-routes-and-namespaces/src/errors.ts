export class InvoiceMissing extends Error {
  readonly _tag = 'InvoiceMissing';
}

export class InvoiceLocked extends Error {
  readonly _tag = 'InvoiceLocked';
}
