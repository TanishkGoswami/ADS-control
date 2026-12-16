import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MetaFundingService } from '../src/modules/meta-funding/meta-funding.service';

const actor = { userId: 'user-a', organizationId: 'org-a', role: 'ADS_MANAGER', sessionKind: 'EXTENSION' as const, deviceId: 'device-a' };

function observationHarness(overrides: { mismatch?: boolean; refreshFails?: boolean } = {}) {
  const events: any[] = [];
  const reservation = { status: 'ACTIVE' };
  const session: any = {
    id: 'session-a', organizationId: actor.organizationId, actorUserId: actor.userId,
    selectedAdAccountId: 'account-a', selectedAmountMinor: 10000n, operationalState: 'MAPPED',
    financialReviewState: 'UNVERIFIED', expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    selectedAdAccount: { metaAdAccountId: '123456789' }, reservation, events
  };
  const tx: any = {
    metaTopupSession: {
      findFirst: async ({ where }: any) => where.id === session.id && where.organizationId === session.organizationId ? session : null,
      findMany: async ({ where }: any) => (
        session.operationalState === where.operationalState
        && (!where.expiresAt?.lte || session.expiresAt <= where.expiresAt.lte)
      ) ? [session] : [],
      update: async ({ data }: any) => Object.assign(session, data),
      updateMany: async ({ where, data }: any) => {
        if (where.id === session.id && session.operationalState === where.operationalState) {
          Object.assign(session, data);
          return { count: 1 };
        }
        return { count: 0 };
      }
    },
    metaTopupEvent: {
      findUnique: async ({ where }: any) => events.find((event) => event.idempotencyKey === where.organizationId_idempotencyKey.idempotencyKey) || null,
      aggregate: async () => ({ _max: { sequence: events.length || null } }),
      create: async ({ data }: any) => { events.push(data); return data; }
    },
    topupReservation: { update: async ({ data }: any) => Object.assign(reservation, data) },
    auditLog: { create: async () => ({}) }
  };
  const prisma: any = { ...tx, $transaction: async (value: any) => typeof value === 'function' ? value(tx) : Promise.all(value) };
  const meta: any = { refreshAdAccount: async () => { if (overrides.refreshFails) throw new Error('provider failed'); return { metaAdAccountId: '123456789' }; } };
  const reconciliation: any = { reconcileAdAccount: async () => ({ id: 'snapshot-a' }) };
  return { service: new MetaFundingService(prisma, meta, reconciliation), session, reservation, events };
}

