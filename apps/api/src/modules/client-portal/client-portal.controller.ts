import { Body, Controller, Delete, Get, Header, Param, Post, Query, SetMetadata } from '@nestjs/common';
import { IsEmail, IsString, IsUUID, Matches, MinLength } from 'class-validator';
import type { AuthPrincipal } from '@ads-control/shared';
import { CurrentActor } from '../../common/current-actor.decorator';
import { ClientPortalService } from './client-portal.service';

class ClientCredentialsDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(12)
  password!: string;
}

class AssignCampaignDto {
  @IsUUID()
  adAccountId!: string;

  @IsString()
  @Matches(/^\d{5,30}$/)
  metaCampaignId!: string;
}

@Controller('api/v1/client-portal')
export class ClientPortalController {
  constructor(private readonly portal: ClientPortalService) {}

  @Get('overview')
  @Header('Cache-Control', 'no-store')
  @SetMetadata('auth:client-allowed', true)
  overview(
    @CurrentActor() actor: AuthPrincipal,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.portal.overview(actor, days, from, to);
  }

  @Get('clients/:id')
  @Header('Cache-Control', 'no-store')
  settings(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string) {
    return this.portal.settings(actor, id);
  }

  @Post('clients/:id/login')
  saveLogin(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string, @Body() body: ClientCredentialsDto) {
    return this.portal.saveLogin(actor, id, body.email, body.password);
  }

  @Delete('clients/:id/login')
  disableLogin(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string) {
    return this.portal.disableLogin(actor, id);
  }

  @Get('clients/:id/campaign-options/:accountId')
  @Header('Cache-Control', 'no-store')
  campaignOptions(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string,
    @Param('accountId') accountId: string, @Query('after') after?: string) {
    return this.portal.campaignOptions(actor, id, accountId, after);
  }

  @Post('clients/:id/campaigns')
  assignCampaign(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string, @Body() body: AssignCampaignDto) {
    return this.portal.assignCampaign(actor, id, body.adAccountId, body.metaCampaignId);
  }

  @Delete('clients/:id/campaigns/:grantId')
  removeCampaign(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string, @Param('grantId') grantId: string) {
    return this.portal.removeCampaign(actor, id, grantId);
  }
}
