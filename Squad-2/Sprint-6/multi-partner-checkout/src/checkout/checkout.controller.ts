import { Body, Controller, Post, Req, UnauthorizedException } from '@nestjs/common';
import { CheckoutService } from './checkout.service';

type AuthenticatedRequest = { user?: { id?: string } };

@Controller('checkouts')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post('reserve')
  reserve(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedException('Autentikasi wisatawan diperlukan');
    return this.checkout.reserve(userId, body);
  }
}
