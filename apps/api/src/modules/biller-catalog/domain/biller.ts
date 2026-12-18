import { BillerCode } from './value-objects/biller-code.js';
import { DisplayName } from './value-objects/display-name.js';
import type { BillerProtocol } from './biller-protocol.js';

export interface BillerSnapshot {
  id: string;
  code: string;
  name: string;
  description: string;
  protocol: BillerProtocol;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewBiller {
  code: string;
  name: string;
  description?: string;
  protocol: BillerProtocol;
}

/** The code and protocol are identity: they never change after creation. */
export interface BillerChanges {
  name?: string;
  description?: string;
  isActive?: boolean;
}

/**
 * A biller in the catalog. It is never deleted; disabling and enabling only flip
 * `isActive` so historical payments keep pointing at a valid row.
 */
export class Biller {
  private constructor(private props: BillerSnapshot) {}

  static rehydrate(snapshot: BillerSnapshot): Biller {
    BillerCode.create(snapshot.code);
    DisplayName.create(snapshot.name);
    return new Biller({ ...snapshot });
  }

  static validateNew(input: NewBiller): NewBiller {
    return {
      code: BillerCode.create(input.code).value,
      name: DisplayName.create(input.name).value,
      description: input.description?.trim() ?? '',
      protocol: input.protocol,
    };
  }

  static validateChanges(changes: BillerChanges): BillerChanges {
    return {
      ...changes,
      ...(changes.name === undefined
        ? {}
        : { name: DisplayName.create(changes.name).value }),
      ...(changes.description === undefined
        ? {}
        : { description: changes.description.trim() }),
    };
  }

  get snapshot(): BillerSnapshot {
    return { ...this.props };
  }

  get isActive(): boolean {
    return this.props.isActive;
  }

  rename(name: string): void {
    this.props.name = DisplayName.create(name).value;
  }

  disable(): void {
    this.props.isActive = false;
  }

  enable(): void {
    this.props.isActive = true;
  }
}
