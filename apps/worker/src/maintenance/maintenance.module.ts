import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { MAINTENANCE_QUEUE } from '@neuron/core';
import { MaintenanceProcessor } from './maintenance.processor.js';

/** Housekeeping: the maintenance queue and the processor that runs its scheduled jobs. */
@Module({
  imports: [BullModule.registerQueue({ name: MAINTENANCE_QUEUE })],
  providers: [MaintenanceProcessor],
})
export class MaintenanceModule {}
