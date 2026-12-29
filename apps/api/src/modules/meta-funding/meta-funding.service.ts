import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { AuthPrincipal } from '@ads-control/shared';
import { FinancialReviewState, FundingRequestStatus, TopupOperationalState, TopupReservationStatus } from '@ads-control/shared';
import { Prisma, type PrismaClient } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache/cache.service';
import { MetaService } from '../meta/meta.service';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import type { ActivityQueryDto, CreateFundingRequestDto, MapTopupDto, ObserveOtpStateDto, ObserveTopupDto, ReviewTopupDto } from './dto/meta-funding.dto';

type Tx = Prisma.TransactionClient;
const ACTIVE_LOT_STATES = ['AVAILABLE', 'ALLOCATED'];
const SESSION_TTL_MS = 30 * 60 * 1000;
const EXPIRY_SWEEP_MS = 2 * 60 * 1000;

@Injectable()
export class MetaFundingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MetaFundingService.name);
  private expiryTimer: NodeJS.Timeout | null = null;
  private readonly lastSweepByOrg = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly meta: MetaService,
    private readonly reconciliation: ReconciliationService,
    @Optional() @Inject(CacheService) private readonly cache?: CacheService
  ) {}

  private cached<T>(key: string, fetcher: () => Promise<T>, ttlSeconds: number): Promise<T> {
    if (typeof this.cache?.wrap === 'function') {
      return this.cache.wrap(key, fetcher, ttlSeconds);
    }
    return fetcher();
  }

  private async invalidateFundingCache(organizationId?: string, opts?: { includeAuth?: boolean }): Promise<void> {
    if (typeof this.cache?.delPattern !== 'function') return;
    const prefix = organizationId ? `meta-funding:${organizationId}` : 'meta-funding:*';
    if (opts?.includeAuth) {
      await Promise.all([
        this.cache.delPattern(`${prefix}:devices:*`),
        this.cache.delPattern('auth:*')
      ]);
      return;
    }
    // Payment/request writes only change activity, eligibility, and requests — keep accounts & owners warm in Redis!
    await Promise.all([
      this.cache.delPattern(`${prefix}:activity:*`),
      this.cache.delPattern(`${prefix}:eligibility:*`),
      this.cache.delPattern(`${prefix}:requests*`)
    ]);
  }

  private scheduleExpirySweep(organizationId: string): void {
    const now = Date.now();
    const last = this.lastSweepByOrg.get(organizationId) || 0;
    if (now - last < 60_000) return;
    this.lastSweepByOrg.set(organizationId, now);
    void this.expireStaleSessions(organizationId).catch(() => {});
  }

  onModuleInit() {
    this.expiryTimer = setInterval(() => {
      void this.expireStaleSessions().catch((error) => {
        this.logger.warn(`Stale top-up expiry sweep failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, EXPIRY_SWEEP_MS);
    this.expiryTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  /**
   * Automatically expire stale MAPPED sessions whose 30-min TTL has elapsed
   * and release their ACTIVE reservations back to their FundLots.
   */
  async expireStaleSessions(organizationId?: string): Promise<number> {
    if (typeof this.prisma.metaTopupSession?.findMany !== 'function') return 0;
    const now = new Date();
    const stale = await this.prisma.metaTopupSession.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        operationalState: TopupOperationalState.MAPPED,
        financialReviewState: FinancialReviewState.UNVERIFIED,
        expiresAt: { lte: now }
      },
      include: { reservation: true },
      take: 100
    });
    if (!stale.length) return 0;

    let expiredCount = 0;
    for (const session of stale) {
      try {
        const closed = await this.prisma.$transaction(async (tx) => {
          const updated = await tx.metaTopupSession.updateMany({
            where: { id: session.id, operationalState: TopupOperationalState.MAPPED, expiresAt: { lte: now } },
            data: { operationalState: TopupOperationalState.EXPIRED }
          });
          if (!updated.count) return false;
          if (session.reservation?.status === TopupReservationStatus.ACTIVE) {
            await tx.topupReservation.update({
              where: { sessionId: session.id },
              data: { status: TopupReservationStatus.EXPIRED, releasedAt: now }
            });
          }
          await this.releaseAutoLotIfDirect(tx, session);
          const latest = await tx.metaTopupEvent.aggregate({ where: { sessionId: session.id }, _max: { sequence: true } });
          await tx.metaTopupEvent.create({
            data: {
              organizationId: session.organizationId,
              sessionId: session.id,
              actorUserId: session.actorUserId,
              extensionDeviceId: session.extensionDeviceId,
              sequence: (latest._max.sequence ?? 0) + 1,
              eventType: 'TOPUP_EXPIRED',
              idempotencyKey: `expired:${session.id}`,
              metadataJson: { reason: 'Session timed out after 30 minutes; reservation released automatically.' } as Prisma.InputJsonValue
            }
          });
          await tx.auditLog.create({
            data: {
              organizationId: session.organizationId,
              actorUserId: session.actorUserId,
              action: 'TOPUP_EXPIRED',
              entityType: 'META_TOPUP_SESSION',
              entityId: session.id,
              newState: { automatic: true, releasedAt: now.toISOString() } as Prisma.InputJsonValue
            }
          });
          return true;
        });
        if (closed) expiredCount += 1;
      } catch (error: any) {
        if (error?.code !== 'P2002') {
          this.logger.warn(`Could not auto-expire session ${session.id}: ${error?.message || String(error)}`);
        }
      }
    }
    if (expiredCount > 0) {
      await this.invalidateFundingCache(organizationId);
    }
    return expiredCount;
  }

  async listOwners(actor: AuthPrincipal) {
    return this.cached(`meta-funding:${actor.organizationId}:owners`, async () => {
      const [clients, vendors] = await Promise.all([
        this.prisma.client.findMany({
          where: { organizationId: actor.organizationId, status: 'ACTIVE' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' }
        }),
        this.prisma.vendor.findMany({
          where: { organizationId: actor.organizationId, status: 'ACTIVE' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' }
        })
      ]);
      return {
        agency: { id: actor.organizationId, name: 'Agency Pool' },
        clients,
        vendors
      };
    }, 180);
  }

  async listAccounts(actor: AuthPrincipal) {
    return this.cached(`meta-funding:${actor.organizationId}:accounts:${actor.role}:${actor.userId}`, async () => {
      const accounts = await this.prisma.adAccount.findMany({
        where: {
          organizationId: actor.organizationId,
          currencyCode: 'INR',
          ...(['ADMIN', 'FINANCE'].includes(actor.role)
            ? {}
            : {
                OR: [
                  { userAccess: { some: { userId: actor.userId } } },
                  { businessPortfolio: { metaConnection: { userId: actor.userId } } },
                  { businessPortfolio: { userAccess: { some: { userId: actor.userId } } } }
                ]
              })
        },
        select: { id: true, metaAdAccountId: true, name: true, internalAlias: true, currencyCode: true, normalizedStatus: true },
        orderBy: { name: 'asc' }
      });
      return accounts.map((account) => ({ ...account, name: account.name.trim(), metaAdAccountId: this.metaId(account.metaAdAccountId) }));
    }, 180);
  }

  async createRequest(actor: AuthPrincipal, input: CreateFundingRequestDto) {
    const amount = this.amount(input.amountMinor);
    const lot = await this.prisma.fundLot.findFirst({ where: { id: input.fundLotId, organizationId: actor.organizationId } });
    if (!lot) throw new NotFoundException('Fund lot not found');
    this.assertEligibleLot(lot, input.currencyCode);
    if (input.targetAdAccountId) await this.assertAccountAccess(this.prisma, actor, input.targetAdAccountId);
    if (lot.locationAdAccountId && input.targetAdAccountId && lot.locationAdAccountId !== input.targetAdAccountId) {
      throw new ConflictException('The selected fund lot is allocated to another Ad Account');
    }
    const targetAdAccountId = lot.locationAdAccountId || input.targetAdAccountId;
    const request = await this.prisma.fundingRequest.create({ data: {
      organizationId: actor.organizationId, referenceCode: `FR-${Date.now()}-${randomUUID().slice(0, 6)}`,
      createdByUserId: actor.userId, fundLotId: lot.id, targetAdAccountId,
      amountMinor: amount, currencyCode: 'INR', purpose: input.purpose.trim(), status: FundingRequestStatus.DRAFT
    }});
    await this.invalidateFundingCache(actor.organizationId);
    return this.wire(request);
  }

  async listEligibility(actor: AuthPrincipal, accountId?: string) {
    this.scheduleExpirySweep(actor.organizationId);
    return this.cached(`meta-funding:${actor.organizationId}:eligibility:${actor.role}:${actor.userId}:${accountId || 'ALL'}`, async () => {
      if (accountId) await this.assertAccountAccess(this.prisma, actor, accountId);
      const now = new Date();
      const [lots, reservations] = await Promise.all([
        this.prisma.fundLot.findMany({
          where: {
            organizationId: actor.organizationId,
            currencyCode: 'INR',
            status: { in: ACTIVE_LOT_STATES },
            ...(accountId ? { locationAdAccountId: accountId } : {})
          },
          include: { locationAdAccount: { select: { id: true, name: true, metaAdAccountId: true } } },
          orderBy: { createdAt: 'desc' }
        }),
        this.prisma.topupReservation.groupBy({
          by: ['fundLotId'],
          where: { organizationId: actor.organizationId, status: TopupReservationStatus.ACTIVE, expiresAt: { gt: now } },
          _sum: { amountMinor: true }
        })
      ]);
      const reserved = new Map(reservations.map((item) => [item.fundLotId, item._sum.amountMinor ?? 0n]));
      return lots.map((lot) => ({ ...this.wire(lot), availableAmountMinor: (lot.currentAmountMinor - (reserved.get(lot.id) ?? 0n)).toString() }));
    }, 30);
  }

  async listRequests(actor: AuthPrincipal) {
    return this.cached(`meta-funding:${actor.organizationId}:requests`, async () => {
      const requests = await this.prisma.fundingRequest.findMany({ where: { organizationId: actor.organizationId }, include: { fundLot: true, targetAdAccount: true }, orderBy: { createdAt: 'desc' } });
      return requests.map((request) => this.wire(request));
    }, 120);
  }

  async listDevices(actor: AuthPrincipal) {
    return this.cached(`meta-funding:${actor.organizationId}:devices:${actor.role === 'ADMIN' ? 'ALL' : actor.userId}`, async () => {
      const devices = await this.prisma.extensionDevice.findMany({ where: { organizationId: actor.organizationId, ...(actor.role === 'ADMIN' ? {} : { userId: actor.userId }) }, select: { id: true, userId: true, name: true, version: true, expiresAt: true, revokedAt: true, lastSeenAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
      return devices;
    }, 120);
  }

  async approveRequest(actor: AuthPrincipal, id: string) {
    this.assertReviewer(actor);
    const wired = await this.prisma.$transaction(async (tx) => {
      const request = await tx.fundingRequest.findFirst({ where: { id, organizationId: actor.organizationId }, include: { fundLot: true } });
      if (!request) throw new NotFoundException('Funding request not found');
      if (request.status !== FundingRequestStatus.DRAFT) throw new ConflictException('Only draft requests can be approved');
      this.assertEligibleLot(request.fundLot, request.currencyCode);
      const aggregate = await tx.topupReservation.aggregate({ where: { fundLotId: request.fundLotId, status: TopupReservationStatus.ACTIVE, expiresAt: { gt: new Date() } }, _sum: { amountMinor: true } });
      if (request.fundLot.currentAmountMinor - (aggregate._sum.amountMinor ?? 0n) < request.amountMinor) throw new ConflictException('Insufficient available fund balance');
      const updated = await tx.fundingRequest.update({ where: { id }, data: { status: FundingRequestStatus.APPROVED, approvedByUserId: actor.userId, approvedAt: new Date() } });
      await this.audit(tx, actor, 'FUNDING_REQUEST_APPROVED', 'FUNDING_REQUEST', id, { referenceCode: request.referenceCode });
      return this.wire(updated);
    });
    await this.invalidateFundingCache(actor.organizationId);
    return wired;
  }

  async cancelRequest(actor: AuthPrincipal, id: string, reason?: string) {
    const wired = await this.prisma.$transaction(async (tx) => {
      const request = await tx.fundingRequest.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!request) throw new NotFoundException('Funding request not found');
      if (![FundingRequestStatus.DRAFT, FundingRequestStatus.APPROVED, FundingRequestStatus.READY].includes(request.status as FundingRequestStatus)) throw new ConflictException('Funding request cannot be cancelled');
      const active = await tx.topupReservation.count({ where: { fundingRequestId: id, status: TopupReservationStatus.ACTIVE, expiresAt: { gt: new Date() } } });
      if (active) throw new ConflictException('Funding request has an active reservation');
      const updated = await tx.fundingRequest.update({ where: { id }, data: { status: FundingRequestStatus.CANCELLED, cancelledAt: new Date() } });
      await this.audit(tx, actor, 'FUNDING_REQUEST_CANCELLED', 'FUNDING_REQUEST', id, { reason: this.clean(reason) });
      return this.wire(updated);
    });
    await this.invalidateFundingCache(actor.organizationId);
    return wired;
  }

  async mapTopup(actor: AuthPrincipal, input: MapTopupDto) {
    const amount = this.amount(input.selectedAmountMinor);
    if (input.currencyCode !== 'INR') throw new BadRequestException('Only INR is supported');
    const fingerprint = this.fingerprint({ organizationId: actor.organizationId, ...input });
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const replay = await tx.metaTopupSession.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: input.idempotencyKey } }, include: { reservation: true } });
          if (replay) {
            if (replay.idempotencyFingerprint !== fingerprint) throw new ConflictException('Idempotency key was already used for different input');
            return this.wire(replay);
          }
          const account = await this.assertAccountAccess(tx, actor, input.selectedAdAccountId);
          if (input.detectedAdAccountId && input.detectedAdAccountId !== input.selectedAdAccountId) throw new ConflictException('Detected and selected Ad Accounts do not match');
          if (input.detectedMetaAccountId && this.metaId(input.detectedMetaAccountId) !== this.metaId(account.metaAdAccountId)) throw new ConflictException('Detected Meta account does not match selected account');
          if (input.visibleMetaAccountId && this.metaId(input.visibleMetaAccountId) !== this.metaId(account.metaAdAccountId)) throw new ConflictException('Visible Meta account does not match selected account');
          let request: any = null;
          let lot: any = null;
          let ownerMeta: { ownerType?: string; ownerName?: string } = {};
          if (input.fundingSourceType === 'DIRECT_CAPTURE') {
            if (input.fundingRequestId || input.fundLotId) {
              throw new BadRequestException('Direct capture does not accept fundingRequestId or fundLotId');
            }
            const ownerType = input.ownerType || 'AGENCY';
            let ownerId = actor.organizationId;
            let ownerName = 'Agency Pool';
            if (ownerType === 'CLIENT') {
              if (!input.ownerId) throw new BadRequestException('Select a client for client direct capture');
              const client = await tx.client.findFirst({ where: { id: input.ownerId, organizationId: actor.organizationId }, select: { id: true, name: true } });
              if (!client) throw new NotFoundException('Client not found');
              ownerId = client.id;
              ownerName = client.name;
            } else if (ownerType === 'VENDOR') {
              if (!input.ownerId) throw new BadRequestException('Select a vendor for vendor direct capture');
              const vendor = await tx.vendor.findFirst({ where: { id: input.ownerId, organizationId: actor.organizationId }, select: { id: true, name: true } });
              if (!vendor) throw new NotFoundException('Vendor not found');
              ownerId = vendor.id;
              ownerName = vendor.name;
            }
            lot = await tx.fundLot.create({
              data: {
                organizationId: actor.organizationId,
                lotCode: `AUTO-${Date.now()}-${randomUUID().slice(0, 6)}`,
                ownerType,
                ownerId,
                initialAmountMinor: amount,
                currentAmountMinor: amount,
                status: 'ALLOCATED',
                locationAdAccountId: account.id,
                currencyCode: 'INR'
              }
            });
            ownerMeta = { ownerType, ownerName };
          } else {
            let lotId = input.fundLotId;
            if (input.fundingSourceType === 'FUNDING_REQUEST') {
              if (!input.fundingRequestId || input.fundLotId) throw new BadRequestException('A funding request source requires only fundingRequestId');
              request = await tx.fundingRequest.findFirst({ where: { id: input.fundingRequestId, organizationId: actor.organizationId }, include: { fundLot: true } });
              if (!request) throw new NotFoundException('Funding request not found');
              if (![FundingRequestStatus.APPROVED, FundingRequestStatus.READY].includes(request.status)) throw new ConflictException('Funding request is not approved');
              if (request.amountMinor !== amount) throw new ConflictException('Mapped amount does not match funding request');
              if (request.targetAdAccountId && request.targetAdAccountId !== account.id) throw new ConflictException('Funding request targets another Ad Account');
              lotId = request.fundLotId;
            } else if (!lotId || input.fundingRequestId) throw new BadRequestException('A direct Fund Lot source requires only fundLotId');
            lot = request?.fundLot ?? await tx.fundLot.findFirst({ where: { id: lotId, organizationId: actor.organizationId } });
            if (!lot) throw new NotFoundException('Fund lot not found');
            this.assertEligibleLot(lot, input.currencyCode);
            if (lot.locationAdAccountId !== account.id) {
              throw new ConflictException('This funding source is allocated to another Ad Account');
            }
            const aggregate = await tx.topupReservation.aggregate({ where: { fundLotId: lot.id, status: TopupReservationStatus.ACTIVE, expiresAt: { gt: new Date() } }, _sum: { amountMinor: true } });
            if (lot.currentAmountMinor - (aggregate._sum.amountMinor ?? 0n) < amount) throw new ConflictException('Insufficient available fund balance');
          }
          const session = await tx.metaTopupSession.create({ data: {
            organizationId: actor.organizationId, actorUserId: actor.userId, extensionDeviceId: actor.deviceId,
            fundingRequestId: request?.id, fundLotId: lot.id, detectedAdAccountId: input.detectedAdAccountId,
            selectedAdAccountId: account.id, detectedMetaAccountId: input.detectedMetaAccountId,
            visibleMetaAccountId: input.visibleMetaAccountId, idempotencyKey: input.idempotencyKey,
            idempotencyFingerprint: fingerprint, detectedAmountMinor: input.detectedAmountMinor ? this.amount(input.detectedAmountMinor) : undefined,
            selectedAmountMinor: amount, detectedCurrencyCode: input.currencyCode, selectedCurrencyCode: 'INR',
            fundingSourceType: input.fundingSourceType, confidence: this.confidence(input, account.metaAdAccountId),
            operationalState: TopupOperationalState.MAPPED, financialReviewState: FinancialReviewState.UNVERIFIED,
            detectorVersion: input.detectorVersion, expiresAt: new Date(Date.now() + SESSION_TTL_MS)
          }});
          await tx.topupReservation.create({ data: { organizationId: actor.organizationId, sessionId: session.id, fundLotId: lot.id, fundingRequestId: request?.id, amountMinor: amount, currencyCode: 'INR', status: TopupReservationStatus.ACTIVE, expiresAt: session.expiresAt } });
          const paymentMeta = { ...this.sanitizePaymentMeta(input), ...ownerMeta };
          await this.event(tx, actor, session.id, 'TOPUP_MAPPED', input.idempotencyKey, { accountId: this.metaId(account.metaAdAccountId), amountMinor: amount.toString(), confidence: session.confidence, ...paymentMeta });
          await this.audit(tx, actor, 'TOPUP_MAPPED', 'META_TOPUP_SESSION', session.id, { accountId: this.metaId(account.metaAdAccountId), amountMinor: amount.toString(), ...paymentMeta });
          return this.wire({ ...session, paymentMeta });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15000 }).then(async (mapped) => {
          await this.invalidateFundingCache(actor.organizationId);
          return mapped;
        });
      } catch (error: any) {
        if (error?.code === 'P2034' && attempt < 2) continue;
        if (error?.code === 'P2002') {
          const replay = await this.prisma.metaTopupSession.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: input.idempotencyKey } } });
          if (replay?.idempotencyFingerprint === fingerprint) return this.wire(replay);
          throw new ConflictException('Idempotency key was already used for different input');
        }
        throw error;
      }
    }
    throw new ConflictException('Concurrent mapping conflict; retry the request');
  }

  async observeOtp(actor: AuthPrincipal, sessionId: string, input: ObserveOtpStateDto) {
    const paymentMeta = this.sanitizePaymentMeta(input);
    return this.prisma.$transaction(async (tx) => {
      const session = await tx.metaTopupSession.findFirst({ where: { id: sessionId, organizationId: actor.organizationId }, include: { reservation: true } });
      if (!session) throw new NotFoundException('Top-up session not found');
      const existing = await tx.metaTopupEvent.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: input.idempotencyKey } } });
      if (existing) {
        if (existing.sessionId !== session.id) throw new ConflictException('Idempotency key belongs to another top-up session');
        return this.getSession(actor, sessionId, tx);
      }
      if (session.operationalState !== TopupOperationalState.MAPPED) {
        return this.getSession(actor, sessionId, tx);
      }
      const failed = input.otpVerificationState === 'FAILED';
      const eventType = failed ? 'OTP_VERIFICATION_FAILED' : 'OTP_CHALLENGE_OBSERVED';
      if (failed) {
        await tx.metaTopupSession.update({ where: { id: session.id }, data: { operationalState: TopupOperationalState.CANCELLED } });
        if (session.reservation?.status === TopupReservationStatus.ACTIVE) {
          await tx.topupReservation.update({
            where: { sessionId: session.id },
            data: { status: TopupReservationStatus.RELEASED, releasedAt: new Date() }
          });
        }
        await this.releaseAutoLotIfDirect(tx, session);
      }
      await this.event(tx, actor, session.id, eventType, input.idempotencyKey, {
        ...paymentMeta,
        ...(failed ? { reservationReleased: true } : {}),
        ...(input.detectorVersion ? { detectorVersion: input.detectorVersion } : {})
      });
      await this.audit(tx, actor, eventType, 'META_TOPUP_SESSION', session.id, { ...paymentMeta, ...(failed ? { reservationReleased: true } : {}) });
      return this.getSession(actor, sessionId, tx);
    }).then(async (session) => {
      await this.invalidateFundingCache(actor.organizationId);
      return session;
    });
  }

  async observeSuccess(actor: AuthPrincipal, sessionId: string, input: ObserveTopupDto) {
    const paymentMeta = this.sanitizePaymentMeta(input);
    const result = await this.prisma.$transaction(async (tx) => {
      const session = await tx.metaTopupSession.findFirst({ where: { id: sessionId, organizationId: actor.organizationId }, include: { selectedAdAccount: true, reservation: true } });
      if (!session) throw new NotFoundException('Top-up session not found');
      const existing = await tx.metaTopupEvent.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: input.idempotencyKey } } });
      if (existing) {
        if (existing.sessionId !== session.id) throw new ConflictException('Idempotency key belongs to another top-up session');
        return { session, duplicate: true };
      }
      if (session.operationalState !== TopupOperationalState.MAPPED) throw new ConflictException('Only mapped sessions can observe success');
      const mismatch = (input.observedAmountMinor && this.amount(input.observedAmountMinor) !== session.selectedAmountMinor) || (input.visibleMetaAccountId && this.metaId(input.visibleMetaAccountId) !== this.metaId(session.selectedAdAccount?.metaAdAccountId));
      const state = mismatch ? TopupOperationalState.REVIEW_REQUIRED : TopupOperationalState.UI_OBSERVED;
      const updated = await tx.metaTopupSession.update({ where: { id: session.id }, data: { operationalState: state, financialReviewState: FinancialReviewState.UNVERIFIED, uiObservedAt: new Date() } });
      await this.event(tx, actor, session.id, 'UI_SUCCESS_OBSERVED', input.idempotencyKey, { amountMinor: input.observedAmountMinor, accountId: input.visibleMetaAccountId, mismatch: Boolean(mismatch), detectorVersion: input.detectorVersion, ...paymentMeta });
      await this.audit(tx, actor, 'TOPUP_UI_OBSERVED', 'META_TOPUP_SESSION', session.id, { mismatch: Boolean(mismatch), ...paymentMeta });
      return { session: { ...session, ...updated }, duplicate: false };
    });
    if (!result.duplicate && result.session.selectedAdAccountId) {
      try {
        const refreshed = await this.meta.refreshAdAccount(actor.organizationId, result.session.selectedAdAccountId);
        const snapshot = await this.reconciliation.reconcileAdAccount(actor.organizationId, result.session.selectedAdAccountId);
        await this.appendVerification(actor, sessionId, true, { accountId: refreshed.metaAdAccountId, snapshotId: snapshot.id });
      } catch {
        await this.appendVerification(actor, sessionId, false, {});
      }
    }
    await this.invalidateFundingCache(actor.organizationId);
    return this.getSession(actor, sessionId);
  }

  async review(actor: AuthPrincipal, sessionId: string, input: ReviewTopupDto) {
    this.assertReviewer(actor);
    const reviewed = await this.prisma.$transaction(async (tx) => {
      const session = await tx.metaTopupSession.findFirst({ where: { id: sessionId, organizationId: actor.organizationId }, include: { reservation: true } });
      if (!session || !session.reservation) throw new NotFoundException('Top-up session not found');
      if (![TopupOperationalState.UI_OBSERVED, TopupOperationalState.REVIEW_REQUIRED].includes(session.operationalState as TopupOperationalState)) throw new ConflictException('Session is not ready for review');
      if (session.financialReviewState !== FinancialReviewState.UNVERIFIED) throw new ConflictException('Session has already been reviewed');
      const confirmed = input.decision === 'CONFIRM';
      await tx.metaTopupSession.update({ where: { id: session.id }, data: { financialReviewState: confirmed ? FinancialReviewState.CONFIRMED : FinancialReviewState.REJECTED, reviewedAt: new Date() } });
      await tx.topupReservation.update({ where: { sessionId }, data: confirmed ? { status: TopupReservationStatus.CONFIRMED, confirmedAt: new Date() } : { status: TopupReservationStatus.RELEASED, releasedAt: new Date() } });
      if (!confirmed) await this.releaseAutoLotIfDirect(tx, session);
      await this.event(tx, actor, session.id, confirmed ? 'TOPUP_CONFIRMED' : 'TOPUP_REJECTED', `review:${session.id}:${input.decision}`, { reason: this.clean(input.reason) });
      await this.audit(tx, actor, confirmed ? 'TOPUP_CONFIRMED' : 'TOPUP_REJECTED', 'META_TOPUP_SESSION', session.id, { reason: this.clean(input.reason) });
      return this.getSession(actor, sessionId, tx);
    });
    await this.invalidateFundingCache(actor.organizationId);
    return reviewed;
  }

  async closeSession(actor: AuthPrincipal, sessionId: string, expired = false) {
    const closed = await this.prisma.$transaction(async (tx) => {
      const session = await tx.metaTopupSession.findFirst({ where: { id: sessionId, organizationId: actor.organizationId }, include: { reservation: true } });
      if (!session) throw new NotFoundException('Top-up session not found');
      if (session.actorUserId !== actor.userId && !['ADMIN', 'FINANCE'].includes(actor.role)) {
        throw new ForbiddenException('Only the operator or finance/admin can cancel this session');
      }
      if ([TopupOperationalState.CANCELLED, TopupOperationalState.EXPIRED].includes(session.operationalState as TopupOperationalState)) return this.wire(session);
      if (session.financialReviewState === FinancialReviewState.CONFIRMED) throw new ConflictException('Confirmed sessions cannot be closed');
      const state = expired ? TopupOperationalState.EXPIRED : TopupOperationalState.CANCELLED;
      await tx.metaTopupSession.update({ where: { id: session.id }, data: { operationalState: state } });
      if (session.reservation?.status === TopupReservationStatus.ACTIVE) await tx.topupReservation.update({ where: { sessionId }, data: { status: expired ? TopupReservationStatus.EXPIRED : TopupReservationStatus.RELEASED, releasedAt: new Date() } });
      await this.releaseAutoLotIfDirect(tx, session);
      await this.event(tx, actor, session.id, `TOPUP_${state}`, `${state.toLowerCase()}:${session.id}`, {});
      await this.audit(tx, actor, `TOPUP_${state}`, 'META_TOPUP_SESSION', session.id, {});
      return this.getSession(actor, sessionId, tx);
    });
    await this.invalidateFundingCache(actor.organizationId);
    return closed;
  }

  async getActivity(actor: AuthPrincipal, query: ActivityQueryDto) {
    this.scheduleExpirySweep(actor.organizationId);
    const page = Math.max(Number(query.page || 1), 1);
    const take = Math.min(Math.max(Number(query.pageSize || 25), 1), 100);
    const cacheKey = `meta-funding:${actor.organizationId}:activity:${JSON.stringify({
      page,
      take,
      status: query.status || '',
      reviewState: query.reviewState || '',
      accountId: query.accountId || '',
      source: query.source || '',
      readyForReview: query.readyForReview || '',
      from: query.from || '',
      to: query.to || '',
      search: query.search || ''
    })}`;

    return this.cached(cacheKey, async () => {
      const skip = (page - 1) * take;
      const createdAt = query.from || query.to ? {
        ...(query.from ? { gte: new Date(query.from) } : {}),
        ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {})
      } : undefined;
      const where: Prisma.MetaTopupSessionWhereInput = {
        organizationId: actor.organizationId,
        ...(query.status ? { operationalState: query.status } : {}),
        ...(query.reviewState ? { financialReviewState: query.reviewState } : {}),
        ...(query.accountId ? { selectedAdAccountId: query.accountId } : {}),
        ...(query.source ? { fundingSourceType: query.source } : {}),
        ...(query.readyForReview === 'true' ? { operationalState: { in: [TopupOperationalState.UI_OBSERVED, TopupOperationalState.REVIEW_REQUIRED] }, financialReviewState: FinancialReviewState.UNVERIFIED } : {}),
        ...(createdAt ? { createdAt } : {}),
        ...(query.search ? { OR: [
          { selectedAdAccount: { name: { contains: query.search, mode: 'insensitive' } } },
          { selectedAdAccount: { metaAdAccountId: { contains: query.search } } },
          { id: { contains: query.search, mode: 'insensitive' } },
          { actor: { name: { contains: query.search, mode: 'insensitive' } } },
          { actor: { email: { contains: query.search, mode: 'insensitive' } } },
          { extensionDevice: { name: { contains: query.search, mode: 'insensitive' } } }
        ] } : {})
      };
      const [items, total] = await this.prisma.$transaction([
        this.prisma.metaTopupSession.findMany({
          where,
          include: {
            selectedAdAccount: true,
            actor: { select: { id: true, name: true, email: true, role: true } },
            extensionDevice: { select: { id: true, name: true, version: true } },
            reservation: true,
            events: { orderBy: { sequence: 'asc' }, select: { eventType: true, metadataJson: true, sequence: true } }
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take
        }),
        this.prisma.metaTopupSession.count({ where })
      ]);
      return {
        items: items.map(({ events, ...item }) => this.wire({ ...item, paymentMeta: this.extractPaymentMeta(events) })),
        total,
        page,
        pageSize: take
      };
    }, 60);
  }

  async getSession(actor: AuthPrincipal, id: string, db: Tx | PrismaService = this.prisma) {
    const session = await db.metaTopupSession.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: {
        selectedAdAccount: true,
        actor: { select: { id: true, name: true, email: true, role: true } },
        extensionDevice: { select: { id: true, name: true, version: true } },
        reservation: true,
        events: { orderBy: { sequence: 'asc' } }
      }
    });
    if (!session) throw new NotFoundException('Top-up session not found');
    return this.wire({ ...session, paymentMeta: this.extractPaymentMeta(session.events) });
  }

  async revokeDevice(actor: AuthPrincipal, deviceId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.extensionDevice.updateMany({ where: { id: deviceId, organizationId: actor.organizationId, ...(actor.role === 'ADMIN' ? {} : { userId: actor.userId }), revokedAt: null }, data: { revokedAt: new Date() } });
      if (!changed.count) throw new NotFoundException('Extension device not found');
      await this.audit(tx, actor, 'EXTENSION_DEVICE_REVOKED', 'EXTENSION_DEVICE', deviceId, {});
      return { revoked: true };
    });
    await this.invalidateFundingCache(actor.organizationId, { includeAuth: true });
    return result;
  }

  private async appendVerification(actor: AuthPrincipal, sessionId: string, ok: boolean, metadata: Record<string, unknown>) {
    await this.prisma.$transaction(async (tx) => {
      const session = await tx.metaTopupSession.findFirst({ where: { id: sessionId, organizationId: actor.organizationId } });
      if (!session) return;
      if (!ok) await tx.metaTopupSession.update({ where: { id: sessionId }, data: { operationalState: TopupOperationalState.REVIEW_REQUIRED } });
      await this.event(tx, actor, sessionId, ok ? 'TARGETED_VERIFICATION_COMPLETED' : 'TARGETED_VERIFICATION_FAILED', `verify:${sessionId}`, metadata);
    }).catch((error: any) => { if (error?.code !== 'P2002') throw error; });
  }

  private async assertAccountAccess(db: Tx | PrismaService, actor: AuthPrincipal, adAccountId: string) {
    const account = await db.adAccount.findFirst({
      where: {
        id: adAccountId,
        organizationId: actor.organizationId,
        ...(['ADMIN', 'FINANCE'].includes(actor.role)
          ? {}
          : {
              OR: [
                { userAccess: { some: { userId: actor.userId } } },
                { businessPortfolio: { metaConnection: { userId: actor.userId } } },
                { businessPortfolio: { userAccess: { some: { userId: actor.userId } } } }
              ]
            })
      }
    });
    if (!account) throw new NotFoundException('Ad Account not found or unauthorized');
    if (account.currencyCode !== 'INR') throw new BadRequestException('Only INR Ad Accounts are supported');
    return account;
  }

  private assertEligibleLot(lot: { currencyCode: string; status: string }, currency: string) {
    if (lot.currencyCode !== 'INR' || currency !== 'INR') throw new BadRequestException('Only INR Fund Lots are supported');
    if (!ACTIVE_LOT_STATES.includes(lot.status)) throw new ConflictException('Fund lot is not eligible');
  }
  private assertReviewer(actor: AuthPrincipal) { if (!['ADMIN', 'FINANCE'].includes(actor.role)) throw new ForbiddenException('Finance review permission required'); }
  private amount(value: string) { try { const result = BigInt(value); if (result <= 0n) throw new Error(); return result; } catch { throw new BadRequestException('Amount must be a positive minor-unit integer'); } }
  private confidence(input: MapTopupDto, expected: string) { const canonical=this.metaId(expected); if ((input.detectedMetaAccountId && this.metaId(input.detectedMetaAccountId) !== canonical) || (input.visibleMetaAccountId && this.metaId(input.visibleMetaAccountId) !== canonical)) return 'BLOCKED'; return input.detectedMetaAccountId && input.visibleMetaAccountId ? 'HIGH' : input.detectedMetaAccountId || input.visibleMetaAccountId ? 'MEDIUM' : 'LOW'; }
  private metaId(value?: string | null) { return value?.replace(/^act_/i, '').replace(/\D/g, '') || ''; }
  private fingerprint(value: unknown) { return createHash('sha256').update(JSON.stringify(value, Object.keys(value as object).sort())).digest('hex'); }
  private sanitizePaymentMeta(input: { paymentMethod?: string; cardLast4?: string; paymentInstrumentLabel?: string; otpVerificationState?: string }) {
    const label = input.paymentInstrumentLabel?.trim().slice(0, 60);
    if (label && /\d{6,}/.test(label.replace(/[\s-]/g, ''))) {
      throw new BadRequestException('Payment instrument label must not contain card numbers or sensitive digits');
    }
    const cardLast4 = input.cardLast4 && /^\d{4}$/.test(input.cardLast4) ? input.cardLast4 : undefined;
    return {
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(cardLast4 ? { cardLast4 } : {}),
      ...(label ? { paymentInstrumentLabel: label } : {}),
      ...(input.otpVerificationState ? { otpVerificationState: input.otpVerificationState } : {})
    };
  }
  private async releaseAutoLotIfDirect(tx: Tx, session: { fundingSourceType?: string | null; fundLotId?: string | null }) {
    if (session.fundingSourceType !== 'DIRECT_CAPTURE' || !session.fundLotId) return;
    if (typeof tx.fundLot?.updateMany !== 'function') return;
    await tx.fundLot.updateMany({
      where: { id: session.fundLotId, lotCode: { startsWith: 'AUTO-' } },
      data: { status: 'REFUNDED', currentAmountMinor: 0n }
    });
  }
  private extractPaymentMeta(events?: Array<{ metadataJson?: unknown }>) {
    const meta: { paymentMethod: string | null; cardLast4: string | null; paymentInstrumentLabel: string | null; otpVerificationState: string | null; ownerType: string | null; ownerName: string | null } = {
      paymentMethod: null,
      cardLast4: null,
      paymentInstrumentLabel: null,
      otpVerificationState: null,
      ownerType: null,
      ownerName: null
    };
    for (const ev of events ?? []) {
      const json = ev?.metadataJson && typeof ev.metadataJson === 'object' ? (ev.metadataJson as Record<string, unknown>) : null;
      if (!json) continue;
      if (typeof json.paymentMethod === 'string') meta.paymentMethod = json.paymentMethod;
      if (typeof json.cardLast4 === 'string') meta.cardLast4 = json.cardLast4;
      if (typeof json.paymentInstrumentLabel === 'string') meta.paymentInstrumentLabel = json.paymentInstrumentLabel;
      if (typeof json.otpVerificationState === 'string') meta.otpVerificationState = json.otpVerificationState;
      if (typeof json.ownerType === 'string') meta.ownerType = json.ownerType;
      if (typeof json.ownerName === 'string') meta.ownerName = json.ownerName;
    }
    return meta;
  }
  private clean(value?: string) { return value?.trim().slice(0, 240) || undefined; }
  private wire<T>(value: T): T { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item)); }
  private async event(tx: Tx, actor: AuthPrincipal, sessionId: string, eventType: string, idempotencyKey: string, metadata: Record<string, unknown>) {
    const latest = await tx.metaTopupEvent.aggregate({ where: { sessionId }, _max: { sequence: true } });
    return tx.metaTopupEvent.create({ data: { organizationId: actor.organizationId, sessionId, actorUserId: actor.userId, extensionDeviceId: actor.deviceId, sequence: (latest._max.sequence ?? 0) + 1, eventType, idempotencyKey, metadataJson: metadata as Prisma.InputJsonValue } });
  }
  private audit(tx: Tx, actor: AuthPrincipal, action: string, entityType: string, entityId: string, newState: Record<string, unknown>) { return tx.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action, entityType, entityId, newState: newState as Prisma.InputJsonValue } }); }
}
