import { DynamicModule, Module } from '@nestjs/common';
import { AccommodationInventoryRepository } from './accommodation-inventory.repository';
import { InventoryValidationService } from './inventory-validation.service';
import { TicketInventoryRepository } from './ticket-inventory.repository';
import { TransportInventoryRepository, VERIFIED_DAILY_TRANSPORT_STOCK } from './transport-inventory.repository';

const providers = [
  TicketInventoryRepository,
  AccommodationInventoryRepository,
  TransportInventoryRepository,
  InventoryValidationService,
];

@Module({ providers, exports: providers })
export class InventoryModule {
  /** Server configuration only. A plain import leaves transport disabled. */
  static register(options: { verified_daily_transport_stock: boolean }): DynamicModule {
    return {
      module: InventoryModule,
      providers: [
        { provide: VERIFIED_DAILY_TRANSPORT_STOCK, useValue: options.verified_daily_transport_stock === true },
      ],
    };
  }
}
