import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { ConfigModule } from './config/app-config';
import { PagesController } from './pages.controller';
import { PushModule } from './push/push.module';
import { StatsModule } from './stats/stats.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';

@Module({
  imports: [ConfigModule, SubscriptionsModule, StatsModule, PushModule, AdminModule],
  controllers: [PagesController],
})
export class AppModule {}
