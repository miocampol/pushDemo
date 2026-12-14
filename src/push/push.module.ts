import { Module } from '@nestjs/common';
import { StatsModule } from '../stats/stats.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { PushController } from './push.controller';
import { PushService } from './push.service';

@Module({
  imports: [SubscriptionsModule, StatsModule],
  controllers: [PushController],
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}
