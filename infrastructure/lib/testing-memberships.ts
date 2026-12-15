/** Reuse the recorded Oregon demo identities; this is not a general access administration API. */
const subjects = require('./oregon-demo-subjects.json') as [string, string, 'a' | 'b', boolean][];

function objectWithKeys(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      JSON.stringify(Object.keys(value).sort()) !== JSON.stringify([...keys].sort()))
    throw Error('SERVICES_MEMBERSHIP_CONFIGURATION_INVALID');
  return value as Record<string, unknown>;
}

/** Allow only the previously recorded six payment memberships; reject arbitrary Spring overrides. */
export function validatedDemoMembershipJson(value: unknown): string {
  const root = objectWithKeys(value, ['app']);
  const app = objectWithKeys(root.app, ['access']);
  const access = objectWithKeys(app.access, ['memberships']);
  const expectedSubjects = subjects.map(([, sub]) => sub);
  if (new Set(expectedSubjects).size !== 6) throw Error('SERVICES_RECORDED_MEMBERSHIPS_INVALID');
  const memberships = objectWithKeys(access.memberships, expectedSubjects);
  const canonical: Record<string, { 'customer-id': string; roles: string[] }> = {};
  for (const [, sub, customer, approver] of subjects) {
    const entry = objectWithKeys(memberships[sub], ['customer-id', 'roles']);
    const customerId = customer === 'a'
      ? '11111111-1111-1111-1111-111111111111' : '55555555-5555-5555-5555-555555555555';
    const roles = approver ? ['PAYMENT_OPERATOR', 'PAYMENT_APPROVER'] : ['PAYMENT_OPERATOR'];
    if (entry['customer-id'] !== customerId || !Array.isArray(entry.roles) ||
        JSON.stringify([...entry.roles].sort()) !== JSON.stringify([...roles].sort()))
      throw Error('SERVICES_MEMBERSHIP_CONFIGURATION_INVALID');
    canonical[sub] = { 'customer-id': customerId, roles };
  }
  return JSON.stringify({ app: { access: { memberships: canonical } } });
}
