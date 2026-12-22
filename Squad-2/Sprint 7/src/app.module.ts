import { Module } from '@nestjs/common';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { HealthController } from './health.controller';
import { PointsService } from './points/points.service';
import { ReviewsController } from './reviews/reviews.controller';
import { ReviewsService } from './reviews/reviews.service';

@Module({
  imports: [InfrastructureModule],
  controllers: [HealthController, ReviewsController],
  providers: [ReviewsService, PointsService],
})
export class AppModule {}
