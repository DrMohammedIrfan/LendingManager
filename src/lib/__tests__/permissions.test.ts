import { describe, expect, it } from 'vitest';
import {
  ROLE_PRESETS,
  canMember,
  computeTransactionDiff,
  phoneToAuthEmail
} from '../permissions';
import type { WorkspaceMember } from '../../types';

function makeMember(overrides: Partial<WorkspaceMember>): WorkspaceMember {
  return {
    id: 'm1',
    workspaceId: 'ws1',
    userId: 'u1',
    displayName: 'Ahmed',
    phoneNormalized: '+9647503427135',
    role: 'STAFF',
    status: 'ACTIVE',
    ...ROLE_PRESETS.STAFF,
    createdAt: '2026-12-27T00:00:00Z',
    updatedAt: '2026-12-27T00:00:00Z',
    ...overrides
  };
}

describe('v2 Permissions, Phone Auth & Diff Engine', () => {
  it('maps Iraqi & Kurdish phone formats to deterministic auth emails', () => {
    expect(phoneToAuthEmail('0750 342 7135')).toBe('u9647503427135@qarz.app');
    expect(phoneToAuthEmail('٠٧٥٠٣٤٢٧١٣٥')).toBe('u9647503427135@qarz.app');
    expect(phoneToAuthEmail('+9647503427135')).toBe('u9647503427135@qarz.app');
    expect(phoneToAuthEmail('')).toBe('');
  });

  it('grants all permissions in Local-Only Mode (null member) and for Active CEO', () => {
    expect(canMember(null, 'canDeleteTransaction')).toBe(true);
    const ceo = makeMember({ role: 'CEO', canDeleteTransaction: false });
    expect(canMember(ceo, 'canDeleteTransaction')).toBe(true);
    expect(canMember(ceo, 'canViewAuditLog')).toBe(true);
  });

  it('blocks PENDING and SUSPENDED members completely even if boolean toggles are true', () => {
    const pending = makeMember({ status: 'PENDING', ...ROLE_PRESETS.ACCOUNTANT });
    const suspended = makeMember({ status: 'SUSPENDED', ...ROLE_PRESETS.ACCOUNTANT });
    expect(canMember(pending, 'canAddTransaction')).toBe(false);
    expect(canMember(suspended, 'canAddTransaction')).toBe(false);
    expect(canMember(suspended, 'canViewAuditLog')).toBe(false);
  });

  it('enforces granular CEO toggles on active Accountant & Viewer', () => {
    const acc = makeMember({ role: 'ACCOUNTANT', ...ROLE_PRESETS.ACCOUNTANT });
    expect(canMember(acc, 'canAddTransaction')).toBe(true);
    expect(canMember(acc, 'canEditTransaction')).toBe(false);
    expect(canMember(acc, 'canDeleteTransaction')).toBe(false);

    const viewer = makeMember({ role: 'VIEWER', ...ROLE_PRESETS.VIEWER });
    expect(canMember(viewer, 'canAddTransaction')).toBe(false);
    expect(canMember(viewer, 'canExportBackup')).toBe(false);
  });

  it('computes clean Before -> After transaction diffs in Sorani Kurdish', () => {
    const diffs = computeTransactionDiff(
      { amount: 50000, currency: 'IQD', type: 'LENT', note: 'first' },
      { amount: 45000, currency: 'IQD', type: 'LENT', note: 'updated' },
      'ckb'
    );
    expect(diffs).toHaveLength(2);
    expect(diffs[0].beforeText).toBe('50,000 دینار');
    expect(diffs[0].afterText).toBe('45,000 دینار');
    expect(diffs[1].beforeText).toBe('first');
    expect(diffs[1].afterText).toBe('updated');
  });
});
