import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** The database client. Global, so every feature module shares one connection pool. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
