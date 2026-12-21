import { DynamicModule, Module, Provider } from '@nestjs/common';
import { INVENTORY_LOCK, INVENTORY_VALIDATION } from '../contracts/checkout.types';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { InventoryLockAdapter } from './inventory-lock.adapter';
import { LockTokenCrypto } from './lock-token-crypto';

@Module({ controllers: [CheckoutController] })
export class CheckoutModule {
  static register(options: { imports?: DynamicModule['imports']; inventoryValidation: Provider; inventoryLock?: Provider }): DynamicModule {
    if (typeof options.inventoryValidation === 'function' || !('provide' in options.inventoryValidation) || options.inventoryValidation.provide !== INVENTORY_VALIDATION) {
      throw new Error(`inventoryValidation provider must bind ${INVENTORY_VALIDATION}`);
    }
    const lockProvider = options.inventoryLock ?? { provide: INVENTORY_LOCK, useExisting: InventoryLockAdapter };
    if (typeof lockProvider === 'function' || !('provide' in lockProvider) || lockProvider.provide !== INVENTORY_LOCK) {
      throw new Error(`inventoryLock provider must bind ${INVENTORY_LOCK}`);
    }
    return {
      module: CheckoutModule,
      imports: options.imports,
      providers: [
        CheckoutService,
        LockTokenCrypto,
        { provide: InventoryLockAdapter, useFactory: () => new InventoryLockAdapter() },
        options.inventoryValidation,
        lockProvider,
      ],
      exports: [CheckoutService],
    };
  }
}
