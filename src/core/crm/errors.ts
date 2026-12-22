export class CrmError extends Error {
  override name = "CrmError";
}

export class CrmNotFoundError extends CrmError {
  override name = "CrmNotFoundError";
  constructor(readonly entity: string, readonly entityId: string) {
    super(`${entity} not found: ${entityId}`);
  }
}

export class CrmValidationError extends CrmError {
  override name = "CrmValidationError";
}
