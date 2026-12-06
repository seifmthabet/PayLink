/**
 * Shared status vocabulary for infrastructure health probes.
 *
 * Kept framework-free so domain and application code can depend on it without
 * importing NestJS or transport libraries.
 */
export type HealthCheckStatus = 'up' | 'down';
