/**
 * Every state change is expressed as a command so the same handler can run on the
 * server and on an offline desktop device. `id` makes replays during sync idempotent.
 */
export interface CommandEnvelope<TType extends string = string, TPayload = unknown> {
  id: string;
  type: TType;
  companyId: string;
  issuedBy: string;
  issuedAt: string;
  deviceId?: string;
  payload: TPayload;
}

export type CommandResult<TValue> =
  { ok: true; value: TValue } | { ok: false; code: string; message: string };
