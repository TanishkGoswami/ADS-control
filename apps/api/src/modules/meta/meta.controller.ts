import { Body, Controller, ForbiddenException, Get, Post, Delete, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { AuthPrincipal } from '@ads-control/shared';
import { CurrentActor } from '../../common/current-actor.decorator';
import { MetaService } from './meta.service';
import { ConnectMetaTokenDto } from './dto/connect-meta-token.dto';

@ApiTags('Meta Assets')
@Controller('api/v1/meta')
export class MetaController {
  constructor(private readonly metaService: MetaService) {}

  private connectionOwner(actor: AuthPrincipal) {
    if (actor.sessionKind !== 'WEB' || !['ADMIN', 'ADS_MANAGER'].includes(actor.role)) {
      throw new ForbiddenException('Admin or Ads Manager access required');
    }
    return actor.role === 'ADS_MANAGER' ? actor.userId : undefined;
  }

  @Get('connections')
  @ApiOperation({ summary: 'Get Meta connections hierarchy' })
  async getConnections(@CurrentActor() actor: AuthPrincipal) {
    return this.metaService.getConnections(actor.organizationId, this.connectionOwner(actor));
  }

  @Post('connections/token')
  @ApiOperation({ summary: 'Connect Meta assets directly using a validated Meta System User or Graph API Access Token' })
  async connectWithToken(@Body() dto: ConnectMetaTokenDto, @CurrentActor() actor: AuthPrincipal) {
    this.connectionOwner(actor);
    // Ads Managers always own connections they create (and Admins always have org-wide access).
    // Admins may assign to a specific Ads Manager OR grant access to all active Ads Managers at once.
    const ownerUserId = actor.role === 'ADMIN' ? (dto.userId?.trim() || actor.userId) : actor.userId;
    const grantAllAdsManagers = actor.role === 'ADMIN' && Boolean(dto.grantAllAdsManagers);
    return this.metaService.connectWithAccessToken(
      actor.organizationId,
      ownerUserId,
      dto.accessToken,
      dto.label,
      grantAllAdsManagers
    );
  }

  @Post('connections/:id/disconnect')
  @ApiOperation({ summary: 'Disconnect Meta connection and remove user account bindings' })
  async disconnectConnection(@Param('id') id: string, @CurrentActor() actor: AuthPrincipal) {
    return this.metaService.disconnectConnection(id, actor.organizationId, this.connectionOwner(actor));
  }

  @Delete('connections/:id')
  @ApiOperation({ summary: 'Permanently remove Meta connection record' })
  async deleteConnection(@Param('id') id: string, @CurrentActor() actor: AuthPrincipal) {
    return this.metaService.deleteConnection(id, actor.organizationId, this.connectionOwner(actor));
  }

  @Get('accounts')
  @ApiOperation({ summary: 'Get all Ad Accounts (scoped by userId if Ads Manager, or global if Admin)' })
  async getAdAccounts(
    @Query('organizationId') organizationId: string,
    @Query('userId') userId?: string
  ) {
    const orgId = organizationId || 'org-1';
    return this.metaService.getAdAccounts(orgId, userId);
  }

  @Get('accounts/:id')
  @ApiOperation({ summary: 'Get detailed Ad Account with fund lot breakdown' })
  async getAdAccountDetails(@Param('id') id: string) {
    return this.metaService.getAdAccountDetails(id);
  }

  @Get('accounts/:id/campaigns')
  @ApiOperation({ summary: 'List live Meta campaigns and budgets for a specific Ad Account' })
  async getAdAccountCampaigns(@Param('id') id: string, @CurrentActor() actor: AuthPrincipal) {
    return this.metaService.getAdAccountCampaigns(actor, id);
  }

  @Get('accounts/:id/campaigns/report')
  @ApiOperation({ summary: 'Get campaign spend, budget, and ad account funds added/available for a custom date range' })
  async getCampaignSpendReport(
    @Param('id') id: string,
    @CurrentActor() actor: AuthPrincipal,
    @Query('campaignId') campaignId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.metaService.getCampaignSpendReport(actor, id, { campaignId, from, to });
  }

  @Post('sync')
  @ApiOperation({ summary: 'Trigger Meta sync job for organization and user' })
  async syncMeta(
    @Query('organizationId') organizationId: string,
    @Query('userId') userId?: string
  ) {
    const orgId = organizationId || 'org-1';
    return this.metaService.syncMetaAssets(orgId, userId);
  }

  @Get('webhooks')
  @ApiOperation({ summary: 'Meta Webhook Verification Endpoint' })
  verifyWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string
  ) {
    const verifiedChallenge = this.metaService.verifyWebhook(mode, token, challenge);
    if (verifiedChallenge) {
      return verifiedChallenge;
    }
    return 'Invalid verification token';
  }

  @Get('oauth/url')
  @ApiOperation({ summary: 'Get Facebook Login for Business OAuth URL' })
  getOAuthUrl(
    @Query('redirectUri') redirectUri: string,
    @CurrentActor() actor: AuthPrincipal,
    @Query('state') state?: string
  ) {
    this.connectionOwner(actor);
    return this.metaService.getOAuthUrl(redirectUri || 'http://localhost:3000/auth/meta/callback', state);
  }

  @Post('oauth/exchange')
  @ApiOperation({ summary: 'Exchange Meta authorization code for 60-day token and sync' })
  async exchangeOAuthCode(
    @Query('code') code: string,
    @Query('redirectUri') redirectUri: string,
    @CurrentActor() actor: AuthPrincipal
  ) {
    this.connectionOwner(actor);
    return this.metaService.exchangeOAuthCode(code, redirectUri || 'http://localhost:3000/auth/meta/callback', actor.organizationId, actor.userId);
  }

  @Post('webhooks')
  @ApiOperation({ summary: 'Meta Webhook Ingestion Endpoint' })
  async receiveWebhook(@Query() query: any, @Param() params: any) {
    return this.metaService.processWebhookEvent({ query, params });
  }
}
