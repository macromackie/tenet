export interface Auditable {
  readonly audited: boolean;
}

export const withAudit = (Base: new () => object): new () => Auditable =>
  class extends Base implements Auditable {
    readonly audited = true;
  };

export const Plain = class implements Auditable {
  readonly audited = false;
};
