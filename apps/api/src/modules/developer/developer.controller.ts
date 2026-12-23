import { Body, Controller, Delete, Get, Param, Post, SetMetadata } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthPrincipal, CreateDeveloperApiKeyInput, CreateDeveloperWebhookInput } from '@ads-control/shared';
import { CurrentActor } from '../../common/current-actor.decorator';
import { DeveloperService } from './developer.service';

@ApiTags('Developer API')
@Controller('api/v1/developer')
@SetMetadata('auth:admin-only', true)
export class DeveloperController {
  constructor(private readonly developerService: DeveloperService) {}

  @Get('api-keys')
  @ApiOperation({ summary: 'List developer API keys (admin only)' })
  listKeys(@CurrentActor() actor: AuthPrincipal) {
    return this.developerService.listApiKeys(actor);
  }

  @Post('api-keys')
  @ApiOperation({ summary: 'Create a developer API key (secret shown once)' })
  createKey(@CurrentActor() actor: AuthPrincipal, @Body() body: CreateDeveloperApiKeyInput) {
    return this.developerService.createApiKey(actor, body);
  }

  @Delete('api-keys/:id')
  @ApiOperation({ summary: 'Revoke a developer API key' })
  revokeKey(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string) {
    return this.developerService.revokeApiKey(actor, id);
  }

  @Get('webhooks')
  @ApiOperation({ summary: 'List developer webhooks' })
  listWebhooks(@CurrentActor() actor: AuthPrincipal) {
    return this.developerService.listWebhooks(actor);
  }

  @Post('webhooks')
  @ApiOperation({ summary: 'Create a developer webhook (signing secret shown once)' })
  createWebhook(@CurrentActor() actor: AuthPrincipal, @Body() body: CreateDeveloperWebhookInput) {
    return this.developerService.createWebhook(actor, body);
  }

  @Delete('webhooks/:id')
  @ApiOperation({ summary: 'Delete a developer webhook' })
  deleteWebhook(@CurrentActor() actor: AuthPrincipal, @Param('id') id: string) {
    return this.developerService.deleteWebhook(actor, id);
  }
}
