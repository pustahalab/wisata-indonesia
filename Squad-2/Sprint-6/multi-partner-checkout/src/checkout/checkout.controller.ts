import { Body, Controller, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { CheckoutService } from './checkout.service';

@Controller('checkouts')
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post('reserve')
  reserve(@Req() req: Request & { user?: { id?: string } }, @Body() body: unknown) {
    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedException('Autentikasi wisatawan diperlukan');
    return this.checkout.reserve(userId, body);
  }
}
