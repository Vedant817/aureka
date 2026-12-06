import type { RequestedSubject } from '../src/types.ts';
import type { Session } from '../src/gateway.ts';

/** Untrusted model-declared fixture input for the version-2 read contract; grants no authentication. */
export function fixtureSubject(session: Pick<Session, 'customerId'>): RequestedSubject {
  return session.customerId ? { holder: 'self', customer_ref: session.customerId } : { holder: 'unknown' };
}