describe('Meta Funding service', () => {
  it('records one success observation and makes duplicate evidence idempotent', async () => {
    const { service, session, events } = observationHarness();
    const input = { idempotencyKey: 'observe-0001', observedAmountMinor: '10000', visibleMetaAccountId: '123456789', detectorVersion: '1.0.0' };
    await service.observeSuccess(actor, session.id, input);
    assert.equal(session.operationalState, 'UI_OBSERVED');
    assert.equal(events.filter((event) => event.eventType === 'UI_SUCCESS_OBSERVED').length, 1);
    await service.observeSuccess(actor, session.id, input);
    assert.equal(events.filter((event) => event.eventType === 'UI_SUCCESS_OBSERVED').length, 1);
  });

  it('routes amount mismatch and targeted verification failure to review', async () => {
    const { service, session, events } = observationHarness({ refreshFails: true });
    await service.observeSuccess(actor, session.id, { idempotencyKey: 'observe-0002', observedAmountMinor: '9999', visibleMetaAccountId: '123456789' });
    assert.equal(session.operationalState, 'REVIEW_REQUIRED');
    assert.ok(events.some((event) => event.eventType === 'TARGETED_VERIFICATION_FAILED'));
  });

  it('confirms or rejects only through a finance reviewer and releases rejected reservations', async () => {
    const denied = observationHarness(); denied.session.operationalState = 'UI_OBSERVED';
    await assert.rejects(() => denied.service.review(actor, denied.session.id, { decision: 'CONFIRM' }), ForbiddenException);
    const allowed = observationHarness(); allowed.session.operationalState = 'UI_OBSERVED';
    await allowed.service.review({ ...actor, role: 'FINANCE', sessionKind: 'WEB' }, allowed.session.id, { decision: 'REJECT', reason: 'Amount not visible in Meta' });
    assert.equal(allowed.session.financialReviewState, 'REJECTED');
    assert.equal(allowed.reservation.status, 'RELEASED');
  });

  it('cancellation and expiry release active reservations', async () => {
    const cancelled = observationHarness();
    await cancelled.service.closeSession(actor, cancelled.session.id);
    assert.equal(cancelled.session.operationalState, 'CANCELLED');
    assert.equal(cancelled.reservation.status, 'RELEASED');
    const expired = observationHarness();
    await expired.service.closeSession(actor, expired.session.id, true);
    assert.equal(expired.session.operationalState, 'EXPIRED');
    assert.equal(expired.reservation.status, 'EXPIRED');
  });

  it('OTP failure immediately cancels the mapped session and releases the reservation', async () => {
    const { service, session, reservation, events } = observationHarness();
    await service.observeOtp(actor, session.id, {
      idempotencyKey: 'otp-fail-0001',
      otpVerificationState: 'FAILED',
      paymentMethod: 'CARD',
      cardLast4: '4242',
      paymentInstrumentLabel: 'Visa •••• 4242'
    });
    assert.equal(session.operationalState, 'CANCELLED');
    assert.equal(reservation.status, 'RELEASED');
    assert.ok(events.some((event) => event.eventType === 'OTP_VERIFICATION_FAILED'));
  });

  it('expireStaleSessions automatically expires timed-out MAPPED sessions and releases reservations', async () => {
    const { service, session, reservation, events } = observationHarness();
    session.expiresAt = new Date(Date.now() - 60_000);
    const count = await service.expireStaleSessions(actor.organizationId);
    assert.equal(count, 1);
    assert.equal(session.operationalState, 'EXPIRED');
    assert.equal(reservation.status, 'EXPIRED');
    assert.ok(events.some((event) => event.eventType === 'TOPUP_EXPIRED'));
  });

  it('DIRECT_CAPTURE creates an auto FundLot for the exact Meta amount and voids it on cancel', async () => {
    const events: any[] = [];
    let autoLot: any = null;
    let createdSession: any = null;
    let createdReservation: any = null;
    const tx: any = {
      adAccount: {
        findFirst: async () => ({ id: 'account-a', organizationId: actor.organizationId, metaAdAccountId: '123456789', currencyCode: 'INR' })
      },
      fundLot: {
        create: async ({ data }: any) => { autoLot = { id: 'lot-auto-1', ...data }; return autoLot; },
        updateMany: async ({ where, data }: any) => {
          if (autoLot && where.id === autoLot.id && autoLot.lotCode.startsWith('AUTO-')) {
            Object.assign(autoLot, data);
            return { count: 1 };
          }
          return { count: 0 };
        }
      },
      metaTopupSession: {
        findUnique: async () => null,
        findFirst: async () => createdSession ? { ...createdSession, reservation: createdReservation, events } : null,
        create: async ({ data }: any) => { createdSession = { id: 'session-direct-1', ...data }; return createdSession; },
        update: async ({ data }: any) => Object.assign(createdSession, data)
      },
      topupReservation: {
        create: async ({ data }: any) => { createdReservation = { id: 'res-1', ...data }; return createdReservation; },
        update: async ({ data }: any) => Object.assign(createdReservation, data)
      },
      metaTopupEvent: {
        aggregate: async () => ({ _max: { sequence: events.length || null } }),
        create: async ({ data }: any) => { events.push(data); return data; }
      },
      auditLog: { create: async () => ({}) }
    };
    const prisma: any = { ...tx, $transaction: async (fn: any) => fn(tx) };
    const service = new MetaFundingService(prisma, {} as any, {} as any);

    const mapped: any = await service.mapTopup(actor, {
      idempotencyKey: 'direct-capture-0001',
      selectedAdAccountId: 'account-a',
      detectedAmountMinor: '1180000',
      selectedAmountMinor: '1180000',
      currencyCode: 'INR',
      fundingSourceType: 'DIRECT_CAPTURE',
      ownerType: 'AGENCY',
      detectedMetaAccountId: '123456789',
      visibleMetaAccountId: '123456789',
      detectorVersion: 'fixture-v2',
      paymentMethod: 'UPI_QR'
    });
    assert.equal(mapped.fundingSourceType, 'DIRECT_CAPTURE');
    assert.equal(autoLot.initialAmountMinor, 1180000n);
    assert.equal(autoLot.status, 'ALLOCATED');
    assert.equal(autoLot.ownerType, 'AGENCY');

    await service.closeSession(actor, createdSession.id);
    assert.equal(createdSession.operationalState, 'CANCELLED');
    assert.equal(createdReservation.status, 'RELEASED');
    assert.equal(autoLot.status, 'REFUNDED');
    assert.equal(autoLot.currentAmountMinor, 0n);
  });

  it('contains no ledger dependency or ledger mutation call', () => {
    const source = readFileSync(new URL('../src/modules/meta-funding/meta-funding.service.ts', import.meta.url), 'utf8');
    assert.equal(source.includes('LedgerService'), false);
    assert.equal(source.includes('financialLedgerTransaction'), false);
    assert.equal(source.includes('postTransaction'), false);
  });
});

