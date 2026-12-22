import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { PointsService } from '../points/points.service';
import { MAX_PAGE_SIZE, clampInt } from './review-policy';
import { requireAdmin, requireUser } from './auth-context';
import { ReviewsService } from './reviews.service';

@Controller()
export class ReviewsController {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly points: PointsService,
  ) {}

  @Get('users/me/reviewable-visits')
  visits(@Headers('x-user-id') userId?: string) {
    return this.reviews.listReviewableVisits(requireUser(userId));
  }

  @Get('users/me/points')
  myPoints(@Headers('x-user-id') userId?: string, @Query('limit') limit?: string) {
    return this.points.getSummary(requireUser(userId), clampInt(limit, 20, 1, MAX_PAGE_SIZE));
  }

  @Post('destinations/:destinationId/reviews')
  create(@Headers('x-user-id') userId: string | undefined, @Param('destinationId') destinationId: string, @Body() body: unknown) {
    return this.reviews.createReview(requireUser(userId), destinationId, body);
  }

  @Get('destinations/:destinationId/reviews')
  list(@Param('destinationId') destinationId: string, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    return this.reviews.listDestinationReviews(destinationId, limit, offset);
  }

  @Get('admin/reviews')
  async adminList(
    @Headers('x-user-id') userId?: string,
    @Headers('x-user-role') role?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    await this.reviews.assertAdmin(requireAdmin(userId, role));
    return this.reviews.listAdminReviews(status, limit, offset);
  }

  @Patch('reviews/:reviewId/status')
  async setStatus(
    @Headers('x-user-id') userId: string | undefined,
    @Headers('x-user-role') role: string | undefined,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ) {
    const adminId = await this.reviews.assertAdmin(requireAdmin(userId, role));
    return this.reviews.setReviewStatus(reviewId, body, adminId);
  }

  @Post('admin/destinations/:destinationId/approval-points')
  @HttpCode(HttpStatus.OK)
  async approvalPoints(
    @Headers('x-user-id') userId: string | undefined,
    @Headers('x-user-role') role: string | undefined,
    @Param('destinationId') destinationId: string,
  ) {
    await this.reviews.assertAdmin(requireAdmin(userId, role));
    return this.reviews.awardApprovalPoints(destinationId);
  }
}
