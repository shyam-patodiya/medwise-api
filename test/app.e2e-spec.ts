import {
  Body,
  Controller,
  Get,
  Post,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsInt } from 'class-validator';
import { DatabaseError } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DatabaseService } from '../src/database/database.service.js';
import { Public } from '../src/modules/auth/api/public.decorator.js';

class SampleDto {
  @IsInt()
  packs!: number;
}

@Public()
@Controller('sample')
class SampleController {
  @Post()
  create(@Body() body: SampleDto) {
    return body;
  }

  @Get('duplicate')
  duplicate() {
    const error = new DatabaseError('raw text 9820000001', 1, 'error');
    error.code = '23505';
    throw error;
  }
}

describe('API basics (e2e)', () => {
  let app: INestApplication<App>;
  const database = { isReachable: vi.fn() };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'postgresql://unused@localhost/unused';
    process.env.AUTH_DATABASE_URL = 'postgresql://unused@localhost/unused';
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/app.setup.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [SampleController],
    })
      .overrideProvider(DatabaseService)
      .useValue(database)
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('says the API runs', async () => {
    await request(app.getHttpServer()).get('/api/v1').expect(200);
  });

  it('is live without asking the database', async () => {
    await request(app.getHttpServer())
      .get('/api/health/live')
      .expect(200, { status: 'ok' });
  });

  it('is ready when the database answers', async () => {
    database.isReachable.mockResolvedValueOnce(true);
    const { body } = await request(app.getHttpServer())
      .get('/api/health/ready')
      .expect(200);
    expect(body.details.database.status).toBe('up');
  });

  it('is not ready when the database is down', async () => {
    database.isReachable.mockResolvedValueOnce(false);
    await request(app.getHttpServer()).get('/api/health/ready').expect(503);
  });

  it('names the field that failed validation', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/sample')
      .send({ packs: 'two' })
      .expect(400);
    expect(body).toEqual({
      code: 'VALIDATION',
      field: 'packs',
      message: 'packs must be an integer number',
    });
  });

  it('hides raw database text', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/sample/duplicate')
      .expect(409);
    expect(body).toEqual({
      code: 'DUPLICATE',
      field: null,
      message: 'This record already exists.',
    });
  });

  it('uses the same error shape for an unknown path', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/nothing')
      .expect(404);
    expect(body.code).toBe('NOT_FOUND');
  });
});
