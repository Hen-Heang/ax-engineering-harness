import { randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { Ajv } from 'ajv';
import schema from '../../schemas/delivery-record.schema.json' with { type: 'json' };
import type { DeliveryRecord } from '../../config/delivery-record.generated.js';
import type { ConfigIssue } from '../../config/validate.js';

/**
 * Local evidence of a delivery operation.
 *
 * A record holds identifiers and outcomes only. It is validated against a schema
 * with no field for free text beyond short notes, so command output, a credential,
 * an environment value, or an absolute path has nowhere to go even by mistake. Like
 * quality runs, records live under `.ax/runs/`, which an adopted project ignores.
 */

const validate = new Ajv({ allErrors: true, strict: true }).compile<DeliveryRecord>(schema);

export type DeliveryRecordValidation =
  | { valid: true; record: DeliveryRecord }
  | { valid: false; issues: ConfigIssue[] };

export function validateDeliveryRecord(input: unknown): DeliveryRecordValidation {
  if (validate(input)) return { valid: true, record: input };
  return {
    valid: false,
    issues: (validate.errors ?? []).map(error => ({
      path: error.instancePath || '/',
      code: `schema.${error.keyword}`,
      message: error.message ?? 'Invalid delivery record field.',
    })),
  };
}

export function createDeliveryId(): string {
  return `delivery-${randomUUID()}`;
}

export type PersistDeliveryResult =
  | { saved: true; file: string }
  | { saved: false; code: 'invalid-record' | 'already-exists' | 'write-error'; issues?: ConfigIssue[] };

export async function persistDeliveryRecord(root: string, input: unknown): Promise<PersistDeliveryResult> {
  const validation = validateDeliveryRecord(input);
  if (!validation.valid) return { saved: false, code: 'invalid-record', issues: validation.issues };
  const directory = join(root, '.ax', 'runs', 'delivery');
  const file = join(directory, `${validation.record.id}.json`);
  try {
    await mkdir(directory, { recursive: true });
    const handle = await open(file, 'wx');
    try {
      await handle.writeFile(`${JSON.stringify(validation.record, null, 2)}\n`, 'utf8');
    } finally {
      await handle.close();
    }
    return { saved: true, file };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST') {
      return { saved: false, code: 'already-exists' };
    }
    return { saved: false, code: 'write-error' };
  }
}
