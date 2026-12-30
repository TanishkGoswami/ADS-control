import { Module } from '@nestjs/common';
import { DeveloperController } from './developer.controller';
import { DeveloperPublicController } from './developer-public.controller';
import { DeveloperService } from './developer.service';
import { ClientsModule } from '../clients/clients.module';
import { VendorsModule } from '../vendors/vendors.module';
import { LedgerModule } from '../ledger/ledger.module';
import { MetaModule } from '../meta/meta.module';
import { AlertsModule } from '../alerts/alerts.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { PrismaModule } from '../../common/prisma.module';

@Module({
  imports: [PrismaModule, ClientsModule, VendorsModule, LedgerModule, MetaModule, AlertsModule, ReconciliationModule],
  controllers: [DeveloperController, DeveloperPublicController],
  providers: [DeveloperService],
  exports: [DeveloperService]
})
export class DeveloperModule {}
