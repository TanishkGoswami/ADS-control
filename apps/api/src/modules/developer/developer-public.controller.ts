import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthPrincipal } from '@ads-control/shared';
import { CurrentActor } from '../../common/current-actor.decorator';
import { AllowApiKey, ApiScopes } from '../../common/api-key.decorators';
import { ClientsService } from '../clients/clients.service';
import { VendorsService } from '../vendors/vendors.service';
import { LedgerService } from '../ledger/ledger.service';
import { MetaService } from '../meta/meta.service';
import { AlertsService } from '../alerts/alerts.service';
import { ReconciliationService } from '../reconciliation/reconciliation.service';

@ApiTags('Developer Public API')
@Controller('api/v1/developer/public')
@AllowApiKey()
export class DeveloperPublicController {
  constructor(
    private readonly clients: ClientsService,
    private readonly vendors: VendorsService,
    private readonly ledger: LedgerService,
    private readonly meta: MetaService,
    private readonly alerts: AlertsService,
    private readonly reconciliation: ReconciliationService
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current API key context' })
  me(@CurrentActor() actor: AuthPrincipal) {
    return { organizationId: actor.organizationId, apiKeyId: actor.apiKeyId, scopes: actor.scopes || [], sessionKind: actor.sessionKind };
  }

  @Get('clients')
  @ApiScopes('clients:read')
  @ApiOperation({ summary: 'List clients' })
  listClients(@CurrentActor() actor: AuthPrincipal) {
    return this.clients.getClients(actor.organizationId, undefined, 'ADMIN');
  }

  @Get('vendors')
  @ApiScopes('vendors:read')
  @ApiOperation({ summary: 'List vendors' })
  listVendors(@CurrentActor() actor: AuthPrincipal) {
    return this.vendors.getVendors(actor.organizationId);
  }

  @Get('ledger/accounts')
  @ApiScopes('ledger:read')
  @ApiOperation({ summary: 'List ledger accounts' })
  ledgerAccounts(@CurrentActor() actor: AuthPrincipal) {
    return this.ledger.getAccounts(actor.organizationId);
  }

  @Get('ledger/transactions')
  @ApiScopes('ledger:read')
  @ApiOperation({ summary: 'List ledger transactions' })
  ledgerTransactions(@CurrentActor() actor: AuthPrincipal, @Query('limit') limit?: string) {
    return this.ledger.getTransactions(actor.organizationId, limit ? Number(limit) : 50);
  }

  @Get('meta/connections')
  @ApiScopes('meta:read')
  @ApiOperation({ summary: 'List Meta connections' })
  metaConnections(@CurrentActor() actor: AuthPrincipal) {
    return this.meta.getConnections(actor.organizationId);
  }

  @Get('meta/accounts')
  @ApiScopes('meta:read')
  @ApiOperation({ summary: 'List Meta ad accounts' })
  metaAccounts(@CurrentActor() actor: AuthPrincipal) {
    return this.meta.getAdAccounts(actor.organizationId);
  }

  @Get('alerts')
  @ApiScopes('alerts:read')
  @ApiOperation({ summary: 'List alerts' })
  alertsList(@CurrentActor() actor: AuthPrincipal) {
    return this.alerts.getAlerts(actor.organizationId);
  }

  @Get('reconciliation')
  @ApiScopes('reconciliation:read')
  @ApiOperation({ summary: 'List reconciliation snapshots' })
  reconciliationList(@CurrentActor() actor: AuthPrincipal) {
    return this.reconciliation.getLatestSnapshots(actor.organizationId);
  }
}
