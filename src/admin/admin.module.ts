import { Module } from '@nestjs/common';
import { StatsModule } from '../stats/stats.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AdminApiController, AdminPageController } from './admin.controller';

@Module({
  imports: [SubscriptionsModule, StatsModule],
  controllers: [AdminPageController, AdminApiController],
})
export class AdminModule {}
