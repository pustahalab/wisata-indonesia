import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from './infrastructure/infrastructure.module';

@Controller('health')
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  @Get()
  async check() {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ok', dependencies: { postgres: 'ok' } };
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable', dependencies: { postgres: 'unknown' } });
    }
  }
}
