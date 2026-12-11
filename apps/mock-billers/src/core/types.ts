import type { Config } from '../config.js';
import type { Clock } from './clock.js';
import type { Rng } from './rng.js';
import type { Db } from '../db/connection.js';
import type { BehaviorEngine } from '../behaviors/engine.js';
import type { CallbackScheduler } from '../callbacks/scheduler.js';

export interface Context {
  cfg: Config;
  db: Db;
  clock: Clock;
  rng: Rng;
  behaviors: BehaviorEngine;
  scheduler: CallbackScheduler;
}

export type PaymentStatus = 'PAID' | 'REFUSED' | 'PENDING' | 'FAILED';

export interface Payment {
  id: number;
  biller: string;
  reference: string;
  account_ref: string;
  amount_piasters: number;
  status: PaymentStatus;
  error_code: string | null;
  biller_reference: string | null;
  request_hash: string;
  api_version: string | null;
  created_at: string;
  completed_at: string | null;
  business_date: string | null;
}

export interface Bill {
  id: number;
  biller: string;
  account_ref: string;
  customer_name: string | null;
  amount_due_piasters: number;
  due_date: string | null;
  status: 'OPEN' | 'PAID' | 'SUSPENDED';
}
