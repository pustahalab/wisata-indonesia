import { DynamicModule, Module } from '@nestjs/common';
import { AccommodationInventoryRepository } from './accommodation-inventory.repository';
import { InventoryValidationService } from './inventory-validation.service';
import { TicketInventoryRepository } from './ticket-inventory.repository';
import { TransportInventoryRepository } from './transport-inventory.repository';
import { TransportInventoryStockService } from './transport-inventory-stock.service';

const providers = [
  TicketInventoryRepository,
  AccommodationInventoryRepository,
  TransportInventoryRepository,
  TransportInventoryStockService,
  InventoryValidationService,
];

@Module({ providers, exports: providers })
export class InventoryModule {
  /** Import the host's pool module here when PG_POOL is not global. */
  static register(options: Pick<DynamicModule, 'imports'>): DynamicModule {
    return { module: InventoryModule, imports: options.imports };
  }
}
