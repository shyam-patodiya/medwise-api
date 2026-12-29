import { Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { DatabaseService } from '../database/database.service.js';

/** Readiness check of the database. The answer only says up or down; the reason goes to the server log. */
@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly database: DatabaseService,
    private readonly indicator: HealthIndicatorService,
  ) {}

  async check(key: string): Promise<HealthIndicatorResult> {
    const session = this.indicator.check(key);
    return (await this.database.isReachable()) ? session.up() : session.down();
  }
}
