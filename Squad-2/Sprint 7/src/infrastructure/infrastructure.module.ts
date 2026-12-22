import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';

export const PG_POOL = 'PG_POOL';

@Injectable()
class InfrastructureShutdown implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}
  async onModuleDestroy() {
    await this.db.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () => {
        if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
        return new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
      },
    },
    InfrastructureShutdown,
  ],
  exports: [PG_POOL],
})
export class InfrastructureModule {}
