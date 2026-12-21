import { Module } from '@nestjs/common';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';

// Host application supplies INVENTORY_VALIDATION and INVENTORY_LOCK providers.
@Module({ controllers: [CheckoutController], providers: [CheckoutService], exports: [CheckoutService] })
export class CheckoutModule {}
